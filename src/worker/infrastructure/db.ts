import type {
  ActivityEvent,
  Application,
  ApplicationShortcut,
  Area,
  CalendarEvent,
  Category,
  DocumentAssociation,
  DocumentCollection,
  DocumentItem,
  FocusSession,
  Goal,
  IntegrationConfig,
  Project,
  PushSubscriptionSummary,
  Reminder,
  ReminderOccurrence,
  SyncTombstone,
  Task,
  TaskSubtask,
  TodayWidgetsConfig,
  UserSettings,
} from '../../shared/domain/types';

export const DEFAULT_TODAY_WIDGETS: TodayWidgetsConfig = {
  pinnedApps: true,
  pinnedDocuments: true,
  todayTasks: true,
  reminders: true,
  upcomingEvents: true,
  goals: true,
  recentApps: true,
  focusQuickStart: true,
};

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapCategoryRow(row: Record<string, unknown>): Category {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    name: String(row['name']),
    slug: String(row['slug']),
    color: String(row['color']),
    sortOrder: Number(row['sort_order'] ?? 0),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapShortcutRow(row: Record<string, unknown>): ApplicationShortcut {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    appId: String(row['app_id']),
    label: String(row['label']),
    pathOrUrl: String(row['path_or_url']),
    sortOrder: Number(row['sort_order'] ?? 0),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapApplicationRow(
  row: Record<string, unknown>,
  shortcuts?: ApplicationShortcut[],
): Application {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    catalogKey: row['catalog_key'] ? String(row['catalog_key']) : null,
    categoryId: row['category_id'] ? String(row['category_id']) : null,
    name: String(row['name']),
    description: String(row['description'] ?? ''),
    url: row['url'] ? String(row['url']) : null,
    urlConfigured: Boolean(row['url_configured']),
    repoUrl: row['repo_url'] ? String(row['repo_url']) : null,
    docsUrl: row['docs_url'] ? String(row['docs_url']) : null,
    iconType: (row['icon_type'] as Application['iconType']) ?? 'lucide',
    iconValue: String(row['icon_value'] ?? 'Globe'),
    color: String(row['color'] ?? '#315C49'),
    tags: safeJsonParse<string[]>(row['tags_json'] as string, []),
    isPinned: Boolean(row['is_pinned']),
    isFavorite: Boolean(row['is_favorite']),
    isHidden: Boolean(row['is_hidden']),
    isArchived: Boolean(row['is_archived']),
    sortOrder: Number(row['sort_order'] ?? 0),
    lastOpenedAt: row['last_opened_at'] ? String(row['last_opened_at']) : null,
    devBranch: row['dev_branch'] ? String(row['dev_branch']) : null,
    devProvider: row['dev_provider'] ? String(row['dev_provider']) : null,
    devVersion: row['dev_version'] ? String(row['dev_version']) : null,
    devStatus: (row['dev_status'] as Application['devStatus']) ?? null,
    devNotes: String(row['dev_notes'] ?? ''),
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
    ...(shortcuts ? { shortcuts } : {}),
  };
}

export function mapReminderRow(row: Record<string, unknown>): Reminder {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    appId: row['app_id'] ? String(row['app_id']) : null,
    shortcutId: row['shortcut_id'] ? String(row['shortcut_id']) : null,
    goalId: row['goal_id'] ? String(row['goal_id']) : null,
    taskId: row['task_id'] ? String(row['task_id']) : null,
    documentId: row['document_id'] ? String(row['document_id']) : null,
    title: String(row['title']),
    body: String(row['body'] ?? ''),
    scheduleKind: row['schedule_kind'] as Reminder['scheduleKind'],
    localTime: String(row['local_time']),
    timezone: String(row['timezone']),
    weekdays: safeJsonParse<number[]>(row['weekdays_json'] as string, []),
    intervalDays: row['interval_days'] !== null && row['interval_days'] !== undefined ? Number(row['interval_days']) : null,
    monthDay: row['month_day'] !== null && row['month_day'] !== undefined ? Number(row['month_day']) : null,
    startDate: String(row['start_date']),
    endDate: row['end_date'] ? String(row['end_date']) : null,
    deadlineUtc: row['deadline_utc'] ? String(row['deadline_utc']) : null,
    inactivityHours: row['inactivity_hours'] !== null && row['inactivity_hours'] !== undefined ? Number(row['inactivity_hours']) : null,
    priority: (row['priority'] as Reminder['priority']) ?? 'normal',
    bypassQuietHours: Boolean(row['bypass_quiet_hours']),
    isEnabled: Boolean(row['is_enabled']),
    status: (row['status'] as Reminder['status']) ?? 'active',
    pausedUntilUtc: row['paused_until_utc'] ? String(row['paused_until_utc']) : null,
    nextRunUtc: row['next_run_utc'] ? String(row['next_run_utc']) : null,
    lastTriggeredUtc: row['last_triggered_utc'] ? String(row['last_triggered_utc']) : null,
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapOccurrenceRow(row: Record<string, unknown>): ReminderOccurrence {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    reminderId: String(row['reminder_id']),
    idempotencyKey: String(row['idempotency_key']),
    scheduledForUtc: String(row['scheduled_for_utc']),
    status: row['status'] as ReminderOccurrence['status'],
    snoozedUntilUtc: row['snoozed_until_utc'] ? String(row['snoozed_until_utc']) : null,
    actedAt: row['acted_at'] ? String(row['acted_at']) : null,
    expiresAt: String(row['expires_at']),
    createdAt: String(row['created_at']),
  };
}

export function mapCalendarEventRow(row: Record<string, unknown>): CalendarEvent {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    appId: row['app_id'] ? String(row['app_id']) : null,
    reminderId: row['reminder_id'] ? String(row['reminder_id']) : null,
    taskId: row['task_id'] ? String(row['task_id']) : null,
    title: String(row['title']),
    description: String(row['description'] ?? ''),
    eventKind: (row['event_kind'] as CalendarEvent['eventKind']) ?? 'study',
    startUtc: String(row['start_utc']),
    endUtc: row['end_utc'] ? String(row['end_utc']) : null,
    allDay: Boolean(row['all_day']),
    timezone: String(row['timezone'] ?? 'Asia/Ho_Chi_Minh'),
    recurrenceRule: row['recurrence_rule'] ? String(row['recurrence_rule']) : null,
    status: (row['status'] as CalendarEvent['status']) ?? 'scheduled',
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapGoalRow(row: Record<string, unknown>): Goal {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    appId: row['app_id'] ? String(row['app_id']) : null,
    title: String(row['title']),
    description: String(row['description'] ?? ''),
    periodType: (row['period_type'] as Goal['periodType']) ?? 'daily',
    targetCount: Number(row['target_count'] ?? 1),
    unit: String(row['unit'] ?? 'phiên'),
    currentStreak: Number(row['current_streak'] ?? 0),
    isActive: Boolean(row['is_active']),
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
    ...(row['current_period_count'] !== undefined
      ? { currentPeriodCount: Number(row['current_period_count']) }
      : {}),
  };
}

export function mapFocusSessionRow(row: Record<string, unknown>): FocusSession {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    appId: row['app_id'] ? String(row['app_id']) : null,
    taskId: row['task_id'] ? String(row['task_id']) : null,
    documentId: row['document_id'] ? String(row['document_id']) : null,
    collectionId: row['collection_id'] ? String(row['collection_id']) : null,
    mode: row['mode'] as FocusSession['mode'],
    plannedMinutes: Number(row['planned_minutes']),
    actualSeconds: Number(row['actual_seconds'] ?? 0),
    status: row['status'] as FocusSession['status'],
    startedAt: String(row['started_at']),
    pausedAt: row['paused_at'] ? String(row['paused_at']) : null,
    accumulatedPausedSeconds: Number(row['accumulated_paused_seconds'] ?? 0),
    endedAt: row['ended_at'] ? String(row['ended_at']) : null,
    note: String(row['note'] ?? ''),
    createdAt: String(row['created_at']),
  };
}

