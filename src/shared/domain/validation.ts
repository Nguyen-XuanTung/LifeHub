import { z } from 'zod';

const DANGEROUS_PROTOCOLS = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:']);

export function isValidSafeWebUrl(raw: string, allowHttpLocalhost = false): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (DANGEROUS_PROTOCOLS.has(protocol)) return false;
  if (parsed.username || parsed.password) return false;

  if (protocol === 'https:') return true;
  if (protocol === 'http:') {
    if (allowHttpLocalhost) {
      const host = parsed.hostname.toLowerCase();
      return host === 'localhost' || host === '127.0.0.1';
    }
    return true; // Caller can decide whether http is permitted in user launcher
  }
  return false;
}

export function isHttpsOnlyPublicUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol.toLowerCase() !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;
  return !isPrivateOrReservedHost(parsed.hostname);
}

export function isPrivateOrReservedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1'
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / CGNAT / metadata checks
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets as [number, number, number, number];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }

  // IPv6 ULA / link-local / mapped v4
  if (host.includes(':')) {
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80') || host.startsWith('::ffff:')) {
      return true;
    }
  }

  return false;
}

export function resolveShortcutTargetUrl(appUrl: string | null, pathOrUrl: string): string | null {
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    if (!appUrl || !isValidSafeWebUrl(appUrl, true)) return null;
    try {
      const base = new URL(appUrl);
      const resolved = new URL(trimmed, base.origin);
      if (resolved.origin !== base.origin) return null;
      return resolved.toString();
    } catch {
      return null;
    }
  }
  if (isValidSafeWebUrl(trimmed, true)) {
    return trimmed;
  }
  return null;
}

export const SafeWebUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => isValidSafeWebUrl(v, true), {
    message: 'URL phải dùng giao thức https hoặc http hợp lệ',
  });

export const OptionalSafeUrlSchema = z
  .union([SafeWebUrlSchema, z.literal(''), z.null()])
  .transform((v) => (v === '' ? null : v));

export const HexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Mã màu hex không hợp lệ');

export const TimeStringSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ phải theo định dạng HH:MM');

export const DateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải theo định dạng YYYY-MM-DD');

const AppBaseObject = {
  id: z.string().min(1).max(64).optional(),
  categoryId: z.string().max(64).nullable().optional(),
  name: z.string().trim().min(1, 'Tên ứng dụng không được để trống').max(80),
  description: z.string().trim().max(300),
  url: OptionalSafeUrlSchema,
  repoUrl: OptionalSafeUrlSchema,
  docsUrl: OptionalSafeUrlSchema,
  iconType: z.enum(['lucide', 'favicon', 'monogram']),
  iconValue: z.string().trim().min(1).max(128),
  color: HexColorSchema,
  tags: z.array(z.string().trim().min(1).max(32)).max(12),
  isPinned: z.boolean(),
  isFavorite: z.boolean(),
  isHidden: z.boolean(),
  isArchived: z.boolean(),
  devBranch: z.string().trim().max(64).nullable().optional(),
  devProvider: z.string().trim().max(64).nullable().optional(),
  devVersion: z.string().trim().max(32).nullable().optional(),
  devStatus: z.enum(['active', 'maintenance', 'archived', 'planning']).nullable().optional(),
  devNotes: z.string().trim().max(1000),
};

export const CreateAppSchema = z.object({
  ...AppBaseObject,
  description: AppBaseObject.description.default(''),
  url: AppBaseObject.url.default(null),
  repoUrl: AppBaseObject.repoUrl.default(null),
  docsUrl: AppBaseObject.docsUrl.default(null),
  iconType: AppBaseObject.iconType.default('lucide'),
  iconValue: AppBaseObject.iconValue.default('Globe'),
  color: AppBaseObject.color.default('#315C49'),
  tags: AppBaseObject.tags.default([]),
  isPinned: AppBaseObject.isPinned.default(false),
  isFavorite: AppBaseObject.isFavorite.default(false),
  isHidden: AppBaseObject.isHidden.default(false),
  isArchived: AppBaseObject.isArchived.default(false),
  devNotes: AppBaseObject.devNotes.default(''),
});

export const UpdateAppSchema = z.object(AppBaseObject).partial();

export const ShortcutSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  label: z.string().trim().min(1, 'Tên shortcut không được để trống').max(60),
  pathOrUrl: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine(
      (v) => v.startsWith('/') || isValidSafeWebUrl(v, true),
      'Shortcut phải là đường dẫn bắt đầu bằng / hoặc URL hợp lệ',
    ),
});

