import { computeAccessKeyFingerprint } from '../infrastructure/accessKey';
import { base64UrlEncode } from '../infrastructure/webPush';
import type { AuthenticatedContext, Env } from '../env';

export const SESSION_COOKIE_NAME = 'lh_session';
export const CSRF_COOKIE_NAME = 'lh_csrf';
export const PERSISTENT_SESSION_TTL_SECONDS = 30 * 24 * 3600; // 30 days
export const SHORT_SESSION_TTL_SECONDS = 12 * 3600; // 12 hours

function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateRandomToken(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return base64UrlEncode(bytes);
}

export async function sha256Base64Url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return base64UrlEncode(new Uint8Array(digest));
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(value);
      } catch {
        result[key] = value;
      }
    }
  }
  return result;
}

export function buildCookieString(params: {
  name: string;
  value: string;
  maxAgeSeconds?: number | undefined;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: 'Lax' | 'Strict';
}): string {
  const parts = [
    `${params.name}=${encodeURIComponent(params.value)}`,
    'Path=/',
    `SameSite=${params.sameSite ?? 'Lax'}`,
  ];
  if (typeof params.maxAgeSeconds === 'number') {
    parts.push(`Max-Age=${params.maxAgeSeconds}`);
  }
  if (params.httpOnly) parts.push('HttpOnly');
  if (params.secure) parts.push('Secure');
  return parts.join('; ');
}

export async function createSessionCookies(params: {
  db: D1Database;
  userId: string;
  deviceLabel: string;
  userAgent: string;
  ipHint: string;
  isHttps: boolean;
  rememberDevice?: boolean;
  authKeyFp?: string | null;
}): Promise<{ sessionId: string; setCookies: string[] }> {
  const remember = params.rememberDevice ?? true;
  const ttlSeconds = remember ? PERSISTENT_SESSION_TTL_SECONDS : SHORT_SESSION_TTL_SECONDS;
  const rawSessionToken = generateRandomToken(32);
  const csrfToken = generateRandomToken(24);
  const tokenHash = await sha256Base64Url(rawSessionToken);
  const sessionId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  await params.db
    .prepare(
      `INSERT INTO sessions (id, user_id, token_hash, device_label, user_agent, ip_hint, expires_at, last_seen_at, created_at, auth_key_fp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      sessionId,
      params.userId,
      tokenHash,
      params.deviceLabel.slice(0, 80),
      params.userAgent.slice(0, 180),
      params.ipHint.slice(0, 48),
      expiresAt,
      nowIso,
      nowIso,
      params.authKeyFp ?? null,
    )
    .run();

  const cookieMaxAge = remember ? ttlSeconds : undefined;

  return {
    sessionId,
    setCookies: [
      buildCookieString({
        name: SESSION_COOKIE_NAME,
        value: rawSessionToken,
        maxAgeSeconds: cookieMaxAge,
        httpOnly: true,
        secure: params.isHttps,
        sameSite: 'Lax',
      }),
      buildCookieString({
        name: CSRF_COOKIE_NAME,
        value: csrfToken,
        maxAgeSeconds: cookieMaxAge,
        httpOnly: false,
        secure: params.isHttps,
        sameSite: 'Lax',
      }),
    ],
  };
}

export function clearSessionCookies(isHttps: boolean): string[] {
  return [
    buildCookieString({
      name: SESSION_COOKIE_NAME,
      value: '',
      maxAgeSeconds: 0,
      httpOnly: true,
      secure: isHttps,
    }),
    buildCookieString({
      name: CSRF_COOKIE_NAME,
      value: '',
      maxAgeSeconds: 0,
      httpOnly: false,
      secure: isHttps,
    }),
  ];
}

export async function authenticateRequest(
  request: Request,
  env: Env,
): Promise<AuthenticatedContext | null> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = await sha256Base64Url(rawToken);
  const nowIso = new Date().toISOString();

  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.user_id, s.auth_key_fp, u.email, u.display_name
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
  )
    .bind(tokenHash, nowIso)
    .first<{
      session_id: string;
      user_id: string;
      auth_key_fp: string | null;
      email: string;
      display_name: string;
    }>();

  if (!row) return null;

  if (row.auth_key_fp) {
    const currentFp = await computeAccessKeyFingerprint(env);
    if (!currentFp || !timingSafeEqualStrings(row.auth_key_fp, currentFp)) {
      await env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
        .bind(nowIso, row.session_id)
        .run();
      return null;
    }
  }

  return {
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name,
    sessionId: row.session_id,
  };
}

export function verifyCsrfAndOrigin(request: Request, requestUrl: URL): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const origin = request.headers.get('Origin');
  if (origin && origin !== requestUrl.origin) {
    return false;
  }

  const cookies = parseCookies(request.headers.get('Cookie'));
  const cookieCsrf = cookies[CSRF_COOKIE_NAME];
  const headerCsrf = request.headers.get('X-CSRF-Token');
  if (!cookieCsrf || !headerCsrf || !timingSafeEqualStrings(cookieCsrf, headerCsrf)) {
    return false;
  }
  return true;
}

export function isLocalDevBypassAllowed(requestUrl: URL, env: Env): boolean {
  const host = requestUrl.hostname.toLowerCase();
  const isLocalHost = host === 'localhost' || host === '127.0.0.1';
  return (
    env.ENVIRONMENT === 'development' &&
    env.AUTH_DEV_BYPASS_ENABLED === 'true' &&
    isLocalHost
  );
}
