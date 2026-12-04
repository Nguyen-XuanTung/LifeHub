import { z } from 'zod';
import { computeNextOccurrenceUtc, computeSnoozeTargetUtc, isValidTimezone } from '../../shared/domain/recurrence';
import {
  ReminderInputSchema,
  UpdateReminderSchema,
  isHttpsOnlyPublicUrl,
} from '../../shared/domain/validation';
import type { AuthenticatedContext, Env } from '../env';
import {
  getOrCreateUserSettings,
  mapApplicationRow,
  mapDocumentRow,
  mapOccurrenceRow,
  mapPushSubscriptionSummary,
  mapReminderRow,
} from '../infrastructure/db';
import { loadTaskWithSubtasks } from '../application/taskIntegrationService';
import { sendWebPush } from '../infrastructure/webPush';
import { checkRateLimit } from '../middleware/rateLimit';
import { errorResponse, jsonResponse } from '../middleware/securityHeaders';

export async function handleRemindersAndPushRoutes(
  request: Request,
  url: URL,
  env: Env,
  auth: AuthenticatedContext,
): Promise<Response | null> {
  // Reminders list
  if (url.pathname === '/api/reminders' && request.method === 'GET') {
    const [remRows, occRows] = await Promise.all([
      env.DB.prepare(
        'SELECT * FROM reminders WHERE user_id = ? ORDER BY is_enabled DESC, next_run_utc ASC, created_at DESC',
      )
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        `SELECT * FROM reminder_occurrences
         WHERE user_id = ?
         ORDER BY scheduled_for_utc DESC
         LIMIT 100`,
      )
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
    ]);

    return jsonResponse({
      reminders: remRows.results.map(mapReminderRow),
      occurrences: occRows.results.map(mapOccurrenceRow),
    });
  }

  // Create reminder
  if (url.pathname === '/api/reminders' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = ReminderInputSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Thông tin nhắc nhở không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    if (!isValidTimezone(d.timezone)) {
      return errorResponse('INVALID_TIMEZONE', 'Múi giờ không hợp lệ', 400);
    }

    const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    let lastAppOpenedAtUtc: string | null = null;
    if (d.appId) {
      const appRow = await env.DB.prepare('SELECT last_opened_at FROM applications WHERE id = ? AND user_id = ?')
        .bind(d.appId, auth.userId)
        .first<{ last_opened_at: string | null }>();
      lastAppOpenedAtUtc = appRow?.last_opened_at ?? null;
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const reminderId = d.id ?? crypto.randomUUID();
    const nextRunUtc = computeNextOccurrenceUtc(
      {
        scheduleKind: d.scheduleKind,
        localTime: d.localTime,
        timezone: d.timezone,
        weekdays: d.weekdays,
        intervalDays: d.intervalDays ?? null,
        monthDay: d.monthDay ?? null,
        startDate: d.startDate,
        endDate: d.endDate ?? null,
        deadlineUtc: d.deadlineUtc ?? null,
        inactivityHours: d.inactivityHours ?? null,
        priority: d.priority,
        bypassQuietHours: d.bypassQuietHours,
        isEnabled: d.isEnabled,
        status: d.isEnabled ? 'active' : 'paused',
        pausedUntilUtc: null,
      },
      {
        quietHours: {
          enabled: settings.quietHoursEnabled,
          start: settings.quietHoursStart,
          end: settings.quietHoursEnd,
        },
        lastAppOpenedAtUtc,
      },
      nowMs - 1000,
    );

    await env.DB.prepare(
      `INSERT INTO reminders
       (id, user_id, app_id, shortcut_id, goal_id, document_id, title, body, schedule_kind, local_time, timezone, weekdays_json, interval_days, month_day, start_date, end_date, deadline_utc, inactivity_hours, priority, bypass_quiet_hours, is_enabled, status, next_run_utc, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        reminderId,
        auth.userId,
        d.appId ?? null,
        d.shortcutId ?? null,
        d.goalId ?? null,
        d.documentId ?? null,
        d.title,
        d.body,
        d.scheduleKind,
        d.localTime,
        d.timezone,
        JSON.stringify(d.weekdays),
        d.intervalDays ?? null,
        d.monthDay ?? null,
        d.startDate,
        d.endDate ?? null,
        d.deadlineUtc ?? null,
        d.inactivityHours ?? null,
        d.priority,
        d.bypassQuietHours ? 1 : 0,
        d.isEnabled ? 1 : 0,
        d.isEnabled ? 'active' : 'paused',
        nextRunUtc,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
      .bind(reminderId, auth.userId)
      .first<Record<string, unknown>>();
    return jsonResponse({ reminder: row ? mapReminderRow(row) : null }, 201);
  }

  // Update / delete reminder
  const remMatch = /^\/api\/reminders\/([^/]+)$/.exec(url.pathname);
  if (remMatch) {
    const reminderId = remMatch[1]!;

    if (request.method === 'PATCH' || request.method === 'PUT') {
      const existing = await env.DB.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
        .bind(reminderId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy nhắc nhở', 404);

      const cur = mapReminderRow(existing);
      const body = await request.json().catch(() => null);
      const parsed = UpdateReminderSchema.extend({
          status: z.enum(['active', 'paused', 'completed', 'archived']).optional(),
          pausedUntilUtc: z.string().datetime().nullable().optional(),
        })
        .safeParse(body);
      if (!parsed.success) {
        return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ', 400);
      }

      const d = parsed.data;
      const merged = {
        appId: d.appId !== undefined ? d.appId : cur.appId,
        shortcutId: d.shortcutId !== undefined ? d.shortcutId : cur.shortcutId,
        goalId: d.goalId !== undefined ? d.goalId : cur.goalId,
        documentId: d.documentId !== undefined ? d.documentId : (cur.documentId ?? null),
        title: d.title ?? cur.title,
        body: d.body ?? cur.body,
        scheduleKind: d.scheduleKind ?? cur.scheduleKind,
        localTime: d.localTime ?? cur.localTime,
        timezone: d.timezone ?? cur.timezone,
        weekdays: d.weekdays ?? cur.weekdays,
        intervalDays: d.intervalDays !== undefined ? d.intervalDays : cur.intervalDays,
        monthDay: d.monthDay !== undefined ? d.monthDay : cur.monthDay,
        startDate: d.startDate ?? cur.startDate,
        endDate: d.endDate !== undefined ? d.endDate : cur.endDate,
        deadlineUtc: d.deadlineUtc !== undefined ? d.deadlineUtc : cur.deadlineUtc,
        inactivityHours: d.inactivityHours !== undefined ? d.inactivityHours : cur.inactivityHours,
        priority: d.priority ?? cur.priority,
        bypassQuietHours: d.bypassQuietHours ?? cur.bypassQuietHours,
        isEnabled: d.isEnabled ?? cur.isEnabled,
        status: d.status ?? (d.isEnabled === false ? 'paused' : d.isEnabled === true ? 'active' : cur.status),
        pausedUntilUtc: d.pausedUntilUtc !== undefined ? d.pausedUntilUtc : cur.pausedUntilUtc,
      };

      const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nextRunUtc = computeNextOccurrenceUtc(
        merged,
        {
          quietHours: {
            enabled: settings.quietHoursEnabled,
            start: settings.quietHoursStart,
            end: settings.quietHoursEnd,
          },
        },
        nowMs,
      );

      await env.DB.prepare(
        `UPDATE reminders SET
           app_id = ?, shortcut_id = ?, goal_id = ?, document_id = ?, title = ?, body = ?,
           schedule_kind = ?, local_time = ?, timezone = ?, weekdays_json = ?,
           interval_days = ?, month_day = ?, start_date = ?, end_date = ?,
           deadline_utc = ?, inactivity_hours = ?, priority = ?, bypass_quiet_hours = ?,
           is_enabled = ?, status = ?, paused_until_utc = ?, next_run_utc = ?,
           version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(
          merged.appId,
          merged.shortcutId,
          merged.goalId,
          merged.documentId,
          merged.title,
          merged.body,
          merged.scheduleKind,
          merged.localTime,
          merged.timezone,
          JSON.stringify(merged.weekdays),
          merged.intervalDays,
          merged.monthDay,
          merged.startDate,
          merged.endDate,
          merged.deadlineUtc,
          merged.inactivityHours,
          merged.priority,
          merged.bypassQuietHours ? 1 : 0,
          merged.isEnabled ? 1 : 0,
          merged.status,
          merged.pausedUntilUtc,
          nextRunUtc,
          nowIso,
          reminderId,
          auth.userId,
        )
        .run();

      const updated = await env.DB.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
        .bind(reminderId, auth.userId)
        .first<Record<string, unknown>>();
      return jsonResponse({ reminder: updated ? mapReminderRow(updated) : null });
    }

    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?')
        .bind(reminderId, auth.userId)
        .run();
      return jsonResponse({ ok: true });
    }
  }

  // Reminder actions: complete, skip, snooze
  const actionMatch = /^\/api\/reminders\/([^/]+)\/(complete|skip|snooze)$/.exec(url.pathname);
  if (actionMatch && request.method === 'POST') {
    const reminderId = actionMatch[1]!;
    const action = actionMatch[2]!;
    const existing = await env.DB.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
      .bind(reminderId, auth.userId)
      .first<Record<string, unknown>>();
    if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy nhắc nhở', 404);

    const cur = mapReminderRow(existing);
    const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const body = (await request.json().catch(() => ({}))) as {
      occurrenceId?: string;
      preset?: '15m' | '30m' | '1h' | 'tomorrow_morning';
    };

    if (action === 'snooze') {
      const preset = body.preset ?? '15m';
      const snoozeUtc = computeSnoozeTargetUtc(nowMs, preset, cur.timezone);
      await env.DB.prepare(
        'UPDATE reminders SET next_run_utc = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
      )
        .bind(snoozeUtc, nowIso, reminderId, auth.userId)
        .run();
      if (body.occurrenceId) {
        await env.DB.prepare(
          `UPDATE reminder_occurrences SET status = 'snoozed', snoozed_until_utc = ?, acted_at = ? WHERE id = ? AND user_id = ?`,
        )
          .bind(snoozeUtc, nowIso, body.occurrenceId, auth.userId)
          .run();
      }
      return jsonResponse({ ok: true, nextRunUtc: snoozeUtc });
    }

    const occStatus = action === 'complete' ? 'completed' : 'skipped';
    const nextRun = computeNextOccurrenceUtc(
      cur,
      {
        quietHours: {
          enabled: settings.quietHoursEnabled,
          start: settings.quietHoursStart,
          end: settings.quietHoursEnd,
        },
      },
      nowMs + 60_000,
    );
    const nextRemStatus = cur.scheduleKind === 'once' || cur.scheduleKind === 'before_deadline' ? 'completed' : cur.status;

    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(
        `UPDATE reminders SET next_run_utc = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?`,
      ).bind(nextRun, nextRemStatus, nowIso, reminderId, auth.userId),
      env.DB.prepare(
        `INSERT INTO activity_events (id, user_id, app_id, event_type, source_type, duration_seconds, metadata_json, occurred_at)
         VALUES (?, ?, ?, ?, 'reminder_action', 0, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        auth.userId,
        cur.appId,
        action === 'complete' ? 'reminder_completed' : 'reminder_skipped',
        JSON.stringify({ reminderId }),
        nowIso,
      ),
    ];

    if (body.occurrenceId) {
      stmts.push(
        env.DB.prepare(
          `UPDATE reminder_occurrences SET status = ?, acted_at = ? WHERE id = ? AND user_id = ?`,
        ).bind(occStatus, nowIso, body.occurrenceId, auth.userId),
      );
    } else {
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO reminder_occurrences (id, user_id, reminder_id, idempotency_key, scheduled_for_utc, status, acted_at, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          crypto.randomUUID(),
          auth.userId,
          reminderId,
          `${reminderId}:manual:${nowIso}`,
          cur.nextRunUtc ?? nowIso,
          occStatus,
          nowIso,
          new Date(nowMs + 86_400_000).toISOString(),
          nowIso,
        ),
      );
    }

    await env.DB.batch(stmts);
    return jsonResponse({ ok: true, nextRunUtc: nextRun, status: nextRemStatus });
  }

  // Notification handoff lookup (validated same-origin routing target)
  const occMatch = /^\/api\/reminders\/occurrences\/([^/]+)$/.exec(url.pathname);
  if (occMatch && request.method === 'GET') {
    const occId = occMatch[1]!;
    const occRow = await env.DB.prepare(
      'SELECT * FROM reminder_occurrences WHERE id = ? AND user_id = ?',
    )
      .bind(occId, auth.userId)
      .first<Record<string, unknown>>();
    if (!occRow) return errorResponse('NOT_FOUND', 'Không tìm thấy nhắc nhở này', 404);

    const occ = mapOccurrenceRow(occRow);
    const remRow = await env.DB.prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
      .bind(occ.reminderId, auth.userId)
      .first<Record<string, unknown>>();
    const reminder = remRow ? mapReminderRow(remRow) : null;

    let app = null;
    if (reminder?.appId) {
      const appRow = await env.DB.prepare('SELECT * FROM applications WHERE id = ? AND user_id = ?')
        .bind(reminder.appId, auth.userId)
        .first<Record<string, unknown>>();
      if (appRow) app = mapApplicationRow(appRow);
    }

    let shortcut = null;
    if (reminder?.shortcutId) {
      const scRow = await env.DB.prepare('SELECT * FROM application_shortcuts WHERE id = ? AND user_id = ?')
        .bind(reminder.shortcutId, auth.userId)
        .first<Record<string, unknown>>();
      if (scRow) shortcut = { id: String(scRow['id']), label: String(scRow['label']), pathOrUrl: String(scRow['path_or_url']) };
    }

    const task = reminder?.taskId ? await loadTaskWithSubtasks(env.DB, auth.userId, reminder.taskId) : null;

    let document = null;
    if (reminder?.documentId) {
      const docRow = await env.DB.prepare(
        'SELECT * FROM documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      )
        .bind(reminder.documentId, auth.userId)
        .first<Record<string, unknown>>();
      if (docRow) document = mapDocumentRow(docRow);
    }

    return jsonResponse({ occurrence: occ, reminder, app, shortcut, task, document });
  }

  // Web Push public VAPID key
  if (url.pathname === '/api/push/vapid-public-key' && request.method === 'GET') {
    return jsonResponse({
      configured: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT),
      publicKey: env.VAPID_PUBLIC_KEY ?? null,
    });
  }

  // Push subscriptions list & register
  if (url.pathname === '/api/push/subscriptions' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT id, device_name, is_standalone, status, last_success_at, last_failure_at, failure_count, created_at FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    return jsonResponse({ subscriptions: rows.results.map(mapPushSubscriptionSummary) });
  }

  if (url.pathname === '/api/push/subscriptions' && request.method === 'POST') {
    const rl = await checkRateLimit(env.DB, `push-sub:${auth.userId}`, 20, 60_000);
    if (!rl.allowed) return errorResponse('RATE_LIMITED', 'Quá nhiều yêu cầu đăng ký thiết bị', 429);

    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        endpoint: z.string().trim().min(10).max(2048).refine((v) => isHttpsOnlyPublicUrl(v)),
        keys: z.object({
          p256dh: z.string().trim().min(20).max(256),
          auth: z.string().trim().min(10).max(128),
        }),
        deviceName: z.string().trim().min(1).max(80).default('Thiết bị của tôi'),
        isStandalone: z.boolean().default(false),
      })
      .safeParse(body);

    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Push subscription không hợp lệ', 400);
    }

    const nowIso = new Date().toISOString();
    const id = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO push_subscriptions
       (id, user_id, endpoint, p256dh, auth, device_name, user_agent, is_standalone, status, failure_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         device_name = excluded.device_name,
         is_standalone = excluded.is_standalone,
         status = 'active',
         failure_count = 0,
         updated_at = excluded.updated_at`,
    )
      .bind(
        id,
        auth.userId,
        parsed.data.endpoint,
        parsed.data.keys.p256dh,
        parsed.data.keys.auth,
        parsed.data.deviceName,
        (request.headers.get('User-Agent') ?? '').slice(0, 180),
        parsed.data.isStandalone ? 1 : 0,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare(
      'SELECT id, device_name, is_standalone, status, last_success_at, last_failure_at, failure_count, created_at FROM push_subscriptions WHERE endpoint = ?',
    )
      .bind(parsed.data.endpoint)
      .first<Record<string, unknown>>();

    return jsonResponse({ subscription: row ? mapPushSubscriptionSummary(row) : null }, 201);
  }

  const subDeleteMatch = /^\/api\/push\/subscriptions\/([^/]+)$/.exec(url.pathname);
  if (subDeleteMatch && request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ? AND user_id = ?')
      .bind(subDeleteMatch[1]!, auth.userId)
      .run();
    return jsonResponse({ ok: true });
  }

  // Test notification endpoint (rate-limited, never logs subscription secrets)
  if (url.pathname === '/api/push/test' && request.method === 'POST') {
    const rl = await checkRateLimit(env.DB, `push-test:${auth.userId}`, 5, 5 * 60_000);
    if (!rl.allowed) {
      return errorResponse('RATE_LIMITED', 'Bạn chỉ có thể gửi tối đa 5 thông báo kiểm tra mỗi 5 phút', 429);
    }

    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
      return errorResponse(
        'VAPID_NOT_CONFIGURED',
        'VAPID keys chưa được cấu hình trên máy chủ',
        503,
      );
    }

    const body = (await request.json().catch(() => ({}))) as { subscriptionId?: string };
    const subQuery = body.subscriptionId
      ? env.DB.prepare(
          `SELECT * FROM push_subscriptions WHERE id = ? AND user_id = ? AND status = 'active'`,
        ).bind(body.subscriptionId, auth.userId)
      : env.DB.prepare(
          `SELECT * FROM push_subscriptions WHERE user_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 3`,
        ).bind(auth.userId);

    const subs = await subQuery.all<Record<string, unknown>>();
    if (subs.results.length === 0) {
      return errorResponse('NO_ACTIVE_SUBSCRIPTION', 'Chưa có thiết bị nào đăng ký nhận thông báo', 404);
    }

    const vapid = {
      subject: env.VAPID_SUBJECT,
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
    };
    const nowIso = new Date().toISOString();
    const results: Array<{ subscriptionId: string; kind: string; status: number }> = [];

    for (const row of subs.results) {
      const subId = String(row['id']);
      const outcome = await sendWebPush({
        subscription: {
          endpoint: String(row['endpoint']),
          p256dh: String(row['p256dh']),
          auth: String(row['auth']),
        },
        payload: {
          title: 'Kiểm tra thông báo LifeHub',
          body: 'Thông báo Web Push đã được gửi thành công từ máy chủ.',
          tag: 'lifehub-test',
          handoffPath: '/settings',
        },
        vapid,
      });

      results.push({ subscriptionId: subId, kind: outcome.kind, status: outcome.status });
      if (outcome.kind === 'accepted') {
        await env.DB.prepare(
          'UPDATE push_subscriptions SET last_success_at = ?, failure_count = 0, updated_at = ? WHERE id = ?',
        )
          .bind(nowIso, nowIso, subId)
          .run();
      } else if (outcome.kind === 'gone') {
        await env.DB.prepare(
          `UPDATE push_subscriptions SET status = 'expired', last_failure_at = ?, updated_at = ? WHERE id = ?`,
        )
          .bind(nowIso, nowIso, subId)
          .run();
      }
    }

    return jsonResponse({ results });
  }

  return null;
}
