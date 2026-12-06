import { z } from 'zod';
import { deferOutOfQuietHours } from '../../shared/domain/recurrence';
import type { AuthenticatedContext, Env } from '../env';
import { getOrCreateUserSettings } from '../infrastructure/db';
import { importVapidSigningKey, sendWebPush } from '../infrastructure/webPush';
import { authenticateRequest } from '../middleware/auth';
import { errorResponse, jsonResponse } from '../middleware/securityHeaders';

const DEFAULT_TIMEOUT_MS = 5000;

function timingSafeEqualHex(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (left.length !== right.length || left.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyHmacSha256Hex(
  secret: string,
  message: string,
  providedHex: string,
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  const bytes = new Uint8Array(sig);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return timingSafeEqualHex(hex, providedHex);
}

export function isLifeHubOwner(auth: AuthenticatedContext, env: Env): boolean {
  const expectedOwnerEmail = (env.OWNER_EMAIL || 'owner@lifehub.local').trim().toLowerCase();
  return auth.email.trim().toLowerCase() === expectedOwnerEmail;
}

export async function dispatchAiCockpitPushToOwner(
  env: Env,
  params: {
    userId: string;
    eventId: string;
    title: string;
    body: string;
    handoffPath: string;
    fetchFn?: typeof fetch;
  },
): Promise<{ attempted: number; accepted: number }> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
    return { attempted: 0, accepted: 0 };
  }

  const settings = await getOrCreateUserSettings(env.DB, params.userId, env.DEFAULT_TIMEZONE);
  const subs = await env.DB.prepare(
    `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ? AND status = 'active'`,
  )
    .bind(params.userId)
    .all<{ id: string; endpoint: string; p256dh: string; auth: string }>();

  if (subs.results.length === 0) {
    return { attempted: 0, accepted: 0 };
  }

  const vapid = {
    subject: env.VAPID_SUBJECT,
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
  };
  const signingKey = await importVapidSigningKey(vapid.publicKey, vapid.privateKey);
  const cachedJwtByOrigin = new Map<string, string>();
  const nowIso = new Date().toISOString();

  const title = settings.lockscreenPrivacy ? 'Cảnh báo AI Cockpit' : params.title;
  const body = settings.lockscreenPrivacy
    ? 'Có cập nhật hạn mức tài khoản AI cần kiểm tra.'
    : params.body;

  let attempted = 0;
  let accepted = 0;

  for (const sub of subs.results.slice(0, 3)) {
    attempted += 1;
    const outcome = await sendWebPush({
      subscription: {
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
      },
      payload: {
        title,
        body,
        tag: `ai-cockpit-${params.eventId}`,
        handoffPath: params.handoffPath,
      },
      vapid,
      signingKey,
      cachedJwtByOrigin,
      urgency: 'normal',
      topic: params.eventId.slice(0, 32),
      ...(params.fetchFn ? { fetchFn: params.fetchFn } : {}),
    });

    if (outcome.kind === 'accepted') {
      accepted += 1;
      await env.DB.prepare(
        `UPDATE push_subscriptions SET last_success_at = ?, failure_count = 0, updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso, nowIso, sub.id)
        .run();
    } else if (outcome.kind === 'gone') {
      await env.DB.prepare(
        `UPDATE push_subscriptions SET status = 'expired', last_failure_at = ?, failure_count = failure_count + 1, updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso, nowIso, sub.id)
        .run();
    }
  }

  return { attempted, accepted };
}

