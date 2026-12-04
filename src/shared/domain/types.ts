export type ThemeMode = 'light' | 'dark' | 'system';

export type ScheduleKind =
  | 'once'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'interval_days'
  | 'monthly_day'
  | 'before_deadline'
  | 'inactivity'
  | 'unfinished_goal'
  | 'personal';

export type ReminderPriority = 'low' | 'normal' | 'high';
export type ReminderStatus = 'active' | 'paused' | 'completed' | 'archived';
export type OccurrenceStatus = 'pending' | 'completed' | 'skipped' | 'snoozed' | 'expired';

export type TaskStatus = 'inbox' | 'todo' | 'in_progress' | 'done' | 'archived';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TaskRecurrenceKind =
  | 'none'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'interval_days'
  | 'monthly_day';

export type ActivitySourceType =
  | 'app_launch'
  | 'focus_timer'
  | 'self_reported'
  | 'reminder_action'
  | 'goal_checkin'
  | 'task_action'
  | 'document_open'
  | 'external_integration';

export interface Category {
  id: string;
  userId: string;
  name: string;
  slug: string;
  color: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationShortcut {
  id: string;
  userId: string;
  appId: string;
  label: string;
  pathOrUrl: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Application {
  id: string;
  userId: string;
  catalogKey?: string | null;
  categoryId: string | null;
  name: string;
  description: string;
  url: string | null;
  urlConfigured: boolean;
  repoUrl: string | null;
  docsUrl: string | null;
  iconType: 'lucide' | 'favicon' | 'monogram';
  iconValue: string;
  color: string;
  tags: string[];
  isPinned: boolean;
  isFavorite: boolean;
  isHidden: boolean;
  isArchived: boolean;
  sortOrder: number;
  lastOpenedAt: string | null;
  devBranch: string | null;
  devProvider: string | null;
  devVersion: string | null;
  devStatus: 'active' | 'maintenance' | 'archived' | 'planning' | null;
  devNotes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  shortcuts?: ApplicationShortcut[];
}

export interface Goal {
  id: string;
  userId: string;
  appId: string | null;
  title: string;
  description: string;
  periodType: 'daily' | 'weekly' | 'monthly';
  targetCount: number;
  unit: string;
  currentStreak: number;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  currentPeriodCount?: number;
}

export interface Reminder {
  id: string;
  userId: string;
  appId: string | null;
  shortcutId: string | null;
  goalId: string | null;
  taskId?: string | null;
  documentId?: string | null;
  title: string;
  body: string;
  scheduleKind: ScheduleKind;
  localTime: string; // HH:MM
  timezone: string;
  weekdays: number[]; // 0=Sun..6=Sat
  intervalDays: number | null;
  monthDay: number | null; // 1..31
  startDate: string; // YYYY-MM-DD
  endDate: string | null; // YYYY-MM-DD
  deadlineUtc: string | null;
  inactivityHours: number | null;
  priority: ReminderPriority;
  bypassQuietHours: boolean;
  isEnabled: boolean;
  status: ReminderStatus;
  pausedUntilUtc: string | null;
  nextRunUtc: string | null;
  lastTriggeredUtc: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderOccurrence {
  id: string;
  userId: string;
  reminderId: string;
  idempotencyKey: string;
  scheduledForUtc: string;
  status: OccurrenceStatus;
  snoozedUntilUtc: string | null;
  actedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface CalendarEvent {
  id: string;
  userId: string;
  appId: string | null;
  reminderId: string | null;
  taskId?: string | null;
  title: string;
  description: string;
  eventKind: 'study' | 'deadline' | 'personal' | 'review';
  startUtc: string;
  endUtc: string | null;
  allDay: boolean;
  timezone: string;
  recurrenceRule: string | null;
  status: 'scheduled' | 'completed' | 'skipped';
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FocusSession {
  id: string;
  userId: string;
  appId: string | null;
  taskId?: string | null;
  documentId?: string | null;
  collectionId?: string | null;
  mode: 'pomodoro' | 'deep_work' | 'short_break' | 'long_break' | 'custom';
  plannedMinutes: number;
  actualSeconds: number;
  status: 'running' | 'paused' | 'completed' | 'cancelled';
  startedAt: string;
  pausedAt: string | null;
  accumulatedPausedSeconds: number;
  endedAt: string | null;
  note: string;
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  userId: string;
  appId: string | null;
  eventType: string;
  sourceType: ActivitySourceType;
  durationSeconds: number;
  metadata: Record<string, unknown>;
  occurredAt: string;
}

export interface TodayWidgetsConfig {
  pinnedApps: boolean;
  pinnedDocuments?: boolean;
  todayTasks: boolean;
  reminders: boolean;
  upcomingEvents: boolean;
  goals: boolean;
  recentApps: boolean;
  focusQuickStart: boolean;
}

export interface Area {
  id: string;
  userId: string;
  name: string;
  description: string;
  iconValue?: string;
  color: string;
  sortOrder: number;
  isArchived: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  userId: string;
  areaId: string | null;
  appId: string | null;
  name: string;
  description: string;
  goalSummary: string;
  deadlineUtc: string | null;
  status: 'active' | 'completed' | 'archived';
  iconValue?: string;
  color: string;
  sortOrder: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskSubtask {
  id: string;
  userId: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  userId: string;
  projectId: string | null;
  areaId: string | null;
  appId: string | null;
  shortcutId: string | null;
  reminderId: string | null;
  calendarEventId: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  startDate: string | null;
  dueDate: string | null;
  dueTime: string | null;
  deadlineUtc: string | null;
  estimatedMinutes: number | null;
  recurrenceKind: TaskRecurrenceKind;
  recurrenceWeekdays: number[];
  recurrenceIntervalDays: number | null;
  remindBeforeMinutes: number | null;
  tags: string[];
  sortOrder: number;
  completedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  subtasks?: TaskSubtask[];
}

export interface UserSettings {
  userId: string;
  theme: ThemeMode;
  timezone: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  lockscreenPrivacy: boolean;
  todayWidgets: TodayWidgetsConfig;
  autoOpenOnNotification: boolean;
  developerCenterEnabled: boolean;
  updatedAt: string;
}

export interface PushSubscriptionSummary {
  id: string;
  deviceName: string;
  isStandalone: boolean;
  status: 'active' | 'expired' | 'revoked';
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  failureCount: number;
  createdAt: string;
}

export interface IntegrationConfig {
  id: string;
  userId: string;
  appId: string;
  manifestVersion: string;
  manifestUrl: string | null;
  manifestJson: string | null;
  status: 'active' | 'disabled' | 'error';
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DocumentType =
  | 'gdrive_folder'
  | 'gdrive_file'
  | 'gdocs'
  | 'gsheets'
  | 'gslides'
  | 'gforms'
  | 'pdf'
  | 'onedrive'
  | 'dropbox'
  | 'notion'
  | 'github'
  | 'link';

export interface DocumentCollection {
  id: string;
  userId: string;
  parentId: string | null;
  name: string;
  description: string;
  iconValue: string;
  color: string;
  sortOrder: number;
  isPinned: boolean;
  deletedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentItem {
  id: string;
  userId: string;
  collectionId: string | null;
  title: string;
  url: string;
  normalizedUrl: string;
  docType: DocumentType;
  description: string;
  notes: string;
  iconValue: string;
  color: string;
  tags: string[];
  sortOrder: number;
  isFavorite: boolean;
  isPinned: boolean;
  isArchived: boolean;
  lastOpenedAt: string | null;
  openCount: number;
  deletedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type DocumentAssociationEntityType = 'task' | 'event' | 'reminder' | 'focus_session';

export interface DocumentAssociation {
  id: string;
  userId: string;
  documentId: string;
  entityType: DocumentAssociationEntityType;
  entityId: string;
  createdAt: string;
}

export interface SyncTombstone {
  id: string;
  userId: string;
  entityType: string;
  entityId: string;
  deletedAt: string;
}

export interface SyncMutation {
  mutationId: string;
  entityType:
    | 'application'
    | 'shortcut'
    | 'reminder'
    | 'event'
    | 'goal'
    | 'settings'
    | 'area'
    | 'project'
    | 'task'
    | 'subtask'
    | 'document'
    | 'document_collection'
    | 'document_association';
  operation: 'upsert' | 'delete';
  entityId: string;
  baseVersion: number | null;
  payload: Record<string, unknown>;
  clientTimestamp: string;
}

export interface SyncConflict {
  mutationId: string;
  entityType: string;
  entityId: string;
  clientVersion: number | null;
  serverVersion: number;
  serverRecord: unknown;
  reason: string;
}
