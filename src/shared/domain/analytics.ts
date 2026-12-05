import type {
  ActivityEvent,
  Application,
  Area,
  DocumentItem,
  FocusSession,
  Goal,
  Project,
  ReminderOccurrence,
  Task,
} from './types';

export interface AppUsageStat {
  appId: string;
  appName: string;
  color: string;
  launches: number;
  focusSessionsCount: number;
  focusMinutes: number;
  tasksDoneCount: number;
  goalCheckinsCount: number;
  savedDocumentsCount: number;
  externalMinutes: number;
  lastOpenedAt: string | null;
}

export interface HeatmapDay {
  date: string; // YYYY-MM-DD
  count: number;
  focusMinutes: number;
}

export interface GroupTaskStat {
  id: string;
  name: string;
  color: string;
  total: number;
  done: number;
  overdue: number;
}

export interface AnalyticsSummary {
  totalAppLaunches: number;
  activeDaysCount: number;
  focusSessionsCompleted: number;
  focusMinutesTotal: number;
  selfReportedMinutesTotal: number;
  externalVerifiedMinutesTotal: number;
  remindersCompleted: number;
  remindersSkipped: number;
  goalsActiveCount: number;
  goalsMetCount: number;
  goalCompletionRatePercent: number | null;
  tasksTotalActive: number;
  tasksCompletedCount: number;
  tasksOverdueCount: number;
  taskCompletionRatePercent: number | null;
  tasksByProject: GroupTaskStat[];
  tasksByArea: GroupTaskStat[];
  topApps: AppUsageStat[];
  heatmap: HeatmapDay[];
  weeklyBars: Array<{ weekLabel: string; focusMinutes: number; launches: number; tasksDone: number }>;
}

function toLocalDateKey(isoUtc: string, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(isoUtc));
    const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return isoUtc.slice(0, 10);
  }
}

export function isTaskOverdue(task: Task, todayLocalDate: string, nowUtcMs: number): boolean {
  if (task.status === 'done' || task.status === 'archived') return false;
  if (task.deadlineUtc) {
    const dl = Date.parse(task.deadlineUtc);
    if (!Number.isNaN(dl) && dl < nowUtcMs) return true;
  }
  if (task.dueDate && task.dueDate < todayLocalDate) return true;
  if (task.dueDate === todayLocalDate && task.dueTime) {
    // Compare using local clock string if dueDate is today
    return false;
  }
  return false;
}

