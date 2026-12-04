import type { Reminder } from './types';

export interface QuietHoursConfig {
  enabled: boolean;
  start: string; // HH:MM
  end: string; // HH:MM
}

export interface RecurrenceContext {
  quietHours: QuietHoursConfig;
  lastAppOpenedAtUtc?: string | null;
}

export interface LocalDateTimeParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  weekday: number; // 0=Sun..6=Sat
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timezone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timezone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hour12: false,
    });
    formatterCache.set(timezone, fmt);
  }
  return fmt;
}

export function isValidTimezone(timezone: string): boolean {
  try {
    getFormatter(timezone);
    return true;
  } catch {
    return false;
  }
}

export function getLocalParts(utcMs: number, timezone: string): LocalDateTimeParts {
  const parts = getFormatter(timezone).formatToParts(new Date(utcMs));
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const hourRaw = Number(map['hour'] ?? '0');
  return {
    year: Number(map['year']),
    month: Number(map['month']),
    day: Number(map['day']),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(map['minute']),
    second: Number(map['second']),
    weekday: WEEKDAY_MAP[map['weekday'] ?? 'Sun'] ?? 0,
  };
}

/**
 * Converts a wall-clock date + time in a given IANA timezone to UTC milliseconds.
 * Iteratively refines offset to stay accurate across DST transitions.
 */
export function zonedWallClockToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): number {
  const targetUtcAsLocal = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = targetUtcAsLocal;

  for (let i = 0; i < 4; i += 1) {
    const actual = getLocalParts(guess, timezone);
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      0,
      0,
    );
    const diff = targetUtcAsLocal - actualAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export function parseTimeMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr ?? 0) * 60 + Number(mStr ?? 0);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function addCivilDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number,
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function formatCivilDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseCivilDate(dateStr: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateStr.split('-').map((n) => Number(n));
  return { year: y ?? 2026, month: m ?? 1, day: d ?? 1 };
}

export function civilDateDiffDays(a: string, b: string): number {
  const pa = parseCivilDate(a);
  const pb = parseCivilDate(b);
  const msA = Date.UTC(pa.year, pa.month - 1, pa.day);
  const msB = Date.UTC(pb.year, pb.month - 1, pb.day);
  return Math.round((msB - msA) / 86_400_000);
}

export function isMinuteInQuietHours(minuteOfDay: number, quiet: QuietHoursConfig): boolean {
  if (!quiet.enabled) return false;
  const start = parseTimeMinutes(quiet.start);
  const end = parseTimeMinutes(quiet.end);
  if (start === end) return false;
  if (start < end) {
    return minuteOfDay >= start && minuteOfDay < end;
  }
  // Spans midnight (e.g. 22:30 -> 06:30)
  return minuteOfDay >= start || minuteOfDay < end;
}

export function deferOutOfQuietHours(
  candidateUtcMs: number,
  timezone: string,
  quiet: QuietHoursConfig,
): number {
  if (!quiet.enabled) return candidateUtcMs;
  const parts = getLocalParts(candidateUtcMs, timezone);
  const minOfDay = parts.hour * 60 + parts.minute;
  if (!isMinuteInQuietHours(minOfDay, quiet)) return candidateUtcMs;

  const endMin = parseTimeMinutes(quiet.end);
  const endHour = Math.floor(endMin / 60);
  const endMinute = endMin % 60;
  const startMin = parseTimeMinutes(quiet.start);

  let targetDay = { year: parts.year, month: parts.month, day: parts.day };
  if (startMin > endMin && minOfDay >= startMin) {
    targetDay = addCivilDays(parts.year, parts.month, parts.day, 1);
  }
  return zonedWallClockToUtcMs(
    targetDay.year,
    targetDay.month,
    targetDay.day,
    endHour,
    endMinute,
    timezone,
  );
}