export async function handleAiCockpitWebhook(
  request: Request,
  url: URL,
  env: Env,
  options?: { fetchFn?: typeof fetch; nowMs?: number },
): Promise<Response | null> {
  if (url.pathname !== '/api/ai-cockpit/webhook/alert' || request.method !== 'POST') {
    return null;
  }

  const secret = env.AI_COCKPIT_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return errorResponse('WEBHOOK_NOT_CONFIGURED', 'AI Cockpit webhook chưa được cấu hình', 503);
  }

  const tsRaw = (request.headers.get('X-AI-Cockpit-Timestamp') ?? '').trim();
  const eventIdHeader = (request.headers.get('X-AI-Cockpit-Event-Id') ?? '').trim();
  const signature = (request.headers.get('X-AI-Cockpit-Signature') ?? '').trim();

  if (!tsRaw || !eventIdHeader || !signature) {
    return errorResponse('UNAUTHORIZED', 'Thiếu chữ ký xác thực webhook', 401);
  }

  const nowMs = options?.nowMs ?? Date.now();
  const tsSec = Number(tsRaw);
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > 300) {
    return errorResponse('STALE_WEBHOOK', 'Timestamp webhook đã hết hạn', 401);
  }

  const rawBody = await request.text();
  const validSig = await verifyHmacSha256Hex(secret, `${tsRaw}.${eventIdHeader}.${rawBody}`, signature);
  if (!validSig) {
    return errorResponse('INVALID_SIGNATURE', 'Chữ ký webhook không hợp lệ', 401);
  }

  let bodyJson: unknown = null;
  try {
    bodyJson = JSON.parse(rawBody);
  } catch {
    return errorResponse('VALIDATION_ERROR', 'Payload JSON webhook không hợp lệ', 400);
  }

  const parsed = z
    .object({
      eventId: z.string().min(1).max(96),
      title: z.string().min(1).max(160),
      body: z.string().min(1).max(400),
      handoffPath: z.string().min(1).max(200).default('/ai-cockpit'),
    })
    .safeParse(bodyJson);

  if (!parsed.success || parsed.data.eventId !== eventIdHeader) {
    return errorResponse('VALIDATION_ERROR', 'Dữ liệu sự kiện webhook không khớp', 400);
  }

  const ownerEmail = (env.OWNER_EMAIL || 'owner@lifehub.local').trim().toLowerCase();
  const ownerRow = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(ownerEmail)
    .first<{ id: string }>();

  if (!ownerRow) {
    return errorResponse('OWNER_NOT_FOUND', 'Chưa khởi tạo chủ sở hữu LifeHub', 404);
  }

  const nowIso = new Date(nowMs).toISOString();
  const settings = await getOrCreateUserSettings(env.DB, ownerRow.id, env.DEFAULT_TIMEZONE);
  const deferredMs = deferOutOfQuietHours(nowMs, settings.timezone, {
    enabled: settings.quietHoursEnabled,
    start: settings.quietHoursStart,
    end: settings.quietHoursEnd,
  });
  const isDeferred = deferredMs > nowMs + 1000;
  const scheduledAfterUtc = isDeferred ? new Date(deferredMs).toISOString() : null;
  const initialStatus = isDeferred ? 'deferred' : 'dispatched';

  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO ai_cockpit_alert_deliveries
     (id, user_id, event_id, title, body, handoff_path, status, scheduled_after_utc, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      ownerRow.id,
      parsed.data.eventId,
      parsed.data.title,
      parsed.data.body,
      parsed.data.handoffPath,
      initialStatus,
      scheduledAfterUtc,
      nowIso,
      nowIso,
    )
    .run();

  if ((ins.meta.changes ?? 0) === 0) {
    return errorResponse('DUPLICATE_EVENT', 'Sự kiện cảnh báo đã được xử lý trước đó', 409);
  }

  if (isDeferred) {
    return jsonResponse({ ok: true, status: 'deferred', scheduledAfterUtc });
  }

  const pushResult = await dispatchAiCockpitPushToOwner(env, {
    userId: ownerRow.id,
    eventId: parsed.data.eventId,
    title: parsed.data.title,
    body: parsed.data.body,
    handoffPath: parsed.data.handoffPath,
    ...(options?.fetchFn ? { fetchFn: options.fetchFn } : {}),
  });

  return jsonResponse({ ok: true, status: 'dispatched', pushResult });
}

