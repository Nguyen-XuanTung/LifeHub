import {
  STARTER_APP_CATALOG,
  STARTER_CATALOG_VERSION,
} from '../../shared/domain/starterCatalog';

function slugifyCategory(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'danh-muc'
  );
}

function normalizeWebUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.origin.toLowerCase()}${pathname}`;
  } catch {
    return null;
  }
}

export interface CatalogReconciliationResult {
  catalogVersion: number;
  createdIds: string[];
  linkedIds: string[];
  skippedDismissedKeys: string[];
}

export async function markCatalogAppDismissed(
  db: D1Database,
  userId: string,
  catalogKey: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO catalog_sync_state (user_id, catalog_key, catalog_version, status, updated_at)
       VALUES (?, ?, ?, 'dismissed', ?)
       ON CONFLICT(user_id, catalog_key) DO UPDATE SET
         catalog_version = excluded.catalog_version,
         status = 'dismissed',
         updated_at = excluded.updated_at`,
    )
    .bind(userId, catalogKey, STARTER_CATALOG_VERSION, nowIso)
    .run();
}

export async function reconcileStarterCatalogForUser(
  db: D1Database,
  userId: string,
  options?: {
    keys?: string[] | null;
    restoreDismissed?: boolean;
  },
): Promise<CatalogReconciliationResult> {
  const restoreDismissed = options?.restoreDismissed ?? false;
  const keyFilter = options?.keys && options.keys.length > 0 ? new Set(options.keys) : null;
  const templates = STARTER_APP_CATALOG.filter((tpl) => !keyFilter || keyFilter.has(tpl.key));

  const stateRows = await db
    .prepare('SELECT catalog_key, catalog_version, status FROM catalog_sync_state WHERE user_id = ?')
    .bind(userId)
    .all<{ catalog_key: string; catalog_version: number; status: string }>();

  const stateMap = new Map(stateRows.results.map((r) => [r.catalog_key, r]));

  // Fast path: every target catalog key is already reconciled at current version
  if (!restoreDismissed) {
    const allSynced = templates.every((tpl) => {
      const s = stateMap.get(tpl.key);
      return s !== undefined && Number(s.catalog_version) >= STARTER_CATALOG_VERSION;
    });
    if (allSynced) {
      return {
        catalogVersion: STARTER_CATALOG_VERSION,
        createdIds: [],
        linkedIds: [],
        skippedDismissedKeys: templates
          .filter((t) => stateMap.get(t.key)?.status === 'dismissed')
          .map((t) => t.key),
      };
    }
  }

  const existingAppsRows = await db
    .prepare(
      'SELECT id, catalog_key, repo_url, url, sort_order FROM applications WHERE user_id = ?',
    )
    .bind(userId)
    .all<{
      id: string;
      catalog_key: string | null;
      repo_url: string | null;
      url: string | null;
      sort_order: number;
    }>();

  let nextSortOrder = existingAppsRows.results.reduce(
    (max, r) => Math.max(max, Number(r.sort_order ?? 0) + 1),
    0,
  );

  const nowIso = new Date().toISOString();
  const createdIds: string[] = [];
  const linkedIds: string[] = [];
  const skippedDismissedKeys: string[] = [];

  for (let i = 0; i < templates.length; i += 1) {
    const tpl = templates[i]!;
    const existingState = stateMap.get(tpl.key);

    if (existingState?.status === 'dismissed' && !restoreDismissed) {
      skippedDismissedKeys.push(tpl.key);
      if (Number(existingState.catalog_version) < STARTER_CATALOG_VERSION) {
        await db
          .prepare(
            'UPDATE catalog_sync_state SET catalog_version = ?, updated_at = ? WHERE user_id = ? AND catalog_key = ?',
          )
          .bind(STARTER_CATALOG_VERSION, nowIso, userId, tpl.key)
          .run();
      }
      continue;
    }

    const tplNormalizedUrl = normalizeWebUrl(tpl.url);
    const matchedApp = existingAppsRows.results.find((a) => {
      if (a.catalog_key && a.catalog_key === tpl.key) return true;
      if (a.repo_url && a.repo_url.toLowerCase() === tpl.repoUrl.toLowerCase()) return true;
      if (tplNormalizedUrl && normalizeWebUrl(a.url) === tplNormalizedUrl) return true;
      return false;
    });

    if (matchedApp) {
      // Preserve user edits (name, icon, sort_order, category, pinned, archived, shortcuts).
      // Only backfill stable catalog_key and missing URL (e.g., legacy null URL).
      const needsCatalogKey = matchedApp.catalog_key !== tpl.key;
      const needsUrlBackfill = !matchedApp.url && Boolean(tpl.url);
      if (needsCatalogKey || needsUrlBackfill) {
        await db
          .prepare(
            `UPDATE applications
             SET catalog_key = COALESCE(catalog_key, ?),
                 url = COALESCE(url, ?),
                 url_configured = CASE WHEN COALESCE(url, ?) IS NOT NULL THEN 1 ELSE url_configured END,
                 is_pinned = CASE WHEN url_configured = 0 AND ? IS NOT NULL THEN 1 ELSE is_pinned END,
                 updated_at = ?
             WHERE id = ? AND user_id = ?`,
          )
          .bind(tpl.key, tpl.url, tpl.url, tpl.url, nowIso, matchedApp.id, userId)
          .run();
        linkedIds.push(matchedApp.id);
      }

      await db
        .prepare(
          `INSERT INTO catalog_sync_state (user_id, catalog_key, catalog_version, status, updated_at)
           VALUES (?, ?, ?, 'active', ?)
           ON CONFLICT(user_id, catalog_key) DO UPDATE SET
             catalog_version = excluded.catalog_version,
             status = 'active',
             updated_at = excluded.updated_at`,
        )
        .bind(userId, tpl.key, STARTER_CATALOG_VERSION, nowIso)
        .run();
      continue;
    }

    // Create missing catalog app + category + shortcuts idempotently
    const catSlug = slugifyCategory(tpl.categoryName);
    await db
      .prepare(
        `INSERT INTO categories (id, user_id, name, slug, color, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, slug) DO NOTHING`,
      )
      .bind(crypto.randomUUID(), userId, tpl.categoryName, catSlug, tpl.color, i, nowIso, nowIso)
      .run();

    const actualCat = await db
      .prepare('SELECT id FROM categories WHERE user_id = ? AND slug = ?')
      .bind(userId, catSlug)
      .first<{ id: string }>();

    const appId = crypto.randomUUID();
    const sortOrder = existingAppsRows.results.length === 0 ? i : nextSortOrder++;

    const insertRes = await db
      .prepare(
        `INSERT OR IGNORE INTO applications
         (id, user_id, catalog_key, category_id, name, description, url, url_configured, repo_url, icon_type, icon_value, color, tags_json, is_pinned, is_favorite, sort_order, dev_branch, dev_provider, dev_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'lucide', ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      )
      .bind(
        appId,
        userId,
        tpl.key,
        actualCat?.id ?? null,
        tpl.name,
        tpl.description,
        tpl.url,
        tpl.url ? 1 : 0,
        tpl.repoUrl,
        tpl.iconValue,
        tpl.color,
        JSON.stringify(tpl.tags),
        tpl.url ? 1 : 0,
        1,
        sortOrder,
        tpl.devBranch,
        tpl.devProvider,
        nowIso,
        nowIso,
      )
      .run();

    if ((insertRes.meta.changes ?? 0) > 0) {
      for (let sIdx = 0; sIdx < tpl.shortcuts.length; sIdx += 1) {
        const sc = tpl.shortcuts[sIdx]!;
        await db
          .prepare(
            `INSERT INTO application_shortcuts (id, user_id, app_id, label, path_or_url, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(crypto.randomUUID(), userId, appId, sc.label, sc.pathOrUrl, sIdx, nowIso, nowIso)
          .run();
      }
      createdIds.push(appId);
    }

    await db
      .prepare(
        `INSERT INTO catalog_sync_state (user_id, catalog_key, catalog_version, status, updated_at)
         VALUES (?, ?, ?, 'active', ?)
         ON CONFLICT(user_id, catalog_key) DO UPDATE SET
           catalog_version = excluded.catalog_version,
           status = 'active',
           updated_at = excluded.updated_at`,
      )
      .bind(userId, tpl.key, STARTER_CATALOG_VERSION, nowIso)
      .run();
  }

  return {
    catalogVersion: STARTER_CATALOG_VERSION,
    createdIds,
    linkedIds,
    skippedDismissedKeys,
  };
}
