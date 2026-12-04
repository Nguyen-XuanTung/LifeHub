import type { ActivityEvent, Application, FocusSession, Goal, ReminderOccurrence } from './types';

export interface AppUsageStat {
  appId: string;
  appName: string;
  color: string;
  launches: number;
  focusMinutes: number;
  externalMinutes: number;
  lastOpenedAt: string | null;
}

export interface HeatmapDay {
  date: string; // YYYY-MM-DD
  count: number;
  focusMinutes: number;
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
  topApps: AppUsageStat[];
  heatmap: HeatmapDay[];
  weeklyBars: Array<{ weekLabel: string; focusMinutes: number; launches: number }>;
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

export function computeAnalyticsSummary(params: {
  apps: Application[];
  activities: ActivityEvent[];
  focusSessions: FocusSession[];
  occurrences: ReminderOccurrence[];
  goals: Goal[];
  timezone: string;
  nowUtcMs: number;
}): AnalyticsSummary {
  const { apps, activities, focusSessions, occurrences, goals, timezone, nowUtcMs } = params;

  const appMap = new Map<string, Application>(apps.map((a) => [a.id, a]));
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
        focusMinutes: 0,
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
        if (st) st.focusMinutes += Math.round(fs.actualSeconds / 60);
      }
    }
  }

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

  // Build 84-day (12-week) heatmap strictly ending at nowUtcMs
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

  // Build 4 weekly bars from real data
  const weeklyBars: Array<{ weekLabel: string; focusMinutes: number; launches: number }> = [];
  for (let w = 3; w >= 0; w -= 1) {
    const startOffset = (w + 1) * 7 - 1;
    const endOffset = w * 7;
    let focusMin = 0;
    let launches = 0;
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
    weeklyBars.push({
      weekLabel: w === 0 ? 'Tuần này' : `${w} tuần trước`,
      focusMinutes: focusMin,
      launches,
    });
  }

  const topApps = Array.from(statsByApp.values()).sort(
    (a, b) => b.launches + b.focusMinutes - (a.launches + a.focusMinutes),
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
    topApps,
    heatmap,
    weeklyBars,
  };
}