async function callUpstreamAiCockpit(
  env: Env,
  pathAndQuery: string,
  init: { method: string; body?: string | null },
  fetchFn: typeof fetch = fetch,
): Promise<
  | { ok: true; status: number; data: unknown }
  | { ok: false; reason: string; status: number; code?: string | undefined }
> {
  const baseUrl = env.AI_COCKPIT_API_URL?.trim().replace(/\/+$/, '');
  const token = env.AI_COCKPIT_SERVICE_TOKEN?.trim();
  if (!baseUrl || !token) {
    return {
      ok: false,
      status: 503,
      reason: 'AI Cockpit API chưa được liên kết với LifeHub.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (init.body) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetchFn(`${baseUrl}${pathAndQuery}`, {
      method: init.method,
      headers,
      body: init.body ?? null,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const errObj = (data as { error?: { code?: string; message?: string } } | null)?.error;
      const msg =
        errObj?.message ??
        `AI Cockpit trả lỗi (${res.status})`;
      return { ok: false, status: res.status, code: errObj?.code, reason: msg };
    }
    return { ok: true, status: res.status, data };
  } catch {
    return {
      ok: false,
      status: 503,
      reason: 'Không thể kết nối tới dịch vụ AI Cockpit lúc này.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleAiCockpitRoutes(
  request: Request,
  url: URL,
  env: Env,
  auth: AuthenticatedContext,
  options?: { fetchFn?: typeof fetch },
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/ai-cockpit/')) {
    return null;
  }

  if (!isLifeHubOwner(auth, env)) {
    return errorResponse(
      'FORBIDDEN_OWNER',
      'Chỉ chủ sở hữu LifeHub mới được phép xem và quản lý AI Cockpit.',
      403,
    );
  }

  const fetchFn = options?.fetchFn ?? fetch;
  const subPath = url.pathname.slice('/api/ai-cockpit'.length);
  const configured = Boolean(env.AI_COCKPIT_API_URL?.trim() && env.AI_COCKPIT_SERVICE_TOKEN?.trim());

  if (subPath === '/overview' && request.method === 'GET') {
    if (!configured) {
      return jsonResponse({
        available: false,
        configured: false,
        reason: 'AI Cockpit chưa được cấu hình trên máy chủ LifeHub.',
        dashboardUrl: 'https://ai-cockpit.hanpath.workers.dev/',
      });
    }

    const [overviewRes, accountsRes, devicesRes] = await Promise.all([
      callUpstreamAiCockpit(env, '/api/v1/overview', { method: 'GET' }, fetchFn),
      callUpstreamAiCockpit(env, '/api/v1/accounts', { method: 'GET' }, fetchFn),
      callUpstreamAiCockpit(env, '/api/v1/devices', { method: 'GET' }, fetchFn),
    ]);

    if (!overviewRes.ok || !accountsRes.ok) {
      return jsonResponse({
        available: false,
        configured: true,
        reason: !overviewRes.ok ? overviewRes.reason : !accountsRes.ok ? accountsRes.reason : 'Không khả dụng',
        dashboardUrl: env.AI_COCKPIT_API_URL!.trim(),
      });
    }

    const ov = overviewRes.data as Record<string, unknown>;
    const ac = accountsRes.data as Record<string, unknown>;
    const dv = devicesRes.ok ? (devicesRes.data as Record<string, unknown>) : { devices: [] };

    return jsonResponse({
      available: true,
      configured: true,
      dashboardUrl: env.AI_COCKPIT_API_URL!.trim(),
      overview: ov['overview'],
      settings: ov['settings'],
      recentAlerts: ov['recentAlerts'] ?? [],
      accounts: ac['accounts'] ?? [],
      devices: dv['devices'] ?? [],
    });
  }

  if (subPath === '/handoff' && request.method === 'POST') {
    const res = await callUpstreamAiCockpit(
      env,
      '/api/v1/auth/handoff/create',
      { method: 'POST', body: '{}' },
      fetchFn,
    );
    if (!res.ok) {
      return errorResponse('AI_COCKPIT_UNAVAILABLE', res.reason, 503);
    }
    const payload = res.data as { handoffPath: string; expiresAt: string };
    const baseUrl = env.AI_COCKPIT_API_URL!.trim().replace(/\/+$/, '');
    return jsonResponse({
      url: `${baseUrl}${payload.handoffPath}`,
      expiresAt: payload.expiresAt,
    });
  }

  // Forward validated /api/ai-cockpit/* proxy paths -> /api/v1/*
  const allowedPrefix =
    subPath === '/accounts' ||
    subPath.startsWith('/accounts/') ||
    subPath === '/history' ||
    subPath === '/settings' ||
    subPath === '/devices' ||
    subPath.startsWith('/devices/');

  if (!allowedPrefix) {
    return errorResponse('NOT_FOUND', 'Endpoint AI Cockpit không tồn tại', 404);
  }

  const bodyText =
    request.method === 'GET' || request.method === 'HEAD' || request.method === 'DELETE'
      ? null
      : await request.text();

  const upstream = await callUpstreamAiCockpit(
    env,
    `/api/v1${subPath}${url.search}`,
    { method: request.method, body: bodyText },
    fetchFn,
  );

  if (!upstream.ok) {
    if (upstream.status >= 400 && upstream.status < 500) {
      return errorResponse(
        upstream.code ?? 'AI_COCKPIT_CLIENT_ERROR',
        upstream.reason,
        upstream.status,
      );
    }
    return errorResponse('AI_COCKPIT_UNAVAILABLE', upstream.reason, 503);
  }

  return jsonResponse(upstream.data, upstream.status);
}

function sanitizeCockpitReturnPath(raw: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.length > 200) {
    return '/';
  }
  return trimmed;
}

