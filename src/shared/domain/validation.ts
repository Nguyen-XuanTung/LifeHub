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
  documentId: z.string().max(64).nullable().optional(),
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
  documentIds: z.array(z.string().min(1).max(64)).max(30).optional(),
});

export const UpdateCalendarEventSchema = z
  .object({
    ...CalendarEventBaseObject,
    documentIds: z.array(z.string().min(1).max(64)).max(30),
  })
  .partial();

const GoalBaseObject = {
  appId: z.string().max(64).nullable().optional(),
  title: z.string().trim().min(1, 'Tên mục tiêu không được để trống').max(100),
  description: z.string().trim().max(300),
  periodType: z.enum(['daily', 'weekly', 'monthly']),
  targetCount: z.number().int().min(1).max(100),
  unit: z.string().trim().min(1).max(32),
  isActive: z.boolean(),
};

export const GoalInputSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  appId: GoalBaseObject.appId,
  title: GoalBaseObject.title,
  description: GoalBaseObject.description.default(''),
  periodType: GoalBaseObject.periodType.default('daily'),
  targetCount: GoalBaseObject.targetCount.default(1),
  unit: GoalBaseObject.unit.default('phiên'),
  isActive: GoalBaseObject.isActive.default(true),
});

export const UpdateGoalSchema = z.object(GoalBaseObject).partial();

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
      pinnedDocuments: z.boolean().default(true),
      todayTasks: z.boolean().default(true),
      reminders: z.boolean(),
      upcomingEvents: z.boolean(),
      goals: z.boolean(),
      recentApps: z.boolean(),
      focusQuickStart: z.boolean(),
    })
    .optional(),
});

export const TaskStatusSchema = z.enum(['inbox', 'todo', 'in_progress', 'done', 'archived']);
export const TaskPrioritySchema = z.enum(['low', 'normal', 'high', 'urgent']);
export const TaskRecurrenceSchema = z.enum([
  'none',
  'daily',
  'weekdays',
  'weekly',
  'interval_days',
  'monthly_day',
]);

const AreaBaseObject = {
  id: z.string().min(1).max(64).optional(),
  name: z.string().trim().min(1, 'Tên lĩnh vực không được để trống').max(64),
  description: z.string().trim().max(240),
  iconValue: z.string().trim().min(1).max(64),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/),
  sortOrder: z.number().int().min(0).max(10000),
  isArchived: z.boolean(),
};

export const CreateAreaSchema = z.object({
  ...AreaBaseObject,
  description: AreaBaseObject.description.default(''),
  iconValue: AreaBaseObject.iconValue.default('Layers'),
  color: AreaBaseObject.color.default('#0D6E6E'),
  sortOrder: AreaBaseObject.sortOrder.default(100),
  isArchived: AreaBaseObject.isArchived.default(false),
});

export const UpdateAreaSchema = z.object(AreaBaseObject).partial();

const ProjectBaseObject = {
  id: z.string().min(1).max(64).optional(),
  areaId: z.string().max(64).nullable().optional(),
  appId: z.string().max(64).nullable().optional(),
  name: z.string().trim().min(1, 'Tên dự án không được để trống').max(96),
  description: z.string().trim().max(400),
  goalSummary: z.string().trim().max(240),
  deadlineUtc: z.string().datetime().nullable().optional(),
  status: z.enum(['active', 'completed', 'archived']),
  iconValue: z.string().trim().min(1).max(64),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/),
  sortOrder: z.number().int().min(0).max(10000),
};

export const CreateProjectSchema = z.object({
  ...ProjectBaseObject,
  description: ProjectBaseObject.description.default(''),
  goalSummary: ProjectBaseObject.goalSummary.default(''),
  status: ProjectBaseObject.status.default('active'),
  iconValue: ProjectBaseObject.iconValue.default('FolderKanban'),
  color: ProjectBaseObject.color.default('#0D6E6E'),
  sortOrder: ProjectBaseObject.sortOrder.default(100),
});

export const UpdateProjectSchema = z.object(ProjectBaseObject).partial();

export const SubtaskInputSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  title: z.string().trim().min(1, 'Nội dung bước nhỏ không được để trống').max(140),
  isCompleted: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(1000).default(100),
});

