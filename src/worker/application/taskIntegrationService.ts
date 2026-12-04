import {
  computeNextOccurrenceUtc,
  computeNextTaskDueDate,
  computeTaskDeadlineUtc,
  getLocalParts,
  formatCivilDate,
} from '../../shared/domain/recurrence';
import type { Task, TaskSubtask, UserSettings } from '../../shared/domain/types';
import { getOrCreateUserSettings, mapSubtaskRow, mapTaskRow } from '../infrastructure/db';

function subtractMinutesFromTime(hhmm: string, minusMinutes: number): string {
  const [hStr, mStr] = hhmm.split(':');
  const total = Number(hStr ?? 9) * 60 + Number(mStr ?? 0) - minusMinutes;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function mapTaskRecurrenceToReminderKind(
  kind: Task['recurrenceKind'],
): 'once' | 'daily' | 'weekdays' | 'weekly' | 'interval_days' | 'monthly_day' {
  if (kind === 'none') return 'once';
  return kind;
}

export async function loadTaskWithSubtasks(
  db: D1Database,
  userId: string,
  taskId: string,
): Promise<Task | null> {
  const row = await db
    .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
    .bind(taskId, userId)
    .first<Record<string, unknown>>();
  if (!row) return null;

  const subRows = await db
    .prepare('SELECT * FROM task_subtasks WHERE task_id = ? AND user_id = ? ORDER BY sort_order ASC, created_at ASC')
    .bind(taskId, userId)
    .all<Record<string, unknown>>();
  return mapTaskRow(row, subRows.results.map(mapSubtaskRow));
}

export async function hydrateTasksWithSubtasks(
  db: D1Database,
  userId: string,
  taskRows: Record<string, unknown>[],
): Promise<Task[]> {
  if (taskRows.length === 0) return [];
  const subRows = await db
    .prepare('SELECT * FROM task_subtasks WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC')
    .bind(userId)
    .all<Record<string, unknown>>();

  const subMap = new Map<string, TaskSubtask[]>();
  for (const r of subRows.results) {
    const sub = mapSubtaskRow(r);
    const list = subMap.get(sub.taskId) ?? [];
    list.push(sub);
    subMap.set(sub.taskId, list);
  }

  return taskRows.map((row) => {
    const taskId = String(row['id']);
    return mapTaskRow(row, subMap.get(taskId) ?? []);
  });
}

export async function syncLinkedReminderForTask(
  db: D1Database,
  task: Task,
  settings: UserSettings,
  enableOrCreate: boolean,
): Promise<string | null> {
  if (!enableOrCreate && !task.reminderId) {
    return null;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tz = settings.timezone;
  const nowParts = getLocalParts(nowMs, tz);
  const startDate = task.dueDate ?? formatCivilDate(nowParts.year, nowParts.month, nowParts.day);
  const baseTime = task.dueTime ?? '09:00';
  const lead = task.remindBeforeMinutes ?? 0;
  const localTime = lead > 0 ? subtractMinutesFromTime(baseTime, lead) : baseTime;
  const scheduleKind = mapTaskRecurrenceToReminderKind(task.recurrenceKind);
  const isCompletedNonRecurring = task.status === 'done' && task.recurrenceKind === 'none';
  const isEnabled = !isCompletedNonRecurring && task.status !== 'archived';

  const nextRunUtc = isEnabled
    ? computeNextOccurrenceUtc(
        {
          scheduleKind,
          localTime,
          timezone: tz,
          weekdays: task.recurrenceWeekdays,
          intervalDays: task.recurrenceIntervalDays,
          monthDay: Number(startDate.slice(8, 10)) || 1,
          startDate,
          endDate: null,
          deadlineUtc: task.deadlineUtc,
          inactivityHours: null,
          priority: task.priority === 'urgent' || task.priority === 'high' ? 'high' : 'normal',
          bypassQuietHours: task.priority === 'urgent',
          isEnabled: true,
          status: 'active',
          pausedUntilUtc: null,
        },
        {
          quietHours: {
            enabled: settings.quietHoursEnabled,
            start: settings.quietHoursStart,
            end: settings.quietHoursEnd,
          },
        },
        nowMs,
      )
    : null;

  const remPriority = task.priority === 'urgent' || task.priority === 'high' ? 'high' : 'normal';
  const status = isEnabled ? 'active' : task.status === 'done' ? 'completed' : 'archived';

  if (task.reminderId) {
    const existing = await db
      .prepare('SELECT id FROM reminders WHERE id = ? AND user_id = ?')
      .bind(task.reminderId, task.userId)
      .first<{ id: string }>();

    if (existing) {
      await db
        .prepare(
          `UPDATE reminders SET
             app_id = ?, shortcut_id = ?, task_id = ?, title = ?, body = ?,
             schedule_kind = ?, local_time = ?, timezone = ?, weekdays_json = ?,
             interval_days = ?, start_date = ?, deadline_utc = ?, priority = ?,
             is_enabled = ?, status = ?, next_run_utc = ?, version = version + 1, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .bind(
          task.appId,
          task.shortcutId,
          task.id,
          task.title.slice(0, 120),
          task.description.slice(0, 240) || 'Nhắc việc từ LifeHub',
          scheduleKind,
          localTime,
          tz,
          JSON.stringify(task.recurrenceWeekdays),
          task.recurrenceIntervalDays,
          startDate,
          task.deadlineUtc,
          remPriority,
          isEnabled ? 1 : 0,
          status,
          nextRunUtc,
          nowIso,
          existing.id,
          task.userId,
        )
        .run();
      return existing.id;
    }
  }

  const reminderId = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO reminders
       (id, user_id, app_id, shortcut_id, goal_id, task_id, title, body, schedule_kind, local_time, timezone, weekdays_json, interval_days, month_day, start_date, end_date, deadline_utc, inactivity_hours, priority, bypass_quiet_hours, is_enabled, status, next_run_utc, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      reminderId,
      task.userId,
      task.appId,
      task.shortcutId,
      task.id,
      task.title.slice(0, 120),
      task.description.slice(0, 240) || 'Nhắc việc từ LifeHub',
      scheduleKind,
      localTime,
      tz,
      JSON.stringify(task.recurrenceWeekdays),
      task.recurrenceIntervalDays,
      startDate,
      task.deadlineUtc,
      remPriority,
      task.priority === 'urgent' ? 1 : 0,
      isEnabled ? 1 : 0,
      status,
      nextRunUtc,
      nowIso,
      nowIso,
    )
    .run();

  await db
    .prepare('UPDATE tasks SET reminder_id = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .bind(reminderId, nowIso, task.id, task.userId)
    .run();

  return reminderId;
}

export async function syncLinkedCalendarEventForTask(
  db: D1Database,
  task: Task,
  settings: UserSettings,
  enableOrCreate: boolean,
): Promise<string | null> {
  if (!enableOrCreate && !task.calendarEventId) {
    return null;
  }
  if (!task.dueDate && !task.deadlineUtc) {
    return task.calendarEventId;
  }

  const nowIso = new Date().toISOString();
  const startIso =
    computeTaskDeadlineUtc(task.dueDate, task.dueTime ?? '09:00', settings.timezone) ??
    task.deadlineUtc ??
    nowIso;
  const durationMinutes = task.estimatedMinutes ?? 30;
  const endIso = new Date(Date.parse(startIso) + durationMinutes * 60_000).toISOString();
  const allDay = task.dueTime ? 0 : 1;
  const eventStatus = task.status === 'done' ? 'completed' : 'scheduled';
  const eventKind = task.priority === 'urgent' || task.priority === 'high' ? 'deadline' : 'study';

  if (task.calendarEventId) {
    const existing = await db
      .prepare('SELECT id FROM calendar_events WHERE id = ? AND user_id = ?')
      .bind(task.calendarEventId, task.userId)
      .first<{ id: string }>();

    if (existing) {
      await db
        .prepare(
          `UPDATE calendar_events SET
             app_id = ?, reminder_id = ?, task_id = ?, title = ?, description = ?,
             event_kind = ?, start_utc = ?, end_utc = ?, all_day = ?, timezone = ?,
             status = ?, version = version + 1, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .bind(
          task.appId,
          task.reminderId,
          task.id,
          task.title.slice(0, 120),
          task.description.slice(0, 500),
          eventKind,
          startIso,
          endIso,
          allDay,
          settings.timezone,
          eventStatus,
          nowIso,
          existing.id,
          task.userId,
        )
        .run();
      return existing.id;
    }
  }

  const eventId = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO calendar_events
       (id, user_id, app_id, reminder_id, task_id, title, description, event_kind, start_utc, end_utc, all_day, timezone, recurrence_rule, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      eventId,
      task.userId,
      task.appId,
      task.reminderId,
      task.id,
      task.title.slice(0, 120),
      task.description.slice(0, 500),
      eventKind,
      startIso,
      endIso,
      allDay,
      settings.timezone,
      task.recurrenceKind !== 'none' ? task.recurrenceKind : null,
      eventStatus,
      nowIso,
      nowIso,
    )
    .run();

  await db
    .prepare('UPDATE tasks SET calendar_event_id = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .bind(eventId, nowIso, task.id, task.userId)
    .run();

  return eventId;
}

export async function completeTaskWithIntegration(
  db: D1Database,
  userId: string,
  taskId: string,
  defaultTimezone: string,
): Promise<{ task: Task; advancedRecurring: boolean } | null> {
  const existing = await loadTaskWithSubtasks(db, userId, taskId);
  if (!existing) return null;

  const settings = await getOrCreateUserSettings(db, userId, defaultTimezone);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  await db
    .prepare(
      `INSERT INTO activity_events (id, user_id, app_id, event_type, source_type, duration_seconds, metadata_json, occurred_at)
       VALUES (?, ?, ?, 'task_completed', 'task_action', ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      userId,
      existing.appId,
      (existing.estimatedMinutes ?? 0) * 60,
      JSON.stringify({
        taskId: existing.id,
        title: existing.title,
        projectId: existing.projectId,
        recurrenceKind: existing.recurrenceKind,
      }),
      nowIso,
    )
    .run();

  if (existing.recurrenceKind !== 'none') {
    const nextDueDate = computeNextTaskDueDate(existing, settings.timezone, nowMs);
    const nextDeadlineUtc = computeTaskDeadlineUtc(nextDueDate, existing.dueTime, settings.timezone);

    await db
      .prepare(
        `UPDATE tasks SET
           status = 'todo',
           due_date = ?,
           deadline_utc = ?,
           completed_at = NULL,
           version = version + 1,
           updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .bind(nextDueDate, nextDeadlineUtc, nowIso, existing.id, userId)
      .run();

    // Reset subtasks for the next recurring cycle
    await db
      .prepare('UPDATE task_subtasks SET is_completed = 0, updated_at = ? WHERE task_id = ? AND user_id = ?')
      .bind(nowIso, existing.id, userId)
      .run();

    const updated = await loadTaskWithSubtasks(db, userId, existing.id);
    if (!updated) return null;

    if (updated.reminderId) {
      await syncLinkedReminderForTask(db, updated, settings, true);
    }
    if (updated.calendarEventId) {
      await syncLinkedCalendarEventForTask(db, updated, settings, true);
    }
    return { task: (await loadTaskWithSubtasks(db, userId, existing.id)) ?? updated, advancedRecurring: true };
  }

  await db
    .prepare(
      `UPDATE tasks SET
         status = 'done',
         completed_at = ?,
         version = version + 1,
         updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .bind(nowIso, nowIso, existing.id, userId)
    .run();

  if (existing.reminderId) {
    await db
      .prepare(
        `UPDATE reminders SET is_enabled = 0, status = 'completed', next_run_utc = NULL, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
      )
      .bind(nowIso, existing.reminderId, userId)
      .run();
  }

  if (existing.calendarEventId) {
    await db
      .prepare(
        `UPDATE calendar_events SET status = 'completed', version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
      )
      .bind(nowIso, existing.calendarEventId, userId)
      .run();
  }

  const updated = await loadTaskWithSubtasks(db, userId, existing.id);
  return updated ? { task: updated, advancedRecurring: false } : null;
}

export async function reopenTaskWithIntegration(
  db: D1Database,
  userId: string,
  taskId: string,
  defaultTimezone: string,
): Promise<Task | null> {
  const existing = await loadTaskWithSubtasks(db, userId, taskId);
  if (!existing) return null;

  const settings = await getOrCreateUserSettings(db, userId, defaultTimezone);
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `UPDATE tasks SET status = 'todo', completed_at = NULL, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
    )
    .bind(nowIso, taskId, userId)
    .run();

  const refreshed = await loadTaskWithSubtasks(db, userId, taskId);
  if (!refreshed) return null;

  if (refreshed.reminderId) {
    await syncLinkedReminderForTask(db, refreshed, settings, true);
  }
  if (refreshed.calendarEventId) {
    await syncLinkedCalendarEventForTask(db, refreshed, settings, true);
  }

  return (await loadTaskWithSubtasks(db, userId, taskId)) ?? refreshed;
}

export async function deleteTaskWithLinkedEntities(
  db: D1Database,
  userId: string,
  taskId: string,
): Promise<void> {
  const existing = await db
    .prepare('SELECT id, reminder_id, calendar_event_id FROM tasks WHERE id = ? AND user_id = ?')
    .bind(taskId, userId)
    .first<{ id: string; reminder_id: string | null; calendar_event_id: string | null }>();

  if (!existing) return;

  const stmts: D1PreparedStatement[] = [
    db.prepare('DELETE FROM document_associations WHERE user_id = ? AND entity_type = ? AND entity_id = ?').bind(
      userId,
      'task',
      taskId,
    ),
    db.prepare('DELETE FROM task_subtasks WHERE task_id = ? AND user_id = ?').bind(taskId, userId),
    db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').bind(taskId, userId),
  ];

  if (existing.reminder_id) {
    stmts.push(
      db.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?').bind(existing.reminder_id, userId),
    );
  }
  if (existing.calendar_event_id) {
    stmts.push(
      db
        .prepare('DELETE FROM calendar_events WHERE id = ? AND user_id = ?')
        .bind(existing.calendar_event_id, userId),
    );
  }

  await db.batch(stmts);
}
