import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { runSchedulerTick } from '../../src/worker/application/schedulerService';
import type { Env } from '../../src/worker/env';
import worker from '../../src/worker/index';
import { generateVapidKeyPair } from '../../src/worker/infrastructure/webPush';

let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

function extractCookies(res: Response): Record<string, string> {
  const cookies: Record<string, string> = {};
  const setCookie = res.headers.getSetCookie
    ? res.headers.getSetCookie()
    : [res.headers.get('Set-Cookie') ?? ''].filter(Boolean);
  for (const line of setCookie) {
    const pair = line.split(';')[0] ?? '';
    const eq = pair.indexOf('=');
    if (eq > 0) {
      cookies[pair.slice(0, eq).trim()] = decodeURIComponent(pair.slice(eq + 1).trim());
    }
  }
  return cookies;
}

async function applySqlFile(db: D1Database, filePath: string) {
  const sql = readFileSync(filePath, 'utf8');
  const statements = sql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.toUpperCase().startsWith('PRAGMA'));
  for (const stmt of statements) {
    await db.prepare(stmt).run();
  }
}

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({
    persist: false,
  });
  const vapid = await generateVapidKeyPair();
  env = {
    ...proxy.env,
    ENVIRONMENT: 'development',
    AUTH_DEV_BYPASS_ENABLED: 'true',
    OWNER_EMAIL: 'owner@lifehub.local',
    DEFAULT_TIMEZONE: 'Asia/Ho_Chi_Minh',
    VAPID_SUBJECT: 'mailto:owner@lifehub.local',
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    ASSETS: {
      fetch: async () => new Response('<html></html>', { status: 200 }),
    } as unknown as Fetcher,
  };

  await applySqlFile(env.DB, resolve(process.cwd(), 'migrations/0001_initial_schema.sql'));
  await applySqlFile(env.DB, resolve(process.cwd(), 'migrations/0002_integration_and_sync.sql'));
});

afterAll(async () => {
  await proxy.dispose();
});

