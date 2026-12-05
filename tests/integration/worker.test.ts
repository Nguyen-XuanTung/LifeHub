import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { runSchedulerTick } from '../../src/worker/application/schedulerService';
import type { Env } from '../../src/worker/env';
import worker from '../../src/worker/index';
import { generateAccessKey, hashAccessKey } from '../../src/worker/infrastructure/accessKey';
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

  // Insert sentinel pre-upgrade rows before running 0003 migration
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO users (id, email, display_name, google_sub, created_at, updated_at)
     VALUES ('sentinel-u1', 'sentinel@local', 'Sentinel User', NULL, ?, ?)`,
  )
    .bind(nowIso, nowIso)
    .run();
  await env.DB.prepare(
    `INSERT INTO applications (id, user_id, name, description, url, url_configured, created_at, updated_at)
     VALUES ('sentinel-app1', 'sentinel-u1', 'PreUpgradeApp', 'Sentinel row', 'https://example.com', 1, ?, ?)`,
  )
    .bind(nowIso, nowIso)
    .run();

  await applySqlFile(env.DB, resolve(process.cwd(), 'migrations/0003_tasks_projects_areas.sql'));
  await applySqlFile(env.DB, resolve(process.cwd(), 'migrations/0004_session_key_version.sql'));
  await applySqlFile(env.DB, resolve(process.cwd(), 'migrations/0005_catalog_reconciliation.sql'));
  await applySqlFile(env.DB, resolve(process.cwd(), 'migrations/0006_document_library.sql'));
  await applySqlFile(env.DB, resolve(process.cwd(), 'migrations/0007_ai_cockpit_alerts.sql'));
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

  it('requires all 3 Google OAuth secrets and emits PKCE redirect with no-store headers', async () => {
    const partialEnv: Env = {
      ...env,
      ENVIRONMENT: 'production',
      AUTH_DEV_BYPASS_ENABLED: 'false',
      GOOGLE_CLIENT_ID: '12345.apps.googleusercontent.com',
      OWNER_EMAIL: 'owner@example.com',
    };
    delete partialEnv.GOOGLE_CLIENT_SECRET;

    const partialStatus = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/status'),
      partialEnv,
    );
    expect(partialStatus.status).toBe(200);
    expect(partialStatus.headers.get('Cache-Control')).toBe('no-store');
    expect(await partialStatus.json()).toEqual({
      accessKeyEnabled: false,
      googleOAuthEnabled: false,
      devLoginEnabled: false,
      environment: 'production',
    });

    const fullEnv: Env = {
      ...partialEnv,
      GOOGLE_CLIENT_ID: ' 12345.apps.googleusercontent.com \n',
      GOOGLE_CLIENT_SECRET: ' test-secret-value \n',
      OWNER_EMAIL: ' owner@example.com ',
    };

    const fullStatus = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/status'),
      fullEnv,
    );
    expect(fullStatus.status).toBe(200);
    expect(await fullStatus.json()).toEqual({
      accessKeyEnabled: false,
      googleOAuthEnabled: true,
      devLoginEnabled: false,
      environment: 'production',
    });

    const startRes = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/google/start'),
      fullEnv,
    );
    expect(startRes.status).toBe(302);
    expect(startRes.headers.get('Cache-Control')).toBe('no-store');
    const location = new URL(startRes.headers.get('Location')!);
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.searchParams.get('client_id')).toBe('12345.apps.googleusercontent.com');
    expect(location.searchParams.get('redirect_uri')).toBe(
      'https://lifehub.hanpath.workers.dev/api/auth/google/callback',
    );
    expect(location.searchParams.get('scope')).toBe('openid email profile');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    const oauthCookies = extractCookies(startRes);
    expect(oauthCookies['lh_oauth_state']).toBeTruthy();
    expect(oauthCookies['lh_oauth_nonce']).toBeTruthy();
    expect(oauthCookies['lh_oauth_verifier']).toBeTruthy();
  });

  it('supports personal access key auth, rate limiting, brute-force lockout, session expiry, revocation, and key rotation', async () => {
    const keyV1 = generateAccessKey();
    const hashV1 = await hashAccessKey(keyV1);
    const keyV2 = generateAccessKey();
    const hashV2 = await hashAccessKey(keyV2);

    const noKeyEnv: Env = {
      ...env,
      ENVIRONMENT: 'production',
      AUTH_DEV_BYPASS_ENABLED: 'false',
    };
    delete noKeyEnv.ACCESS_KEY_HASH;

    // Missing ACCESS_KEY_HASH fails closed with 503
    const missingRes = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://lifehub.hanpath.workers.dev',
        },
        body: JSON.stringify({ accessKey: keyV1 }),
      }),
      noKeyEnv,
    );
    expect(missingRes.status).toBe(503);

    const prodEnvV1: Env = {
      ...noKeyEnv,
      ACCESS_KEY_HASH: hashV1,
    };

    // Auth status reflects accessKeyEnabled without requiring Google OAuth
    const statusRes = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/status'),
      prodEnvV1,
    );
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({
      accessKeyEnabled: true,
      googleOAuthEnabled: false,
      devLoginEnabled: false,
      environment: 'production',
    });

    // Cross-origin request is rejected with 403
    const badOrigin = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ accessKey: keyV1 }),
      }),
      prodEnvV1,
    );
    expect(badOrigin.status).toBe(403);

    // Wrong key 5 times from same IP -> 401, 6th -> 429 per-IP rate limit
    for (let i = 0; i < 5; i += 1) {
      const wrong = await worker.fetch(
        new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://lifehub.hanpath.workers.dev',
            'CF-Connecting-IP': '198.51.100.10',
          },
          body: JSON.stringify({ accessKey: 'lh_wrong_access_key_attempt_00000000' }),
        }),
        prodEnvV1,
      );
      expect(wrong.status).toBe(401);
    }

    const rateLimited = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://lifehub.hanpath.workers.dev',
          'CF-Connecting-IP': '198.51.100.10',
        },
        body: JSON.stringify({ accessKey: keyV1 }),
      }),
      prodEnvV1,
    );
    expect(rateLimited.status).toBe(429);
    expect(Number(rateLimited.headers.get('Retry-After'))).toBeGreaterThan(0);

    // 5 more wrong attempts from another IP hit global 10-failure brute-force lockout
    for (let i = 0; i < 5; i += 1) {
      const wrong = await worker.fetch(
        new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://lifehub.hanpath.workers.dev',
            'CF-Connecting-IP': '198.51.100.20',
          },
          body: JSON.stringify({ accessKey: 'lh_wrong_access_key_attempt_00000000' }),
        }),
        prodEnvV1,
      );
      expect(wrong.status).toBe(401);
    }

    const lockedOut = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://lifehub.hanpath.workers.dev',
          'CF-Connecting-IP': '198.51.100.30',
        },
        body: JSON.stringify({ accessKey: keyV1 }),
      }),
      prodEnvV1,
    );
    expect(lockedOut.status).toBe(429);
    expect(Number(lockedOut.headers.get('Retry-After'))).toBeGreaterThan(0);

    // Reset rate_limits to test clean login, session persistence, expiry, logout, revocation, rotation
    await env.DB.prepare("DELETE FROM rate_limits WHERE bucket_key LIKE 'access-key-%'").run();

    // Persistent login (rememberDevice: true)
    const loginPersistent = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://lifehub.hanpath.workers.dev',
          'CF-Connecting-IP': '198.51.100.40',
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
        },
        body: JSON.stringify({ accessKey: keyV1, rememberDevice: true }),
      }),
      prodEnvV1,
    );
    expect(loginPersistent.status).toBe(200);
    const persistentRawCookies = loginPersistent.headers.getSetCookie
      ? loginPersistent.headers.getSetCookie()
      : [];
    const sessionCookieHeader = persistentRawCookies.find((c) => c.startsWith('lh_session=')) ?? '';
    expect(sessionCookieHeader).toContain('HttpOnly');
    expect(sessionCookieHeader).toContain('Secure');
    expect(sessionCookieHeader).toContain('SameSite=Lax');
    expect(sessionCookieHeader).toContain('Max-Age=2592000');

    const persistentCookies = extractCookies(loginPersistent);
    const pSession = persistentCookies['lh_session']!;
    const pCsrf = persistentCookies['lh_csrf']!;

    // Authorized GET passes, CSRF-less POST fails 403
    const authedApps = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/apps', {
        headers: { Cookie: `lh_session=${pSession}; lh_csrf=${pCsrf}` },
      }),
      prodEnvV1,
    );
    expect(authedApps.status).toBe(200);

    const noCsrfPost = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/apps', {
        method: 'POST',
        headers: {
          Cookie: `lh_session=${pSession}; lh_csrf=${pCsrf}`,
          Origin: 'https://lifehub.hanpath.workers.dev',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'ShouldBlockCsrf' }),
      }),
      prodEnvV1,
    );
    expect(noCsrfPost.status).toBe(403);

    // Non-persistent login (rememberDevice: false) omits Max-Age on cookie
    const loginShort = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://lifehub.hanpath.workers.dev',
          'CF-Connecting-IP': '198.51.100.41',
        },
        body: JSON.stringify({ accessKey: keyV1, rememberDevice: false, deviceLabel: 'Phiên ngắn' }),
      }),
      prodEnvV1,
    );
    expect(loginShort.status).toBe(200);
    const shortRawCookies = loginShort.headers.getSetCookie
      ? loginShort.headers.getSetCookie()
      : [];
    const shortSessionHeader = shortRawCookies.find((c) => c.startsWith('lh_session=')) ?? '';
    expect(shortSessionHeader).toContain('HttpOnly');
    expect(shortSessionHeader).not.toContain('Max-Age=');
    const shortCookies = extractCookies(loginShort);

    // Individual session revocation via DELETE /api/auth/sessions/:id
    const sessionsListRes = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/sessions', {
        headers: { Cookie: `lh_session=${pSession}; lh_csrf=${pCsrf}` },
      }),
      prodEnvV1,
    );
    expect(sessionsListRes.status).toBe(200);
    const sessionsData = (await sessionsListRes.json()) as {
      sessions: Array<{ id: string; deviceLabel: string; isCurrent: boolean }>;
    };
    const shortRow = sessionsData.sessions.find((s) => s.deviceLabel === 'Phiên ngắn');
    expect(shortRow).toBeTruthy();

    const revokeRes = await worker.fetch(
      new Request(`https://lifehub.hanpath.workers.dev/api/auth/sessions/${shortRow!.id}`, {
        method: 'DELETE',
        headers: {
          Cookie: `lh_session=${pSession}; lh_csrf=${pCsrf}`,
          'X-CSRF-Token': pCsrf,
          Origin: 'https://lifehub.hanpath.workers.dev',
        },
      }),
      prodEnvV1,
    );
    expect(revokeRes.status).toBe(200);

    const revokedCheck = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/apps', {
        headers: {
          Cookie: `lh_session=${shortCookies['lh_session']!}; lh_csrf=${shortCookies['lh_csrf']!}`,
        },
      }),
      prodEnvV1,
    );
    expect(revokedCheck.status).toBe(401);

    // Key rotation: switching ACCESS_KEY_HASH immediately revokes existing access-key session
    const prodEnvV2: Env = {
      ...noKeyEnv,
      ACCESS_KEY_HASH: hashV2,
    };
    const staleSessionAfterRotate = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/apps', {
        headers: { Cookie: `lh_session=${pSession}; lh_csrf=${pCsrf}` },
      }),
      prodEnvV2,
    );
    expect(staleSessionAfterRotate.status).toBe(401);

    // Old key fails, new key succeeds and preserves owner identity
    const oldKeyAfterRotate = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://lifehub.hanpath.workers.dev',
          'CF-Connecting-IP': '198.51.100.42',
        },
        body: JSON.stringify({ accessKey: keyV1 }),
      }),
      prodEnvV2,
    );
    expect(oldKeyAfterRotate.status).toBe(401);

    const newKeyLogin = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://lifehub.hanpath.workers.dev',
          'CF-Connecting-IP': '198.51.100.42',
        },
        body: JSON.stringify({ accessKey: keyV2, rememberDevice: true }),
      }),
      prodEnvV2,
    );
    expect(newKeyLogin.status).toBe(200);
    const v2Cookies = extractCookies(newKeyLogin);

    // Logout revokes session
    const logoutRes = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/logout', {
        method: 'POST',
        headers: {
          Cookie: `lh_session=${v2Cookies['lh_session']!}; lh_csrf=${v2Cookies['lh_csrf']!}`,
          'X-CSRF-Token': v2Cookies['lh_csrf']!,
          Origin: 'https://lifehub.hanpath.workers.dev',
        },
      }),
      prodEnvV2,
    );
    expect(logoutRes.status).toBe(200);

    const afterLogout = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/apps', {
        headers: {
          Cookie: `lh_session=${v2Cookies['lh_session']!}; lh_csrf=${v2Cookies['lh_csrf']!}`,
        },
      }),
      prodEnvV2,
    );
    expect(afterLogout.status).toBe(401);

    // Session expiration check: login then backdate expires_at in D1 -> 401
    const expLogin = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/access-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://lifehub.hanpath.workers.dev',
          'CF-Connecting-IP': '198.51.100.43',
        },
        body: JSON.stringify({ accessKey: keyV2 }),
      }),
      prodEnvV2,
    );
    expect(expLogin.status).toBe(200);
    const expCookies = extractCookies(expLogin);
    const expMe = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/auth/me', {
        headers: { Cookie: `lh_session=${expCookies['lh_session']!}` },
      }),
      prodEnvV2,
    );
    const expMeBody = (await expMe.json()) as { user: { sessionId: string } };
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
      .bind('2020-01-01T00:00:00.000Z', expMeBody.user.sessionId)
      .run();

    const expiredAccess = await worker.fetch(
      new Request('https://lifehub.hanpath.workers.dev/api/apps', {
        headers: { Cookie: `lh_session=${expCookies['lh_session']!}` },
      }),
      prodEnvV2,
    );
    expect(expiredAccess.status).toBe(401);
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

    // Starter apps are already reconciled automatically on login; calling import-starter again is idempotent (0 duplicates)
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
    expect(starterJson.importedCount).toBe(0);

    const listRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', { headers: authedHeaders() }),
      env,
    );
    const listJson = (await listRes.json()) as {
      apps: Array<{ id: string; name: string; catalogKey?: string | null; url: string | null }>;
    };
    expect(listJson.apps.length).toBe(7);
    const catalogKeys = new Set(listJson.apps.map((a) => a.catalogKey));
    expect(catalogKeys).toEqual(
      new Set([
        'ieltspathway',
        'hanpath',
        'lingowild',
        'systemlab',
        'learnaiwithtung',
        'knowledgeverse',
        'aicockpit',
      ]),
    );
  });

  it('reconciles starter catalog idempotently for legacy accounts, respects edits/archives/deletions, and supports restore-defaults', async () => {
    const nowIso = new Date().toISOString();
    const legacyUserId = 'legacy-reconcile-u1';
    const legacyToken = 'legacy-session-token-1234567890';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(legacyToken));
    const tokenHash = Buffer.from(digest)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, created_at, updated_at)
       VALUES (?, 'legacy@lifehub.local', 'Legacy Owner', ?, ?)`,
    )
      .bind(legacyUserId, nowIso, nowIso)
      .run();

    await env.DB.prepare(
      `INSERT INTO sessions (id, user_id, token_hash, device_label, expires_at, last_seen_at, created_at)
       VALUES ('legacy-sess-1', ?, ?, 'Legacy Device', '2099-01-01T00:00:00.000Z', ?, ?)`,
    )
      .bind(legacyUserId, tokenHash, nowIso, nowIso)
      .run();

    // Legacy user had customized IELTSPathway (missing URL, custom name, no catalog_key) + a custom personal app
    await env.DB.prepare(
      `INSERT INTO applications (id, user_id, name, description, url, url_configured, repo_url, icon_type, icon_value, color, tags_json, is_pinned, sort_order, created_at, updated_at)
       VALUES ('legacy-ielts', ?, 'IELTS của tôi', 'Custom desc', NULL, 0, 'https://github.com/Nguyen-XuanTung/IELTSPathway', 'lucide', 'Sparkles', '#112233', '["custom"]', 1, 0, ?, ?)`,
    )
      .bind(legacyUserId, nowIso, nowIso)
      .run();

    await env.DB.prepare(
      `INSERT INTO applications (id, user_id, name, description, url, url_configured, icon_type, icon_value, color, tags_json, is_pinned, sort_order, created_at, updated_at)
       VALUES ('legacy-custom', ?, 'Wiki riêng', 'Custom wiki', 'https://example.org', 1, 'lucide', 'Globe', '#445566', '[]', 0, 1, ?, ?)`,
    )
      .bind(legacyUserId, nowIso, nowIso)
      .run();

    const legacyCsrf = 'legacy-csrf-token-xyz';
    const legacyHeaders = (extra?: Record<string, string>): HeadersInit => ({
      Cookie: `lh_session=${legacyToken}; lh_csrf=${legacyCsrf}`,
      'X-CSRF-Token': legacyCsrf,
      Origin: 'http://127.0.0.1:8787',
      ...extra,
    });

    // First sync pull reconciles missing 5 official apps (including KnowledgeVerse), backfills IELTSPathway URL + catalogKey, preserves custom name & custom app
    const pull1 = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/sync/pull', { headers: legacyHeaders() }),
      env,
    );
    expect(pull1.status).toBe(200);
    const pull1Data = (await pull1.json()) as {
      applications: Array<{
        id: string;
        name: string;
        url: string | null;
        iconValue: string;
        catalogKey?: string | null;
        isArchived: boolean;
      }>;
    };
    expect(pull1Data.applications.length).toBe(8);

    const reconciledIelts = pull1Data.applications.find((a) => a.id === 'legacy-ielts');
    expect(reconciledIelts?.name).toBe('IELTS của tôi');
    expect(reconciledIelts?.iconValue).toBe('Sparkles');
    expect(reconciledIelts?.url).toBe('https://ielts-pathway.hanpath.workers.dev/');
    expect(reconciledIelts?.catalogKey).toBe('ieltspathway');
    expect(pull1Data.applications.some((a) => a.id === 'legacy-custom' && a.name === 'Wiki riêng')).toBe(true);

    // User archives SystemLab and deletes LingoWild
    const sysLab = pull1Data.applications.find((a) => a.catalogKey === 'systemlab')!;
    const lingo = pull1Data.applications.find((a) => a.catalogKey === 'lingowild')!;

    await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/apps/${sysLab.id}`, {
        method: 'PATCH',
        headers: legacyHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ isArchived: true }),
      }),
      env,
    );
    await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/apps/${lingo.id}`, {
        method: 'DELETE',
        headers: legacyHeaders(),
      }),
      env,
    );

    // Subsequent sync pull MUST respect archive and deletion (must NOT re-create LingoWild)
    const pull2 = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/sync/pull', { headers: legacyHeaders() }),
      env,
    );
    const pull2Data = (await pull2.json()) as {
      applications: Array<{ id: string; catalogKey?: string | null; isArchived: boolean }>;
    };
    expect(pull2Data.applications.length).toBe(7);
    expect(pull2Data.applications.some((a) => a.catalogKey === 'lingowild')).toBe(false);
    expect(pull2Data.applications.find((a) => a.catalogKey === 'systemlab')?.isArchived).toBe(true);

    // Explicit restore-defaults restores ONLY deleted LingoWild without duplicating or overwriting customizations
    const restoreRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps/restore-defaults', {
        method: 'POST',
        headers: legacyHeaders(),
      }),
      env,
    );
    expect(restoreRes.status).toBe(200);
    const restoreJson = (await restoreRes.json()) as { restoredCount: number };
    expect(restoreJson.restoredCount).toBe(1);

    const pull3 = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/sync/pull', { headers: legacyHeaders() }),
      env,
    );
    const pull3Data = (await pull3.json()) as {
      applications: Array<{ id: string; name: string; catalogKey?: string | null; isArchived: boolean }>;
    };
    expect(pull3Data.applications.length).toBe(8);
    expect(pull3Data.applications.some((a) => a.catalogKey === 'lingowild')).toBe(true);
    expect(pull3Data.applications.find((a) => a.id === 'legacy-ielts')?.name).toBe('IELTS của tôi');
    expect(pull3Data.applications.find((a) => a.catalogKey === 'systemlab')?.isArchived).toBe(true);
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

  it('preserves existing rows across 0003 upgrade, protects tasks on project archive/delete, and maintains single-source-of-truth task/reminder/calendar sync', async () => {
    // 1. Verify pre-upgrade sentinel row survived 0003 migration
    const sentinel = await env.DB.prepare('SELECT id, name FROM applications WHERE id = ?')
      .bind('sentinel-app1')
      .first<{ id: string; name: string }>();
    expect(sentinel?.name).toBe('PreUpgradeApp');

    // 2. Starter areas & projects import
    const starterRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/tasks/import-starter', {
        method: 'POST',
        headers: authedHeaders(),
      }),
      env,
    );
    expect(starterRes.status).toBe(200);
    const starterJson = (await starterRes.json()) as {
      createdAreas: number;
      createdProjects: number;
    };
    expect(starterJson.createdAreas).toBeGreaterThanOrEqual(3);
    expect(starterJson.createdProjects).toBeGreaterThanOrEqual(3);

    // 3. Create Area, Project, Task linked to Project; archive & delete Project preserves Task
    const areaRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/areas', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: 'Nghiên cứu thử nghiệm' }),
      }),
      env,
    );
    expect(areaRes.status).toBe(201);
    const { area } = (await areaRes.json()) as { area: { id: string } };

    const projRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/projects', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ areaId: area.id, name: 'Dự án thử nghiệm' }),
      }),
      env,
    );
    expect(projRes.status).toBe(201);
    const { project } = (await projRes.json()) as { project: { id: string } };

    const taskRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/tasks', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Viết bài kiểm thử tích hợp',
          projectId: project.id,
          dueDate: '2026-12-10',
          dueTime: '18:00',
          priority: 'high',
          createReminder: true,
          createCalendarEvent: true,
          subtasks: [{ title: 'Bước 1: Chuẩn bị' }],
        }),
      }),
      env,
    );
    expect(taskRes.status).toBe(201);
    const { task } = (await taskRes.json()) as {
      task: {
        id: string;
        reminderId: string | null;
        calendarEventId: string | null;
        subtasks: Array<{ id: string; isCompleted: boolean }>;
      };
    };
    expect(task.reminderId).toBeTruthy();
    expect(task.calendarEventId).toBeTruthy();
    expect(task.subtasks).toHaveLength(1);

    // Archive project -> task preserved
    const archRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: 'archived' }),
      }),
      env,
    );
    expect(archRes.status).toBe(200);

    // Delete project -> task still exists with projectId=null
    const delProjRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/projects/${project.id}`, {
        method: 'DELETE',
        headers: authedHeaders(),
      }),
      env,
    );
    expect(delProjRes.status).toBe(200);
    const afterProjDel = await env.DB.prepare('SELECT id, project_id FROM tasks WHERE id = ?')
      .bind(task.id)
      .first<{ id: string; project_id: string | null }>();
    expect(afterProjDel?.id).toBe(task.id);
    expect(afterProjDel?.project_id).toBeNull();

    // 4. PATCH task title & dueTime -> updates in place, no duplicate reminders or events
    const patchRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/tasks/${task.id}`, {
        method: 'PATCH',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Viết bài kiểm thử đã cập nhật',
          dueTime: '19:30',
          syncReminder: true,
          syncCalendarEvent: true,
        }),
      }),
      env,
    );
    expect(patchRes.status).toBe(200);
    const remCountRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM reminders WHERE task_id = ?')
      .bind(task.id)
      .first<{ cnt: number }>();
    const evCountRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM calendar_events WHERE task_id = ?')
      .bind(task.id)
      .first<{ cnt: number }>();
    expect(remCountRow?.cnt).toBe(1);
    expect(evCountRow?.cnt).toBe(1);

    // 5. Complete non-recurring task -> disables linked reminder & completes event
    const compRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/tasks/${task.id}/complete`, {
        method: 'POST',
        headers: authedHeaders(),
      }),
      env,
    );
    expect(compRes.status).toBe(200);
    const remAfterComp = await env.DB.prepare(
      'SELECT is_enabled, status, next_run_utc FROM reminders WHERE id = ?',
    )
      .bind(task.reminderId)
      .first<{ is_enabled: number; status: string; next_run_utc: string | null }>();
    expect(remAfterComp?.is_enabled).toBe(0);
    expect(remAfterComp?.status).toBe('completed');
    expect(remAfterComp?.next_run_utc).toBeNull();

    const evAfterComp = await env.DB.prepare('SELECT status FROM calendar_events WHERE id = ?')
      .bind(task.calendarEventId)
      .first<{ status: string }>();
    expect(evAfterComp?.status).toBe('completed');

    // Verify occurrence handoff includes task details when reminder occurrence exists
    const remRowOwner = await env.DB.prepare('SELECT user_id FROM reminders WHERE id = ?')
      .bind(task.reminderId)
      .first<{ user_id: string }>();
    const occId = 'occ-task-handoff-1';
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO reminder_occurrences (id, user_id, reminder_id, idempotency_key, scheduled_for_utc, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, 'sent', ?, ?)`,
    )
      .bind(occId, remRowOwner!.user_id, task.reminderId, `${task.reminderId}:test`, nowIso, nowIso, nowIso)
      .run();

    const occRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/reminders/occurrences/${occId}`, {
        headers: authedHeaders(),
      }),
      env,
    );
    expect(occRes.status).toBe(200);
    const occJson = (await occRes.json()) as { task?: { id: string } | null };
    expect(occJson.task?.id).toBe(task.id);

    // 6. Recurring daily task completion advances dueDate & keeps reminder enabled
    const recRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/tasks', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Ôn từ vựng hằng ngày',
          dueDate: '2026-12-10',
          dueTime: '08:00',
          recurrenceKind: 'daily',
          createReminder: true,
        }),
      }),
      env,
    );
    expect(recRes.status).toBe(201);
    const { task: recTask } = (await recRes.json()) as {
      task: { id: string; dueDate: string; reminderId: string };
    };
    const recCompRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/tasks/${recTask.id}/complete`, {
        method: 'POST',
        headers: authedHeaders(),
      }),
      env,
    );
    const recCompJson = (await recCompRes.json()) as {
      task: { status: string; dueDate: string };
      advancedRecurring: boolean;
    };
    expect(recCompJson.advancedRecurring).toBe(true);
    expect(recCompJson.task.status).toBe('todo');
    expect(recCompJson.task.dueDate >= '2026-12-11').toBe(true);

    // 7. Delete non-recurring task cleans linked reminder & event
    const delTaskRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/tasks/${task.id}`, {
        method: 'DELETE',
        headers: authedHeaders(),
      }),
      env,
    );
    expect(delTaskRes.status).toBe(200);
    const remGone = await env.DB.prepare('SELECT id FROM reminders WHERE id = ?')
      .bind(task.reminderId)
      .first();
    const evGone = await env.DB.prepare('SELECT id FROM calendar_events WHERE id = ?')
      .bind(task.calendarEventId)
      .first();
    expect(remGone).toBeNull();
    expect(evGone).toBeNull();

    // 8. Sync push task conflict & backup export/import includes tasks
    const syncRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/sync/push', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          mutations: [
            {
              mutationId: 'mut-task-conflict-1',
              entityType: 'task',
              operation: 'upsert',
              entityId: recTask.id,
              baseVersion: 9999,
              payload: { title: 'Conflicting Edit' },
              clientTimestamp: nowIso,
            },
          ],
        }),
      }),
      env,
    );
    const syncJson = (await syncRes.json()) as { conflicts: unknown[] };
    expect(syncJson.conflicts).toHaveLength(1);

    const exportTasksRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/backup/export', { headers: authedHeaders() }),
      env,
    );
    const exportTasksJson = (await exportTasksRes.json()) as {
      data: { tasks: unknown[]; areas: unknown[]; projects: unknown[] };
    };
    expect(exportTasksJson.data.tasks.length).toBeGreaterThanOrEqual(1);
    expect(exportTasksJson.data.areas.length).toBeGreaterThanOrEqual(1);
    expect(exportTasksJson.data.projects.length).toBeGreaterThanOrEqual(1);
  });

  it('supports full Document Library lifecycle, collections, safety rules, sync, associations, import/export and security', async () => {
    // 1. Auth fail-closed & CSRF check on Document endpoints
    const unauthDocs = await worker.fetch(new Request('http://127.0.0.1:8787/api/documents'), env);
    expect(unauthDocs.status).toBe(401);

    const noCsrfDoc = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/documents', {
        method: 'POST',
        headers: {
          Cookie: `lh_session=${sessionCookie}; lh_csrf=${csrfToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'NoCsrf', url: 'https://example.com/a.pdf' }),
      }),
      env,
    );
    expect(noCsrfDoc.status).toBe(403);

    // 2. Security regression: reject javascript:/data:/file: URLs across create & import
    for (const badUrl of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd']) {
      const badRes = await worker.fetch(
        new Request('http://127.0.0.1:8787/api/documents', {
          method: 'POST',
          headers: authedHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ title: 'Bad', url: badUrl }),
        }),
        env,
      );
      expect(badRes.status).toBe(400);
    }

    // 3. Collection CRUD, nested subfolder, and cycle prevention
    const colParentRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/document-collections', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: 'Đại học',
          iconValue: 'GraduationCap',
          color: '#2563EB',
          isPinned: true,
        }),
      }),
      env,
    );
    expect(colParentRes.status).toBe(201);
    const { collection: colParent } = (await colParentRes.json()) as {
      collection: { id: string; version: number };
    };

    const colChildRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/document-collections', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: 'Kiến trúc phần mềm',
          parentId: colParent.id,
        }),
      }),
      env,
    );
    expect(colChildRes.status).toBe(201);
    const { collection: colChild } = (await colChildRes.json()) as {
      collection: { id: string };
    };

    // Moving parent inside child must be rejected with 400 COLLECTION_CYCLE
    const cycleRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/document-collections/${colParent.id}`, {
        method: 'PATCH',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ parentId: colChild.id }),
      }),
      env,
    );
    expect(cycleRes.status).toBe(400);

    // 4. Document CRUD, auto type detection, duplicate detection vs same-title distinct URL, tags, open count
    const driveDocRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/documents', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Đề thi',
          url: 'https://drive.google.com/drive/u/0/folders/1SoftwareArchFolder?usp=sharing',
          collectionId: colChild.id,
          tags: ['OnThi', 'KienTruc'],
          isPinned: true,
        }),
      }),
      env,
    );
    expect(driveDocRes.status).toBe(201);
    const { document: driveDoc } = (await driveDocRes.json()) as {
      document: { id: string; docType: string; tags: string[]; version: number };
    };
    expect(driveDoc.docType).toBe('gdrive_folder');
    expect(driveDoc.tags).toEqual(['onthi', 'kientruc']);

    // Normalized duplicate detection warns for canonical match, while distinct URL with same title is clean
    const dupCheckRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/documents/check-duplicate', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          url: 'https://drive.google.com/drive/folders/1SoftwareArchFolder?utm_source=share',
        }),
      }),
      env,
    );
    expect(dupCheckRes.status).toBe(200);
    const dupCheck = (await dupCheckRes.json()) as { isDuplicate: boolean; matches: unknown[] };
    expect(dupCheck.isDuplicate).toBe(true);
    expect(dupCheck.matches).toHaveLength(1);

    const sameTitleDifferentUrlRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/documents', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Đề thi',
          url: 'https://example.com/midterm-architecture.pdf',
          collectionId: colChild.id,
        }),
      }),
      env,
    );
    expect(sameTitleDifferentUrlRes.status).toBe(201);
    const secondDocJson = (await sameTitleDifferentUrlRes.json()) as {
      document: { id: string; docType: string };
      duplicateMatches: unknown[];
    };
    expect(secondDocJson.document.docType).toBe('pdf');
    expect(secondDocJson.duplicateMatches).toHaveLength(0);

    // Open document increments open_count
    const openRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/documents/${driveDoc.id}/open`, {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: '{}',
      }),
      env,
    );
    expect(openRes.status).toBe(200);
    const openJson = (await openRes.json()) as { openCount: number };
    expect(openJson.openCount).toBe(1);

    // 5. Task + Reminder + Occurrence document associations
    const taskAssocRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/tasks', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Ôn thi kiến trúc phần mềm',
          status: 'todo',
          documentIds: [driveDoc.id, secondDocJson.document.id],
        }),
      }),
      env,
    );
    expect(taskAssocRes.status).toBe(201);
    const { task: assocTask } = (await taskAssocRes.json()) as { task: { id: string } };
    const assocListRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/document-associations?entityType=task&entityId=${assocTask.id}`, {
        headers: authedHeaders(),
      }),
      env,
    );
    const assocListJson = (await assocListRes.json()) as { associations: unknown[] };
    expect(assocListJson.associations).toHaveLength(2);

    const docRemRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/reminders', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Đọc slide kiến trúc',
          scheduleKind: 'daily',
          localTime: '20:00',
          startDate: '2026-12-05',
          documentId: driveDoc.id,
        }),
      }),
      env,
    );
    expect(docRemRes.status).toBe(201);

    // 6. Soft delete -> Restore -> Permanent delete with tombstone & Incremental Sync + Conflict
    const trashRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/documents/${secondDocJson.document.id}`, {
        method: 'DELETE',
        headers: authedHeaders(),
      }),
      env,
    );
    expect(trashRes.status).toBe(200);

    const restoreRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/documents/${secondDocJson.document.id}/restore`, {
        method: 'POST',
        headers: authedHeaders(),
      }),
      env,
    );
    expect(restoreRes.status).toBe(200);

    const conflictSyncRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/sync/push', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          mutations: [
            {
              mutationId: 'mut-doc-conflict-1',
              entityType: 'document',
              operation: 'upsert',
              entityId: driveDoc.id,
              baseVersion: 9999,
              payload: { title: 'Stale Device Edit' },
              clientTimestamp: new Date().toISOString(),
            },
          ],
        }),
      }),
      env,
    );
    const conflictSyncJson = (await conflictSyncRes.json()) as { conflicts: unknown[] };
    expect(conflictSyncJson.conflicts).toHaveLength(1);

    // Permanent delete without confirm in bulk -> 400; single ?permanent=true -> 200 + tombstone
    const unconfirmedBulk = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/documents/bulk', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          documentIds: [secondDocJson.document.id],
          action: 'permanent_delete',
        }),
      }),
      env,
    );
    expect(unconfirmedBulk.status).toBe(400);

    const permDelRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/documents/${secondDocJson.document.id}?permanent=true`, {
        method: 'DELETE',
        headers: authedHeaders(),
      }),
      env,
    );
    expect(permDelRes.status).toBe(200);

    const pullRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/sync/pull?since=2020-01-01T00:00:00.000Z', {
        headers: authedHeaders(),
      }),
      env,
    );
    const pullJson = (await pullRes.json()) as {
      tombstones: Array<{ entityId: string }>;
      documents: unknown[];
    };
    expect(pullJson.tombstones.some((t) => t.entityId === secondDocJson.document.id)).toBe(true);

    // 7. Export, Import Preview, Safe Import (skip vs update), and Safe Collection Delete (move_to_root)
    const expDocsRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/documents/export', { headers: authedHeaders() }),
      env,
    );
    expect(expDocsRes.status).toBe(200);
    const exported = (await expDocsRes.json()) as {
      schemaVersion: string;
      data: { collections: unknown[]; documents: unknown[] };
    };
    expect(exported.schemaVersion).toBe('lifehub-documents/v1');

    const previewRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/documents/import/preview', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(exported),
      }),
      env,
    );
    const previewJson = (await previewRes.json()) as {
      preview: { duplicateDocuments: number };
    };
    expect(previewJson.preview.duplicateDocuments).toBeGreaterThanOrEqual(1);

    // Safe delete colChild moves driveDoc safely to root (collection_id = NULL) rather than deleting it
    const safeDelCol = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/document-collections/${colChild.id}`, {
        method: 'DELETE',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ mode: 'move_to_root' }),
      }),
      env,
    );
    expect(safeDelCol.status).toBe(200);
    const survivingDoc = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/documents/${driveDoc.id}`, { headers: authedHeaders() }),
      env,
    );
    expect(survivingDoc.status).toBe(200);
    const survivingJson = (await survivingDoc.json()) as {
      document: { collectionId: string | null; deletedAt: string | null };
    };
    expect(survivingJson.document.collectionId).toBeNull();
    expect(survivingJson.document.deletedAt).toBeNull();

    // Verify pre-upgrade sentinel rows were untouched by migration 0006
    const sentinel = await env.DB.prepare('SELECT name FROM applications WHERE id = ?')
      .bind('sentinel-app1')
      .first<{ name: string }>();
    expect(sentinel?.name).toBe('PreUpgradeApp');
  }, 15_000);

  it('integrates KnowledgeVerse idempotently across v2 legacy upgrades, shortcuts, goals, reminders, focus, analytics, backup and sync', async () => {
    const appsRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', { headers: authedHeaders() }),
      env,
    );
    expect(appsRes.status).toBe(200);
    const { apps } = (await appsRes.json()) as {
      apps: Array<{
        id: string;
        catalogKey: string | null;
        name: string;
        url: string | null;
        iconType: string;
        iconValue: string;
        color: string;
        version: number;
        shortcuts?: Array<{ id: string; label: string; pathOrUrl: string; sortOrder: number }>;
      }>;
    };

    const kv = apps.find((a) => a.catalogKey === 'knowledgeverse');
    expect(kv).toBeTruthy();
    expect(kv?.url).toBe('https://knowledgeverse.hanpath.workers.dev/');
    expect(kv?.iconType).toBe('favicon');
    expect(kv?.iconValue).toBe('https://knowledgeverse.hanpath.workers.dev/icons/logo.svg');
    expect(kv?.color).toBe('#1D4ED8');
    expect((kv?.shortcuts ?? []).length).toBeGreaterThanOrEqual(11);
    expect(kv?.shortcuts?.some((s) => s.pathOrUrl === '/labs')).toBe(true);
    expect(kv?.shortcuts?.some((s) => s.pathOrUrl === '/maps')).toBe(true);

    // Duplicate app URL creation returns 409 DUPLICATE_APP_URL
    const dupAppRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: 'KnowledgeVerse Duplicate',
          url: 'https://knowledgeverse.hanpath.workers.dev',
        }),
      }),
      env,
    );
    expect(dupAppRes.status).toBe(409);

    // Shortcut edit + reorder
    const videoSc = kv!.shortcuts!.find((s) => s.pathOrUrl === '/videos')!;
    const editScRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/shortcuts/${videoSc.id}`, {
        method: 'PATCH',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ label: 'Video tuyển chọn' }),
      }),
      env,
    );
    expect(editScRes.status).toBe(200);

    const reversedScIds = [...kv!.shortcuts!].reverse().map((s) => s.id);
    const reorderScRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/apps/${kv!.id}/shortcuts/reorder`, {
        method: 'PUT',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ orderedIds: reversedScIds }),
      }),
      env,
    );
    expect(reorderScRes.status).toBe(200);

    // Goal create, PATCH edit/pause, manual check-in + Focus + Reminder with shortcutId + Document link + Analytics
    const goalRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/goals', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          appId: kv!.id,
          title: 'Đọc một bài mới mỗi ngày',
          periodType: 'daily',
          targetCount: 1,
          unit: 'bài',
        }),
      }),
      env,
    );
    expect(goalRes.status).toBe(201);
    const { goal: kvGoal } = (await goalRes.json()) as { goal: { id: string } };

    const goalPatchRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/goals/${kvGoal.id}`, {
        method: 'PATCH',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ targetCount: 2, isActive: false }),
      }),
      env,
    );
    expect(goalPatchRes.status).toBe(200);
    const { goal: patchedGoal } = (await goalPatchRes.json()) as {
      goal: { targetCount: number; isActive: boolean; title: string };
    };
    expect(patchedGoal.targetCount).toBe(2);
    expect(patchedGoal.isActive).toBe(false);
    expect(patchedGoal.title).toBe('Đọc một bài mới mỗi ngày');

    await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/goals/${kvGoal.id}/checkin`, {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ countDelta: 1 }),
      }),
      env,
    );

    const remRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/reminders', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          appId: kv!.id,
          shortcutId: videoSc.id,
          title: 'Đến giờ khám phá một kiến thức mới',
          scheduleKind: 'daily',
          localTime: '08:00',
          startDate: '2026-12-05',
        }),
      }),
      env,
    );
    expect(remRes.status).toBe(201);
    const { reminder: kvRem } = (await remRes.json()) as {
      reminder: { id: string; shortcutId: string | null };
    };
    expect(kvRem.shortcutId).toBe(videoSc.id);

    // Verify occurrence handoff resolves the KnowledgeVerse app & shortcut
    const nowIso = new Date().toISOString();
    const occId = 'occ-kv-handoff-1';
    await env.DB.prepare(
      `INSERT INTO reminder_occurrences (id, user_id, reminder_id, idempotency_key, scheduled_for_utc, status, expires_at, created_at)
       VALUES (?, (SELECT id FROM users WHERE email = 'owner@lifehub.local'), ?, 'kv-handoff-idem-1', ?, 'pending', '2099-01-01T00:00:00.000Z', ?)`,
    )
      .bind(occId, kvRem.id, nowIso, nowIso)
      .run();

    const handoffRes = await worker.fetch(
      new Request(`http://127.0.0.1:8787/api/reminders/occurrences/${occId}`, {
        headers: authedHeaders(),
      }),
      env,
    );
    expect(handoffRes.status).toBe(200);
    const handoffJson = (await handoffRes.json()) as {
      app: { id: string } | null;
      shortcut: { id: string; pathOrUrl: string } | null;
    };
    expect(handoffJson.app?.id).toBe(kv!.id);
    expect(handoffJson.shortcut?.pathOrUrl).toBe('/videos');

    // Save KnowledgeVerse lesson document + completed task + completed focus session -> Analytics reflects counts cleanly
    const kvDocRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/documents', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          title: 'Bài học les-02-01',
          url: 'https://knowledgeverse.hanpath.workers.dev/lesson/les-02-01',
        }),
      }),
      env,
    );
    expect(kvDocRes.status).toBe(201);

    const analyticsRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/analytics/summary', { headers: authedHeaders() }),
      env,
    );
    expect(analyticsRes.status).toBe(200);
    const analyticsJson = (await analyticsRes.json()) as {
      summary: { topApps: Array<{ appId: string; savedDocumentsCount: number; goalCheckinsCount: number }> };
    };
    const kvStat = analyticsJson.summary.topApps.find((s) => s.appId === kv!.id);
    expect(kvStat?.savedDocumentsCount).toBe(1);
    expect(kvStat?.goalCheckinsCount).toBe(1);

    // Backup export + import skips duplicates and preserves favicon iconType
    const exportRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/backup/export', { headers: authedHeaders() }),
      env,
    );
    expect(exportRes.status).toBe(200);
    const backup = (await exportRes.json()) as {
      schemaVersion: string;
      data: { applications: Array<{ catalogKey?: string | null; iconType: string }> };
    };
    const exportedKv = backup.data.applications.find((a) => a.catalogKey === 'knowledgeverse');
    expect(exportedKv?.iconType).toBe('favicon');

    const importRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/backup/import', {
        method: 'POST',
        headers: authedHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(backup),
      }),
      env,
    );
    expect(importRes.status).toBe(200);

    const appsAfterBackupRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', { headers: authedHeaders() }),
      env,
    );
    const appsAfterBackup = (await appsAfterBackupRes.json()) as {
      apps: Array<{ catalogKey?: string | null }>;
    };
    expect(appsAfterBackup.apps.filter((a) => a.catalogKey === 'knowledgeverse')).toHaveLength(1);

    // Simulate legacy v2 user upgrading to v3: keeps custom apps & order, adds ONLY missing KnowledgeVerse without touching custom edits
    const v2UserId = 'legacy-v2-upgrade-user';
    const v2Token = 'legacy-v2-session-token-abcdef123456';
    const v2Digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v2Token));
    const v2Hash = Buffer.from(v2Digest)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, created_at, updated_at) VALUES (?, 'v2@lifehub.local', 'V2 User', ?, ?)`,
    )
      .bind(v2UserId, nowIso, nowIso)
      .run();
    await env.DB.prepare(
      `INSERT INTO sessions (id, user_id, token_hash, device_label, expires_at, last_seen_at, created_at) VALUES ('v2-sess', ?, ?, 'V2 Browser', '2099-01-01T00:00:00.000Z', ?, ?)`,
    )
      .bind(v2UserId, v2Hash, nowIso, nowIso)
      .run();

    // Seed all 5 v2 catalog apps with user customization & v2 catalog_sync_state
    const v2Keys = [
      ['ieltspathway', 'IELTSPathway Tùy chỉnh', 'https://ielts-pathway.hanpath.workers.dev/', 0],
      ['hanpath', 'HanPath', 'https://hanpath.hanpath.workers.dev/', 1],
      ['lingowild', 'LingoWild', 'https://nguyen-xuantung.github.io/Pokemon/', 2],
      ['systemlab', 'SystemLab', 'https://nguyen-xuantung.github.io/SystemLab/', 3],
      ['learnaiwithtung', 'Học AI with Tùng', 'https://nguyen-xuantung.github.io/LearnAIWithTung/', 4],
    ] as const;
    for (const [k, name, url, sortOrd] of v2Keys) {
      await env.DB.prepare(
        `INSERT INTO applications (id, user_id, catalog_key, name, url, url_configured, icon_type, icon_value, color, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, 'lucide', 'Star', '#123456', ?, ?, ?)`,
      )
        .bind(`v2-${k}`, v2UserId, k, name, url, sortOrd, nowIso, nowIso)
        .run();
      await env.DB.prepare(
        `INSERT INTO catalog_sync_state (user_id, catalog_key, catalog_version, status, updated_at) VALUES (?, ?, 2, 'active', ?)`,
      )
        .bind(v2UserId, k, nowIso)
        .run();
    }

    const v2Headers = {
      Cookie: `lh_session=${v2Token}; lh_csrf=v2-csrf`,
      'X-CSRF-Token': 'v2-csrf',
      Origin: 'http://127.0.0.1:8787',
    };
    const v2AppsRes = await worker.fetch(
      new Request('http://127.0.0.1:8787/api/apps', { headers: v2Headers }),
      env,
    );
    expect(v2AppsRes.status).toBe(200);
    const v2AppsJson = (await v2AppsRes.json()) as {
      apps: Array<{ catalogKey: string | null; name: string; color: string; sortOrder: number }>;
    };
    expect(v2AppsJson.apps).toHaveLength(7);
    const keptIelts = v2AppsJson.apps.find((a) => a.catalogKey === 'ieltspathway');
    expect(keptIelts?.name).toBe('IELTSPathway Tùy chỉnh');
    expect(keptIelts?.color).toBe('#123456');
    expect(keptIelts?.sortOrder).toBe(0);
    const reconciledKv = v2AppsJson.apps.find((a) => a.catalogKey === 'knowledgeverse');
    expect(reconciledKv?.name).toBe('KnowledgeVerse');
    expect(reconciledKv?.sortOrder).toBe(5);
    const reconciledAc = v2AppsJson.apps.find((a) => a.catalogKey === 'aicockpit');
    expect(reconciledAc?.name).toBe('AI Cockpit');
    expect(reconciledAc?.sortOrder).toBe(6);
  }, 15_000);
});
