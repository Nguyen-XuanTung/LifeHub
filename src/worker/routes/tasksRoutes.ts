import { computeTaskDeadlineUtc } from '../../shared/domain/recurrence';
import {
  STARTER_APP_CATALOG,
  STARTER_AREA_TEMPLATES,
  STARTER_PROJECT_TEMPLATES,
} from '../../shared/domain/starterCatalog';
import {
  BulkTaskUpdateSchema,
  CreateAreaSchema,
  CreateProjectSchema,
  CreateTaskSchema,
  ReorderTasksSchema,
  SubtaskInputSchema,
  UpdateAreaSchema,
  UpdateProjectSchema,
  UpdateTaskSchema,
} from '../../shared/domain/validation';
import {
  completeTaskWithIntegration,
  deleteTaskWithLinkedEntities,
  hydrateTasksWithSubtasks,
  loadTaskWithSubtasks,
  reopenTaskWithIntegration,
  syncLinkedCalendarEventForTask,
  syncLinkedReminderForTask,
} from '../application/taskIntegrationService';
import { replaceEntityDocumentAssociations } from '../application/documentsService';
import type { AuthenticatedContext, Env } from '../env';
import {
  getOrCreateUserSettings,
  mapAreaRow,
  mapProjectRow,
  mapSubtaskRow,
} from '../infrastructure/db';
import { errorResponse, jsonResponse } from '../middleware/securityHeaders';