const TaskBaseObject = {
  id: z.string().min(1).max(64).optional(),
  projectId: z.string().max(64).nullable().optional(),
  areaId: z.string().max(64).nullable().optional(),
  appId: z.string().max(64).nullable().optional(),
  shortcutId: z.string().max(64).nullable().optional(),
  title: z.string().trim().min(1, 'Tiêu đề công việc không được để trống').max(160),
  description: z.string().trim().max(1500),
  status: TaskStatusSchema,
  priority: TaskPrioritySchema,
  startDate: DateStringSchema.nullable().optional(),
  dueDate: DateStringSchema.nullable().optional(),
  dueTime: TimeStringSchema.nullable().optional(),
  deadlineUtc: z.string().datetime().nullable().optional(),
  estimatedMinutes: z.number().int().min(1).max(480).nullable().optional(),
  recurrenceKind: TaskRecurrenceSchema,
  recurrenceWeekdays: z.array(z.number().int().min(0).max(6)).max(7),
  recurrenceIntervalDays: z.number().int().min(1).max(365).nullable().optional(),
  remindBeforeMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(12),
  sortOrder: z.number().int().min(0).max(100000),
};

export const CreateTaskSchema = z.object({
  ...TaskBaseObject,
  description: TaskBaseObject.description.default(''),
  status: TaskBaseObject.status.default('todo'),
  priority: TaskBaseObject.priority.default('normal'),
  recurrenceKind: TaskBaseObject.recurrenceKind.default('none'),
  recurrenceWeekdays: TaskBaseObject.recurrenceWeekdays.default([]),
  tags: TaskBaseObject.tags.default([]),
  sortOrder: TaskBaseObject.sortOrder.default(100),
  createReminder: z.boolean().default(false),
  createCalendarEvent: z.boolean().default(false),
  subtasks: z.array(SubtaskInputSchema).max(30).optional(),
  documentIds: z.array(z.string().min(1).max(64)).max(30).optional(),
});

export const UpdateTaskSchema = z
  .object({
    ...TaskBaseObject,
    syncReminder: z.boolean().optional(),
    syncCalendarEvent: z.boolean().optional(),
    documentIds: z.array(z.string().min(1).max(64)).max(30).optional(),
  })
  .partial();

export const BulkTaskUpdateSchema = z.object({
  taskIds: z.array(z.string().min(1).max(64)).min(1).max(100),
  action: z.enum(['set_status', 'set_priority', 'set_project', 'set_due_date', 'archive', 'delete']),
  status: TaskStatusSchema.optional(),
  priority: TaskPrioritySchema.optional(),
  projectId: z.string().max(64).nullable().optional(),
  dueDate: DateStringSchema.nullable().optional(),
});

export const ReorderTasksSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        sortOrder: z.number().int().min(0).max(100000),
        status: TaskStatusSchema.optional(),
      }),
    )
    .min(1)
    .max(200),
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

