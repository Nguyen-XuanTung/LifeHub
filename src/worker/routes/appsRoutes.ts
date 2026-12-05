import { z } from 'zod';
import { normalizeAppUrl } from '../../shared/domain/starterCatalog';
import {
  CreateAppSchema,
  ShortcutSchema,
  UpdateAppSchema,
  isHttpsOnlyPublicUrl,
} from '../../shared/domain/validation';
import {
  markCatalogAppDismissed,
  reconcileStarterCatalogForUser,
} from '../application/catalogReconciliationService';
import type { AuthenticatedContext, Env } from '../env';
import { mapApplicationRow, mapCategoryRow, mapShortcutRow } from '../infrastructure/db';
import { fetchWebsiteMetadataSafe } from '../infrastructure/safeFetch';
import { checkRateLimit } from '../middleware/rateLimit';
import { errorResponse, jsonResponse } from '../middleware/securityHeaders';

function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'danh-muc';
}

export async function handleAppsRoutes(
  request: Request,
  url: URL,
  env: Env,
  auth: AuthenticatedContext,
): Promise<Response | null> {
  // Categories
  if (url.pathname === '/api/categories' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT * FROM categories WHERE user_id = ? ORDER BY sort_order ASC, name ASC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    return jsonResponse({ categories: rows.results.map(mapCategoryRow) });
  }

  if (url.pathname === '/api/categories' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(48),
        color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#315C49'),
      })
      .safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Tên danh mục không hợp lệ', 400);
    }

    const nowIso = new Date().toISOString();
    const id = crypto.randomUUID();
    const slug = slugify(parsed.data.name);

    await env.DB.prepare(
      `INSERT INTO categories (id, user_id, name, slug, color, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(user_id, slug) DO UPDATE SET name = excluded.name, color = excluded.color, updated_at = excluded.updated_at`,
    )
      .bind(id, auth.userId, parsed.data.name, slug, parsed.data.color, nowIso, nowIso)
      .run();

    const cat = await env.DB.prepare('SELECT * FROM categories WHERE user_id = ? AND slug = ?')
      .bind(auth.userId, slug)
      .first<Record<string, unknown>>();

    return jsonResponse({ category: cat ? mapCategoryRow(cat) : null }, 201);
  }

  // Metadata fetcher (SSRF-safe & rate-limited)
  if (url.pathname === '/api/apps/fetch-metadata' && request.method === 'POST') {
    const rl = await checkRateLimit(env.DB, `meta-fetch:${auth.userId}`, 15, 60_000);
    if (!rl.allowed) {
      return errorResponse('RATE_LIMITED', 'Quá nhiều yêu cầu lấy thông tin URL, thử lại sau', 429);
    }

    const body = await request.json().catch(() => null);
    const parsed = z.object({ url: z.string().trim().min(1).max(2048) }).safeParse(body);
    if (!parsed.success || !isHttpsOnlyPublicUrl(parsed.data.url)) {
      return errorResponse(
        'INVALID_URL',
        'Chỉ hỗ trợ lấy metadata tự động từ URL HTTPS công khai hợp lệ',
        400,
      );
    }

    try {
      const metadata = await fetchWebsiteMetadataSafe(parsed.data.url);
      return jsonResponse({ metadata });
    } catch (err) {
      return errorResponse(
        'METADATA_FETCH_FAILED',
        err instanceof Error ? err.message : 'Không thể đọc metadata từ website đích',
        422,
      );
    }
  }

  // Import starter ecosystem apps (idempotent reconciliation, optionally restoring dismissed items)
  if (url.pathname === '/api/apps/import-starter' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const parsed = z
      .object({
        keys: z.array(z.string()).min(1).max(10).optional(),
        restoreDismissed: z.boolean().optional(),
      })
      .safeParse(body);

    const result = await reconcileStarterCatalogForUser(env.DB, auth.userId, {
      keys: parsed.success ? (parsed.data.keys ?? null) : null,
      restoreDismissed: parsed.success ? (parsed.data.restoreDismissed ?? true) : true,
    });

    return jsonResponse(
      {
        importedCount: result.createdIds.length,
        appIds: result.createdIds,
        linkedIds: result.linkedIds,
        catalogVersion: result.catalogVersion,
      },
      201,
    );
  }

  // Restore default ecosystem apps without duplicating or overwriting user customizations
  if (url.pathname === '/api/apps/restore-defaults' && request.method === 'POST') {
    const result = await reconcileStarterCatalogForUser(env.DB, auth.userId, {
      restoreDismissed: true,
    });
    return jsonResponse({
      restoredCount: result.createdIds.length,
      linkedCount: result.linkedIds.length,
      appIds: result.createdIds,
      catalogVersion: result.catalogVersion,
    });
  }

  // Reorder applications
  if (url.pathname === '/api/apps/reorder' && request.method === 'PUT') {
    const body = await request.json().catch(() => null);
    const parsed = z.object({ orderedIds: z.array(z.string().min(1)).max(200) }).safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Danh sách sắp xếp không hợp lệ', 400);
    }

    const nowIso = new Date().toISOString();
    const stmts = parsed.data.orderedIds.map((id, idx) =>
      env.DB.prepare(
        'UPDATE applications SET sort_order = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
      ).bind(idx, nowIso, id, auth.userId),
    );
    if (stmts.length > 0) await env.DB.batch(stmts);
    return jsonResponse({ ok: true });
  }

  // List applications + shortcuts (reconciles starter catalog idempotently for new and existing accounts)
  if (url.pathname === '/api/apps' && request.method === 'GET') {
    await reconcileStarterCatalogForUser(env.DB, auth.userId);
    const [appRows, shortcutRows] = await Promise.all([
      env.DB.prepare(
        'SELECT * FROM applications WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC',
      )
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        'SELECT * FROM application_shortcuts WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC',
      )
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
    ]);

    const shortcutsByApp = new Map<string, ReturnType<typeof mapShortcutRow>[]>();
    for (const sRow of shortcutRows.results) {
      const sc = mapShortcutRow(sRow);
      const arr = shortcutsByApp.get(sc.appId) ?? [];
      arr.push(sc);
      shortcutsByApp.set(sc.appId, arr);
    }

    const apps = appRows.results.map((r) =>
      mapApplicationRow(r, shortcutsByApp.get(String(r['id'])) ?? []),
    );
    return jsonResponse({ apps });
  }

  // Create application
  if (url.pathname === '/api/apps' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = CreateAppSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ', 400);
    }

    const data = parsed.data;
    const normalizedCandidateUrl = normalizeAppUrl(data.url);
    if (normalizedCandidateUrl) {
      const existingUrlRows = await env.DB.prepare(
        'SELECT id, url FROM applications WHERE user_id = ? AND url IS NOT NULL',
      )
        .bind(auth.userId)
        .all<{ id: string; url: string | null }>();
      const duplicate = existingUrlRows.results.find(
        (r) => normalizeAppUrl(r.url) === normalizedCandidateUrl,
      );
      if (duplicate) {
        return errorResponse(
          'DUPLICATE_APP_URL',
          'Ứng dụng với đường dẫn này đã tồn tại trong thư viện.',
          409,
        );
      }
    }

    const nowIso = new Date().toISOString();
    const appId = data.id ?? crypto.randomUUID();
    const maxOrderRow = await env.DB.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM applications WHERE user_id = ?',
    )
      .bind(auth.userId)
      .first<{ max_order: number }>();

    await env.DB.prepare(
      `INSERT INTO applications
       (id, user_id, category_id, name, description, url, url_configured, repo_url, docs_url, icon_type, icon_value, color, tags_json, is_pinned, is_favorite, is_hidden, is_archived, sort_order, dev_branch, dev_provider, dev_version, dev_status, dev_notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        appId,
        auth.userId,
        data.categoryId ?? null,
        data.name,
        data.description,
        data.url,
        data.url ? 1 : 0,
        data.repoUrl,
        data.docsUrl,
        data.iconType,
        data.iconValue,
        data.color,
        JSON.stringify(data.tags),
        data.isPinned ? 1 : 0,
        data.isFavorite ? 1 : 0,
        data.isHidden ? 1 : 0,
        data.isArchived ? 1 : 0,
        (maxOrderRow?.max_order ?? -1) + 1,
        data.devBranch ?? null,
        data.devProvider ?? null,
        data.devVersion ?? null,
        data.devStatus ?? null,
        data.devNotes,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM applications WHERE id = ? AND user_id = ?')
      .bind(appId, auth.userId)
      .first<Record<string, unknown>>();
    return jsonResponse({ app: row ? mapApplicationRow(row, []) : null }, 201);
  }

  // Update or delete application
  const appIdMatch = /^\/api\/apps\/([^/]+)$/.exec(url.pathname);
  if (appIdMatch) {
    const appId = appIdMatch[1]!;

    if (request.method === 'PATCH' || request.method === 'PUT') {
      const body = await request.json().catch(() => null);
      const parsed = UpdateAppSchema.safeParse(body);
      if (!parsed.success) {
        return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ', 400);
      }

      const existing = await env.DB.prepare('SELECT * FROM applications WHERE id = ? AND user_id = ?')
        .bind(appId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) {
        return errorResponse('NOT_FOUND', 'Không tìm thấy ứng dụng', 404);
      }

      const current = mapApplicationRow(existing);
      const d = parsed.data;
      const nextUrl = d.url !== undefined ? d.url : current.url;
      const nowIso = new Date().toISOString();

      await env.DB.prepare(
        `UPDATE applications SET
           category_id = ?, name = ?, description = ?, url = ?, url_configured = ?,
           repo_url = ?, docs_url = ?, icon_type = ?, icon_value = ?, color = ?, tags_json = ?,
           is_pinned = ?, is_favorite = ?, is_hidden = ?, is_archived = ?,
           dev_branch = ?, dev_provider = ?, dev_version = ?, dev_status = ?, dev_notes = ?,
           version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(
          d.categoryId !== undefined ? d.categoryId : current.categoryId,
          d.name ?? current.name,
          d.description ?? current.description,
          nextUrl,
          nextUrl ? 1 : 0,
          d.repoUrl !== undefined ? d.repoUrl : current.repoUrl,
          d.docsUrl !== undefined ? d.docsUrl : current.docsUrl,
          d.iconType ?? current.iconType,
          d.iconValue ?? current.iconValue,
          d.color ?? current.color,
          JSON.stringify(d.tags ?? current.tags),
          (d.isPinned ?? current.isPinned) ? 1 : 0,
          (d.isFavorite ?? current.isFavorite) ? 1 : 0,
          (d.isHidden ?? current.isHidden) ? 1 : 0,
          (d.isArchived ?? current.isArchived) ? 1 : 0,
          d.devBranch !== undefined ? d.devBranch : current.devBranch,
          d.devProvider !== undefined ? d.devProvider : current.devProvider,
          d.devVersion !== undefined ? d.devVersion : current.devVersion,
          d.devStatus !== undefined ? d.devStatus : current.devStatus,
          d.devNotes ?? current.devNotes,
          nowIso,
          appId,
          auth.userId,
        )
        .run();

      const updated = await env.DB.prepare('SELECT * FROM applications WHERE id = ? AND user_id = ?')
        .bind(appId, auth.userId)
        .first<Record<string, unknown>>();
      const scRows = await env.DB.prepare(
        'SELECT * FROM application_shortcuts WHERE app_id = ? AND user_id = ? ORDER BY sort_order ASC',
      )
        .bind(appId, auth.userId)
        .all<Record<string, unknown>>();

      return jsonResponse({
        app: updated ? mapApplicationRow(updated, scRows.results.map(mapShortcutRow)) : null,
      });
    }

    if (request.method === 'DELETE') {
      const target = await env.DB.prepare(
        'SELECT catalog_key FROM applications WHERE id = ? AND user_id = ?',
      )
        .bind(appId, auth.userId)
        .first<{ catalog_key: string | null }>();
      await env.DB.prepare('DELETE FROM applications WHERE id = ? AND user_id = ?')
        .bind(appId, auth.userId)
        .run();
      if (target?.catalog_key) {
        await markCatalogAppDismissed(env.DB, auth.userId, target.catalog_key);
      }
      return jsonResponse({ ok: true });
    }
  }

  // Record launch event
  const launchMatch = /^\/api\/apps\/([^/]+)\/launch$/.exec(url.pathname);
  if (launchMatch && request.method === 'POST') {
    const appId = launchMatch[1]!;
    const body = await request.json().catch(() => ({}));
    const shortcutId = typeof (body as { shortcutId?: unknown })?.shortcutId === 'string'
      ? (body as { shortcutId: string }).shortcutId
      : null;

    const app = await env.DB.prepare('SELECT id FROM applications WHERE id = ? AND user_id = ?')
      .bind(appId, auth.userId)
      .first<{ id: string }>();
    if (!app) {
      return errorResponse('NOT_FOUND', 'Không tìm thấy ứng dụng', 404);
    }

    const nowIso = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare('UPDATE applications SET last_opened_at = ?, updated_at = ? WHERE id = ? AND user_id = ?').bind(
        nowIso,
        nowIso,
        appId,
        auth.userId,
      ),
      env.DB.prepare(
        `INSERT INTO activity_events (id, user_id, app_id, event_type, source_type, duration_seconds, metadata_json, occurred_at)
         VALUES (?, ?, ?, 'app_opened', 'app_launch', 0, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        auth.userId,
        appId,
        JSON.stringify(shortcutId ? { shortcutId } : {}),
        nowIso,
      ),
    ]);

    return jsonResponse({ ok: true, lastOpenedAt: nowIso });
  }

  // Shortcuts CRUD & Reorder
  const shortcutReorderMatch = /^\/api\/apps\/([^/]+)\/shortcuts\/reorder$/.exec(url.pathname);
  if (shortcutReorderMatch && request.method === 'PUT') {
    const appId = shortcutReorderMatch[1]!;
    const app = await env.DB.prepare('SELECT id FROM applications WHERE id = ? AND user_id = ?')
      .bind(appId, auth.userId)
      .first<{ id: string }>();
    if (!app) return errorResponse('NOT_FOUND', 'Không tìm thấy ứng dụng', 404);

    const body = await request.json().catch(() => null);
    const parsed = z.object({ orderedIds: z.array(z.string().min(1)).max(100) }).safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Danh sách sắp xếp shortcut không hợp lệ', 400);
    }

    const nowIso = new Date().toISOString();
    const stmts = parsed.data.orderedIds.map((scId, idx) =>
      env.DB.prepare(
        'UPDATE application_shortcuts SET sort_order = ?, updated_at = ? WHERE id = ? AND app_id = ? AND user_id = ?',
      ).bind(idx, nowIso, scId, appId, auth.userId),
    );
    if (stmts.length > 0) await env.DB.batch(stmts);
    return jsonResponse({ ok: true });
  }

  const shortcutCreateMatch = /^\/api\/apps\/([^/]+)\/shortcuts$/.exec(url.pathname);
  if (shortcutCreateMatch && request.method === 'POST') {
    const appId = shortcutCreateMatch[1]!;
    const app = await env.DB.prepare('SELECT id FROM applications WHERE id = ? AND user_id = ?')
      .bind(appId, auth.userId)
      .first<{ id: string }>();
    if (!app) return errorResponse('NOT_FOUND', 'Không tìm thấy ứng dụng', 404);

    const body = await request.json().catch(() => null);
    const parsed = ShortcutSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Shortcut không hợp lệ', 400);
    }

    const nowIso = new Date().toISOString();
    const id = parsed.data.id ?? crypto.randomUUID();
    const countRow = await env.DB.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM application_shortcuts WHERE app_id = ?',
    )
      .bind(appId)
      .first<{ max_order: number }>();

    await env.DB.prepare(
      `INSERT INTO application_shortcuts (id, user_id, app_id, label, path_or_url, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        appId,
        parsed.data.label,
        parsed.data.pathOrUrl,
        (countRow?.max_order ?? -1) + 1,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM application_shortcuts WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    return jsonResponse({ shortcut: row ? mapShortcutRow(row) : null }, 201);
  }

  const shortcutItemMatch = /^\/api\/shortcuts\/([^/]+)$/.exec(url.pathname);
  if (shortcutItemMatch) {
    const shortcutId = shortcutItemMatch[1]!;
    if (request.method === 'PATCH') {
      const body = await request.json().catch(() => null);
      const parsed = ShortcutSchema.partial().safeParse(body);
      if (!parsed.success) {
        return errorResponse('VALIDATION_ERROR', 'Shortcut không hợp lệ', 400);
      }
      const existing = await env.DB.prepare(
        'SELECT * FROM application_shortcuts WHERE id = ? AND user_id = ?',
      )
        .bind(shortcutId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy shortcut', 404);
      const cur = mapShortcutRow(existing);
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        'UPDATE application_shortcuts SET label = ?, path_or_url = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      )
        .bind(
          parsed.data.label ?? cur.label,
          parsed.data.pathOrUrl ?? cur.pathOrUrl,
          nowIso,
          shortcutId,
          auth.userId,
        )
        .run();
      const updated = await env.DB.prepare('SELECT * FROM application_shortcuts WHERE id = ?')
        .bind(shortcutId)
        .first<Record<string, unknown>>();
      return jsonResponse({ shortcut: updated ? mapShortcutRow(updated) : null });
    }

    if (request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM application_shortcuts WHERE id = ? AND user_id = ?')
        .bind(shortcutId, auth.userId)
        .run();
      return jsonResponse({ ok: true });
    }
  }

  return null;
}