export function mapActivityRow(row: Record<string, unknown>): ActivityEvent {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    appId: row['app_id'] ? String(row['app_id']) : null,
    eventType: String(row['event_type']),
    sourceType: row['source_type'] as ActivityEvent['sourceType'],
    durationSeconds: Number(row['duration_seconds'] ?? 0),
    metadata: safeJsonParse<Record<string, unknown>>(row['metadata_json'] as string, {}),
    occurredAt: String(row['occurred_at']),
  };
}

export function mapSettingsRow(row: Record<string, unknown>): UserSettings {
  return {
    userId: String(row['user_id']),
    theme: (row['theme'] as UserSettings['theme']) ?? 'system',
    timezone: String(row['timezone'] ?? 'Asia/Ho_Chi_Minh'),
    quietHoursEnabled: Boolean(row['quiet_hours_enabled']),
    quietHoursStart: String(row['quiet_hours_start'] ?? '22:30'),
    quietHoursEnd: String(row['quiet_hours_end'] ?? '06:30'),
    lockscreenPrivacy: Boolean(row['lockscreen_privacy']),
    todayWidgets: {
      ...DEFAULT_TODAY_WIDGETS,
      ...safeJsonParse<Partial<TodayWidgetsConfig>>(
        row['today_widgets_json'] as string,
        {},
      ),
    },
    autoOpenOnNotification: Boolean(row['auto_open_on_notification']),
    developerCenterEnabled: Boolean(row['developer_center_enabled']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapPushSubscriptionSummary(row: Record<string, unknown>): PushSubscriptionSummary {
  return {
    id: String(row['id']),
    deviceName: String(row['device_name']),
    isStandalone: Boolean(row['is_standalone']),
    status: row['status'] as PushSubscriptionSummary['status'],
    lastSuccessAt: row['last_success_at'] ? String(row['last_success_at']) : null,
    lastFailureAt: row['last_failure_at'] ? String(row['last_failure_at']) : null,
    failureCount: Number(row['failure_count'] ?? 0),
    createdAt: String(row['created_at']),
  };
}

export function mapIntegrationRow(row: Record<string, unknown>): IntegrationConfig {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    appId: String(row['app_id']),
    manifestVersion: String(row['manifest_version']),
    manifestUrl: row['manifest_url'] ? String(row['manifest_url']) : null,
    manifestJson: row['manifest_json'] ? String(row['manifest_json']) : null,
    status: row['status'] as IntegrationConfig['status'],
    lastSyncedAt: row['last_synced_at'] ? String(row['last_synced_at']) : null,
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export async function getOrCreateUserSettings(
  db: D1Database,
  userId: string,
  defaultTimezone = 'Asia/Ho_Chi_Minh',
): Promise<UserSettings> {
  const existing = await db
    .prepare('SELECT * FROM user_settings WHERE user_id = ?')
    .bind(userId)
    .first<Record<string, unknown>>();
  if (existing) return mapSettingsRow(existing);

  const nowIso = new Date().toISOString();
  await db
    .prepare('INSERT OR IGNORE INTO user_settings (user_id, timezone, updated_at) VALUES (?, ?, ?)')
    .bind(userId, defaultTimezone, nowIso)
    .run();

  const created = await db
    .prepare('SELECT * FROM user_settings WHERE user_id = ?')
    .bind(userId)
    .first<Record<string, unknown>>();
  if (!created) {
    throw new Error('Failed to load user settings');
  }
  return mapSettingsRow(created);
}

export function computeGoalPeriodKey(
  periodType: Goal['periodType'],
  timezone: string,
  nowUtcMs = Date.now(),
): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowUtcMs));
  const y = Number(parts.find((p) => p.type === 'year')?.value ?? 2026);
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? 1);
  const d = Number(parts.find((p) => p.type === 'day')?.value ?? 1);

  if (periodType === 'monthly') {
    return `${y}-${String(m).padStart(2, '0')}`;
  }
  if (periodType === 'weekly') {
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayNum = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function mapAreaRow(row: Record<string, unknown>): Area {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    name: String(row['name']),
    description: String(row['description'] ?? ''),
    iconValue: row['icon_value'] ? String(row['icon_value']) : 'Layers',
    color: String(row['color'] ?? '#0D6E6E'),
    sortOrder: Number(row['sort_order'] ?? 100),
    isArchived: Boolean(row['is_archived']),
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapProjectRow(row: Record<string, unknown>): Project {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    areaId: row['area_id'] ? String(row['area_id']) : null,
    appId: row['app_id'] ? String(row['app_id']) : null,
    name: String(row['name']),
    description: String(row['description'] ?? ''),
    goalSummary: String(row['goal_summary'] ?? ''),
    deadlineUtc: row['deadline_utc'] ? String(row['deadline_utc']) : null,
    status: (row['status'] as Project['status']) ?? 'active',
    iconValue: row['icon_value'] ? String(row['icon_value']) : 'FolderKanban',
    color: String(row['color'] ?? '#0D6E6E'),
    sortOrder: Number(row['sort_order'] ?? 100),
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapDocumentCollectionRow(row: Record<string, unknown>): DocumentCollection {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    parentId: row['parent_id'] ? String(row['parent_id']) : null,
    name: String(row['name']),
    description: String(row['description'] ?? ''),
    iconValue: String(row['icon_value'] ?? 'Folder'),
    color: String(row['color'] ?? '#315C49'),
    sortOrder: Number(row['sort_order'] ?? 0),
    isPinned: Boolean(row['is_pinned']),
    deletedAt: row['deleted_at'] ? String(row['deleted_at']) : null,
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapDocumentRow(row: Record<string, unknown>): DocumentItem {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    collectionId: row['collection_id'] ? String(row['collection_id']) : null,
    title: String(row['title']),
    url: String(row['url']),
    normalizedUrl: String(row['normalized_url']),
    docType: (row['doc_type'] as DocumentItem['docType']) ?? 'link',
    description: String(row['description'] ?? ''),
    notes: String(row['notes'] ?? ''),
    iconValue: String(row['icon_value'] ?? 'FileText'),
    color: String(row['color'] ?? '#315C49'),
    tags: safeJsonParse<string[]>(row['tags_json'] as string, []),
    sortOrder: Number(row['sort_order'] ?? 0),
    isFavorite: Boolean(row['is_favorite']),
    isPinned: Boolean(row['is_pinned']),
    isArchived: Boolean(row['is_archived']),
    lastOpenedAt: row['last_opened_at'] ? String(row['last_opened_at']) : null,
    openCount: Number(row['open_count'] ?? 0),
    deletedAt: row['deleted_at'] ? String(row['deleted_at']) : null,
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapDocumentAssociationRow(row: Record<string, unknown>): DocumentAssociation {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    documentId: String(row['document_id']),
    entityType: row['entity_type'] as DocumentAssociation['entityType'],
    entityId: String(row['entity_id']),
    createdAt: String(row['created_at']),
  };
}

export function mapSyncTombstoneRow(row: Record<string, unknown>): SyncTombstone {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    entityType: String(row['entity_type']),
    entityId: String(row['entity_id']),
    deletedAt: String(row['deleted_at']),
  };
}

export function mapSubtaskRow(row: Record<string, unknown>): TaskSubtask {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    taskId: String(row['task_id']),
    title: String(row['title']),
    isCompleted: Boolean(row['is_completed']),
    sortOrder: Number(row['sort_order'] ?? 100),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function mapTaskRow(row: Record<string, unknown>, subtasks?: TaskSubtask[]): Task {
  return {
    id: String(row['id']),
    userId: String(row['user_id']),
    projectId: row['project_id'] ? String(row['project_id']) : null,
    areaId: row['area_id'] ? String(row['area_id']) : null,
    appId: row['app_id'] ? String(row['app_id']) : null,
    shortcutId: row['shortcut_id'] ? String(row['shortcut_id']) : null,
    reminderId: row['reminder_id'] ? String(row['reminder_id']) : null,
    calendarEventId: row['calendar_event_id'] ? String(row['calendar_event_id']) : null,
    title: String(row['title']),
    description: String(row['description'] ?? ''),
    status: (row['status'] as Task['status']) ?? 'todo',
    priority: (row['priority'] as Task['priority']) ?? 'normal',
    startDate: row['start_date'] ? String(row['start_date']) : null,
    dueDate: row['due_date'] ? String(row['due_date']) : null,
    dueTime: row['due_time'] ? String(row['due_time']) : null,
    deadlineUtc: row['deadline_utc'] ? String(row['deadline_utc']) : null,
    estimatedMinutes:
      row['estimated_minutes'] !== null && row['estimated_minutes'] !== undefined
        ? Number(row['estimated_minutes'])
        : null,
    recurrenceKind: (row['recurrence_kind'] as Task['recurrenceKind']) ?? 'none',
    recurrenceWeekdays: safeJsonParse<number[]>(row['recurrence_weekdays_json'] as string, []),
    recurrenceIntervalDays:
      row['recurrence_interval_days'] !== null && row['recurrence_interval_days'] !== undefined
        ? Number(row['recurrence_interval_days'])
        : null,
    remindBeforeMinutes:
      row['remind_before_minutes'] !== null && row['remind_before_minutes'] !== undefined
        ? Number(row['remind_before_minutes'])
        : null,
    tags: safeJsonParse<string[]>(row['tags_json'] as string, []),
    sortOrder: Number(row['sort_order'] ?? 100),
    completedAt: row['completed_at'] ? String(row['completed_at']) : null,
    version: Number(row['version'] ?? 1),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
    ...(subtasks ? { subtasks } : {}),
  };
}