export function computeAnalyticsSummary(params: {
  apps: Application[];
  activities: ActivityEvent[];
  focusSessions: FocusSession[];
  occurrences: ReminderOccurrence[];
  goals: Goal[];
  tasks?: Task[];
  projects?: Project[];
  areas?: Area[];
  documents?: DocumentItem[];
  timezone: string;
  nowUtcMs: number;
}): AnalyticsSummary {
  const {
    apps,
    activities,
    focusSessions,
    occurrences,
    goals,
    tasks = [],
    projects = [],
    areas = [],
    documents = [],
    timezone,
    nowUtcMs,
  } = params;

  const appMap = new Map<string, Application>(apps.map((a) => [a.id, a]));
  const appOriginMap = new Map<string, string>();
  for (const app of apps) {
    if (!app.url) continue;
    try {
      const origin = new URL(app.url).origin.toLowerCase();
      if (!appOriginMap.has(origin)) {
        appOriginMap.set(origin, app.id);
      }
    } catch {
      // Ignore malformed URLs
    }
  }
  const statsByApp = new Map<string, AppUsageStat>();
  const dayBuckets = new Map<string, { count: number; focusSeconds: number }>();
  const activeDays = new Set<string>();

  const ensureAppStat = (appId: string): AppUsageStat | null => {
    const app = appMap.get(appId);
    if (!app) return null;
    let stat = statsByApp.get(appId);
    if (!stat) {
      stat = {
        appId,
        appName: app.name,
        color: app.color,
        launches: 0,
        focusSessionsCount: 0,
        focusMinutes: 0,
        tasksDoneCount: 0,
        goalCheckinsCount: 0,
        savedDocumentsCount: 0,
        externalMinutes: 0,
        lastOpenedAt: app.lastOpenedAt,
      };
      statsByApp.set(appId, stat);
    }
    return stat;
  };

  let totalAppLaunches = 0;
  let selfReportedMinutesTotal = 0;
  let externalVerifiedMinutesTotal = 0;

  for (const ev of activities) {
    const dateKey = toLocalDateKey(ev.occurredAt, timezone);
    activeDays.add(dateKey);
    const bucket = dayBuckets.get(dateKey) ?? { count: 0, focusSeconds: 0 };
    bucket.count += 1;

    if (ev.sourceType === 'app_launch') {
      totalAppLaunches += 1;
      if (ev.appId) {
        const st = ensureAppStat(ev.appId);
        if (st) st.launches += 1;
      }
    } else if (ev.sourceType === 'self_reported') {
      selfReportedMinutesTotal += Math.round(ev.durationSeconds / 60);
    } else if (ev.sourceType === 'goal_checkin') {
      if (ev.appId) {
        const st = ensureAppStat(ev.appId);
        if (st) st.goalCheckinsCount += 1;
      }
    } else if (ev.sourceType === 'external_integration') {
      const mins = Math.round(ev.durationSeconds / 60);
      externalVerifiedMinutesTotal += mins;
      if (ev.appId) {
        const st = ensureAppStat(ev.appId);
        if (st) st.externalMinutes += mins;
      }
    }
    dayBuckets.set(dateKey, bucket);
  }

  let focusSessionsCompleted = 0;
  let focusSecondsTotal = 0;
  for (const fs of focusSessions) {
    if (fs.status === 'completed') {
      focusSessionsCompleted += 1;
      focusSecondsTotal += fs.actualSeconds;
      const dateKey = toLocalDateKey(fs.endedAt ?? fs.startedAt, timezone);
      activeDays.add(dateKey);
      const bucket = dayBuckets.get(dateKey) ?? { count: 0, focusSeconds: 0 };
      bucket.count += 1;
      bucket.focusSeconds += fs.actualSeconds;
      dayBuckets.set(dateKey, bucket);

      if (fs.appId) {
        const st = ensureAppStat(fs.appId);
        if (st) {
          st.focusSessionsCount += 1;
          st.focusMinutes += Math.round(fs.actualSeconds / 60);
        }
      }
    }
  }

  // Task completion & grouping metrics
  const todayLocalDate = toLocalDateKey(new Date(nowUtcMs).toISOString(), timezone);
  let tasksCompletedCount = 0;
  let tasksOverdueCount = 0;
  let tasksTotalActive = 0;

  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const areaMap = new Map(areas.map((a) => [a.id, a]));
  const projectStatMap = new Map<string, GroupTaskStat>();
  const areaStatMap = new Map<string, GroupTaskStat>();

  for (const t of tasks) {
    if (t.status === 'archived') continue;
    const isDone = t.status === 'done';
    const overdue = isTaskOverdue(t, todayLocalDate, nowUtcMs);
    if (isDone) {
      tasksCompletedCount += 1;
      if (t.appId) {
        const st = ensureAppStat(t.appId);
        if (st) st.tasksDoneCount += 1;
      }
      if (t.completedAt) {
        const ck = toLocalDateKey(t.completedAt, timezone);
        activeDays.add(ck);
        const b = dayBuckets.get(ck) ?? { count: 0, focusSeconds: 0 };
        b.count += 1;
        dayBuckets.set(ck, b);
      }
    } else {
      tasksTotalActive += 1;
      if (overdue) tasksOverdueCount += 1;
    }

    if (t.projectId && projectMap.has(t.projectId)) {
      const p = projectMap.get(t.projectId)!;
      const st = projectStatMap.get(p.id) ?? {
        id: p.id,
        name: p.name,
        color: p.color,
        total: 0,
        done: 0,
        overdue: 0,
      };
      st.total += 1;
      if (isDone) st.done += 1;
      if (overdue) st.overdue += 1;
      projectStatMap.set(p.id, st);
    }

    if (t.areaId && areaMap.has(t.areaId)) {
      const ar = areaMap.get(t.areaId)!;
      const st = areaStatMap.get(ar.id) ?? {
        id: ar.id,
        name: ar.name,
        color: ar.color,
        total: 0,
        done: 0,
        overdue: 0,
      };
      st.total += 1;
      if (isDone) st.done += 1;
      if (overdue) st.overdue += 1;
      areaStatMap.set(ar.id, st);
    }
  }

  const totalNonArchivedTasks = tasksTotalActive + tasksCompletedCount;
  const taskCompletionRatePercent =
    totalNonArchivedTasks > 0
      ? Math.round((tasksCompletedCount / totalNonArchivedTasks) * 100)
      : null;

  let remindersCompleted = 0;
  let remindersSkipped = 0;
  for (const occ of occurrences) {
    if (occ.status === 'completed') remindersCompleted += 1;
    if (occ.status === 'skipped') remindersSkipped += 1;
  }

  const activeGoals = goals.filter((g) => g.isActive);
  const goalsMetCount = activeGoals.filter(
    (g) => (g.currentPeriodCount ?? 0) >= g.targetCount,
  ).length;
  const goalCompletionRatePercent =
    activeGoals.length > 0 ? Math.round((goalsMetCount / activeGoals.length) * 100) : null;

  const heatmap: HeatmapDay[] = [];
  for (let offset = 83; offset >= 0; offset -= 1) {
    const dayIso = new Date(nowUtcMs - offset * 86_400_000).toISOString();
    const key = toLocalDateKey(dayIso, timezone);
    const b = dayBuckets.get(key);
    heatmap.push({
      date: key,
      count: b?.count ?? 0,
      focusMinutes: b ? Math.round(b.focusSeconds / 60) : 0,
    });
  }

  const weeklyBars: Array<{
    weekLabel: string;
    focusMinutes: number;
    launches: number;
    tasksDone: number;
  }> = [];
  for (let w = 3; w >= 0; w -= 1) {
    const startOffset = (w + 1) * 7 - 1;
    const endOffset = w * 7;
    let focusMin = 0;
    let launches = 0;
    let tasksDone = 0;
    const weekDates = new Set<string>();
    for (let d = startOffset; d >= endOffset; d -= 1) {
      weekDates.add(toLocalDateKey(new Date(nowUtcMs - d * 86_400_000).toISOString(), timezone));
    }
    for (const fs of focusSessions) {
      if (fs.status === 'completed' && weekDates.has(toLocalDateKey(fs.endedAt ?? fs.startedAt, timezone))) {
        focusMin += Math.round(fs.actualSeconds / 60);
      }
    }
    for (const ev of activities) {
      if (ev.sourceType === 'app_launch' && weekDates.has(toLocalDateKey(ev.occurredAt, timezone))) {
        launches += 1;
      }
    }
    for (const t of tasks) {
      if (t.status === 'done' && t.completedAt && weekDates.has(toLocalDateKey(t.completedAt, timezone))) {
        tasksDone += 1;
      }
    }
    weeklyBars.push({
      weekLabel: w === 0 ? 'Tuần này' : `${w} tuần trước`,
      focusMinutes: focusMin,
      launches,
      tasksDone,
    });
  }

  for (const doc of documents) {
    if (doc.deletedAt || doc.isArchived) continue;
    try {
      const matchedAppId = appOriginMap.get(new URL(doc.url).origin.toLowerCase());
      if (matchedAppId) {
        const st = ensureAppStat(matchedAppId);
        if (st) st.savedDocumentsCount += 1;
      }
    } catch {
      // Ignore invalid URL
    }
  }

  const topApps = Array.from(statsByApp.values()).sort(
    (a, b) =>
      b.launches +
      b.focusMinutes +
      b.tasksDoneCount +
      b.goalCheckinsCount +
      b.savedDocumentsCount -
      (a.launches + a.focusMinutes + a.tasksDoneCount + a.goalCheckinsCount + a.savedDocumentsCount),
  );

  return {
    totalAppLaunches,
    activeDaysCount: activeDays.size,
    focusSessionsCompleted,
    focusMinutesTotal: Math.round(focusSecondsTotal / 60),
    selfReportedMinutesTotal,
    externalVerifiedMinutesTotal,
    remindersCompleted,
    remindersSkipped,
    goalsActiveCount: activeGoals.length,
    goalsMetCount,
    goalCompletionRatePercent,
    tasksTotalActive,
    tasksCompletedCount,
    tasksOverdueCount,
    taskCompletionRatePercent,
    tasksByProject: Array.from(projectStatMap.values()),
    tasksByArea: Array.from(areaStatMap.values()),
    topApps,
    heatmap,
    weeklyBars,
  };
}
