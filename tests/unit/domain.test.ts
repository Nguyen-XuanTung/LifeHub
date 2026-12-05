import { describe, expect, it } from 'vitest';
import { computeAnalyticsSummary } from '../../src/shared/domain/analytics';
import {
  computeFocusElapsedSeconds,
  computeFocusRemainingSeconds,
  formatDurationClock,
} from '../../src/shared/domain/focus';
import { exportEventsToIcs, parseIcsEvents } from '../../src/shared/domain/ics';
import {
  computeNextOccurrenceUtc,
  computeNextTaskDueDate,
  computeSnoozeTargetUtc,
  computeTaskDeadlineUtc,
  getLocalParts,
} from '../../src/shared/domain/recurrence';
import { parseQuickCaptureText } from '../../src/shared/domain/quickCapture';
import {
  STARTER_APP_CATALOG,
  STARTER_CATALOG_VERSION,
  STARTER_GOAL_TEMPLATES,
  normalizeAppUrl,
} from '../../src/shared/domain/starterCatalog';
import {
  UpdateAppSchema,
  UpdateGoalSchema,
  UpdateTaskSchema,
  isHttpsOnlyPublicUrl,
  isPrivateOrReservedHost,
  isValidSafeWebUrl,
  resolveShortcutTargetUrl,
} from '../../src/shared/domain/validation';

