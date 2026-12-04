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
  computeSnoozeTargetUtc,
  getLocalParts,
} from '../../src/shared/domain/recurrence';
import {
  UpdateAppSchema,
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