const ReminderBaseObject = {
  id: z.string().min(1).max(64).optional(),
  appId: z.string().max(64).nullable().optional(),
  shortcutId: z.string().max(64).nullable().optional(),
  goalId: z.string().max(64).nullable().optional(),
  title: z.string().trim().min(1, 'Tiêu đề nhắc nhở không được để trống').max(120),
  body: z.string().trim().max(280),
  scheduleKind: z.enum([
    'once',
    'daily',
    'weekdays',
    'weekly',
    'interval_days',
    'monthly_day',
    'before_deadline',
    'inactivity',
    'unfinished_goal',
    'personal',
  ]),
  localTime: TimeStringSchema,
  timezone: z.string().trim().min(1).max(64),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  intervalDays: z.number().int().min(1).max(365).nullable().optional(),
  monthDay: z.number().int().min(1).max(31).nullable().optional(),
  startDate: DateStringSchema,
  endDate: DateStringSchema.nullable().optional(),
  deadlineUtc: z.string().datetime().nullable().optional(),
  inactivityHours: z.number().int().min(1).max(720).nullable().optional(),
  priority: z.enum(['low', 'normal', 'high']),
  bypassQuietHours: z.boolean(),
  isEnabled: z.boolean(),
};

export const ReminderInputSchema = z.object({
  ...ReminderBaseObject,
  body: ReminderBaseObject.body.default(''),
  localTime: ReminderBaseObject.localTime.default('08:00'),
  timezone: ReminderBaseObject.timezone.default('Asia/Ho_Chi_Minh'),
  weekdays: ReminderBaseObject.weekdays.default([1, 2, 3, 4, 5]),
  priority: ReminderBaseObject.priority.default('normal'),
  bypassQuietHours: ReminderBaseObject.bypassQuietHours.default(false),
  isEnabled: ReminderBaseObject.isEnabled.default(true),
});

export const UpdateReminderSchema = z.object(ReminderBaseObject).partial();

const CalendarEventBaseObject = {
  id: z.string().min(1).max(64).optional(),
  appId: z.string().max(64).nullable().optional(),
  reminderId: z.string().max(64).nullable().optional(),
  title: z.string().trim().min(1, 'Tiêu đề sự kiện không được để trống').max(120),
  description: z.string().trim().max(500),
  eventKind: z.enum(['study', 'deadline', 'personal', 'review']),
  startUtc: z.string().datetime(),
  endUtc: z.string().datetime().nullable().optional(),
  allDay: z.boolean(),
  timezone: z.string().trim().min(1).max(64),
  recurrenceRule: z.string().max(120).nullable().optional(),
  status: z.enum(['scheduled', 'completed', 'skipped']),
};

export const CalendarEventInputSchema = z.object({
  ...CalendarEventBaseObject,
  description: CalendarEventBaseObject.description.default(''),
  eventKind: CalendarEventBaseObject.eventKind.default('study'),
  allDay: CalendarEventBaseObject.allDay.default(false),
  timezone: CalendarEventBaseObject.timezone.default('Asia/Ho_Chi_Minh'),
  status: CalendarEventBaseObject.status.default('scheduled'),
});

export const UpdateCalendarEventSchema = z.object(CalendarEventBaseObject).partial();

export const GoalInputSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  appId: z.string().max(64).nullable().optional(),
  title: z.string().trim().min(1, 'Tên mục tiêu không được để trống').max(100),
  description: z.string().trim().max(300).default(''),
  periodType: z.enum(['daily', 'weekly', 'monthly']).default('daily'),
  targetCount: z.number().int().min(1).max(100).default(1),
  unit: z.string().trim().min(1).max(32).default('phiên'),
  isActive: z.boolean().default(true),
});

export const SettingsUpdateSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  quietHoursEnabled: z.boolean().optional(),
  quietHoursStart: TimeStringSchema.optional(),
  quietHoursEnd: TimeStringSchema.optional(),
  lockscreenPrivacy: z.boolean().optional(),
  autoOpenOnNotification: z.boolean().optional(),
  developerCenterEnabled: z.boolean().optional(),
  todayWidgets: z
    .object({
      pinnedApps: z.boolean(),
      reminders: z.boolean(),
      upcomingEvents: z.boolean(),
      goals: z.boolean(),
      recentApps: z.boolean(),
      focusQuickStart: z.boolean(),
    })
    .optional(),
});

export const IntegrationManifestV1Schema = z.object({
  schemaVersion: z.literal('lifehub-manifest/v1'),
  appName: z.string().trim().min(1).max(80),
  appVersion: z.string().trim().min(1).max(32),
  routes: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(60),
        path: z.string().trim().startsWith('/').max(256),
      }),
    )
    .max(24),
  capabilities: z.array(z.enum(['quick_links', 'learning_events', 'streak', 'review_queue'])).max(10),
  eventsEndpoint: z.string().trim().startsWith('/').max(256).optional(),
});

export const LearningEventIngestSchema = z.object({
  schemaVersion: z.literal('lifehub-learning/v1'),
  eventId: z.string().trim().min(1).max(96),
  eventType: z.enum(['lesson_completed', 'review_completed', 'practice_session', 'streak_updated']),
  durationSeconds: z.number().int().min(0).max(86400).default(0),
  occurredAt: z.string().datetime(),
  summary: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