describe('LifeHub Worker & D1 Integration Suite', () => {
  let sessionCookie = '';
  let csrfToken = '';

  function authedHeaders(extra?: Record<string, string>): HeadersInit {
    return {
      Cookie: `lh_session=${sessionCookie}; lh_csrf=${csrfToken}`,
      'X-CSRF-Token': csrfToken,
      Origin: 'http://127.0.0.1:8787',
      ...extra,
    };
  }

  it('fails closed (401) on private routes and refuses dev-login in production', async () => {
    const unauthApps = await worker.fetch(new Request('http://127.0.0.1:8787/api/apps'), env);
    expect(unauthApps.status).toBe(401);
    expect(unauthApps.headers.get('X-Frame-Options')).toBe('DENY');

    const prodEnv: Env = { ...env, ENVIRONMENT: 'production', AUTH_DEV_BYPASS_ENABLED: 'false' };
    const prodDevLogin = await worker.fetch(
      new Request('https://lifehub.example.com/api/auth/dev-login', { method: 'POST' }),
      prodEnv,
    );
    expect(prodDevLogin.status).toBe(403);
  });

  it('authenticates via dev-login, enforces CSRF, and supports single-use device pairing', async () => {
    const loginRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/auth/dev-login', { method: 'POST' }),
      env,
    );
    expect(loginRes.status).toBe(200);
    const cookies = extractCookies(loginRes);
    sessionCookie = cookies['lh_session']!;
    csrfToken = cookies['lh_csrf']!;
    expect(sessionCookie).toBeTruthy();
    expect(csrfToken).toBeTruthy();

    // Missing CSRF header -> 403
    const noCsrf = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', {
        method: 'POST',
        headers: {
          Cookie: `lh_session=${sessionCookie}; lh_csrf=${csrfToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'ShouldFail' }),
      }),
      env,
    );
    expect(noCsrf.status).toBe(403);

    // Device pairing create & single-use redeem
    const pairCreate = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/auth/pair/create', {
        method: 'POST',
        headers: authedHeaders(),
      }),
      env,
    );
    expect(pairCreate.status).toBe(200);
    const { code } = (await pairCreate.json()) as { code: string };

    const redeemOk = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/auth/pair/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, deviceLabel: 'iPhone Test' }),
      }),
      env,
    );
    expect(redeemOk.status).toBe(200);

    // Replay same code -> 401
    const redeemReplay = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/auth/pair/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, deviceLabel: 'iPhone Test' }),
      }),
      env,
    );
    expect(redeemReplay.status).toBe(401);
  });

  it('supports App CRUD, shortcuts, starter import, and blocks SSRF targets', async () => {
    const ssrfRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps/fetch-metadata', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ url: 'https://169.254.169.254/latest/meta-data/' }),
      }),
      env,
    );
    expect(ssrfRes.status).toBe(400);

    const starterRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps/import-starter', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({}),
      }),
      env,
    );
    expect(starterRes.status).toBe(201);
    const starterJson = (await starterRes.json()) as { importedCount: number };
    expect(starterJson.importedCount).toBe(4);

    const listRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', { headers: authedHeaders() }),
      env,
    );
    const listJson = (await listRes.json()) as { apps: Array<{ id: string; name: string }> };
    expect(listJson.apps.length).toBeGreaterThanOrEqual(4);
  });

  it('dispatches scheduled Web Push notifications idempotently, handles 410 expiry and 503 retry', async () => {
    const subA = {
      endpoint: 'https://web.push.apple.com/QActiveDevice',
      keys: {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      deviceName: 'iPhone Active',
      isStandalone: true,
    };
    const subGone = {
      endpoint: 'https://web.push.apple.com/QExpiredDevice',
      keys: {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      deviceName: 'iPhone Gone',
      isStandalone: true,
    };

    for (const sub of [subA, subGone]) {
      const r = await worker.fetch(
        new Request('http://127.0.0.1:8787/api/push/subscriptions', {
          method: 'POST',
          headers: authedHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(sub),
        }),
        env,
      );
      expect(r.status).toBe(201);
    }

    // Create due reminder right at 2026-12-04T08:00:00+07:00
    const remRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/reminders', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Ôn HSK buổi sáng',
          body: 'Hoàn thành 10 từ mới',
          scheduleKind: 'daily',
          localTime: '08:00',
          timezone: 'Asia/Ho_Chi_Minh',
          startDate: '2026-12-04',
          priority: 'high',
          bypassQuietHours: true,
        }),
      }),
      env,
    );
    expect(remRes.status).toBe(201);
    const { reminder } = (await remRes.json()) as { reminder: { id: string } };

    // Force next_run_utc into the past for deterministic tick test
    const dueIso = '2026-12-04T01:00:00.000Z';
    await env.DB.prepare('UPDATE reminders SET next_run_utc = ? WHERE id = ?')
      .bind(dueIso, reminder.id)
      .run();

    const sentEndpoints: string[] = [];
    const tick1 = await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-04T01:00:30.000Z'),
      fetchFn: async (input) => {
        const endpoint =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        sentEndpoints.push(endpoint);
        if (endpoint.includes('QExpiredDevice')) {
          return new Response(null, { status: 410 });
        }
        return new Response(null, { status: 201 });
      },
    });

    expect(tick1.materializedOccurrences).toBe(1);
    expect(tick1.accepted).toBe(1);
    expect(tick1.expiredSubscriptions).toBe(1);
    expect(sentEndpoints).toHaveLength(2);

    // Running tick immediately again does NOT duplicate occurrence or send again
    const tick2 = await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-04T01:00:45.000Z'),
      fetchFn: async () => new Response(null, { status: 201 }),
    });
    expect(tick2.materializedOccurrences).toBe(0);
    expect(tick2.deliveriesAttempted).toBe(0);

    // Verify expired subscription was marked expired in D1
    const goneRow = await env.DB.prepare(
      'SELECT status FROM push_subscriptions WHERE endpoint = ?',
    )
      .bind(subGone.endpoint)
      .first<{ status: string }>();
    expect(goneRow?.status).toBe('expired');

    // Verify EXPLAIN QUERY PLAN uses index on reminders due query
    const plan = await env.DB.prepare(
      `EXPLAIN QUERY PLAN SELECT * FROM reminders WHERE is_enabled = 1 AND status = 'active' AND next_run_utc <= ?`,
    )
      .bind(dueIso)
      .all<{ detail: string }>();
    const details = plan.results.map((r) => r.detail).join(' ');
    expect(details).toContain('idx_reminders_due');
  });

  it('handles Level 3 integration ingest deduplication, backup/restore, and sync conflict detection', async () => {
    const appsRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', { headers: authedHeaders() }),
      env,
    );
    const { apps } = (await appsRes.json()) as {
      apps: Array<{ id: string; version: number }>;
    };
    const app = apps[0]!;

    const regRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/integrations/register', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ appId: app.id }),
      }),
      env,
    );
    expect(regRes.status).toBe(200);
    const { apiKeyOnce } = (await regRes.json()) as { apiKeyOnce: string };

    const ingestPayload = {
      schemaVersion: 'lifehub-learning/v1',
      eventId: 'ext-ev-1',
      eventType: 'lesson_completed',
      durationSeconds: 900,
      occurredAt: '2026-12-04T06:00:00.000Z',
    };

    const ing1 = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/integrations/events', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKeyOnce}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(ingestPayload),
      }),
      env,
    );
    expect(ing1.status).toBe(200);
    expect(((await ing1.json()) as { deduplicated: boolean }).deduplicated).toBe(false);

    const ing2 = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/integrations/events', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKeyOnce}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(ingestPayload),
      }),
      env,
    );
    expect(((await ing2.json()) as { deduplicated: boolean }).deduplicated).toBe(true);

    // Sync conflict detection when baseVersion is stale
    const syncConflictRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/sync/push', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          mutations: [
            {
              mutationId: 'mut-stale-1',
              entityType: 'application',
              operation: 'upsert',
              entityId: app.id,
              baseVersion: 9999,
              payload: { name: 'Conflict Name' },
              clientTimestamp: new Date().toISOString(),
            },
          ],
        }),
      }),
      env,
    );
    const conflictJson = (await syncConflictRes.json()) as { conflicts: unknown[] };
    expect(conflictJson.conflicts).toHaveLength(1);

    // Backup export + import restore
    const exportRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/backup/export', { headers: authedHeaders() }),
      env,
    );
    expect(exportRes.status).toBe(200);
    const backup = (await exportRes.json()) as {
      schemaVersion: string;
      data: { applications: unknown[] };
    };
    expect(backup.schemaVersion).toBe('lifehub-backup/v1');

    const restoreRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/backup/import', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          schemaVersion: 'lifehub-backup/v1',
          data: {
            applications: [
              {
                id: 'restored-app-1',
                name: 'Restored Note App',
                description: 'Khôi phục từ bản sao lưu',
                url: 'https://notes.example.com',
              },
            ],
          },
        }),
      }),
      env,
    );
    expect(restoreRes.status).toBe(200);
    const restoredRow = await env.DB.prepare('SELECT name FROM applications WHERE id = ?')
      .bind('restored-app-1')
      .first<{ name: string }>();
    expect(restoredRow?.name).toBe('Restored Note App');
  });

  it('caps deliveries per cron tick at 3 and stops retrying 503 after max_attempts=3', async () => {
    // Subscribe 4 active endpoints to test MAX_DELIVERIES_PER_TICK=3
    const baseSub = {
      keys: {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      deviceName: 'Cap Device',
      isStandalone: true,
    };
    await env.DB.prepare(`UPDATE push_subscriptions SET status = 'revoked'`).run();
    await env.DB.prepare(`UPDATE reminders SET is_enabled = 0, status = 'archived'`).run();

    for (let i = 1; i <= 4; i += 1) {
      await worker.fetch(
        new Request('http://127.0.0.1:8787/api/push/subscriptions', {
          method: 'POST',
          headers: authedHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            ...baseSub,
            endpoint: `https://web.push.apple.com/QCapTest${i}`,
          }),
        }),
        env,
      );
    }

    const remRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/reminders', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Kiểm tra giới hạn batch',
          body: 'Max 3 deliveries per tick',
          scheduleKind: 'once',
          localTime: '11:00',
          timezone: 'Asia/Ho_Chi_Minh',
          startDate: '2026-12-05',
          priority: 'high',
          bypassQuietHours: true,
        }),
      }),
      env,
    );
    const { reminder } = (await remRes.json()) as { reminder: { id: string } };
    await env.DB.prepare('UPDATE reminders SET next_run_utc = ? WHERE id = ?')
      .bind('2026-12-05T04:00:00.000Z', reminder.id)
      .run();

    // Tick 1: should queue 4 deliveries, attempt only 3 (MAX_DELIVERIES_PER_TICK), and mark 503 as retry_scheduled
    const t1 = await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-05T04:00:10.000Z'),
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    expect(t1.deliveriesQueued).toBe(4);
    expect(t1.deliveriesAttempted).toBe(3);
    expect(t1.retried).toBe(3);

    // Tick 2 right away: processes the remaining 1 pending delivery
    const t2 = await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-05T04:00:20.000Z'),
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    expect(t2.deliveriesAttempted).toBe(1);
    expect(t2.retried).toBe(1);

    // Advance 2 minutes -> attempt 2 (still retry_scheduled); then +10 minutes -> attempt 3 -> failed_exhausted
    await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-05T04:02:00.000Z'),
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-05T04:02:10.000Z'),
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    const t3 = await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-05T04:12:00.000Z'),
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    const t4 = await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-05T04:12:10.000Z'),
      fetchFn: async () => new Response(null, { status: 503 }),
    });
    expect(t3.failedPermanent + t4.failedPermanent).toBe(4);
  });
});