export function computeNextOccurrenceUtc(
  reminder: Pick<
    Reminder,
    | 'scheduleKind'
    | 'localTime'
    | 'timezone'
    | 'weekdays'
    | 'intervalDays'
    | 'monthDay'
    | 'startDate'
    | 'endDate'
    | 'deadlineUtc'
    | 'inactivityHours'
    | 'priority'
    | 'bypassQuietHours'
    | 'isEnabled'
    | 'status'
    | 'pausedUntilUtc'
  >,
  context: RecurrenceContext,
  afterUtcMs: number,
): string | null {
  if (!reminder.isEnabled || reminder.status === 'completed' || reminder.status === 'archived') {
    return null;
  }

  const tz = isValidTimezone(reminder.timezone) ? reminder.timezone : 'Asia/Ho_Chi_Minh';
  const [hourStr, minStr] = reminder.localTime.split(':');
  const hour = Number(hourStr ?? 8);
  const minute = Number(minStr ?? 0);

  let floorMs = afterUtcMs;
  if (reminder.status === 'paused' && reminder.pausedUntilUtc) {
    const pausedUntilMs = Date.parse(reminder.pausedUntilUtc);
    if (!Number.isNaN(pausedUntilMs) && pausedUntilMs > floorMs) {
      floorMs = pausedUntilMs;
    } else if (reminder.status === 'paused') {
      return null;
    }
  } else if (reminder.status === 'paused') {
    return null;
  }

  let candidateMs: number | null = null;

  if (reminder.scheduleKind === 'once' || reminder.scheduleKind === 'personal') {
    const sd = parseCivilDate(reminder.startDate);
    const onceMs = zonedWallClockToUtcMs(sd.year, sd.month, sd.day, hour, minute, tz);
    candidateMs = onceMs > floorMs ? onceMs : null;
  } else if (reminder.scheduleKind === 'before_deadline') {
    if (!reminder.deadlineUtc) return null;
    const deadlineMs = Date.parse(reminder.deadlineUtc);
    if (Number.isNaN(deadlineMs)) return null;
    const leadHours = reminder.inactivityHours ?? 24;
    const targetMs = deadlineMs - leadHours * 3_600_000;
    candidateMs = targetMs > floorMs ? targetMs : null;
  } else if (reminder.scheduleKind === 'inactivity') {
    const thresholdHours = Math.max(1, reminder.inactivityHours ?? 48);
    const baseMs = context.lastAppOpenedAtUtc
      ? Date.parse(context.lastAppOpenedAtUtc)
      : Date.parse(`${reminder.startDate}T00:00:00Z`);
    const targetMs = Math.max(baseMs + thresholdHours * 3_600_000, floorMs + 60_000);
    candidateMs = targetMs;
  } else if (reminder.scheduleKind === 'monthly_day') {
    const desiredDay = Math.min(31, Math.max(1, reminder.monthDay ?? parseCivilDate(reminder.startDate).day));
    const nowParts = getLocalParts(floorMs, tz);
    const startParts = parseCivilDate(reminder.startDate);
    let y = Math.max(nowParts.year, startParts.year);
    let m = y === nowParts.year ? nowParts.month : startParts.month;
    if (y === startParts.year && m < startParts.month) m = startParts.month;

    for (let i = 0; i < 24; i += 1) {
      const clampedDay = Math.min(desiredDay, daysInMonth(y, m));
      const ms = zonedWallClockToUtcMs(y, m, clampedDay, hour, minute, tz);
      const civil = formatCivilDate(y, m, clampedDay);
      if (ms > floorMs && civil >= reminder.startDate) {
        candidateMs = ms;
        break;
      }
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  } else {
    // daily, weekdays, weekly, interval_days, unfinished_goal
    const floorParts = getLocalParts(floorMs, tz);
    const startCivil = reminder.startDate;
    const floorCivil = formatCivilDate(floorParts.year, floorParts.month, floorParts.day);
    const baseCivil = floorCivil > startCivil ? parseCivilDate(floorCivil) : parseCivilDate(startCivil);

    const allowedWeekdays =
      reminder.scheduleKind === 'weekdays'
        ? new Set(reminder.weekdays.length > 0 ? reminder.weekdays : [1, 2, 3, 4, 5])
        : reminder.scheduleKind === 'weekly'
          ? new Set(
              reminder.weekdays.length > 0
                ? reminder.weekdays
                : [getLocalParts(zonedWallClockToUtcMs(parseCivilDate(startCivil).year, parseCivilDate(startCivil).month, parseCivilDate(startCivil).day, hour, minute, tz), tz).weekday],
            )
          : null;

    const interval = Math.max(1, reminder.intervalDays ?? 1);

    for (let offset = 0; offset <= 400; offset += 1) {
      const d = addCivilDays(baseCivil.year, baseCivil.month, baseCivil.day, offset);
      const civil = formatCivilDate(d.year, d.month, d.day);
      if (civil < startCivil) continue;
      if (reminder.endDate && civil > reminder.endDate) break;

      if (reminder.scheduleKind === 'interval_days') {
        const diff = civilDateDiffDays(startCivil, civil);
        if (diff % interval !== 0) continue;
      }

      const ms = zonedWallClockToUtcMs(d.year, d.month, d.day, hour, minute, tz);
      if (ms <= floorMs) continue;

      if (allowedWeekdays) {
        const wd = getLocalParts(ms, tz).weekday;
        if (!allowedWeekdays.has(wd)) continue;
      }

      candidateMs = ms;
      break;
    }
  }

  if (candidateMs === null) return null;

  const canBypass = reminder.priority === 'high' && reminder.bypassQuietHours;
  if (!canBypass) {
    candidateMs = deferOutOfQuietHours(candidateMs, tz, context.quietHours);
  }

  if (reminder.endDate) {
    const finalParts = getLocalParts(candidateMs, tz);
    const finalCivil = formatCivilDate(finalParts.year, finalParts.month, finalParts.day);
    if (finalCivil > reminder.endDate) return null;
  }

  return new Date(candidateMs).toISOString();
}

export type SnoozePreset = '15m' | '30m' | '1h' | 'tomorrow_morning';

export function computeSnoozeTargetUtc(
  nowUtcMs: number,
  preset: SnoozePreset,
  timezone: string,
): string {
  const tz = isValidTimezone(timezone) ? timezone : 'Asia/Ho_Chi_Minh';
  if (preset === '15m') return new Date(nowUtcMs + 15 * 60_000).toISOString();
  if (preset === '30m') return new Date(nowUtcMs + 30 * 60_000).toISOString();
  if (preset === '1h') return new Date(nowUtcMs + 60 * 60_000).toISOString();

  const parts = getLocalParts(nowUtcMs, tz);
  const tomorrow = addCivilDays(parts.year, parts.month, parts.day, 1);
  return new Date(zonedWallClockToUtcMs(tomorrow.year, tomorrow.month, tomorrow.day, 7, 30, tz)).toISOString();
}

export function computeTaskDeadlineUtc(
  dueDate: string | null,
  dueTime: string | null,
  timezone: string,
): string | null {
  if (!dueDate) return null;
  const tz = isValidTimezone(timezone) ? timezone : 'Asia/Ho_Chi_Minh';
  const parsed = parseCivilDate(dueDate);
  let hour = 23;
  let minute = 59;
  if (dueTime) {
    const [hStr, mStr] = dueTime.split(':');
    hour = Number(hStr ?? 23);
    minute = Number(mStr ?? 59);
  }
  return new Date(zonedWallClockToUtcMs(parsed.year, parsed.month, parsed.day, hour, minute, tz)).toISOString();
}

export function computeNextTaskDueDate(
  input: {
    recurrenceKind: 'none' | 'daily' | 'weekdays' | 'weekly' | 'interval_days' | 'monthly_day';
    dueDate: string | null;
    recurrenceWeekdays: number[];
    recurrenceIntervalDays: number | null;
  },
  timezone: string,
  nowUtcMs = Date.now(),
): string | null {
  if (input.recurrenceKind === 'none') return null;

  const tz = isValidTimezone(timezone) ? timezone : 'Asia/Ho_Chi_Minh';
  const nowParts = getLocalParts(nowUtcMs, tz);
  const todayStr = formatCivilDate(nowParts.year, nowParts.month, nowParts.day);
  const baseStr = input.dueDate && input.dueDate > todayStr ? input.dueDate : todayStr;
  const base = parseCivilDate(baseStr);

  if (input.recurrenceKind === 'daily') {
    const next = addCivilDays(base.year, base.month, base.day, 1);
    return formatCivilDate(next.year, next.month, next.day);
  }

  if (input.recurrenceKind === 'interval_days') {
    const step = Math.max(1, input.recurrenceIntervalDays ?? 2);
    const next = addCivilDays(base.year, base.month, base.day, step);
    return formatCivilDate(next.year, next.month, next.day);
  }

  if (input.recurrenceKind === 'monthly_day') {
    const desiredDay = input.dueDate ? parseCivilDate(input.dueDate).day : base.day;
    let y = base.year;
    let m = base.month + 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    const clamped = Math.min(desiredDay, daysInMonth(y, m));
    return formatCivilDate(y, m, clamped);
  }

  // weekdays or weekly
  const allowed =
    input.recurrenceKind === 'weekdays'
      ? new Set(input.recurrenceWeekdays.length > 0 ? input.recurrenceWeekdays : [1, 2, 3, 4, 5])
      : new Set(
          input.recurrenceWeekdays.length > 0
            ? input.recurrenceWeekdays
            : [getLocalParts(zonedWallClockToUtcMs(base.year, base.month, base.day, 12, 0, tz), tz).weekday],
        );

  for (let offset = 1; offset <= 14; offset += 1) {
    const candidate = addCivilDays(base.year, base.month, base.day, offset);
    const wd = getLocalParts(
      zonedWallClockToUtcMs(candidate.year, candidate.month, candidate.day, 12, 0, tz),
      tz,
    ).weekday;
    if (allowed.has(wd)) {
      return formatCivilDate(candidate.year, candidate.month, candidate.day);
    }
  }
  const fallback = addCivilDays(base.year, base.month, base.day, 7);
  return formatCivilDate(fallback.year, fallback.month, fallback.day);
}
