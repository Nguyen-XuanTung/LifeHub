import { createRemoteJWKSet, jwtVerify } from 'jose';
import { reconcileStarterCatalogForUser } from '../application/catalogReconciliationService';
import type { Env } from '../env';
import {
  buildCookieString,
  createSessionCookies,
  generateRandomToken,
  parseCookies,
  sha256Base64Url,
} from '../middleware/auth';
import { errorResponse } from '../middleware/securityHeaders';

const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

const OAUTH_STATE_COOKIE = 'lh_oauth_state';
const OAUTH_NONCE_COOKIE = 'lh_oauth_nonce';
const OAUTH_VERIFIER_COOKIE = 'lh_oauth_verifier';

export function isGoogleOAuthConfigured(env: Env): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID?.trim() &&
      env.GOOGLE_CLIENT_SECRET?.trim() &&
      env.OWNER_EMAIL?.trim(),
  );
}

export async function handleGoogleAuthStart(requestUrl: URL, env: Env): Promise<Response> {
  if (!isGoogleOAuthConfigured(env)) {
    return errorResponse('OAUTH_NOT_CONFIGURED', 'Google OAuth chưa được cấu hình trên máy chủ', 503);
  }

  const state = generateRandomToken(16);
  const nonce = generateRandomToken(16);
  const codeVerifier = generateRandomToken(32);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const isHttps = requestUrl.protocol === 'https:';

  const clientId = env.GOOGLE_CLIENT_ID!.trim();
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', `${requestUrl.origin}/api/auth/google/callback`);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('prompt', 'select_account');

  const headers = new Headers();
  headers.set('Location', authUrl.toString());
  headers.set('Cache-Control', 'no-store');
  headers.append(
    'Set-Cookie',
    buildCookieString({
      name: OAUTH_STATE_COOKIE,
      value: state,
      maxAgeSeconds: 600,
      httpOnly: true,
      secure: isHttps,
    }),
  );
  headers.append(
    'Set-Cookie',
    buildCookieString({
      name: OAUTH_NONCE_COOKIE,
      value: nonce,
      maxAgeSeconds: 600,
      httpOnly: true,
      secure: isHttps,
    }),
  );
  headers.append(
    'Set-Cookie',
    buildCookieString({
      name: OAUTH_VERIFIER_COOKIE,
      value: codeVerifier,
      maxAgeSeconds: 600,
      httpOnly: true,
      secure: isHttps,
    }),
  );

  return new Response(null, { status: 302, headers });
}

export async function handleGoogleAuthCallback(
  request: Request,
  requestUrl: URL,
  env: Env,
): Promise<Response> {
  if (!isGoogleOAuthConfigured(env)) {
    return errorResponse('OAUTH_NOT_CONFIGURED', 'Google OAuth chưa được cấu hình', 503);
  }

  const code = requestUrl.searchParams.get('code');
  const returnedState = requestUrl.searchParams.get('state');
  const oauthErr = requestUrl.searchParams.get('error');
  if (oauthErr) {
    return new Response(null, {
      status: 302,
      headers: { Location: `/login?error=${encodeURIComponent(oauthErr)}` },
    });
  }

  const cookies = parseCookies(request.headers.get('Cookie'));
  const savedState = cookies[OAUTH_STATE_COOKIE];
  const savedNonce = cookies[OAUTH_NONCE_COOKIE];
  const codeVerifier = cookies[OAUTH_VERIFIER_COOKIE];

  if (!code || !returnedState || !savedState || returnedState !== savedState || !codeVerifier || !savedNonce) {
    return errorResponse('INVALID_OAUTH_STATE', 'Tham số xác thực OAuth không hợp lệ hoặc đã hết hạn', 400);
  }

  const clientId = env.GOOGLE_CLIENT_ID!.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET!.trim();

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: `${requestUrl.origin}/api/auth/google/callback`,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    return errorResponse('OAUTH_EXCHANGE_FAILED', 'Không thể đổi mã xác thực với Google', 401);
  }

  const tokenJson = (await tokenRes.json()) as { id_token?: string };
  if (!tokenJson.id_token) {
    return errorResponse('MISSING_ID_TOKEN', 'Thiếu ID token từ Google', 401);
  }

  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(tokenJson.id_token, GOOGLE_JWKS, {
      issuer: GOOGLE_ISSUERS,
      audience: clientId,
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    return errorResponse('INVALID_ID_TOKEN', 'Chữ ký ID token không hợp lệ', 401);
  }

  if (payload['nonce'] !== savedNonce) {
    return errorResponse('NONCE_MISMATCH', 'Nonce không khớp', 403);
  }

  const email = typeof payload['email'] === 'string' ? payload['email'].toLowerCase() : '';
  const emailVerified = payload['email_verified'] === true;
  const sub = typeof payload['sub'] === 'string' ? payload['sub'] : '';
  const displayName =
    typeof payload['name'] === 'string' && payload['name'].trim()
      ? payload['name'].trim()
      : email;

  if (!email || !emailVerified || !sub) {
    return errorResponse('UNVERIFIED_ACCOUNT', 'Email Google chưa được xác minh', 403);
  }

  const allowedOwnerEmail = env.OWNER_EMAIL!.trim().toLowerCase();
  if (email !== allowedOwnerEmail) {
    return errorResponse('FORBIDDEN_OWNER', 'Tài khoản này không được phép truy cập LifeHub', 403);
  }

  const nowIso = new Date().toISOString();
  const existingUser = await env.DB.prepare('SELECT id, google_sub FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string; google_sub: string | null }>();

  let userId: string;
  if (!existingUser) {
    userId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO users (id, google_sub, email, display_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(userId, sub, email, displayName, nowIso, nowIso)
      .run();

    await env.DB.prepare(
      `INSERT OR IGNORE INTO user_settings (user_id, timezone, updated_at) VALUES (?, ?, ?)`,
    )
      .bind(userId, env.DEFAULT_TIMEZONE ?? 'Asia/Ho_Chi_Minh', nowIso)
      .run();
  } else {
    if (existingUser.google_sub && existingUser.google_sub !== sub) {
      return errorResponse('SUBJECT_MISMATCH', 'Định danh tài khoản không khớp với chủ sở hữu ban đầu', 403);
    }
    userId = existingUser.id;
    await env.DB.prepare(
      `UPDATE users SET google_sub = COALESCE(google_sub, ?), display_name = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(sub, displayName, nowIso, userId)
      .run();
  }

  await reconcileStarterCatalogForUser(env.DB, userId);

  const isHttps = requestUrl.protocol === 'https:';
  const { setCookies } = await createSessionCookies({
    db: env.DB,
    userId,
    deviceLabel: 'Google OAuth',
    userAgent: request.headers.get('User-Agent') ?? '',
    ipHint: request.headers.get('CF-Connecting-IP') ?? '',
    isHttps,
  });

  const headers = new Headers();
  headers.set('Location', '/');
  headers.set('Cache-Control', 'no-store');
  for (const cookie of setCookies) {
    headers.append('Set-Cookie', cookie);
  }
  for (const tmp of [OAUTH_STATE_COOKIE, OAUTH_NONCE_COOKIE, OAUTH_VERIFIER_COOKIE]) {
    headers.append(
      'Set-Cookie',
      buildCookieString({
        name: tmp,
        value: '',
        maxAgeSeconds: 0,
        httpOnly: true,
        secure: isHttps,
      }),
    );
  }

  return new Response(null, { status: 302, headers });
}