function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function isValidDocumentUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (hasControlChars(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (DANGEROUS_PROTOCOLS.has(protocol)) return false;
  if (protocol !== 'https:' && protocol !== 'http:') return false;
  if (!parsed.hostname) return false;
  if (parsed.username || parsed.password) return false;
  return true;
}

export const SafeDocumentUrlSchema = z
  .string()
  .trim()
  .min(1, 'Đường dẫn tài liệu không được để trống')
  .max(2048, 'Đường dẫn tối đa 2048 ký tự')
  .refine((v) => isValidDocumentUrl(v), {
    message: 'Đường dẫn phải dùng giao thức https hoặc http hợp lệ',
  });

export const DocumentTypeSchema = z.enum([
  'gdrive_folder',
  'gdrive_file',
  'gdocs',
  'gsheets',
  'gslides',
  'gforms',
  'pdf',
  'onedrive',
  'dropbox',
  'notion',
  'github',
  'link',
]);

const DocumentBaseObject = {
  id: z.string().min(1).max(64).optional(),
  collectionId: z.string().max(64).nullable().optional(),
  title: z.string().trim().min(1, 'Tên tài liệu không được để trống').max(140),
  url: SafeDocumentUrlSchema,
  docType: DocumentTypeSchema,
  description: z.string().trim().max(400),
  notes: z.string().trim().max(2000),
  iconValue: z.string().trim().min(1).max(64),
  color: HexColorSchema,
  tags: z.array(z.string().trim().min(1).max(32)).max(15),
  sortOrder: z.number().int().min(0).max(100000),
  isFavorite: z.boolean(),
  isPinned: z.boolean(),
  isArchived: z.boolean(),
};

export const CreateDocumentSchema = z.object({
  ...DocumentBaseObject,
  collectionId: DocumentBaseObject.collectionId.default(null),
  docType: DocumentTypeSchema.optional(),
  description: DocumentBaseObject.description.default(''),
  notes: DocumentBaseObject.notes.default(''),
  iconValue: DocumentBaseObject.iconValue.optional(),
  color: HexColorSchema.optional(),
  tags: DocumentBaseObject.tags.default([]),
  sortOrder: DocumentBaseObject.sortOrder.optional(),
  isFavorite: DocumentBaseObject.isFavorite.default(false),
  isPinned: DocumentBaseObject.isPinned.default(false),
  isArchived: DocumentBaseObject.isArchived.default(false),
});

export const UpdateDocumentSchema = z.object(DocumentBaseObject).partial();

export const ReorderDocumentsSchema = z.object({
  orderedIds: z.array(z.string().min(1).max(64)).min(1).max(500),
});

export const BulkDocumentActionSchema = z.object({
  documentIds: z.array(z.string().min(1).max(64)).min(1).max(100),
  action: z.enum([
    'move',
    'archive',
    'unarchive',
    'favorite',
    'unfavorite',
    'pin',
    'unpin',
    'trash',
    'restore',
    'add_tag',
    'permanent_delete',
  ]),
  collectionId: z.string().max(64).nullable().optional(),
  tag: z.string().trim().min(1).max(32).optional(),
  confirmPermanentDelete: z.boolean().optional(),
});

const CollectionBaseObject = {
  id: z.string().min(1).max(64).optional(),
  parentId: z.string().max(64).nullable().optional(),
  name: z.string().trim().min(1, 'Tên bộ sưu tập không được để trống').max(80),
  description: z.string().trim().max(300),
  iconValue: z.string().trim().min(1).max(64),
  color: HexColorSchema,
  sortOrder: z.number().int().min(0).max(100000),
  isPinned: z.boolean(),
};

export const CreateCollectionSchema = z.object({
  ...CollectionBaseObject,
  parentId: CollectionBaseObject.parentId.default(null),
  description: CollectionBaseObject.description.default(''),
  iconValue: CollectionBaseObject.iconValue.default('Folder'),
  color: CollectionBaseObject.color.default('#315C49'),
  sortOrder: CollectionBaseObject.sortOrder.optional(),
  isPinned: CollectionBaseObject.isPinned.default(false),
});

export const UpdateCollectionSchema = z.object(CollectionBaseObject).partial();

export const DeleteCollectionOptionsSchema = z.object({
  mode: z.enum(['move_to_root', 'move_to_collection', 'trash_documents']).default('move_to_root'),
  targetCollectionId: z.string().max(64).nullable().optional(),
});

export const ReorderCollectionsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        sortOrder: z.number().int().min(0).max(100000),
        parentId: z.string().max(64).nullable().optional(),
      }),
    )
    .min(1)
    .max(200),
});

export const DocumentAssociationInputSchema = z.object({
  documentId: z.string().min(1).max(64),
  entityType: z.enum(['task', 'event', 'reminder', 'focus_session']),
  entityId: z.string().min(1).max(64),
});

export const DocumentImportSchema = z.object({
  schemaVersion: z.literal('lifehub-documents/v1'),
  duplicateStrategy: z.enum(['skip', 'update']).optional(),
  data: z.object({
    collections: z
      .array(
        z.object({
          id: z.string().min(1).max(64).optional(),
          parentId: z.string().max(64).nullable().optional(),
          name: z.string().trim().min(1).max(80),
          description: z.string().trim().max(300).optional(),
          iconValue: z.string().trim().min(1).max(64).optional(),
          color: HexColorSchema.optional(),
          sortOrder: z.number().int().min(0).max(100000).optional(),
          isPinned: z.boolean().optional(),
        }),
      )
      .max(200)
      .default([]),
    documents: z
      .array(
        z.object({
          id: z.string().min(1).max(64).optional(),
          collectionId: z.string().max(64).nullable().optional(),
          title: z.string().trim().min(1).max(140),
          url: SafeDocumentUrlSchema,
          docType: DocumentTypeSchema.optional(),
          description: z.string().trim().max(400).optional(),
          notes: z.string().trim().max(2000).optional(),
          iconValue: z.string().trim().min(1).max(64).optional(),
          color: HexColorSchema.optional(),
          tags: z.array(z.string().trim().min(1).max(32)).max(15).optional(),
          sortOrder: z.number().int().min(0).max(100000).optional(),
          isFavorite: z.boolean().optional(),
          isPinned: z.boolean().optional(),
          isArchived: z.boolean().optional(),
        }),
      )
      .max(1000)
      .default([]),
  }),
});