export async function handleAiCockpitPublicSsoStart(
  request: Request,
  url: URL,
  env: Env,
  fetchFn: typeof fetch = fetch,
): Promise<Response | null> {
  if (url.pathname !== '/api/ai-cockpit/sso-start' || request.method !== 'GET') {
    return null;
  }

  const safeReturnPath = sanitizeCockpitReturnPath(url.searchParams.get('returnPath'));
  const auth = await authenticateRequest(request, env);
  if (!auth) {
    const accept = request.headers.get('Accept') ?? '';
    if (accept.includes('text/html')) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/login',
          'Cache-Control': 'no-store',
        },
      });
    }
    return errorResponse('UNAUTHORIZED', 'Vui lòng đăng nhập LifeHub để mở AI Cockpit.', 401);
  }

  if (!isLifeHubOwner(auth, env)) {
    return errorResponse(
      'FORBIDDEN_OWNER',
      'Chỉ chủ sở hữu LifeHub mới được phép truy cập AI Cockpit.',
      403,
    );
  }

  const baseUrl = env.AI_COCKPIT_API_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl || !env.AI_COCKPIT_SERVICE_TOKEN?.trim()) {
    return errorResponse('AI_COCKPIT_NOT_CONFIGURED', 'AI Cockpit chưa được liên kết với LifeHub.', 503);
  }

  const res = await callUpstreamAiCockpit(
    env,
    '/api/v1/auth/handoff/create',
    { method: 'POST', body: '{}' },
    fetchFn,
  );
  if (!res.ok) {
    return errorResponse('AI_COCKPIT_UNAVAILABLE', res.reason, 503);
  }

  const payload = res.data as { handoffPath: string; expiresAt: string };
  const sep = payload.handoffPath.includes('?') ? '&' : '?';
  const location = `${baseUrl}${payload.handoffPath}${sep}next=${encodeURIComponent(safeReturnPath)}`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
    },
  });
}