export async function handleTasksRoutes(
  request: Request,
  url: URL,
  env: Env,
  auth: AuthenticatedContext,
): Promise<Response | null> {
  // Areas
  if (url.pathname === '/api/areas' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT * FROM areas WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    return jsonResponse({ areas: rows.results.map(mapAreaRow) });
  }

  if (url.pathname === '/api/areas' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = CreateAreaSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Thông tin lĩnh vực không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    const id = d.id ?? crypto.randomUUID();
    const nowIso = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO areas (id, user_id, name, description, icon_value, color, sort_order, is_archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        d.name,
        d.description,
        d.iconValue,
        d.color,
        d.sortOrder,
        d.isArchived ? 1 : 0,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM areas WHERE id = ? AND user_id = ?')
      .bind(id, auth.userId)
      .first<Record<string, unknown>>();
    return jsonResponse({ area: row ? mapAreaRow(row) : null }, 201);
  }

  const areaMatch = /^\/api\/areas\/([^/]+)$/.exec(url.pathname);
  if (areaMatch) {
    const areaId = areaMatch[1]!;
    if (request.method === 'PATCH') {
      const existing = await env.DB.prepare('SELECT * FROM areas WHERE id = ? AND user_id = ?')
        .bind(areaId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy lĩnh vực', 404);

      const body = await request.json().catch(() => null);
      const parsed = UpdateAreaSchema.safeParse(body);
      if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Cập nhật lĩnh vực không hợp lệ', 400);

      const cur = mapAreaRow(existing);
      const u = parsed.data;
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE areas SET
           name = ?, description = ?, icon_value = ?, color = ?, sort_order = ?, is_archived = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(
          u.name ?? cur.name,
          u.description ?? cur.description,
          u.iconValue ?? cur.iconValue ?? 'Layers',
          u.color ?? cur.color,
          u.sortOrder ?? cur.sortOrder,
          (u.isArchived ?? cur.isArchived) ? 1 : 0,
          nowIso,
          areaId,
          auth.userId,
        )
        .run();

      const updated = await env.DB.prepare('SELECT * FROM areas WHERE id = ?')
        .bind(areaId)
        .first<Record<string, unknown>>();
      return jsonResponse({ area: updated ? mapAreaRow(updated) : null });
    }

    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM areas WHERE id = ? AND user_id = ?')
        .bind(areaId, auth.userId)
        .run();
      return jsonResponse({ ok: true });
    }
  }

  // Projects
  if (url.pathname === '/api/projects' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT * FROM projects WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    return jsonResponse({ projects: rows.results.map(mapProjectRow) });
  }

  if (url.pathname === '/api/projects' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = CreateProjectSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Thông tin dự án không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    const id = d.id ?? crypto.randomUUID();
    const nowIso = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO projects
       (id, user_id, area_id, app_id, name, description, goal_summary, deadline_utc, status, icon_value, color, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        d.areaId ?? null,
        d.appId ?? null,
        d.name,
        d.description,
        d.goalSummary,
        d.deadlineUtc ?? null,
        d.status,
        d.iconValue,
        d.color,
        d.sortOrder,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
      .bind(id, auth.userId)
      .first<Record<string, unknown>>();
    return jsonResponse({ project: row ? mapProjectRow(row) : null }, 201);
  }

  const projectMatch = /^\/api\/projects\/([^/]+)$/.exec(url.pathname);
  if (projectMatch) {
    const projectId = projectMatch[1]!;
    if (request.method === 'PATCH') {
      const existing = await env.DB.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
        .bind(projectId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy dự án', 404);

      const body = await request.json().catch(() => null);
      const parsed = UpdateProjectSchema.safeParse(body);
      if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Cập nhật dự án không hợp lệ', 400);

      const cur = mapProjectRow(existing);
      const u = parsed.data;
      const nowIso = new Date().toISOString();

      await env.DB.prepare(
        `UPDATE projects SET
           area_id = ?, app_id = ?, name = ?, description = ?, goal_summary = ?,
           deadline_utc = ?, status = ?, icon_value = ?, color = ?, sort_order = ?,
           version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(
          u.areaId !== undefined ? u.areaId : cur.areaId,
          u.appId !== undefined ? u.appId : cur.appId,
          u.name ?? cur.name,
          u.description ?? cur.description,
          u.goalSummary ?? cur.goalSummary,
          u.deadlineUtc !== undefined ? u.deadlineUtc : cur.deadlineUtc,
          u.status ?? cur.status,
          u.iconValue ?? cur.iconValue ?? 'FolderKanban',
          u.color ?? cur.color,
          u.sortOrder ?? cur.sortOrder,
          nowIso,
          projectId,
          auth.userId,
        )
        .run();

      const updated = await env.DB.prepare('SELECT * FROM projects WHERE id = ?')
        .bind(projectId)
        .first<Record<string, unknown>>();
      return jsonResponse({ project: updated ? mapProjectRow(updated) : null });
    }

    if (request.method === 'DELETE') {
      // Deleting a project preserves its tasks with project_id = NULL via schema FK ON DELETE SET NULL
      await env.DB.prepare('UPDATE tasks SET project_id = NULL WHERE project_id = ? AND user_id = ?')
        .bind(projectId, auth.userId)
        .run();
      await env.DB.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?')
        .bind(projectId, auth.userId)
        .run();
      return jsonResponse({ ok: true });
    }
  }

  // Starter areas & projects setup
  if (url.pathname === '/api/tasks/import-starter' && request.method === 'POST') {
    const existingAreas = await env.DB.prepare('SELECT * FROM areas WHERE user_id = ?')
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    const existingProjects = await env.DB.prepare('SELECT * FROM projects WHERE user_id = ?')
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    const existingApps = await env.DB.prepare('SELECT id, name FROM applications WHERE user_id = ?')
      .bind(auth.userId)
      .all<{ id: string; name: string }>();

    const areaKeyToId = new Map<string, string>();
    const areaByName = new Map<string, string>();
    for (const r of existingAreas.results) {
      areaByName.set(String(r['name']).toLowerCase(), String(r['id']));
    }
    const projectByName = new Set<string>(
      existingProjects.results.map((r) => String(r['name']).toLowerCase()),
    );
    const appByName = new Map<string, string>();
    for (const a of existingApps.results) {
      appByName.set(a.name.toLowerCase(), a.id);
    }

    const nowIso = new Date().toISOString();
    let createdAreas = 0;
    let createdProjects = 0;

    for (const [idx, tpl] of STARTER_AREA_TEMPLATES.entries()) {
      const key = tpl.name.toLowerCase();
      const existingId = areaByName.get(key);
      if (existingId) {
        areaKeyToId.set(tpl.key, existingId);
      } else {
        const id = crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO areas (id, user_id, name, description, color, sort_order, is_archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        )
          .bind(id, auth.userId, tpl.name, tpl.description, tpl.color, (idx + 1) * 10, nowIso, nowIso)
          .run();
        areaByName.set(key, id);
        areaKeyToId.set(tpl.key, id);
        createdAreas += 1;
      }
    }

    for (const [idx, p] of STARTER_PROJECT_TEMPLATES.entries()) {
      const key = p.name.toLowerCase();
      if (!projectByName.has(key)) {
        const areaId = areaKeyToId.get(p.areaKey) ?? null;
        const matchedAppTemplate = p.appKey
          ? STARTER_APP_CATALOG.find((a) => a.key === p.appKey)
          : undefined;
        const appId = matchedAppTemplate
          ? (appByName.get(matchedAppTemplate.name.toLowerCase()) ?? null)
          : null;
        await env.DB.prepare(
          `INSERT INTO projects (id, user_id, area_id, app_id, name, description, goal_summary, status, color, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
        )
          .bind(
            crypto.randomUUID(),
            auth.userId,
            areaId,
            appId,
            p.name,
            p.description,
            '',
            p.color,
            (idx + 1) * 10,
            nowIso,
            nowIso,
          )
          .run();
        createdProjects += 1;
      }
    }

    const [areasRes, projectsRes] = await Promise.all([
      env.DB.prepare('SELECT * FROM areas WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
    ]);

    return jsonResponse({
      createdAreas,
      createdProjects,
      areas: areasRes.results.map(mapAreaRow),
      projects: projectsRes.results.map(mapProjectRow),
    });
  }

  // Tasks List & Create
  if (url.pathname === '/api/tasks' && request.method === 'GET') {
    const taskRows = await env.DB.prepare(
      'SELECT * FROM tasks WHERE user_id = ? ORDER BY sort_order ASC, due_date ASC, created_at DESC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    const tasks = await hydrateTasksWithSubtasks(env.DB, auth.userId, taskRows.results);
    return jsonResponse({ tasks });
  }

  if (url.pathname === '/api/tasks' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = CreateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Thông tin công việc không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    const nowIso = new Date().toISOString();
    const id = d.id ?? crypto.randomUUID();

    // Inherit areaId or appId from linked project when omitted
    let resolvedAreaId = d.areaId ?? null;
    let resolvedAppId = d.appId ?? null;
    if (d.projectId && (!resolvedAreaId || !resolvedAppId)) {
      const proj = await env.DB.prepare('SELECT area_id, app_id FROM projects WHERE id = ? AND user_id = ?')
        .bind(d.projectId, auth.userId)
        .first<{ area_id: string | null; app_id: string | null }>();
      if (proj) {
        if (!resolvedAreaId) resolvedAreaId = proj.area_id;
        if (!resolvedAppId) resolvedAppId = proj.app_id;
      }
    }

    const deadlineUtc =
      d.deadlineUtc ?? computeTaskDeadlineUtc(d.dueDate ?? null, d.dueTime ?? null, settings.timezone);
    const completedAt = d.status === 'done' ? nowIso : null;

    await env.DB.prepare(
      `INSERT INTO tasks
       (id, user_id, project_id, area_id, app_id, shortcut_id, title, description, status, priority, start_date, due_date, due_time, deadline_utc, estimated_minutes, recurrence_kind, recurrence_weekdays_json, recurrence_interval_days, remind_before_minutes, tags_json, sort_order, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        d.projectId ?? null,
        resolvedAreaId,
        resolvedAppId,
        d.shortcutId ?? null,
        d.title,
        d.description,
        d.status,
        d.priority,
        d.startDate ?? null,
        d.dueDate ?? null,
        d.dueTime ?? null,
        deadlineUtc,
        d.estimatedMinutes ?? null,
        d.recurrenceKind,
        JSON.stringify(d.recurrenceWeekdays),
        d.recurrenceIntervalDays ?? null,
        d.remindBeforeMinutes ?? null,
        JSON.stringify(d.tags),
        d.sortOrder,
        completedAt,
        nowIso,
        nowIso,
      )
      .run();

    if (d.subtasks && d.subtasks.length > 0) {
      const stmts = d.subtasks.map((s, idx) =>
        env.DB.prepare(
          `INSERT INTO task_subtasks (id, user_id, task_id, title, is_completed, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          s.id ?? crypto.randomUUID(),
          auth.userId,
          id,
          s.title,
          s.isCompleted ? 1 : 0,
          s.sortOrder ?? idx * 10,
          nowIso,
          nowIso,
        ),
      );
      await env.DB.batch(stmts);
    }

    const createdTask = await loadTaskWithSubtasks(env.DB, auth.userId, id);
    if (createdTask && (d.createReminder || d.remindBeforeMinutes !== null && d.remindBeforeMinutes !== undefined)) {
      await syncLinkedReminderForTask(env.DB, createdTask, settings, true);
    }
    const afterReminder = await loadTaskWithSubtasks(env.DB, auth.userId, id);
    if (afterReminder && d.createCalendarEvent) {
      await syncLinkedCalendarEventForTask(env.DB, afterReminder, settings, true);
    }
    if (d.documentIds && d.documentIds.length > 0) {
      await replaceEntityDocumentAssociations(env.DB, auth.userId, 'task', id, d.documentIds, nowIso);
    }

    const finalTask = await loadTaskWithSubtasks(env.DB, auth.userId, id);
    return jsonResponse({ task: finalTask }, 201);
  }

  // Reorder tasks
  if (url.pathname === '/api/tasks/reorder' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = ReorderTasksSchema.safeParse(body);
    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Dữ liệu sắp xếp không hợp lệ', 400);

    const nowIso = new Date().toISOString();
    const stmts = parsed.data.items.map((item) =>
      item.status
        ? env.DB.prepare(
            `UPDATE tasks SET sort_order = ?, status = ?, completed_at = CASE WHEN ? = 'done' THEN COALESCE(completed_at, ?) ELSE NULL END, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
          ).bind(item.sortOrder, item.status, item.status, nowIso, nowIso, item.id, auth.userId)
        : env.DB.prepare(
            `UPDATE tasks SET sort_order = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
          ).bind(item.sortOrder, nowIso, item.id, auth.userId),
    );
    await env.DB.batch(stmts);
    return jsonResponse({ ok: true });
  }

  // Bulk task action
  if (url.pathname === '/api/tasks/bulk' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = BulkTaskUpdateSchema.safeParse(body);
    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Thao tác hàng loạt không hợp lệ', 400);

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);

    for (const tid of d.taskIds) {
      if (d.action === 'delete') {
        await deleteTaskWithLinkedEntities(env.DB, auth.userId, tid);
      } else if (d.action === 'archive') {
        await env.DB.prepare(
          `UPDATE tasks SET status = 'archived', version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
        )
          .bind(nowIso, tid, auth.userId)
          .run();
      } else if (d.action === 'set_status' && d.status) {
        if (d.status === 'done') {
          await completeTaskWithIntegration(env.DB, auth.userId, tid, settings.timezone);
        } else {
          await env.DB.prepare(
            `UPDATE tasks SET status = ?, completed_at = NULL, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
          )
            .bind(d.status, nowIso, tid, auth.userId)
            .run();
        }
      } else if (d.action === 'set_priority' && d.priority) {
        await env.DB.prepare(
          `UPDATE tasks SET priority = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
        )
          .bind(d.priority, nowIso, tid, auth.userId)
          .run();
      } else if (d.action === 'set_project') {
        await env.DB.prepare(
          `UPDATE tasks SET project_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
        )
          .bind(d.projectId ?? null, nowIso, tid, auth.userId)
          .run();
      } else if (d.action === 'set_due_date') {
        const deadlineUtc = computeTaskDeadlineUtc(d.dueDate ?? null, null, settings.timezone);
        await env.DB.prepare(
          `UPDATE tasks SET due_date = ?, deadline_utc = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
        )
          .bind(d.dueDate ?? null, deadlineUtc, nowIso, tid, auth.userId)
          .run();
      }
    }

    return jsonResponse({ ok: true });
  }

  // Task actions: complete, reopen, duplicate
  const taskActionMatch = /^\/api\/tasks\/([^/]+)\/(complete|reopen|duplicate)$/.exec(url.pathname);
  if (taskActionMatch && request.method === 'POST') {
    const taskId = taskActionMatch[1]!;
    const action = taskActionMatch[2]!;

    if (action === 'complete') {
      const res = await completeTaskWithIntegration(
        env.DB,
        auth.userId,
        taskId,
        env.DEFAULT_TIMEZONE ?? 'Asia/Ho_Chi_Minh',
      );
      if (!res) return errorResponse('NOT_FOUND', 'Không tìm thấy công việc', 404);
      return jsonResponse(res);
    }

    if (action === 'reopen') {
      const task = await reopenTaskWithIntegration(
        env.DB,
        auth.userId,
        taskId,
        env.DEFAULT_TIMEZONE ?? 'Asia/Ho_Chi_Minh',
      );
      if (!task) return errorResponse('NOT_FOUND', 'Không tìm thấy công việc', 404);
      return jsonResponse({ task });
    }

    if (action === 'duplicate') {
      const source = await loadTaskWithSubtasks(env.DB, auth.userId, taskId);
      if (!source) return errorResponse('NOT_FOUND', 'Không tìm thấy công việc', 404);
      const newId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO tasks
         (id, user_id, project_id, area_id, app_id, shortcut_id, title, description, status, priority, start_date, due_date, due_time, deadline_utc, estimated_minutes, recurrence_kind, recurrence_weekdays_json, recurrence_interval_days, remind_before_minutes, tags_json, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          newId,
          auth.userId,
          source.projectId,
          source.areaId,
          source.appId,
          source.shortcutId,
          `${source.title} (bản sao)`.slice(0, 160),
          source.description,
          source.priority,
          source.startDate,
          source.dueDate,
          source.dueTime,
          source.deadlineUtc,
          source.estimatedMinutes,
          source.recurrenceKind,
          JSON.stringify(source.recurrenceWeekdays),
          source.recurrenceIntervalDays,
          source.remindBeforeMinutes,
          JSON.stringify(source.tags),
          source.sortOrder + 1,
          nowIso,
          nowIso,
        )
        .run();

      if (source.subtasks && source.subtasks.length > 0) {
        const stmts = source.subtasks.map((s) =>
          env.DB.prepare(
            `INSERT INTO task_subtasks (id, user_id, task_id, title, is_completed, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
          ).bind(crypto.randomUUID(), auth.userId, newId, s.title, s.sortOrder, nowIso, nowIso),
        );
        await env.DB.batch(stmts);
      }

      const duplicated = await loadTaskWithSubtasks(env.DB, auth.userId, newId);
      return jsonResponse({ task: duplicated }, 201);
    }
  }

  // Task Subtasks: add
  const subtasksCreateMatch = /^\/api\/tasks\/([^/]+)\/subtasks$/.exec(url.pathname);
  if (subtasksCreateMatch && request.method === 'POST') {
    const taskId = subtasksCreateMatch[1]!;
    const existing = await env.DB.prepare('SELECT id FROM tasks WHERE id = ? AND user_id = ?')
      .bind(taskId, auth.userId)
      .first<{ id: string }>();
    if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy công việc', 404);

    const body = await request.json().catch(() => null);
    const parsed = SubtaskInputSchema.safeParse(body);
    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Nội dung bước nhỏ không hợp lệ', 400);

    const id = parsed.data.id ?? crypto.randomUUID();
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO task_subtasks (id, user_id, task_id, title, is_completed, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        taskId,
        parsed.data.title,
        parsed.data.isCompleted ? 1 : 0,
        parsed.data.sortOrder,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM task_subtasks WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    return jsonResponse({ subtask: row ? mapSubtaskRow(row) : null }, 201);
  }

  // Subtask update / delete
  const subtaskMatch = /^\/api\/subtasks\/([^/]+)$/.exec(url.pathname);
  if (subtaskMatch) {
    const subtaskId = subtaskMatch[1]!;
    if (request.method === 'PATCH') {
      const existing = await env.DB.prepare('SELECT * FROM task_subtasks WHERE id = ? AND user_id = ?')
        .bind(subtaskId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy bước nhỏ', 404);

      const cur = mapSubtaskRow(existing);
      const body = (await request.json().catch(() => ({}))) as {
        title?: string;
        isCompleted?: boolean;
        sortOrder?: number;
      };
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE task_subtasks SET title = ?, is_completed = ?, sort_order = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      )
        .bind(
          typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 140) : cur.title,
          typeof body.isCompleted === 'boolean' ? (body.isCompleted ? 1 : 0) : cur.isCompleted ? 1 : 0,
          typeof body.sortOrder === 'number' ? body.sortOrder : cur.sortOrder,
          nowIso,
          subtaskId,
          auth.userId,
        )
        .run();

      const updated = await env.DB.prepare('SELECT * FROM task_subtasks WHERE id = ?')
        .bind(subtaskId)
        .first<Record<string, unknown>>();
      return jsonResponse({ subtask: updated ? mapSubtaskRow(updated) : null });
    }

    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM task_subtasks WHERE id = ? AND user_id = ?')
        .bind(subtaskId, auth.userId)
        .run();
      return jsonResponse({ ok: true });
    }
  }

  // Single Task GET / PATCH / DELETE
  const taskMatch = /^\/api\/tasks\/([^/]+)$/.exec(url.pathname);
  if (taskMatch) {
    const taskId = taskMatch[1]!;
    if (request.method === 'GET') {
      const task = await loadTaskWithSubtasks(env.DB, auth.userId, taskId);
      if (!task) return errorResponse('NOT_FOUND', 'Không tìm thấy công việc', 404);
      return jsonResponse({ task });
    }

    if (request.method === 'PATCH') {
      const cur = await loadTaskWithSubtasks(env.DB, auth.userId, taskId);
      if (!cur) return errorResponse('NOT_FOUND', 'Không tìm thấy công việc', 404);

      const body = await request.json().catch(() => null);
      const parsed = UpdateTaskSchema.safeParse(body);
      if (!parsed.success) {
        return errorResponse(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Cập nhật công việc không hợp lệ',
          400,
        );
      }

      const u = parsed.data;
      if (u.status === 'done' && cur.status !== 'done' && cur.recurrenceKind !== 'none') {
        const res = await completeTaskWithIntegration(
          env.DB,
          auth.userId,
          taskId,
          env.DEFAULT_TIMEZONE ?? 'Asia/Ho_Chi_Minh',
        );
        return jsonResponse({ task: res?.task ?? cur });
      }

      const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
      const nowIso = new Date().toISOString();

      const nextDueDate = u.dueDate !== undefined ? u.dueDate : cur.dueDate;
      const nextDueTime = u.dueTime !== undefined ? u.dueTime : cur.dueTime;
      const nextDeadlineUtc =
        u.deadlineUtc !== undefined
          ? u.deadlineUtc
          : u.dueDate !== undefined || u.dueTime !== undefined
            ? computeTaskDeadlineUtc(nextDueDate, nextDueTime, settings.timezone)
            : cur.deadlineUtc;
      const nextStatus = u.status ?? cur.status;
      const nextCompletedAt =
        nextStatus === 'done'
          ? cur.completedAt ?? nowIso
          : u.status !== undefined
            ? null
            : cur.completedAt;

      await env.DB.prepare(
        `UPDATE tasks SET
           project_id = ?, area_id = ?, app_id = ?, shortcut_id = ?,
           title = ?, description = ?, status = ?, priority = ?,
           start_date = ?, due_date = ?, due_time = ?, deadline_utc = ?,
           estimated_minutes = ?, recurrence_kind = ?, recurrence_weekdays_json = ?,
           recurrence_interval_days = ?, remind_before_minutes = ?, tags_json = ?,
           sort_order = ?, completed_at = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(
          u.projectId !== undefined ? u.projectId : cur.projectId,
          u.areaId !== undefined ? u.areaId : cur.areaId,
          u.appId !== undefined ? u.appId : cur.appId,
          u.shortcutId !== undefined ? u.shortcutId : cur.shortcutId,
          u.title ?? cur.title,
          u.description ?? cur.description,
          nextStatus,
          u.priority ?? cur.priority,
          u.startDate !== undefined ? u.startDate : cur.startDate,
          nextDueDate,
          nextDueTime,
          nextDeadlineUtc,
          u.estimatedMinutes !== undefined ? u.estimatedMinutes : cur.estimatedMinutes,
          u.recurrenceKind ?? cur.recurrenceKind,
          JSON.stringify(u.recurrenceWeekdays ?? cur.recurrenceWeekdays),
          u.recurrenceIntervalDays !== undefined ? u.recurrenceIntervalDays : cur.recurrenceIntervalDays,
          u.remindBeforeMinutes !== undefined ? u.remindBeforeMinutes : cur.remindBeforeMinutes,
          JSON.stringify(u.tags ?? cur.tags),
          u.sortOrder ?? cur.sortOrder,
          nextCompletedAt,
          nowIso,
          taskId,
          auth.userId,
        )
        .run();

      const updated = await loadTaskWithSubtasks(env.DB, auth.userId, taskId);
      if (updated) {
        if (u.syncReminder || updated.reminderId) {
          await syncLinkedReminderForTask(env.DB, updated, settings, Boolean(u.syncReminder));
        }
        if (u.syncCalendarEvent || updated.calendarEventId) {
          await syncLinkedCalendarEventForTask(env.DB, updated, settings, Boolean(u.syncCalendarEvent));
        }
      }
      if (u.documentIds !== undefined) {
        await replaceEntityDocumentAssociations(env.DB, auth.userId, 'task', taskId, u.documentIds, nowIso);
      }

      const finalTask = await loadTaskWithSubtasks(env.DB, auth.userId, taskId);
      return jsonResponse({ task: finalTask });
    }

    if (request.method === 'DELETE') {
      await deleteTaskWithLinkedEntities(env.DB, auth.userId, taskId);
      return jsonResponse({ ok: true });
    }
  }

  return null;
}
