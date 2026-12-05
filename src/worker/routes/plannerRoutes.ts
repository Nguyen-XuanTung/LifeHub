import { z } from 'zod';
import { computeAnalyticsSummary } from '../../shared/domain/analytics';
import { computeFocusElapsedSeconds } from '../../shared/domain/focus';
import { exportEventsToIcs, parseIcsEvents } from '../../shared/domain/ics';
import {
  CalendarEventInputSchema,
  GoalInputSchema,
  UpdateCalendarEventSchema,
  UpdateGoalSchema,
} from '../../shared/domain/validation';
import type { AuthenticatedContext, Env } from '../env';
import {
  computeGoalPeriodKey,
  getOrCreateUserSettings,
  mapActivityRow,
  mapApplicationRow,
  mapAreaRow,
  mapCalendarEventRow,
  mapDocumentRow,
  mapFocusSessionRow,
  mapGoalRow,
  mapOccurrenceRow,
  mapProjectRow,
} from '../infrastructure/db';
import { hydrateTasksWithSubtasks } from '../application/taskIntegrationService';
import { replaceEntityDocumentAssociations } from '../application/documentsService';
import { errorResponse, jsonResponse } from '../middleware/securityHeaders';

export async function handlePlannerAndAnalyticsRoutes(
  request: Request,
  url: URL,
  env: Env,
  auth: AuthenticatedContext,
): Promise<Response | null> {
  // Calendar Events
  if (url.pathname === '/api/events' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT * FROM calendar_events WHERE user_id = ? ORDER BY start_utc ASC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    return jsonResponse({ events: rows.results.map(mapCalendarEventRow) });
  }

  if (url.pathname === '/api/events' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = CalendarEventInputSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Sự kiện lịch không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    const id = d.id ?? crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO calendar_events
       (id, user_id, app_id, reminder_id, title, description, event_kind, start_utc, end_utc, all_day, timezone, recurrence_rule, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        d.appId ?? null,
        d.reminderId ?? null,
        d.title,
        d.description,
        d.eventKind,
        d.startUtc,
        d.endUtc ?? null,
        d.allDay ? 1 : 0,
        d.timezone,
        d.recurrenceRule ?? null,
        d.status,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM calendar_events WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (d.documentIds && d.documentIds.length > 0) {
      await replaceEntityDocumentAssociations(env.DB, auth.userId, 'event', id, d.documentIds, nowIso);
    }
    return jsonResponse({ event: row ? mapCalendarEventRow(row) : null }, 201);
  }

  if (url.pathname === '/api/events/ics' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT * FROM calendar_events WHERE user_id = ? ORDER BY start_utc ASC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    const ics = exportEventsToIcs(rows.results.map(mapCalendarEventRow));
    return new Response(ics, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'attachment; filename="lifehub-calendar.ics"',
      },
    });
  }

  if (url.pathname === '/api/events/ics' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = z.object({ icsText: z.string().min(10).max(500_000) }).safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Nội dung tệp ICS không hợp lệ', 400);
    }

    const events = parseIcsEvents(parsed.data.icsText).slice(0, 100);
    const nowIso = new Date().toISOString();
    const stmts = events.map((ev) =>
      env.DB.prepare(
        `INSERT INTO calendar_events
         (id, user_id, title, description, event_kind, start_utc, end_utc, all_day, timezone, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'study', ?, ?, ?, 'Asia/Ho_Chi_Minh', 'scheduled', ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        auth.userId,
        ev.title,
        ev.description,
        ev.startUtc,
        ev.endUtc,
        ev.allDay ? 1 : 0,
        nowIso,
        nowIso,
      ),
    );
    if (stmts.length > 0) await env.DB.batch(stmts);
    return jsonResponse({ importedCount: stmts.length }, 201);
  }

  const eventMatch = /^\/api\/events\/([^/]+)$/.exec(url.pathname);
  if (eventMatch) {
    const eventId = eventMatch[1]!;
    if (request.method === 'PATCH' || request.method === 'PUT') {
      const existing = await env.DB.prepare(
        'SELECT * FROM calendar_events WHERE id = ? AND user_id = ?',
      )
        .bind(eventId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy sự kiện', 404);
      const cur = mapCalendarEventRow(existing);
      const body = await request.json().catch(() => null);
      const parsed = UpdateCalendarEventSchema.safeParse(body);
      if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Dữ liệu không hợp lệ', 400);
      const d = parsed.data;
      const nowIso = new Date().toISOString();

      await env.DB.prepare(
        `UPDATE calendar_events SET
           app_id = ?, reminder_id = ?, title = ?, description = ?, event_kind = ?,
           start_utc = ?, end_utc = ?, all_day = ?, timezone = ?, recurrence_rule = ?,
           status = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(
          d.appId !== undefined ? d.appId : cur.appId,
          d.reminderId !== undefined ? d.reminderId : cur.reminderId,
          d.title ?? cur.title,
          d.description ?? cur.description,
          d.eventKind ?? cur.eventKind,
          d.startUtc ?? cur.startUtc,
          d.endUtc !== undefined ? d.endUtc : cur.endUtc,
          (d.allDay ?? cur.allDay) ? 1 : 0,
          d.timezone ?? cur.timezone,
          d.recurrenceRule !== undefined ? d.recurrenceRule : cur.recurrenceRule,
          d.status ?? cur.status,
          nowIso,
          eventId,
          auth.userId,
        )
        .run();

      const updated = await env.DB.prepare('SELECT * FROM calendar_events WHERE id = ?')
        .bind(eventId)
        .first<Record<string, unknown>>();
      if (d.documentIds !== undefined) {
        await replaceEntityDocumentAssociations(
          env.DB,
          auth.userId,
          'event',
          eventId,
          d.documentIds,
          nowIso,
        );
      }
      return jsonResponse({ event: updated ? mapCalendarEventRow(updated) : null });
    }

    if (request.method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare(
          'DELETE FROM document_associations WHERE user_id = ? AND entity_type = ? AND entity_id = ?',
        ).bind(auth.userId, 'event', eventId),
        env.DB.prepare('DELETE FROM calendar_events WHERE id = ? AND user_id = ?').bind(
          eventId,
          auth.userId,
        ),
      ]);
      return jsonResponse({ ok: true });
    }
  }

  // Goals & Check-ins
  if (url.pathname === '/api/goals' && request.method === 'GET') {
    const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    const rows = await env.DB.prepare(
      'SELECT * FROM goals WHERE user_id = ? ORDER BY is_active DESC, created_at ASC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();

    const goals = await Promise.all(
      rows.results.map(async (r) => {
        const g = mapGoalRow(r);
        const key = computeGoalPeriodKey(g.periodType, settings.timezone);
        const sumRow = await env.DB.prepare(
          'SELECT COALESCE(SUM(count_delta), 0) AS total FROM goal_checkins WHERE goal_id = ? AND period_key = ?',
        )
          .bind(g.id, key)
          .first<{ total: number }>();
        return { ...g, currentPeriodCount: sumRow?.total ?? 0 };
      }),
    );

    return jsonResponse({ goals });
  }

  if (url.pathname === '/api/goals' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = GoalInputSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Mục tiêu không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    const id = d.id ?? crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO goals (id, user_id, app_id, title, description, period_type, target_count, unit, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        d.appId ?? null,
        d.title,
        d.description,
        d.periodType,
        d.targetCount,
        d.unit,
        d.isActive ? 1 : 0,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM goals WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    return jsonResponse({ goal: row ? { ...mapGoalRow(row), currentPeriodCount: 0 } : null }, 201);
  }

  const checkinMatch = /^\/api\/goals\/([^/]+)\/checkin$/.exec(url.pathname);
  if (checkinMatch && request.method === 'POST') {
    const goalId = checkinMatch[1]!;
    const goalRow = await env.DB.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?')
      .bind(goalId, auth.userId)
      .first<Record<string, unknown>>();
    if (!goalRow) return errorResponse('NOT_FOUND', 'Không tìm thấy mục tiêu', 404);

    const goal = mapGoalRow(goalRow);
    const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    const body = (await request.json().catch(() => ({}))) as { countDelta?: number; note?: string };
    const countDelta = Math.min(20, Math.max(1, Number(body.countDelta ?? 1)));
    const note = typeof body.note === 'string' ? body.note.slice(0, 200) : '';
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const periodKey = computeGoalPeriodKey(goal.periodType, settings.timezone, nowMs);

    const prevSum = await env.DB.prepare(
      'SELECT COALESCE(SUM(count_delta), 0) AS total FROM goal_checkins WHERE goal_id = ? AND period_key = ?',
    )
      .bind(goalId, periodKey)
      .first<{ total: number }>();

    const wasMet = (prevSum?.total ?? 0) >= goal.targetCount;
    const newTotal = (prevSum?.total ?? 0) + countDelta;
    const nextStreak = !wasMet && newTotal >= goal.targetCount ? goal.currentStreak + 1 : goal.currentStreak;

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO goal_checkins (id, user_id, goal_id, period_key, count_delta, note, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(crypto.randomUUID(), auth.userId, goalId, periodKey, countDelta, note, nowIso),
      env.DB.prepare('UPDATE goals SET current_streak = ?, version = version + 1, updated_at = ? WHERE id = ?')
        .bind(nextStreak, nowIso, goalId),
      env.DB.prepare(
        `INSERT INTO activity_events (id, user_id, app_id, event_type, source_type, duration_seconds, metadata_json, occurred_at)
         VALUES (?, ?, ?, 'goal_checkin', 'goal_checkin', 0, ?, ?)`,
      ).bind(crypto.randomUUID(), auth.userId, goal.appId, JSON.stringify({ goalId, countDelta }), nowIso),
    ]);

    return jsonResponse({ currentPeriodCount: newTotal, currentStreak: nextStreak });
  }

  const goalMatch = /^\/api\/goals\/([^/]+)$/.exec(url.pathname);
  if (goalMatch && (request.method === 'PATCH' || request.method === 'PUT')) {
    const goalId = goalMatch[1]!;
    const existing = await env.DB.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?')
      .bind(goalId, auth.userId)
      .first<Record<string, unknown>>();
    if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy mục tiêu', 404);

    const cur = mapGoalRow(existing);
    const body = await request.json().catch(() => null);
    const parsed = UpdateGoalSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Thông tin mục tiêu không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE goals SET
         app_id = ?, title = ?, description = ?, period_type = ?,
         target_count = ?, unit = ?, is_active = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
      .bind(
        d.appId !== undefined ? d.appId : cur.appId,
        d.title ?? cur.title,
        d.description ?? cur.description,
        d.periodType ?? cur.periodType,
        d.targetCount ?? cur.targetCount,
        d.unit ?? cur.unit,
        (d.isActive ?? cur.isActive) ? 1 : 0,
        nowIso,
        goalId,
        auth.userId,
      )
      .run();

    const updatedRow = await env.DB.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?')
      .bind(goalId, auth.userId)
      .first<Record<string, unknown>>();
    return jsonResponse({ goal: updatedRow ? mapGoalRow(updatedRow) : null });
  }

  if (goalMatch && request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM goals WHERE id = ? AND user_id = ?')
      .bind(goalMatch[1]!, auth.userId)
      .run();
    return jsonResponse({ ok: true });
  }

  // Focus Sessions
  if (url.pathname === '/api/focus/sessions' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT * FROM focus_sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 50',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    return jsonResponse({ sessions: rows.results.map(mapFocusSessionRow) });
  }

  if (url.pathname === '/api/focus/sessions' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        appId: z.string().max(64).nullable().optional(),
        taskId: z.string().max(64).nullable().optional(),
        documentId: z.string().max(64).nullable().optional(),
        collectionId: z.string().max(64).nullable().optional(),
        mode: z.enum(['pomodoro', 'deep_work', 'short_break', 'long_break', 'custom']).default('pomodoro'),
        plannedMinutes: z.number().int().min(1).max(240).default(25),
        note: z.string().trim().max(200).default(''),
      })
      .safeParse(body);

    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Cấu hình phiên tập trung không hợp lệ', 400);

    const nowIso = new Date().toISOString();
    const id = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO focus_sessions
       (id, user_id, app_id, task_id, document_id, collection_id, mode, planned_minutes, status, started_at, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        parsed.data.appId ?? null,
        parsed.data.taskId ?? null,
        parsed.data.documentId ?? null,
        parsed.data.collectionId ?? null,
        parsed.data.mode,
        parsed.data.plannedMinutes,
        nowIso,
        parsed.data.note,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM focus_sessions WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    return jsonResponse({ session: row ? mapFocusSessionRow(row) : null }, 201);
  }

  const focusMatch = /^\/api\/focus\/sessions\/([^/]+)$/.exec(url.pathname);
  if (focusMatch && request.method === 'PATCH') {
    const sessionId = focusMatch[1]!;
    const existing = await env.DB.prepare(
      'SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?',
    )
      .bind(sessionId, auth.userId)
      .first<Record<string, unknown>>();
    if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy phiên tập trung', 404);

    const cur = mapFocusSessionRow(existing);
    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        action: z.enum(['pause', 'resume', 'complete', 'cancel']),
        note: z.string().trim().max(200).optional(),
      })
      .safeParse(body);
    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Thao tác không hợp lệ', 400);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (parsed.data.action === 'pause' && cur.status === 'running') {
      await env.DB.prepare(
        `UPDATE focus_sessions SET status = 'paused', paused_at = ? WHERE id = ? AND user_id = ?`,
      )
        .bind(nowIso, sessionId, auth.userId)
        .run();
    } else if (parsed.data.action === 'resume' && cur.status === 'paused' && cur.pausedAt) {
      const pausedSec = Math.max(0, Math.floor((nowMs - Date.parse(cur.pausedAt)) / 1000));
      await env.DB.prepare(
        `UPDATE focus_sessions SET status = 'running', paused_at = NULL, accumulated_paused_seconds = accumulated_paused_seconds + ? WHERE id = ? AND user_id = ?`,
      )
        .bind(pausedSec, sessionId, auth.userId)
        .run();
    } else if (parsed.data.action === 'complete' || parsed.data.action === 'cancel') {
      const elapsed = computeFocusElapsedSeconds(cur, nowMs);
      const nextStatus = parsed.data.action === 'complete' ? 'completed' : 'cancelled';
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare(
          `UPDATE focus_sessions SET status = ?, actual_seconds = ?, ended_at = ?, paused_at = NULL, note = COALESCE(?, note) WHERE id = ? AND user_id = ?`,
        ).bind(nextStatus, elapsed, nowIso, parsed.data.note ?? null, sessionId, auth.userId),
      ];
      if (nextStatus === 'completed' && elapsed >= 60) {
        stmts.push(
          env.DB.prepare(
            `INSERT INTO activity_events (id, user_id, app_id, event_type, source_type, duration_seconds, metadata_json, occurred_at)
             VALUES (?, ?, ?, 'focus_completed', 'focus_timer', ?, ?, ?)`,
          ).bind(
            crypto.randomUUID(),
            auth.userId,
            cur.appId,
            elapsed,
            JSON.stringify({ mode: cur.mode, sessionId }),
            nowIso,
          ),
        );
      }
      await env.DB.batch(stmts);
    }

    const updated = await env.DB.prepare('SELECT * FROM focus_sessions WHERE id = ?')
      .bind(sessionId)
      .first<Record<string, unknown>>();
    return jsonResponse({ session: updated ? mapFocusSessionRow(updated) : null });
  }

  // Self-reported study log (explicitly marked source_type='self_reported')
  if (url.pathname === '/api/activities/self-report' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        appId: z.string().max(64).nullable().optional(),
        minutes: z.number().int().min(1).max(600),
        note: z.string().trim().max(200).default(''),
      })
      .safeParse(body);
    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Dữ liệu ghi nhận không hợp lệ', 400);

    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO activity_events (id, user_id, app_id, event_type, source_type, duration_seconds, metadata_json, occurred_at)
       VALUES (?, ?, ?, 'self_reported_study', 'self_reported', ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        auth.userId,
        parsed.data.appId ?? null,
        parsed.data.minutes * 60,
        JSON.stringify({ note: parsed.data.note }),
        nowIso,
      )
      .run();

    return jsonResponse({ ok: true }, 201);
  }

  // Analytics Summary & Heatmap
  if (url.pathname === '/api/analytics/summary' && request.method === 'GET') {
    const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    const nowMs = Date.now();
    const cutoff90d = new Date(nowMs - 90 * 86_400_000).toISOString();

    const [appsRes, actRes, focusRes, occRes, goalsRes, tasksRes, projectsRes, areasRes, docsRes] = await Promise.all([
      env.DB.prepare('SELECT * FROM applications WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM activity_events WHERE user_id = ? AND occurred_at >= ?')
        .bind(auth.userId, cutoff90d)
        .all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM focus_sessions WHERE user_id = ? AND started_at >= ?')
        .bind(auth.userId, cutoff90d)
        .all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM reminder_occurrences WHERE user_id = ? AND created_at >= ?')
        .bind(auth.userId, cutoff90d)
        .all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM goals WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM tasks WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM projects WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM areas WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM documents WHERE user_id = ? AND deleted_at IS NULL').bind(auth.userId).all<Record<string, unknown>>(),
    ]);

    const goalsWithProgress = await Promise.all(
      goalsRes.results.map(async (r) => {
        const g = mapGoalRow(r);
        const key = computeGoalPeriodKey(g.periodType, settings.timezone, nowMs);
        const sumRow = await env.DB.prepare(
          'SELECT COALESCE(SUM(count_delta), 0) AS total FROM goal_checkins WHERE goal_id = ? AND period_key = ?',
        )
          .bind(g.id, key)
          .first<{ total: number }>();
        return { ...g, currentPeriodCount: sumRow?.total ?? 0 };
      }),
    );

    const hydratedTasks = await hydrateTasksWithSubtasks(env.DB, auth.userId, tasksRes.results);
    const summary = computeAnalyticsSummary({
      apps: appsRes.results.map((r) => mapApplicationRow(r)),
      activities: actRes.results.map(mapActivityRow),
      focusSessions: focusRes.results.map(mapFocusSessionRow),
      occurrences: occRes.results.map(mapOccurrenceRow),
      goals: goalsWithProgress,
      tasks: hydratedTasks,
      projects: projectsRes.results.map(mapProjectRow),
      areas: areasRes.results.map(mapAreaRow),
      documents: docsRes.results.map(mapDocumentRow),
      timezone: settings.timezone,
      nowUtcMs: nowMs,
    });

    return jsonResponse({ summary });
  }

  return null;
}
