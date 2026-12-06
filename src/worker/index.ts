import type { Env } from './env';
import { runSchedulerTick } from './application/schedulerService';
import { authenticateRequest, verifyCsrfAndOrigin } from './middleware/auth';
import { applySecurityHeaders, errorResponse, jsonResponse } from './middleware/securityHeaders';
import { handleAppsRoutes } from './routes/appsRoutes';
import { handleProtectedAuthRoutes, handlePublicAuthRoutes } from './routes/authRoutes';
import { handleDocumentsRoutes } from './routes/documentsRoutes';
import { handlePlannerAndAnalyticsRoutes } from './routes/plannerRoutes';
import { handleRemindersAndPushRoutes } from './routes/remindersRoutes';
import { handleTasksRoutes } from './routes/tasksRoutes';
import {
  handlePublicIntegrationIngest,
  handleSyncAndSettingsRoutes,
} from './routes/syncAndIntegrationRoutes';
import {
  handleAiCockpitPublicSsoStart,
  handleAiCockpitRoutes,
  handleAiCockpitWebhook,
} from './routes/aiCockpitRoutes';

async function routeApiRequest(request: Request, url: URL, env: Env): Promise<Response> {
  if (url.pathname === '/api/health' && request.method === 'GET') {
    await env.DB.prepare('SELECT 1').first();
    return jsonResponse({
      status: 'ok',
      service: 'lifehub',
      timestamp: new Date().toISOString(),
    });
  }

  // Signed webhook from standalone AI Cockpit backend
  const aiWebhookRes = await handleAiCockpitWebhook(request, url, env);
  if (aiWebhookRes) return aiWebhookRes;

  // Public integration ingest uses Bearer API key instead of cookie session / CSRF
  const ingestRes = await handlePublicIntegrationIngest(request, url, env);
  if (ingestRes) return ingestRes;

  // Public auth endpoints (Google OAuth start/callback, status, dev-login, pair/redeem)
  const publicAuthRes = await handlePublicAuthRoutes(request, url, env);
  if (publicAuthRes) return publicAuthRes;

  // One-hop browser SSO redirect to AI Cockpit (checks LifeHub session cookie internally)
  const aiSsoStartRes = await handleAiCockpitPublicSsoStart(request, url, env);
  if (aiSsoStartRes) return aiSsoStartRes;

  // All remaining /api/* endpoints fail closed
  const auth = await authenticateRequest(request, env);
  if (!auth) {
    return errorResponse('UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục', 401);
  }

  if (!verifyCsrfAndOrigin(request, url)) {
    return errorResponse('CSRF_FAILED', 'Yêu cầu không hợp lệ (CSRF/Origin mismatch)', 403);
  }

  const protectedAuthRes = await handleProtectedAuthRoutes(request, url, env, auth);
  if (protectedAuthRes) return protectedAuthRes;

  const appsRes = await handleAppsRoutes(request, url, env, auth);
  if (appsRes) return appsRes;

  const documentsRes = await handleDocumentsRoutes(request, url, env, auth);
  if (documentsRes) return documentsRes;

  const remindersRes = await handleRemindersAndPushRoutes(request, url, env, auth);
  if (remindersRes) return remindersRes;

  const plannerRes = await handlePlannerAndAnalyticsRoutes(request, url, env, auth);
  if (plannerRes) return plannerRes;

  const tasksRes = await handleTasksRoutes(request, url, env, auth);
  if (tasksRes) return tasksRes;

  const syncRes = await handleSyncAndSettingsRoutes(request, url, env, auth);
  if (syncRes) return syncRes;

  const aiCockpitRes = await handleAiCockpitRoutes(request, url, env, auth);
  if (aiCockpitRes) return aiCockpitRes;

  return errorResponse('NOT_FOUND', 'API endpoint không tồn tại', 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        const res = await routeApiRequest(request, url, env);
        return applySecurityHeaders(res, url);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Lỗi máy chủ nội bộ';
        return applySecurityHeaders(errorResponse('INTERNAL_ERROR', message, 500), url);
      }
    }

    const assetResponse = await env.ASSETS.fetch(request);
    return applySecurityHeaders(assetResponse, url);
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runSchedulerTick(env));
  },
};