describe('URL validation & SSRF protection', () => {
  it('blocks dangerous schemes and credentials', () => {
    expect(isValidSafeWebUrl('javascript:alert(1)')).toBe(false);
    expect(isValidSafeWebUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isValidSafeWebUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isValidSafeWebUrl('https://user:pass@example.com')).toBe(false);
    expect(isValidSafeWebUrl('https://nguyen-xuantung.github.io/Pokemon/')).toBe(true);
  });

  it('blocks private, loopback, link-local, and metadata hosts for SSRF defense', () => {
    expect(isPrivateOrReservedHost('localhost')).toBe(true);
    expect(isPrivateOrReservedHost('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedHost('10.20.30.40')).toBe(true);
    expect(isPrivateOrReservedHost('172.16.0.5')).toBe(true);
    expect(isPrivateOrReservedHost('192.168.1.10')).toBe(true);
    expect(isPrivateOrReservedHost('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedHost('::1')).toBe(true);
    expect(isPrivateOrReservedHost('fc00::1')).toBe(true);
    expect(isHttpsOnlyPublicUrl('https://127.0.0.1/api')).toBe(false);
    expect(isHttpsOnlyPublicUrl('http://example.com')).toBe(false);
    expect(isHttpsOnlyPublicUrl('https://example.com:8443/')).toBe(false);
    expect(isHttpsOnlyPublicUrl('https://example.com/manifest.json')).toBe(true);
  });

  it('resolves relative shortcuts safely against same-origin app URL', () => {
    expect(resolveShortcutTargetUrl('https://hanpath.example.com/app', '/study-plan?mode=daily')).toBe(
      'https://hanpath.example.com/study-plan?mode=daily',
    );
    expect(resolveShortcutTargetUrl(null, '/reading')).toBeNull();
    expect(resolveShortcutTargetUrl('https://a.com', '//evil.com')).toBeNull();
  });

  it('partial update schemas do not inject default null values over omitted fields', () => {
    const partial = UpdateAppSchema.parse({ isPinned: true });
    expect(partial.isPinned).toBe(true);
    expect(partial.url).toBeUndefined();
    expect(partial.tags).toBeUndefined();
  });
});

describe('Reminder recurrence, timezone, quiet hours & snooze', () => {
  const noQuiet = { quietHours: { enabled: false, start: '22:30', end: '06:30' } };

  it('computes daily recurrence in Asia/Ho_Chi_Minh (+07:00)', () => {
    const nowMs = Date.parse('2026-12-04T01:00:00Z'); // 08:00 local VN
    const next = computeNextOccurrenceUtc(
      {
        scheduleKind: 'daily',
        localTime: '07:00',
        timezone: 'Asia/Ho_Chi_Minh',
        weekdays: [],
        intervalDays: null,
        monthDay: null,
        startDate: '2026-12-04',
        endDate: null,
        deadlineUtc: null,
        inactivityHours: null,
        priority: 'normal',
        bypassQuietHours: false,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      noQuiet,
      nowMs,
    );
    // Next 07:00 VN on 2026-12-05 is 2026-12-05T00:00:00.000Z
    expect(next).toBe('2026-12-05T00:00:00.000Z');
  });

  it('clamps monthly_day=31 across leap years and 30-day months', () => {
    // 2024 is leap year -> Feb has 29 days
    const feb2024 = computeNextOccurrenceUtc(
      {
        scheduleKind: 'monthly_day',
        localTime: '09:00',
        timezone: 'Asia/Ho_Chi_Minh',
        weekdays: [],
        intervalDays: null,
        monthDay: 31,
        startDate: '2024-02-01',
        endDate: null,
        deadlineUtc: null,
        inactivityHours: null,
        priority: 'normal',
        bypassQuietHours: false,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      noQuiet,
      Date.parse('2024-02-10T00:00:00Z'),
    );
    expect(feb2024).toBe('2024-02-29T02:00:00.000Z');

    // 2025 is non-leap year -> Feb has 28 days
    const feb2025 = computeNextOccurrenceUtc(
      {
        scheduleKind: 'monthly_day',
        localTime: '09:00',
        timezone: 'Asia/Ho_Chi_Minh',
        weekdays: [],
        intervalDays: null,
        monthDay: 31,
        startDate: '2025-02-01',
        endDate: null,
        deadlineUtc: null,
        inactivityHours: null,
        priority: 'normal',
        bypassQuietHours: false,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      noQuiet,
      Date.parse('2025-02-10T00:00:00Z'),
    );
    expect(feb2025).toBe('2025-02-28T02:00:00.000Z');
  });

  it('handles interval_days, weekdays, before_deadline, and inactivity reminders', () => {
    const intervalNext = computeNextOccurrenceUtc(
      {
        scheduleKind: 'interval_days',
        localTime: '10:00',
        timezone: 'Asia/Ho_Chi_Minh',
        weekdays: [],
        intervalDays: 3,
        monthDay: null,
        startDate: '2026-12-01',
        endDate: null,
        deadlineUtc: null,
        inactivityHours: null,
        priority: 'normal',
        bypassQuietHours: false,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      noQuiet,
      Date.parse('2026-12-02T00:00:00Z'),
    );
    expect(intervalNext).toBe('2026-12-04T03:00:00.000Z');

    const deadlineNext = computeNextOccurrenceUtc(
      {
        scheduleKind: 'before_deadline',
        localTime: '08:00',
        timezone: 'Asia/Ho_Chi_Minh',
        weekdays: [],
        intervalDays: null,
        monthDay: null,
        startDate: '2026-12-01',
        endDate: null,
        deadlineUtc: '2026-12-10T10:00:00.000Z',
        inactivityHours: 24,
        priority: 'normal',
        bypassQuietHours: false,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      noQuiet,
      Date.parse('2026-12-04T00:00:00Z'),
    );
    expect(deadlineNext).toBe('2026-12-09T10:00:00.000Z');

    const inactivityNext = computeNextOccurrenceUtc(
      {
        scheduleKind: 'inactivity',
        localTime: '08:00',
        timezone: 'Asia/Ho_Chi_Minh',
        weekdays: [],
        intervalDays: null,
        monthDay: null,
        startDate: '2026-12-01',
        endDate: null,
        deadlineUtc: null,
        inactivityHours: 48,
        priority: 'normal',
        bypassQuietHours: false,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      { ...noQuiet, lastAppOpenedAtUtc: '2026-12-04T05:00:00.000Z' },
      Date.parse('2026-12-04T06:00:00Z'),
    );
    expect(inactivityNext).toBe('2026-12-06T05:00:00.000Z');
  });

  it('defers reminders falling inside midnight-spanning quiet hours unless high-priority bypass is set', () => {
    const quietCtx = { quietHours: { enabled: true, start: '22:30', end: '06:30' } };
    const deferred = computeNextOccurrenceUtc(
      {
        scheduleKind: 'daily',
        localTime: '23:15',
        timezone: 'Asia/Ho_Chi_Minh',
        weekdays: [],
        intervalDays: null,
        monthDay: null,
        startDate: '2026-12-04',
        endDate: null,
        deadlineUtc: null,
        inactivityHours: null,
        priority: 'normal',
        bypassQuietHours: false,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      quietCtx,
      Date.parse('2026-12-04T00:00:00Z'),
    );
    // 23:15 VN on Dec 4 defers to 06:30 VN on Dec 5 -> 2026-12-04T23:30:00.000Z
    expect(deferred).toBe('2026-12-04T23:30:00.000Z');

    const bypassed = computeNextOccurrenceUtc(
      {
        scheduleKind: 'daily',
        localTime: '23:15',
        timezone: 'Asia/Ho_Chi_Minh',
        weekdays: [],
        intervalDays: null,
        monthDay: null,
        startDate: '2026-12-04',
        endDate: null,
        deadlineUtc: null,
        inactivityHours: null,
        priority: 'high',
        bypassQuietHours: true,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      quietCtx,
      Date.parse('2026-12-04T00:00:00Z'),
    );
    expect(bypassed).toBe('2026-12-04T16:15:00.000Z');
  });

  it('handles DST wall-clock conversion and snooze presets', () => {
    // 2026-03-08 is US Spring Forward (02:00 jumps to 03:00 in America/New_York)
    const dstCheck = computeNextOccurrenceUtc(
      {
        scheduleKind: 'daily',
        localTime: '09:00',
        timezone: 'America/New_York',
        weekdays: [],
        intervalDays: null,
        monthDay: null,
        startDate: '2026-03-08',
        endDate: null,
        deadlineUtc: null,
        inactivityHours: null,
        priority: 'normal',
        bypassQuietHours: false,
        isEnabled: true,
        status: 'active',
        pausedUntilUtc: null,
      },
      noQuiet,
      Date.parse('2026-03-08T06:00:00Z'),
    );
    const local = getLocalParts(Date.parse(dstCheck!), 'America/New_York');
    expect(local.hour).toBe(9);
    expect(local.minute).toBe(0);

    const snooze15 = computeSnoozeTargetUtc(
      Date.parse('2026-12-04T08:00:00Z'),
      '15m',
      'Asia/Ho_Chi_Minh',
    );
    expect(snooze15).toBe('2026-12-04T08:15:00.000Z');

    const snoozeMorning = computeSnoozeTargetUtc(
      Date.parse('2026-12-04T08:00:00Z'),
      'tomorrow_morning',
      'Asia/Ho_Chi_Minh',
    );
    expect(snoozeMorning).toBe('2026-12-05T00:30:00.000Z');
  });
});

describe('Focus timer, analytics, and ICS helpers', () => {
  it('computes timestamp-based focus timer elapsed & remaining accurately across pause', () => {
    const startMs = Date.parse('2026-12-04T08:00:00Z');
    const session = {
      id: 'f1',
      userId: 'u1',
      appId: null,
      mode: 'pomodoro' as const,
      plannedMinutes: 25,
      actualSeconds: 0,
      status: 'running' as const,
      startedAt: new Date(startMs).toISOString(),
      pausedAt: null,
      accumulatedPausedSeconds: 120,
      endedAt: null,
      note: '',
      createdAt: new Date(startMs).toISOString(),
    };
    const nowMs = startMs + 10 * 60_000;
    expect(computeFocusElapsedSeconds(session, nowMs)).toBe(480);
    expect(computeFocusRemainingSeconds(session, nowMs)).toBe(1500 - 480);
    expect(formatDurationClock(1020)).toBe('17:00');
  });

  it('aggregates analytics without inflating or inventing metrics', () => {
    const nowMs = Date.parse('2026-12-04T12:00:00Z');
    const summary = computeAnalyticsSummary({
      apps: [
        {
          id: 'app1',
          userId: 'u1',
          categoryId: null,
          name: 'HanPath',
          description: '',
          url: 'https://hanpath.example.com',
          urlConfigured: true,
          repoUrl: null,
          docsUrl: null,
          iconType: 'lucide',
          iconValue: 'Languages',
          color: '#315C49',
          tags: [],
          isPinned: true,
          isFavorite: true,
          isHidden: false,
          isArchived: false,
          sortOrder: 0,
          lastOpenedAt: '2026-12-04T08:00:00Z',
          devBranch: null,
          devProvider: null,
          devVersion: null,
          devStatus: null,
          devNotes: '',
          version: 1,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-04T08:00:00Z',
        },
      ],
      activities: [
        {
          id: 'a1',
          userId: 'u1',
          appId: 'app1',
          eventType: 'app_opened',
          sourceType: 'app_launch',
          durationSeconds: 0,
          metadata: {},
          occurredAt: '2026-12-04T08:00:00Z',
        },
        {
          id: 'a2',
          userId: 'u1',
          appId: 'app1',
          eventType: 'self_reported_study',
          sourceType: 'self_reported',
          durationSeconds: 1800,
          metadata: {},
          occurredAt: '2026-12-04T09:00:00Z',
        },
      ],
      focusSessions: [
        {
          id: 'fs1',
          userId: 'u1',
          appId: 'app1',
          mode: 'pomodoro',
          plannedMinutes: 25,
          actualSeconds: 1500,
          status: 'completed',
          startedAt: '2026-12-04T10:00:00Z',
          pausedAt: null,
          accumulatedPausedSeconds: 0,
          endedAt: '2026-12-04T10:25:00Z',
          note: '',
          createdAt: '2026-12-04T10:00:00Z',
        },
      ],
      occurrences: [],
      goals: [],
      timezone: 'Asia/Ho_Chi_Minh',
      nowUtcMs: nowMs,
    });

    expect(summary.totalAppLaunches).toBe(1);
    expect(summary.focusMinutesTotal).toBe(25);
    expect(summary.selfReportedMinutesTotal).toBe(30);
    expect(summary.externalVerifiedMinutesTotal).toBe(0);
    expect(summary.heatmap).toHaveLength(84);
  });

  it('round-trips calendar events through ICS export and import', () => {
    const ics = exportEventsToIcs([
      {
        id: 'ev1',
        userId: 'u1',
        appId: null,
        reminderId: null,
        title: 'Ôn thi IELTS Writing',
        description: 'Task 2 body paragraphs',
        eventKind: 'study',
        startUtc: '2026-12-05T12:00:00.000Z',
        endUtc: '2026-12-05T13:00:00.000Z',
        allDay: false,
        timezone: 'Asia/Ho_Chi_Minh',
        recurrenceRule: null,
        status: 'scheduled',
        version: 1,
        createdAt: '2026-12-04T00:00:00.000Z',
        updatedAt: '2026-12-04T00:00:00.000Z',
      },
    ]);
    const parsed = parseIcsEvents(ics);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.title).toBe('Ôn thi IELTS Writing');
    expect(parsed[0]?.startUtc).toBe('2026-12-05T12:00:00.000Z');
  });
});

describe('Tasks, Quick Capture, Task Recurrence & Task Analytics', () => {
  it('UpdateTaskSchema does not inject defaults over omitted fields', () => {
    const partial = UpdateTaskSchema.parse({ title: 'Cập nhật mới' });
    expect(partial.title).toBe('Cập nhật mới');
    expect(partial.status).toBeUndefined();
    expect(partial.priority).toBeUndefined();
    expect(partial.tags).toBeUndefined();
    expect(partial.recurrenceKind).toBeUndefined();
  });

  it('parseQuickCaptureText extracts explicit Vietnamese dates, time, priority, recurrence, app & tags without guessing ambiguous dates', () => {
    const sampleApps = [
      {
        id: 'app-han',
        userId: 'u1',
        categoryId: null,
        name: 'HanPath',
        description: '',
        url: 'https://hanpath.hanpath.workers.dev/',
        urlConfigured: true,
        repoUrl: null,
        docsUrl: null,
        iconType: 'lucide' as const,
        iconValue: 'Languages',
        color: '#8E4B3A',
        tags: [],
        isPinned: true,
        isFavorite: false,
        isHidden: false,
        isArchived: false,
        sortOrder: 1,
        openCount: 0,
        lastOpenedAt: null,
        devBranch: 'main',
        devProvider: 'Cloudflare Workers Free',
        devVersion: null,
        devStatus: 'active' as const,
        devNotes: '',
        version: 1,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const nowMs = Date.parse('2026-12-04T02:00:00Z'); // 2026-12-04 09:00 Asia/Ho_Chi_Minh

    const parsed = parseQuickCaptureText(
      'Ôn HanPath ngày mai 20:30 hằng ngày !cao #hsk #doc',
      sampleApps,
      'Asia/Ho_Chi_Minh',
      nowMs,
    );
    expect(parsed.dueDate).toBe('2026-12-05');
    expect(parsed.dueTime).toBe('20:30');
    expect(parsed.priority).toBe('high');
    expect(parsed.recurrenceKind).toBe('daily');
    expect(parsed.matchedAppId).toBe('app-han');
    expect(parsed.remindBeforeMinutes).toBe(10);
    expect(parsed.tags).toEqual(['hsk', 'doc']);
    expect(parsed.ambiguousDateNote).toBeNull();

    const ambiguous = parseQuickCaptureText(
      'Nộp báo cáo 20:00',
      sampleApps,
      'Asia/Ho_Chi_Minh',
      nowMs,
    );
    expect(ambiguous.dueDate).toBeNull();
    expect(ambiguous.dueTime).toBe('20:00');
    expect(ambiguous.ambiguousDateNote).toBeTruthy();
  });

  it('computes task recurrence & task deadline accurately across calendar edges', () => {
    expect(
      computeNextTaskDueDate(
        {
          recurrenceKind: 'monthly_day',
          dueDate: '2026-01-31',
          recurrenceWeekdays: [],
          recurrenceIntervalDays: null,
        },
        'Asia/Ho_Chi_Minh',
        Date.parse('2026-01-31T05:00:00Z'),
      ),
    ).toBe('2026-02-28');

    expect(computeTaskDeadlineUtc('2026-12-04', '20:00', 'Asia/Ho_Chi_Minh')).toBe(
      '2026-12-04T13:00:00.000Z',
    );
  });

  it('computes honest task summary, overdue counts, and per-project progress', () => {
    const nowMs = Date.parse('2026-12-04T10:00:00Z');
    const summary = computeAnalyticsSummary({
      apps: [],
      activities: [],
      focusSessions: [],
      occurrences: [],
      goals: [],
      projects: [
        {
          id: 'p1',
          userId: 'u1',
          areaId: 'a1',
          appId: null,
          name: 'IELTS 7.5+',
          description: '',
          goalSummary: '',
          deadlineUtc: null,
          status: 'active',
          color: '#315C49',
          sortOrder: 1,
          version: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      areas: [
        {
          id: 'a1',
          userId: 'u1',
          name: 'Ngoại ngữ',
          description: '',
          color: '#315C49',
          sortOrder: 1,
          isArchived: false,
          version: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      tasks: [
        {
          id: 't1',
          userId: 'u1',
          projectId: 'p1',
          areaId: 'a1',
          appId: null,
          shortcutId: null,
          reminderId: null,
          calendarEventId: null,
          title: 'Overdue Task',
          description: '',
          status: 'todo',
          priority: 'high',
          startDate: null,
          dueDate: '2026-12-01',
          dueTime: null,
          deadlineUtc: null,
          estimatedMinutes: 30,
          recurrenceKind: 'none',
          recurrenceWeekdays: [],
          recurrenceIntervalDays: null,
          remindBeforeMinutes: null,
          tags: [],
          sortOrder: 1,
          completedAt: null,
          version: 1,
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 't2',
          userId: 'u1',
          projectId: 'p1',
          areaId: 'a1',
          appId: null,
          shortcutId: null,
          reminderId: null,
          calendarEventId: null,
          title: 'Done Task',
          description: '',
          status: 'done',
          priority: 'normal',
          startDate: null,
          dueDate: '2026-12-04',
          dueTime: null,
          deadlineUtc: null,
          estimatedMinutes: 30,
          recurrenceKind: 'none',
          recurrenceWeekdays: [],
          recurrenceIntervalDays: null,
          remindBeforeMinutes: null,
          tags: [],
          sortOrder: 2,
          completedAt: '2026-12-04T08:00:00.000Z',
          version: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      timezone: 'Asia/Ho_Chi_Minh',
      nowUtcMs: nowMs,
    });

    expect(summary.tasksTotalActive).toBe(1);
    expect(summary.tasksCompletedCount).toBe(1);
    expect(summary.tasksOverdueCount).toBe(1);
    expect(summary.taskCompletionRatePercent).toBe(50);
    expect(summary.tasksByProject[0]?.done).toBe(1);
    expect(summary.tasksByProject[0]?.overdue).toBe(1);
    expect(summary.tasksByArea[0]?.name).toBe('Ngoại ngữ');
  });

  it('includes KnowledgeVerse and AI Cockpit in starter catalog v4 with verified routes', () => {
    expect(STARTER_CATALOG_VERSION).toBe(4);
    const kv = STARTER_APP_CATALOG.find((a) => a.key === 'knowledgeverse');
    expect(kv?.url).toBe('https://knowledgeverse.hanpath.workers.dev/');
    const ac = STARTER_APP_CATALOG.find((a) => a.key === 'aicockpit');
    expect(ac?.url).toBe('https://ai-cockpit.hanpath.workers.dev/');
    expect(kv?.iconType).toBe('favicon');
    expect(kv?.iconValue).toBe('https://knowledgeverse.hanpath.workers.dev/icons/logo.svg');
    expect(kv?.shortcuts.length).toBeGreaterThanOrEqual(11);
    expect(kv?.shortcuts.some((s) => s.pathOrUrl === '/labs')).toBe(true);
    expect(kv?.shortcuts.some((s) => s.pathOrUrl === '/random')).toBe(false);
    expect(STARTER_GOAL_TEMPLATES.length).toBeGreaterThanOrEqual(6);

    expect(normalizeAppUrl('https://knowledgeverse.hanpath.workers.dev')).toBe(
      'https://knowledgeverse.hanpath.workers.dev/',
    );
    expect(normalizeAppUrl('https://knowledgeverse.hanpath.workers.dev/')).toBe(
      'https://knowledgeverse.hanpath.workers.dev/',
    );

    const parsedGoalPatch = UpdateGoalSchema.parse({ isActive: false });
    expect(parsedGoalPatch.isActive).toBe(false);
    expect(parsedGoalPatch.title).toBeUndefined();

    const parsedQuick = parseQuickCaptureText(
      'Đọc bài trên Vũ trụ tri thức hôm nay 20:00 #khoahoc',
      [
        {
          id: 'app-kv',
          userId: 'u1',
          catalogKey: 'knowledgeverse',
          categoryId: null,
          name: 'KnowledgeVerse',
          description: '',
          url: 'https://knowledgeverse.hanpath.workers.dev/',
          urlConfigured: true,
          repoUrl: null,
          docsUrl: null,
          iconType: 'favicon',
          iconValue: 'https://knowledgeverse.hanpath.workers.dev/icons/logo.svg',
          color: '#1D4ED8',
          tags: ['vu-tru-tri-thuc'],
          isPinned: true,
          isFavorite: true,
          isHidden: false,
          isArchived: false,
          sortOrder: 0,
          lastOpenedAt: null,
          devBranch: null,
          devProvider: null,
          devVersion: null,
          devStatus: null,
          devNotes: '',
          version: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      'Asia/Ho_Chi_Minh',
      Date.parse('2026-12-05T05:00:00Z'),
    );
    expect(parsedQuick.matchedAppId).toBe('app-kv');

    const analytics = computeAnalyticsSummary({
      apps: [
        {
          id: 'app-kv',
          userId: 'u1',
          categoryId: null,
          name: 'KnowledgeVerse',
          description: '',
          url: 'https://knowledgeverse.hanpath.workers.dev/',
          urlConfigured: true,
          repoUrl: null,
          docsUrl: null,
          iconType: 'favicon',
          iconValue: 'https://knowledgeverse.hanpath.workers.dev/icons/logo.svg',
          color: '#1D4ED8',
          tags: [],
          isPinned: true,
          isFavorite: true,
          isHidden: false,
          isArchived: false,
          sortOrder: 0,
          lastOpenedAt: null,
          devBranch: null,
          devProvider: null,
          devVersion: null,
          devStatus: null,
          devNotes: '',
          version: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      activities: [
        {
          id: 'act-1',
          userId: 'u1',
          appId: 'app-kv',
          eventType: 'app_opened',
          sourceType: 'app_launch',
          durationSeconds: 0,
          metadata: {},
          occurredAt: '2026-12-05T05:00:00.000Z',
        },
        {
          id: 'act-2',
          userId: 'u1',
          appId: 'app-kv',
          eventType: 'goal_checkin',
          sourceType: 'goal_checkin',
          durationSeconds: 0,
          metadata: {},
          occurredAt: '2026-12-05T05:05:00.000Z',
        },
      ],
      focusSessions: [
        {
          id: 'fs-1',
          userId: 'u1',
          appId: 'app-kv',
          mode: 'custom',
          plannedMinutes: 10,
          actualSeconds: 600,
          status: 'completed',
          startedAt: '2026-12-05T04:50:00.000Z',
          pausedAt: null,
          accumulatedPausedSeconds: 0,
          endedAt: '2026-12-05T05:00:00.000Z',
          note: '',
          createdAt: '2026-12-05T04:50:00.000Z',
        },
      ],
      occurrences: [],
      goals: [],
      documents: [
        {
          id: 'doc-kv-1',
          userId: 'u1',
          collectionId: null,
          title: 'Bài học les-02-01',
          url: 'https://knowledgeverse.hanpath.workers.dev/lesson/les-02-01',
          normalizedUrl: 'https://knowledgeverse.hanpath.workers.dev/lesson/les-02-01',
          docType: 'link',
          description: '',
          notes: '',
          iconValue: 'BookOpen',
          color: '#1D4ED8',
          tags: ['knowledgeverse'],
          sortOrder: 0,
          isFavorite: false,
          isPinned: false,
          isArchived: false,
          lastOpenedAt: null,
          openCount: 0,
          deletedAt: null,
          version: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      timezone: 'Asia/Ho_Chi_Minh',
      nowUtcMs: Date.parse('2026-12-05T06:00:00Z'),
    });

    expect(analytics.topApps[0]).toMatchObject({
      appId: 'app-kv',
      launches: 1,
      focusSessionsCount: 1,
      focusMinutes: 10,
      goalCheckinsCount: 1,
      savedDocumentsCount: 1,
    });
  });
});
