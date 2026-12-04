import { z } from 'zod';
import type { AuthenticatedContext, Env } from '../env';
import {
  handleGoogleAuthCallback,
  handleGoogleAuthStart,
  isGoogleOAuthConfigured,
} from '../infrastructure/googleOidc';
import {
  clearSessionCookies,
  createSessionCookies,
  isLocalDevBypassAllowed,
  sha256Base64Url,
} from '../middleware/auth';
import { checkRateLimit } from '../middleware/rateLimit';
import { errorResponse, jsonResponse } from '../middleware/securityHeaders';

const PAIR_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function generatePairingCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let code = '';
  for (let i = 0; i < 8; i += 1) {
    code += PAIR_ALPHABET[bytes[i]! % PAIR_ALPHABET.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export async function handlePublicAuthRoutes(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response | null> {
  if (url.pathname === '/api/auth/status' && request.method === 'GET') {
    return jsonResponse({
      googleOAuthEnabled: isGoogleOAuthConfigured(env),
      devLoginEnabled: isLocalDevBypassAllowed(url, env),
      environment: env.ENVIRONMENT ?? 'production',
    });
  }

  if (url.pathname === '/api/auth/google/start' && request.method === 'GET') {
    return handleGoogleAuthStart(url, env);
  }

  if (url.pathname === '/api/auth/google/callback' && request.method === 'GET') {
    return handleGoogleAuthCallback(request, url, env);
  }

  if (url.pathname === '/api/auth/dev-login' && request.method === 'POST') {
    if (!isLocalDevBypassAllowed(url, env)) {
      return errorResponse('DEV_LOGIN_DISABLED', 'Đăng nhập phát triển chỉ khả dụng ở localhost', 403);
    }

    const email = (env.OWNER_EMAIL || 'owner@lifehub.local').trim().toLowerCase();
    const nowIso = new Date().toISOString();

    let user = await env.DB.prepare('SELECT id, email, display_name FROM users WHERE email = ?')
      .bind(email)
      .first<{ id: string; email: string; display_name: string }>();

    if (!user) {
      const userId = crypto.randomUUID();
      await env.DB.prepare(
        'INSERT INTO users (id, email, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(userId, email, 'Chủ sở hữu LifeHub', nowIso, nowIso)
        .run();
      await env.DB.prepare(
        'INSERT OR IGNORE INTO user_settings (user_id, timezone, updated_at) VALUES (?, ?, ?)',
      )
        .bind(userId, env.DEFAULT_TIMEZONE ?? 'Asia/Ho_Chi_Minh', nowIso)
        .run();
      user = { id: userId, email, display_name: 'Chủ sở hữu LifeHub' };
    }

    const { setCookies } = await createSessionCookies({
      db: env.DB,
      userId: user.id,
      deviceLabel: 'Local Dev Browser',
      userAgent: request.headers.get('User-Agent') ?? '',
      ipHint: '127.0.0.1',
      isHttps: url.protocol === 'https:',
    });

    const headers = new Headers();
    for (const c of setCookies) headers.append('Set-Cookie', c);
    return jsonResponse(
      { user: { id: user.id, email: user.email, displayName: user.display_name } },
      200,
      headers,
    );
  }

  if (url.pathname === '/api/auth/pair/redeem' && request.method === 'POST') {
    const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    const rl = await checkRateLimit(env.DB, `pair-redeem:${ip}`, 5, 15 * 60_000);
    if (!rl.allowed) {
      return errorResponse('RATE_LIMITED', 'Thử lại sau vài phút', 429);
    }

    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        code: z.string().trim().min(6).max(16),
        deviceLabel: z.string().trim().min(1).max(60).default('iPhone PWA'),
      })
      .safeParse(body);

    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Mã liên kết không hợp lệ', 400);
    }

    const normalized = parsed.data.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const codeHash = await sha256Base64Url(normalized);
    const nowIso = new Date().toISOString();

    const row = await env.DB.prepare(
      `SELECT p.id, p.user_id, u.email, u.display_name
       FROM device_pair_codes p
       INNER JOIN users u ON u.id = p.user_id
       WHERE p.code_hash = ? AND p.consumed_at IS NULL AND p.expires_at > ?`,
    )
      .bind(codeHash, nowIso)
      .first<{ id: string; user_id: string; email: string; display_name: string }>();

    if (!row) {
      return errorResponse('INVALID_PAIR_CODE', 'Mã liên kết không đúng hoặc đã hết hạn', 401);
    }

    const consume = await env.DB.prepare(
      'UPDATE device_pair_codes SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL',
    )
      .bind(nowIso, row.id)
      .run();

    if ((consume.meta.changes ?? 0) === 0) {
      return errorResponse('INVALID_PAIR_CODE', 'Mã liên kết đã được sử dụng', 401);
    }

    const { setCookies } = await createSessionCookies({
      db: env.DB,
      userId: row.user_id,
      deviceLabel: parsed.data.deviceLabel,
      userAgent: request.headers.get('User-Agent') ?? '',
      ipHint: ip,
      isHttps: url.protocol === 'https:',
    });

    const headers = new Headers();
    for (const c of setCookies) headers.append('Set-Cookie', c);
    return jsonResponse(
      { user: { id: row.user_id, email: row.email, displayName: row.display_name } },
      200,
      headers,
    );
  }

  return null;
}

export async function handleProtectedAuthRoutes(
  request: Request,
  url: URL,
  env: Env,
  auth: AuthenticatedContext,
): Promise<Response | null> {
  if (url.pathname === '/api/auth/me' && request.method === 'GET') {
    return jsonResponse({
      user: {
        id: auth.userId,
        email: auth.email,
        displayName: auth.displayName,
        sessionId: auth.sessionId,
      },
    });
  }

  if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
    const nowIso = new Date().toISOString();
    await env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?')
      .bind(nowIso, auth.sessionId, auth.userId)
      .run();

    const headers = new Headers();
    for (const c of clearSessionCookies(url.protocol === 'https:')) {
      headers.append('Set-Cookie', c);
    }
    return jsonResponse({ ok: true }, 200, headers);
  }

  if (url.pathname === '/api/auth/pair/create' && request.method === 'POST') {
    const code = generatePairingCode();
    const normalized = code.replace(/[^A-Z0-9]/g, '');
    const codeHash = await sha256Base64Url(normalized);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 120_000).toISOString();

    await env.DB.prepare(
      `INSERT INTO device_pair_codes (id, user_id, code_hash, device_label, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), auth.userId, codeHash, 'iPhone PWA', expiresAt, nowIso)
      .run();

    return jsonResponse({ code, expiresAt });
  }

  if (url.pathname === '/api/auth/sessions' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT id, device_label, last_seen_at, created_at, expires_at
       FROM sessions
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
       ORDER BY last_seen_at DESC`,
    )
      .bind(auth.userId, new Date().toISOString())
      .all<Record<string, unknown>>();

    return jsonResponse({
      sessions: rows.results.map((r) => ({
        id: String(r['id']),
        deviceLabel: String(r['device_label']),
        lastSeenAt: String(r['last_seen_at']),
        createdAt: String(r['created_at']),
        expiresAt: String(r['expires_at']),
        isCurrent: String(r['id']) === auth.sessionId,
      })),
    });
  }

  const sessionMatch = /^\/api\/auth\/sessions\/([^/]+)$/.exec(url.pathname);
  if (sessionMatch && request.method === 'DELETE') {
    const targetId = sessionMatch[1]!;
    await env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?')
      .bind(new Date().toISOString(), targetId, auth.userId)
      .run();
    return jsonResponse({ ok: true });
  }

  return null;
}
