import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { runSchedulerTick } from '../../src/worker/application/schedulerService';
import type { Env } from '../../src/worker/env';
import worker from '../../src/worker/index';
import { generateVapidKeyPair } from '../../src/worker/infrastructure/webPush';
import { sha256Base64Url } from '../../src/worker/middleware/auth';
import { handleAiCockpitRoutes, handleAiCockpitWebhook } from '../../src/worker/routes/aiCockpitRoutes';

let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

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

async function signWebhook(secret: string, tsSec: string, eventId: string, rawBody: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${tsSec}.${eventId}.${rawBody}`),
  );
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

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

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false });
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
    AI_COCKPIT_API_URL: 'https://ai-cockpit.example.invalid',
    AI_COCKPIT_SERVICE_TOKEN: 'test_service_token_secret_1234567890',
    AI_COCKPIT_WEBHOOK_SECRET: 'test_webhook_secret_hex_1234567890',
    ASSETS: {
      fetch: async () => new Response('<html></html>', { status: 200 }),
    } as unknown as Fetcher,
  };

  for (const m of [
    '0001_initial_schema.sql',
    '0002_integration_and_sync.sql',
    '0003_tasks_projects_areas.sql',
    '0004_session_key_version.sql',
    '0005_catalog_reconciliation.sql',
    '0006_document_library.sql',
    '0007_ai_cockpit_alerts.sql',
  ]) {
    await applySqlFile(env.DB, resolve(process.cwd(), `migrations/${m}`));
  }
});

afterAll(async () => {
  await proxy.dispose();
});

describe('LifeHub AI Cockpit Integration, Security & Webhook Suite', () => {
  it('blocks unauthenticated requests (401) and non-owner LifeHub users (403)', async () => {
    const unauth = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/overview'),
      env,
    );
    expect(unauth.status).toBe(401);

    // Ensure owner exists via dev-login
    const ownerLogin = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/auth/dev-login', { method: 'POST' }),
      env,
    );
    expect(ownerLogin.status).toBe(200);

    // Insert a separate non-owner LifeHub user & active session
    const nowIso = new Date().toISOString();
    const friendId = 'friend-user-1';
    const friendToken = 'friend_session_raw_token_1234567890';
    const friendHash = await sha256Base64Url(friendToken);
    const friendCsrf = 'friend-csrf-token-1234';
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString();

    await env.DB.prepare(
      `INSERT OR IGNORE INTO users (id, email, display_name, created_at, updated_at)
       VALUES (?, 'friend@example.invalid', 'Friend User', ?, ?)`,
    )
      .bind(friendId, nowIso, nowIso)
      .run();
    await env.DB.prepare(
      `INSERT OR IGNORE INTO sessions (id, user_id, token_hash, device_label, expires_at, last_seen_at, created_at)
       VALUES ('friend-sess-1', ?, ?, 'Friend Browser', ?, ?, ?)`,
    )
      .bind(friendId, friendHash, expiresAt, nowIso, nowIso)
      .run();

    const friendRead = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/overview', {
        headers: { Cookie: `lh_session=${friendToken}; lh_csrf=${friendCsrf}` },
      }),
      env,
    );
    expect(friendRead.status).toBe(403);

    const friendWrite = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/accounts', {
        method: 'POST',
        headers: {
          Cookie: `lh_session=${friendToken}; lh_csrf=${friendCsrf}`,
          'X-CSRF-Token': friendCsrf,
          Origin: 'http://127.0.0.1:8787',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ displayName: 'Unauthorized' }),
      }),
      env,
    );
    expect(friendWrite.status).toBe(403);
  });

  it('keeps LifeHub healthy when AI Cockpit is unavailable and proxies cleanly when available', async () => {
    const loginRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/auth/dev-login', { method: 'POST' }),
      env,
    );
    const cookies = extractCookies(loginRes);
    const cookieHeader = `lh_session=${cookies['lh_session']}; lh_csrf=${cookies['lh_csrf']}`;

    // Upstream unavailable -> graceful available:false (200) and LifeHub /api/health & /api/apps remain 200
    const degradedRes = await handleAiCockpitRoutes(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/overview'),
      new URL('http://127.0.0.1:8787/api/ai-cockpit/overview'),
      env,
      { userId: 'u1', email: 'owner@lifehub.local', displayName: 'Owner', sessionId: 's1' },
      {
        fetchFn: async () => {
          throw new Error('Network unreachable');
        },
      },
    );
    expect(degradedRes?.status).toBe(200);
    const degradedJson = (await degradedRes!.json()) as { available: boolean };
    expect(degradedJson.available).toBe(false);

    const healthRes = await worker.fetch(new Request('http://127.0.0.1:8787/api/health'), env);
    expect(healthRes.status).toBe(200);
    const appsRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', { headers: { Cookie: cookieHeader } }),
      env,
    );
    expect(appsRes.status).toBe(200);

    // Upstream available -> proxies overview + handoff
    const okRes = await handleAiCockpitRoutes(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/overview'),
      new URL('http://127.0.0.1:8787/api/ai-cockpit/overview'),
      env,
      { userId: 'u1', email: 'owner@lifehub.local', displayName: 'Owner', sessionId: 's1' },
      {
        fetchFn: async (input) => {
          const u = String(input);
          if (u.endsWith('/overview')) {
            return new Response(
              JSON.stringify({
                overview: { totalAccounts: 1, planCounts: { ultra: 1, pro: 0, paid: 0, free: 0, unknown: 0 }, needsReauthCount: 0, lowQuotaCount: 0, exhaustedCount: 0, staleAccountsCount: 0, lastSyncedAt: null, companionOnline: true },
                settings: { timezone: 'Asia/Ho_Chi_Minh' },
                recentAlerts: [],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          if (u.endsWith('/accounts')) {
            return new Response(JSON.stringify({ accounts: [{ id: 'a1', displayName: 'Ultra 1' }] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ devices: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        },
      },
    );
    expect(okRes?.status).toBe(200);
    const okJson = (await okRes!.json()) as { available: boolean; accounts: Array<{ displayName: string }> };
    expect(okJson.available).toBe(true);
    expect(okJson.accounts[0]?.displayName).toBe('Ultra 1');

    // Preserves 409 COMPANION_OFFLINE error status/code from upstream POST /devices/commands
    const cmdOfflineRes = await handleAiCockpitRoutes(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/devices/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commandType: 'connect_google_account' }),
      }),
      new URL('http://127.0.0.1:8787/api/ai-cockpit/devices/commands'),
      env,
      { userId: 'u1', email: 'owner@lifehub.local', displayName: 'Owner', sessionId: 's1' },
      {
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              error: { code: 'COMPANION_OFFLINE', message: 'Windows Companion ngoại tuyến' },
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          ),
      },
    );
    expect(cmdOfflineRes?.status).toBe(409);

    // Public /api/ai-cockpit/sso-start fail-closed check (401 JSON, 302 HTML)
    const ssoJsonUnauth = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/sso-start?returnPath=%2F'),
      env,
    );
    expect(ssoJsonUnauth.status).toBe(401);

    const ssoHtmlUnauth = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/sso-start?returnPath=%2F', {
        headers: { Accept: 'text/html' },
      }),
      env,
    );
    expect(ssoHtmlUnauth.status).toBe(302);
    expect(ssoHtmlUnauth.headers.get('Location')).toBe('/login');
  });

  it('verifies webhook HMAC signature, rejects replay, and defers alerts during quiet hours', async () => {
    const badSig = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/webhook/alert', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Cockpit-Timestamp': String(Math.floor(Date.now() / 1000)),
          'X-AI-Cockpit-Event-Id': 'evt-bad-1',
          'X-AI-Cockpit-Signature': 'deadbeef',
        },
        body: JSON.stringify({ eventId: 'evt-bad-1', title: 'Test', body: 'Test' }),
      }),
      env,
    );
    expect(badSig.status).toBe(401);

    // Ensure owner has quiet hours enabled (22:30 -> 06:30 Asia/Ho_Chi_Minh) and an active push subscription
    const ownerRow = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind('owner@lifehub.local')
      .first<{ id: string }>();
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT OR IGNORE INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, device_name, status, created_at, updated_at)
       VALUES ('sub-ac-1', ?, 'https://push.example.invalid/ep1', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', 'iPhone Test', 'active', ?, ?)`,
    )
      .bind(ownerRow!.id, nowIso, nowIso)
      .run();

    // 23:30 Asia/Ho_Chi_Minh = 16:30 UTC (inside quiet hours)
    const quietNowMs = Date.parse('2026-12-05T16:30:00Z');
    const quietTs = String(Math.floor(quietNowMs / 1000));
    const eventId = 'evt-quiet-1';
    const body = JSON.stringify({
      eventId,
      title: 'Hạn mức thấp',
      body: 'Tài khoản 1 còn 15%',
      handoffPath: '/ai-cockpit',
    });
    const sig = await signWebhook(env.AI_COCKPIT_WEBHOOK_SECRET!, quietTs, eventId, body);

    const deferredRes = await handleAiCockpitWebhook(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/webhook/alert', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Cockpit-Timestamp': quietTs,
          'X-AI-Cockpit-Event-Id': eventId,
          'X-AI-Cockpit-Signature': sig,
        },
        body,
      }),
      new URL('http://127.0.0.1:8787/api/ai-cockpit/webhook/alert'),
      env,
      { nowMs: quietNowMs },
    );
    expect(deferredRes?.status).toBe(200);
    const defJson = (await deferredRes!.json()) as { status: string };
    expect(defJson.status).toBe('deferred');

    // Replay same eventId -> 409
    const replayRes = await handleAiCockpitWebhook(
      new Request('http://127.0.0.1:8787/api/ai-cockpit/webhook/alert', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Cockpit-Timestamp': quietTs,
          'X-AI-Cockpit-Event-Id': eventId,
          'X-AI-Cockpit-Signature': sig,
        },
        body,
      }),
      new URL('http://127.0.0.1:8787/api/ai-cockpit/webhook/alert'),
      env,
      { nowMs: quietNowMs },
    );
    expect(replayRes?.status).toBe(409);

    // Next morning 07:00 VN = 00:00 UTC -> scheduler dispatches deferred alert
    let pushCalled = 0;
    await runSchedulerTick(env, {
      nowUtcMs: Date.parse('2026-12-06T00:00:00Z'),
      fetchFn: async () => {
        pushCalled += 1;
        return new Response(null, { status: 201 });
      },
    });
    expect(pushCalled).toBe(1);
  });
});
