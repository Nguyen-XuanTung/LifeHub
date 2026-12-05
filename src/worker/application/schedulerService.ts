import { computeNextOccurrenceUtc } from '../../shared/domain/recurrence';
import type { Env } from '../env';
import { computeGoalPeriodKey, getOrCreateUserSettings, mapReminderRow } from '../infrastructure/db';
import { importVapidSigningKey, sendWebPush } from '../infrastructure/webPush';
import { dispatchAiCockpitPushToOwner } from '../routes/aiCockpitRoutes';

const MAX_REMINDERS_TO_MATERIALIZE = 5;
const MAX_DELIVERIES_PER_TICK = 3;
const LEASE_SECONDS = 90;
const RETRY_DELAYS_MS = [60_000, 300_000, 900_000];

export interface SchedulerTickSummary {
  materializedOccurrences: number;
  deliveriesQueued: number;
  deliveriesAttempted: number;
  accepted: number;
  expiredSubscriptions: number;
  retried: number;
  failedPermanent: number;
}

export async function runSchedulerTick(
  env: Env,
  options?: {
    nowUtcMs?: number;
    fetchFn?: typeof fetch;
  },
): Promise<SchedulerTickSummary> {
  const nowMs = options?.nowUtcMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const summary: SchedulerTickSummary = {
    materializedOccurrences: 0,
    deliveriesQueued: 0,
    deliveriesAttempted: 0,
    accepted: 0,
    expiredSubscriptions: 0,
    retried: 0,
    failedPermanent: 0,
  };

  // 1. Materialize due active reminders into idempotent occurrences
  const dueRows = await env.DB.prepare(
    `SELECT * FROM reminders
     WHERE is_enabled = 1 AND status = 'active' AND next_run_utc IS NOT NULL AND next_run_utc <= ?
     ORDER BY next_run_utc ASC
     LIMIT ?`,
  )
    .bind(nowIso, MAX_REMINDERS_TO_MATERIALIZE)
    .all<Record<string, unknown>>();

  for (const row of dueRows.results) {
    const reminder = mapReminderRow(row);
    const settings = await getOrCreateUserSettings(env.DB, reminder.userId, env.DEFAULT_TIMEZONE);
    const scheduledForUtc = reminder.nextRunUtc ?? nowIso;

    let lastAppOpenedAtUtc: string | null = null;
    if (reminder.appId) {
      const appRow = await env.DB.prepare('SELECT last_opened_at FROM applications WHERE id = ? AND user_id = ?')
        .bind(reminder.appId, reminder.userId)
        .first<{ last_opened_at: string | null }>();
      lastAppOpenedAtUtc = appRow?.last_opened_at ?? null;
    }

    let shouldSuppressForMetGoal = false;
    if (reminder.scheduleKind === 'unfinished_goal' && reminder.goalId) {
      const goalRow = await env.DB.prepare('SELECT period_type, target_count FROM goals WHERE id = ? AND user_id = ?')
        .bind(reminder.goalId, reminder.userId)
        .first<{ period_type: 'daily' | 'weekly' | 'monthly'; target_count: number }>();
      if (goalRow) {
        const periodKey = computeGoalPeriodKey(goalRow.period_type, reminder.timezone, nowMs);
        const sumRow = await env.DB.prepare(
          'SELECT COALESCE(SUM(count_delta), 0) AS total FROM goal_checkins WHERE goal_id = ? AND period_key = ?',
        )
          .bind(reminder.goalId, periodKey)
          .first<{ total: number }>();
        if ((sumRow?.total ?? 0) >= goalRow.target_count) {
          shouldSuppressForMetGoal = true;
        }
      }
    }

    const nextRunAfter = computeNextOccurrenceUtc(
      reminder,
      {
        quietHours: {
          enabled: settings.quietHoursEnabled,
          start: settings.quietHoursStart,
          end: settings.quietHoursEnd,
        },
        lastAppOpenedAtUtc,
      },
      Math.max(nowMs, Date.parse(scheduledForUtc)) + 1000,
    );

    const nextStatus =
      nextRunAfter === null && (reminder.scheduleKind === 'once' || reminder.scheduleKind === 'before_deadline')
        ? 'completed'
        : reminder.status;

    // Optimistic version/next_run_utc update avoids double materialization on concurrent cron ticks
    const updateRes = await env.DB.prepare(
      `UPDATE reminders
       SET next_run_utc = ?, last_triggered_utc = ?, status = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND next_run_utc = ?`,
    )
      .bind(nextRunAfter, nowIso, nextStatus, nowIso, reminder.id, scheduledForUtc)
      .run();

    if ((updateRes.meta.changes ?? 0) === 0 || shouldSuppressForMetGoal) {
      continue;
    }

    const occurrenceId = crypto.randomUUID();
    const idempotencyKey = `${reminder.id}:${scheduledForUtc}`;
    const expiresAt = new Date(nowMs + 24 * 3_600_000).toISOString();

    await env.DB.prepare(
      `INSERT OR IGNORE INTO reminder_occurrences
       (id, user_id, reminder_id, idempotency_key, scheduled_for_utc, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
    )
      .bind(occurrenceId, reminder.userId, reminder.id, idempotencyKey, scheduledForUtc, expiresAt, nowIso)
      .run();

    const actualOcc = await env.DB.prepare(
      'SELECT id FROM reminder_occurrences WHERE idempotency_key = ?',
    )
      .bind(idempotencyKey)
      .first<{ id: string }>();

    if (!actualOcc) continue;
    summary.materializedOccurrences += 1;

    // Fan out delivery rows to active push subscriptions for this owner
    const subs = await env.DB.prepare(
      `SELECT id FROM push_subscriptions WHERE user_id = ? AND status = 'active'`,
    )
      .bind(reminder.userId)
      .all<{ id: string }>();

    for (const sub of subs.results) {
      const insDel = await env.DB.prepare(
        `INSERT OR IGNORE INTO notification_deliveries
         (id, user_id, occurrence_id, subscription_id, status, attempt_count, max_attempts, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'pending', 0, 3, ?, ?)`,
      )
        .bind(crypto.randomUUID(), reminder.userId, actualOcc.id, sub.id, nowIso, nowIso)
        .run();
      if ((insDel.meta.changes ?? 0) > 0) {
        summary.deliveriesQueued += 1;
      }
    }
  }

  // 2. Dispatch bounded number of ready deliveries within 10ms Free CPU budget
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT) {
    const readyRows = await env.DB.prepare(
      `SELECT
         d.id AS delivery_id,
         d.attempt_count,
         d.max_attempts,
         d.occurrence_id,
         d.subscription_id,
         d.user_id,
         o.expires_at,
         r.title AS reminder_title,
         r.body AS reminder_body,
         r.app_id,
         r.priority,
         s.endpoint,
         s.p256dh,
         s.auth,
         s.status AS sub_status
       FROM notification_deliveries d
       INNER JOIN reminder_occurrences o ON o.id = d.occurrence_id
       INNER JOIN reminders r ON r.id = o.reminder_id
       INNER JOIN push_subscriptions s ON s.id = d.subscription_id
       WHERE d.status IN ('pending', 'retry_scheduled')
         AND (d.next_retry_utc IS NULL OR d.next_retry_utc <= ?)
         AND (d.lease_until_utc IS NULL OR d.lease_until_utc < ?)
       ORDER BY d.created_at ASC
       LIMIT ?`,
    )
      .bind(nowIso, nowIso, MAX_DELIVERIES_PER_TICK)
      .all<Record<string, unknown>>();

    if (readyRows.results.length > 0) {
      const vapid = {
        subject: env.VAPID_SUBJECT,
        publicKey: env.VAPID_PUBLIC_KEY,
        privateKey: env.VAPID_PRIVATE_KEY,
      };
      const signingKey = await importVapidSigningKey(vapid.publicKey, vapid.privateKey);
      const cachedJwtByOrigin = new Map<string, string>();
      const leaseUntil = new Date(nowMs + LEASE_SECONDS * 1000).toISOString();

      for (const item of readyRows.results) {
        const deliveryId = String(item['delivery_id']);
        const userId = String(item['user_id']);
        const attemptCount = Number(item['attempt_count']);
        const maxAttempts = Number(item['max_attempts']);

        // Atomically claim lease
        const claim = await env.DB.prepare(
          `UPDATE notification_deliveries
           SET lease_until_utc = ?, updated_at = ?
           WHERE id = ? AND status IN ('pending', 'retry_scheduled')
             AND (lease_until_utc IS NULL OR lease_until_utc < ?)`,
        )
          .bind(leaseUntil, nowIso, deliveryId, nowIso)
          .run();

        if ((claim.meta.changes ?? 0) === 0) continue;

        if (String(item['sub_status']) !== 'active') {
          await env.DB.prepare(
            `UPDATE notification_deliveries SET status = 'failed_permanent', error_message = 'Subscription not active', lease_until_utc = NULL, updated_at = ? WHERE id = ?`,
          )
            .bind(nowIso, deliveryId)
            .run();
          summary.failedPermanent += 1;
          continue;
        }

        if (String(item['expires_at']) < nowIso) {
          await env.DB.prepare(
            `UPDATE notification_deliveries SET status = 'expired', lease_until_utc = NULL, updated_at = ? WHERE id = ?`,
          )
            .bind(nowIso, deliveryId)
            .run();
          continue;
        }

        const settings = await getOrCreateUserSettings(env.DB, userId, env.DEFAULT_TIMEZONE);
        const title = settings.lockscreenPrivacy
          ? 'Nhắc nhở LifeHub'
          : String(item['reminder_title']);
        const body = settings.lockscreenPrivacy
          ? 'Bạn có một hoạt động cần xem trong LifeHub.'
          : String(item['reminder_body'] || 'Chạm để mở hoạt động.');

        const occurrenceId = String(item['occurrence_id']);
        const appId = item['app_id'] ? String(item['app_id']) : null;
        const payload = {
          title,
          body,
          tag: `lifehub-${occurrenceId}`,
          occurrenceId,
          appId,
          handoffPath: `/open/reminder/${occurrenceId}`,
        };

        summary.deliveriesAttempted += 1;
        const nextAttempt = attemptCount + 1;

        const outcome = await sendWebPush({
          subscription: {
            endpoint: String(item['endpoint']),
            p256dh: String(item['p256dh']),
            auth: String(item['auth']),
          },
          payload,
          vapid,
          signingKey,
          cachedJwtByOrigin,
          urgency: item['priority'] === 'high' ? 'high' : 'normal',
          topic: occurrenceId.slice(0, 32),
          ...(options?.fetchFn ? { fetchFn: options.fetchFn } : {}),
        });

        const subscriptionId = String(item['subscription_id']);
        if (outcome.kind === 'accepted') {
          summary.accepted += 1;
          await env.DB.batch([
            env.DB.prepare(
              `UPDATE notification_deliveries
               SET status = 'accepted', attempt_count = ?, http_status = ?, lease_until_utc = NULL, sent_at = ?, updated_at = ?
               WHERE id = ?`,
            ).bind(nextAttempt, outcome.status, nowIso, nowIso, deliveryId),
            env.DB.prepare(
              `UPDATE push_subscriptions SET last_success_at = ?, failure_count = 0, updated_at = ? WHERE id = ?`,
            ).bind(nowIso, nowIso, subscriptionId),
          ]);
        } else if (outcome.kind === 'gone') {
          summary.expiredSubscriptions += 1;
          await env.DB.batch([
            env.DB.prepare(
              `UPDATE notification_deliveries
               SET status = 'failed_gone', attempt_count = ?, http_status = ?, error_message = ?, lease_until_utc = NULL, updated_at = ?
               WHERE id = ?`,
            ).bind(nextAttempt, outcome.status, outcome.message, nowIso, deliveryId),
            env.DB.prepare(
              `UPDATE push_subscriptions SET status = 'expired', last_failure_at = ?, failure_count = failure_count + 1, updated_at = ? WHERE id = ?`,
            ).bind(nowIso, nowIso, subscriptionId),
          ]);
        } else if (outcome.kind === 'retryable' && nextAttempt < maxAttempts) {
          summary.retried += 1;
          const delayMs = RETRY_DELAYS_MS[Math.min(nextAttempt - 1, RETRY_DELAYS_MS.length - 1)] ?? 900_000;
          const nextRetryIso = new Date(nowMs + delayMs).toISOString();
          await env.DB.batch([
            env.DB.prepare(
              `UPDATE notification_deliveries
               SET status = 'retry_scheduled', attempt_count = ?, next_retry_utc = ?, http_status = ?, error_message = ?, lease_until_utc = NULL, updated_at = ?
               WHERE id = ?`,
            ).bind(nextAttempt, nextRetryIso, outcome.status, outcome.message, nowIso, deliveryId),
            env.DB.prepare(
              `UPDATE push_subscriptions SET last_failure_at = ?, failure_count = failure_count + 1, updated_at = ? WHERE id = ?`,
            ).bind(nowIso, nowIso, subscriptionId),
          ]);
        } else {
          summary.failedPermanent += 1;
          await env.DB.batch([
            env.DB.prepare(
              `UPDATE notification_deliveries
               SET status = ?, attempt_count = ?, http_status = ?, error_message = ?, lease_until_utc = NULL, updated_at = ?
               WHERE id = ?`,
            ).bind(
              outcome.kind === 'retryable' ? 'failed_exhausted' : 'failed_permanent',
              nextAttempt,
              outcome.status,
              outcome.message,
              nowIso,
              deliveryId,
            ),
            env.DB.prepare(
              `UPDATE push_subscriptions SET last_failure_at = ?, failure_count = failure_count + 1, updated_at = ? WHERE id = ?`,
            ).bind(nowIso, nowIso, subscriptionId),
          ]);
        }
      }
    }
  }

  // 2b. Dispatch up to 2 deferred AI Cockpit alerts whose quiet hours have ended
  try {
    const deferredAlerts = await env.DB.prepare(
      `SELECT id, user_id, event_id, title, body, handoff_path
       FROM ai_cockpit_alert_deliveries
       WHERE status = 'deferred' AND scheduled_after_utc IS NOT NULL AND scheduled_after_utc <= ?
       ORDER BY scheduled_after_utc ASC
       LIMIT 2`,
    )
      .bind(nowIso)
      .all<{
        id: string;
        user_id: string;
        event_id: string;
        title: string;
        body: string;
        handoff_path: string;
      }>();

    for (const item of deferredAlerts.results) {
      const claim = await env.DB.prepare(
        `UPDATE ai_cockpit_alert_deliveries SET status = 'dispatched', updated_at = ? WHERE id = ? AND status = 'deferred'`,
      )
        .bind(nowIso, item.id)
        .run();
      if ((claim.meta.changes ?? 0) === 0) continue;

      await dispatchAiCockpitPushToOwner(env, {
        userId: item.user_id,
        eventId: item.event_id,
        title: item.title,
        body: item.body,
        handoffPath: item.handoff_path,
        ...(options?.fetchFn ? { fetchFn: options.fetchFn } : {}),
      });
    }
  } catch {
    // Table may not exist on pre-0007 databases during staged rollout
  }

  // 3. Daily pruning once at 03:00 UTC to keep D1 storage bounded
  const d = new Date(nowMs);
  if (d.getUTCHours() === 3 && d.getUTCMinutes() === 0) {
    const cutoff90d = new Date(nowMs - 90 * 86_400_000).toISOString();
    const cutoff24h = new Date(nowMs - 24 * 3_600_000).toISOString();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)').bind(
        nowIso,
        cutoff24h,
      ),
      env.DB.prepare('DELETE FROM device_pair_codes WHERE expires_at < ?').bind(cutoff24h),
      env.DB.prepare('DELETE FROM notification_deliveries WHERE created_at < ?').bind(cutoff90d),
      env.DB.prepare('DELETE FROM rate_limits WHERE window_start_ms < ?').bind(nowMs - 3_600_000),
    ]);
  }

  return summary;
}
