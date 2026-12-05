import { z } from 'zod';
import {
  DOCUMENT_TYPE_META,
  detectDocumentTypeFromUrl,
  normalizeDocumentUrl,
} from '../../shared/domain/documents';
import { normalizeAppUrl } from '../../shared/domain/starterCatalog';
import type { DocumentType, SyncConflict, SyncMutation } from '../../shared/domain/types';
import {
  DocumentTypeSchema,
  IntegrationManifestV1Schema,
  LearningEventIngestSchema,
  SettingsUpdateSchema,
  isHttpsOnlyPublicUrl,
  isValidDocumentUrl,
} from '../../shared/domain/validation';
import type { AuthenticatedContext, Env } from '../env';
import {
  getOrCreateUserSettings,
  mapApplicationRow,
  mapAreaRow,
  mapCalendarEventRow,
  mapCategoryRow,
  mapDocumentAssociationRow,
  mapDocumentCollectionRow,
  mapDocumentRow,
  mapFocusSessionRow,
  mapGoalRow,
  mapIntegrationRow,
  mapProjectRow,
  mapReminderRow,
  mapShortcutRow,
  mapSubtaskRow,
  mapSyncTombstoneRow,
} from '../infrastructure/db';
import {
  markCatalogAppDismissed,
  reconcileStarterCatalogForUser,
} from '../application/catalogReconciliationService';
import {
  cleanTagsList,
  executeDocumentsImport,
  recordSyncTombstone,
  syncDocumentTags,
  validateCollectionParent,
} from '../application/documentsService';
import {
  completeTaskWithIntegration,
  deleteTaskWithLinkedEntities,
  hydrateTasksWithSubtasks,
} from '../application/taskIntegrationService';
import { safeFetchText } from '../infrastructure/safeFetch';
import { generateRandomToken, sha256Base64Url } from '../middleware/auth';
import { checkRateLimit } from '../middleware/rateLimit';
import { errorResponse, jsonResponse } from '../middleware/securityHeaders';

export async function handlePublicIntegrationIngest(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response | null> {
  if (url.pathname !== '/api/integrations/events' || request.method !== 'POST') {
    return null;
  }

  const authHeader = request.headers.get('Authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer || bearer.length < 16) {
    return errorResponse('UNAUTHORIZED', 'Thiếu API key tích hợp hợp lệ', 401);
  }

  const keyHash = await sha256Base64Url(bearer);
  const integration = await env.DB.prepare(
    `SELECT id, user_id, app_id, status FROM integrations WHERE api_key_hash = ? AND status = 'active'`,
  )
    .bind(keyHash)
    .first<{ id: string; user_id: string; app_id: string; status: string }>();

  if (!integration) {
    return errorResponse('UNAUTHORIZED', 'API key tích hợp không hợp lệ hoặc đã thu hồi', 401);
  }

  const rl = await checkRateLimit(env.DB, `ingest:${integration.id}`, 60, 60_000);
  if (!rl.allowed) {
    return errorResponse('RATE_LIMITED', 'Vượt quá giới hạn gửi sự kiện học tập', 429);
  }

  const body = await request.json().catch(() => null);
  const parsed = LearningEventIngestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse('VALIDATION_ERROR', 'Payload sự kiện không khớp lifehub-learning/v1', 400);
  }

  const ev = parsed.data;
  const nowIso = new Date().toISOString();
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO integration_events
     (id, user_id, integration_id, external_event_id, event_type, duration_seconds, summary_json, occurred_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      integration.user_id,
      integration.id,
      ev.eventId,
      ev.eventType,
      ev.durationSeconds,
      JSON.stringify(ev.summary ?? {}),
      ev.occurredAt,
      nowIso,
    )
    .run();

  if ((ins.meta.changes ?? 0) > 0) {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO activity_events (id, user_id, app_id, event_type, source_type, duration_seconds, metadata_json, occurred_at)
         VALUES (?, ?, ?, ?, 'external_integration', ?, ?, ?)`,
      ).bind(
        crypto.randomUUID(),
        integration.user_id,
        integration.app_id,
        ev.eventType,
        ev.durationSeconds,
        JSON.stringify(ev.summary ?? {}),
        ev.occurredAt,
      ),
      env.DB.prepare('UPDATE integrations SET last_synced_at = ?, updated_at = ? WHERE id = ?').bind(
        nowIso,
        nowIso,
        integration.id,
      ),
    ]);
  }

  return jsonResponse({ ok: true, deduplicated: (ins.meta.changes ?? 0) === 0 });
}

export async function handleSyncAndSettingsRoutes(
  request: Request,
  url: URL,
  env: Env,
  auth: AuthenticatedContext,
): Promise<Response | null> {
  // User settings
  if (url.pathname === '/api/settings' && request.method === 'GET') {
    const settings = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    return jsonResponse({ settings });
  }

  if (url.pathname === '/api/settings' && (request.method === 'PATCH' || request.method === 'PUT')) {
    const body = await request.json().catch(() => null);
    const parsed = SettingsUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Cài đặt không hợp lệ', 400);
    }

    const cur = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    const d = parsed.data;
    const nowIso = new Date().toISOString();

    await env.DB.prepare(
      `UPDATE user_settings SET
         theme = ?, timezone = ?, quiet_hours_enabled = ?, quiet_hours_start = ?, quiet_hours_end = ?,
         lockscreen_privacy = ?, today_widgets_json = ?, auto_open_on_notification = ?, developer_center_enabled = ?,
         updated_at = ?
       WHERE user_id = ?`,
    )
      .bind(
        d.theme ?? cur.theme,
        d.timezone ?? cur.timezone,
        (d.quietHoursEnabled ?? cur.quietHoursEnabled) ? 1 : 0,
        d.quietHoursStart ?? cur.quietHoursStart,
        d.quietHoursEnd ?? cur.quietHoursEnd,
        (d.lockscreenPrivacy ?? cur.lockscreenPrivacy) ? 1 : 0,
        JSON.stringify(d.todayWidgets ?? cur.todayWidgets),
        (d.autoOpenOnNotification ?? cur.autoOpenOnNotification) ? 1 : 0,
        (d.developerCenterEnabled ?? cur.developerCenterEnabled) ? 1 : 0,
        nowIso,
        auth.userId,
      )
      .run();

    const updated = await getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE);
    return jsonResponse({ settings: updated });
  }

  // Backup Export
  if (url.pathname === '/api/backup/export' && request.method === 'GET') {
    const [
      settings,
      categories,
      apps,
      shortcuts,
      reminders,
      events,
      goals,
      focus,
      areas,
      projects,
      tasks,
      subtasks,
      docCollections,
      documents,
      docAssociations,
    ] = await Promise.all([
      getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE),
      env.DB.prepare('SELECT * FROM categories WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM applications WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM application_shortcuts WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM reminders WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM calendar_events WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM goals WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM focus_sessions WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM areas WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM task_subtasks WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB
        .prepare('SELECT * FROM document_collections WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC')
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
      env.DB
        .prepare('SELECT * FROM documents WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC')
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
      env.DB
        .prepare('SELECT * FROM document_associations WHERE user_id = ? ORDER BY created_at ASC')
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
    ]);

    return jsonResponse({
      schemaVersion: 'lifehub-backup/v1',
      exportedAt: new Date().toISOString(),
      data: {
        settings,
        categories: categories.results.map(mapCategoryRow),
        applications: apps.results.map((r) => mapApplicationRow(r)),
        shortcuts: shortcuts.results.map(mapShortcutRow),
        reminders: reminders.results.map(mapReminderRow),
        calendarEvents: events.results.map(mapCalendarEventRow),
        goals: goals.results.map(mapGoalRow),
        focusSessions: focus.results.map(mapFocusSessionRow),
        areas: areas.results.map(mapAreaRow),
        projects: projects.results.map(mapProjectRow),
        tasks: await hydrateTasksWithSubtasks(env.DB, auth.userId, tasks.results),
        subtasks: subtasks.results.map(mapSubtaskRow),
        documentCollections: docCollections.results.map(mapDocumentCollectionRow),
        documents: documents.results.map(mapDocumentRow),
        documentAssociations: docAssociations.results.map(mapDocumentAssociationRow),
      },
    });
  }

  // Backup Import / Restore (validated, additive/upsert, never runs unvalidated raw SQL)
  if (url.pathname === '/api/backup/import' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        schemaVersion: z.literal('lifehub-backup/v1'),
        duplicateStrategy: z.enum(['skip', 'update']).optional(),
        data: z.object({
          categories: z.array(z.record(z.string(), z.unknown())).max(100).default([]),
          applications: z.array(z.record(z.string(), z.unknown())).max(300).default([]),
          shortcuts: z.array(z.record(z.string(), z.unknown())).max(1000).default([]),
          reminders: z.array(z.record(z.string(), z.unknown())).max(500).default([]),
          calendarEvents: z.array(z.record(z.string(), z.unknown())).max(1000).default([]),
          goals: z.array(z.record(z.string(), z.unknown())).max(200).default([]),
          areas: z.array(z.record(z.string(), z.unknown())).max(100).default([]),
          projects: z.array(z.record(z.string(), z.unknown())).max(300).default([]),
          tasks: z.array(z.record(z.string(), z.unknown())).max(2000).default([]),
          subtasks: z.array(z.record(z.string(), z.unknown())).max(5000).default([]),
          documentCollections: z.array(z.record(z.string(), z.unknown())).max(200).default([]),
          documents: z.array(z.record(z.string(), z.unknown())).max(1000).default([]),
          documentAssociations: z.array(z.record(z.string(), z.unknown())).max(3000).default([]),
        }),
      })
      .safeParse(body);

    if (!parsed.success) {
      return errorResponse('INVALID_BACKUP', 'Tệp sao lưu không đúng định dạng lifehub-backup/v1', 400);
    }

    const d = parsed.data.data;
    const nowIso = new Date().toISOString();
    const stmts: D1PreparedStatement[] = [];

    for (const c of d.categories) {
      const id = typeof c['id'] === 'string' ? c['id'] : crypto.randomUUID();
      const name = typeof c['name'] === 'string' ? c['name'].slice(0, 48) : 'Khác';
      const slug = typeof c['slug'] === 'string' ? c['slug'].slice(0, 48) : id;
      const color = typeof c['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c['color']) ? c['color'] : '#315C49';
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO categories (id, user_id, name, slug, color, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, auth.userId, name, slug, color, Number(c['sortOrder'] ?? 0), nowIso, nowIso),
      );
    }

    const existingAppsRows = await env.DB.prepare(
      'SELECT id, catalog_key, url FROM applications WHERE user_id = ?',
    )
      .bind(auth.userId)
      .all<{ id: string; catalog_key: string | null; url: string | null }>();
    const existingAppIds = new Set(existingAppsRows.results.map((r) => r.id));
    const existingCatalogKeys = new Set(
      existingAppsRows.results.map((r) => r.catalog_key).filter((k): k is string => Boolean(k)),
    );
    const existingNormAppUrls = new Set(
      existingAppsRows.results
        .map((r) => normalizeAppUrl(r.url))
        .filter((u): u is string => Boolean(u)),
    );

    for (const a of d.applications) {
      const id = typeof a['id'] === 'string' ? a['id'] : crypto.randomUUID();
      const catalogKey = typeof a['catalogKey'] === 'string' ? a['catalogKey'].slice(0, 64) : null;
      const name = typeof a['name'] === 'string' ? a['name'].slice(0, 80) : 'Ứng dụng';
      const urlVal = typeof a['url'] === 'string' && /^https?:\/\//i.test(a['url']) ? a['url'] : null;
      const normUrl = normalizeAppUrl(urlVal);
      if (
        existingAppIds.has(id) ||
        (catalogKey && existingCatalogKeys.has(catalogKey)) ||
        (normUrl && existingNormAppUrls.has(normUrl))
      ) {
        continue;
      }
      existingAppIds.add(id);
      if (catalogKey) existingCatalogKeys.add(catalogKey);
      if (normUrl) existingNormAppUrls.add(normUrl);

      const iconTypeRaw = a['iconType'];
      const iconType =
        iconTypeRaw === 'favicon' || iconTypeRaw === 'monogram' || iconTypeRaw === 'lucide'
          ? iconTypeRaw
          : 'lucide';

      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO applications
           (id, user_id, catalog_key, category_id, name, description, url, url_configured, repo_url, docs_url, icon_type, icon_value, color, tags_json, is_pinned, is_favorite, is_hidden, is_archived, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          auth.userId,
          catalogKey,
          typeof a['categoryId'] === 'string' ? a['categoryId'] : null,
          name,
          typeof a['description'] === 'string' ? a['description'].slice(0, 300) : '',
          urlVal,
          urlVal ? 1 : 0,
          typeof a['repoUrl'] === 'string' ? a['repoUrl'] : null,
          typeof a['docsUrl'] === 'string' ? a['docsUrl'] : null,
          iconType,
          typeof a['iconValue'] === 'string' ? a['iconValue'] : 'Globe',
          typeof a['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(a['color']) ? a['color'] : '#315C49',
          JSON.stringify(Array.isArray(a['tags']) ? a['tags'] : []),
          a['isPinned'] ? 1 : 0,
          a['isFavorite'] ? 1 : 0,
          a['isHidden'] ? 1 : 0,
          a['isArchived'] ? 1 : 0,
          Number(a['sortOrder'] ?? 0),
          nowIso,
          nowIso,
        ),
      );
    }

    for (const sc of d.shortcuts) {
      if (typeof sc['appId'] !== 'string' || typeof sc['label'] !== 'string' || typeof sc['pathOrUrl'] !== 'string') {
        continue;
      }
      const id = typeof sc['id'] === 'string' ? sc['id'] : crypto.randomUUID();
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO application_shortcuts (id, user_id, app_id, label, path_or_url, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, auth.userId, sc['appId'], sc['label'].slice(0, 60), sc['pathOrUrl'].slice(0, 512), Number(sc['sortOrder'] ?? 0), nowIso, nowIso),
      );
    }

    for (const r of d.reminders) {
      if (typeof r['title'] !== 'string' || typeof r['scheduleKind'] !== 'string') continue;
      const id = typeof r['id'] === 'string' ? r['id'] : crypto.randomUUID();
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO reminders
           (id, user_id, app_id, title, body, schedule_kind, local_time, timezone, weekdays_json, start_date, is_enabled, status, next_run_utc, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          auth.userId,
          typeof r['appId'] === 'string' ? r['appId'] : null,
          r['title'].slice(0, 120),
          typeof r['body'] === 'string' ? r['body'].slice(0, 280) : '',
          r['scheduleKind'],
          typeof r['localTime'] === 'string' ? r['localTime'] : '08:00',
          typeof r['timezone'] === 'string' ? r['timezone'] : 'Asia/Ho_Chi_Minh',
          JSON.stringify(Array.isArray(r['weekdays']) ? r['weekdays'] : [1, 2, 3, 4, 5]),
          typeof r['startDate'] === 'string' ? r['startDate'] : nowIso.slice(0, 10),
          r['isEnabled'] === false ? 0 : 1,
          typeof r['status'] === 'string' ? r['status'] : 'active',
          typeof r['nextRunUtc'] === 'string' ? r['nextRunUtc'] : null,
          nowIso,
          nowIso,
        ),
      );
    }

    for (const ev of d.calendarEvents) {
      if (typeof ev['title'] !== 'string' || typeof ev['startUtc'] !== 'string') continue;
      const id = typeof ev['id'] === 'string' ? ev['id'] : crypto.randomUUID();
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO calendar_events
           (id, user_id, app_id, title, description, event_kind, start_utc, end_utc, all_day, timezone, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          auth.userId,
          typeof ev['appId'] === 'string' ? ev['appId'] : null,
          ev['title'].slice(0, 120),
          typeof ev['description'] === 'string' ? ev['description'].slice(0, 500) : '',
          typeof ev['eventKind'] === 'string' ? ev['eventKind'] : 'study',
          ev['startUtc'],
          typeof ev['endUtc'] === 'string' ? ev['endUtc'] : null,
          ev['allDay'] ? 1 : 0,
          typeof ev['timezone'] === 'string' ? ev['timezone'] : 'Asia/Ho_Chi_Minh',
          typeof ev['status'] === 'string' ? ev['status'] : 'scheduled',
          nowIso,
          nowIso,
        ),
      );
    }

    for (const g of d.goals) {
      if (typeof g['title'] !== 'string') continue;
      const id = typeof g['id'] === 'string' ? g['id'] : crypto.randomUUID();
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO goals (id, user_id, app_id, title, description, period_type, target_count, unit, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          auth.userId,
          typeof g['appId'] === 'string' ? g['appId'] : null,
          g['title'].slice(0, 100),
          typeof g['description'] === 'string' ? g['description'].slice(0, 300) : '',
          typeof g['periodType'] === 'string' ? g['periodType'] : 'daily',
          Number(g['targetCount'] ?? 1),
          typeof g['unit'] === 'string' ? g['unit'].slice(0, 32) : 'phiên',
          g['isActive'] === false ? 0 : 1,
          nowIso,
          nowIso,
        ),
      );
    }

    for (const ar of d.areas) {
      if (typeof ar['name'] !== 'string') continue;
      const id = typeof ar['id'] === 'string' ? ar['id'] : crypto.randomUUID();
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO areas (id, user_id, name, description, color, sort_order, is_archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          auth.userId,
          ar['name'].slice(0, 64),
          typeof ar['description'] === 'string' ? ar['description'].slice(0, 240) : '',
          typeof ar['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(ar['color']) ? ar['color'] : '#0D6E6E',
          Number(ar['sortOrder'] ?? 100),
          ar['isArchived'] ? 1 : 0,
          nowIso,
          nowIso,
        ),
      );
    }

    for (const pr of d.projects) {
      if (typeof pr['name'] !== 'string') continue;
      const id = typeof pr['id'] === 'string' ? pr['id'] : crypto.randomUUID();
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO projects (id, user_id, area_id, app_id, name, description, goal_summary, deadline_utc, status, color, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          auth.userId,
          typeof pr['areaId'] === 'string' ? pr['areaId'] : null,
          typeof pr['appId'] === 'string' ? pr['appId'] : null,
          pr['name'].slice(0, 96),
          typeof pr['description'] === 'string' ? pr['description'].slice(0, 400) : '',
          typeof pr['goalSummary'] === 'string' ? pr['goalSummary'].slice(0, 240) : '',
          typeof pr['deadlineUtc'] === 'string' ? pr['deadlineUtc'] : null,
          typeof pr['status'] === 'string' ? pr['status'] : 'active',
          typeof pr['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(pr['color']) ? pr['color'] : '#0D6E6E',
          Number(pr['sortOrder'] ?? 100),
          nowIso,
          nowIso,
        ),
      );
    }

    for (const tk of d.tasks) {
      if (typeof tk['title'] !== 'string') continue;
      const id = typeof tk['id'] === 'string' ? tk['id'] : crypto.randomUUID();
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO tasks
           (id, user_id, project_id, area_id, app_id, shortcut_id, title, description, status, priority, start_date, due_date, due_time, deadline_utc, estimated_minutes, recurrence_kind, recurrence_weekdays_json, recurrence_interval_days, remind_before_minutes, tags_json, sort_order, completed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          auth.userId,
          typeof tk['projectId'] === 'string' ? tk['projectId'] : null,
          typeof tk['areaId'] === 'string' ? tk['areaId'] : null,
          typeof tk['appId'] === 'string' ? tk['appId'] : null,
          typeof tk['shortcutId'] === 'string' ? tk['shortcutId'] : null,
          tk['title'].slice(0, 160),
          typeof tk['description'] === 'string' ? tk['description'].slice(0, 1500) : '',
          typeof tk['status'] === 'string' ? tk['status'] : 'todo',
          typeof tk['priority'] === 'string' ? tk['priority'] : 'normal',
          typeof tk['startDate'] === 'string' ? tk['startDate'] : null,
          typeof tk['dueDate'] === 'string' ? tk['dueDate'] : null,
          typeof tk['dueTime'] === 'string' ? tk['dueTime'] : null,
          typeof tk['deadlineUtc'] === 'string' ? tk['deadlineUtc'] : null,
          typeof tk['estimatedMinutes'] === 'number' ? tk['estimatedMinutes'] : null,
          typeof tk['recurrenceKind'] === 'string' ? tk['recurrenceKind'] : 'none',
          JSON.stringify(Array.isArray(tk['recurrenceWeekdays']) ? tk['recurrenceWeekdays'] : []),
          typeof tk['recurrenceIntervalDays'] === 'number' ? tk['recurrenceIntervalDays'] : null,
          typeof tk['remindBeforeMinutes'] === 'number' ? tk['remindBeforeMinutes'] : null,
          JSON.stringify(Array.isArray(tk['tags']) ? tk['tags'] : []),
          Number(tk['sortOrder'] ?? 100),
          typeof tk['completedAt'] === 'string' ? tk['completedAt'] : null,
          nowIso,
          nowIso,
        ),
      );
    }

    for (const sb of d.subtasks) {
      if (typeof sb['taskId'] !== 'string' || typeof sb['title'] !== 'string') continue;
      const id = typeof sb['id'] === 'string' ? sb['id'] : crypto.randomUUID();
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO task_subtasks (id, user_id, task_id, title, is_completed, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          id,
          auth.userId,
          sb['taskId'],
          sb['title'].slice(0, 140),
          sb['isCompleted'] ? 1 : 0,
          Number(sb['sortOrder'] ?? 100),
          nowIso,
          nowIso,
        ),
      );
    }

    if (stmts.length > 0) {
      // Batch in chunks of 50 statements for D1 reliability
      for (let i = 0; i < stmts.length; i += 50) {
        await env.DB.batch(stmts.slice(i, i + 50));
      }
    }

    let docSummary = { createdCollections: 0, createdDocuments: 0, updatedDocuments: 0, skippedDocuments: 0 };
    if (d.documentCollections.length > 0 || d.documents.length > 0) {
      const sanitizedCollections = d.documentCollections
        .filter((c) => typeof c['name'] === 'string' && c['name'].trim().length > 0)
        .map((c) => ({
          id: typeof c['id'] === 'string' ? c['id'] : undefined,
          parentId: typeof c['parentId'] === 'string' ? c['parentId'] : null,
          name: String(c['name']).slice(0, 80),
          description: typeof c['description'] === 'string' ? c['description'].slice(0, 300) : '',
          iconValue: typeof c['iconValue'] === 'string' ? c['iconValue'].slice(0, 64) : 'Folder',
          color:
            typeof c['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c['color'])
              ? c['color']
              : '#315C49',
          sortOrder: typeof c['sortOrder'] === 'number' ? c['sortOrder'] : 0,
          isPinned: Boolean(c['isPinned']),
        }));
      const sanitizedDocs = d.documents
        .filter(
          (doc) =>
            typeof doc['title'] === 'string' &&
            doc['title'].trim().length > 0 &&
            typeof doc['url'] === 'string' &&
            isValidDocumentUrl(doc['url']),
        )
        .map((doc) => ({
          id: typeof doc['id'] === 'string' ? doc['id'] : undefined,
          collectionId: typeof doc['collectionId'] === 'string' ? doc['collectionId'] : null,
          title: String(doc['title']).slice(0, 140),
          url: String(doc['url']),
          docType: DocumentTypeSchema.safeParse(doc['docType']).success
            ? (doc['docType'] as DocumentType)
            : undefined,
          description: typeof doc['description'] === 'string' ? doc['description'].slice(0, 400) : '',
          notes: typeof doc['notes'] === 'string' ? doc['notes'].slice(0, 2000) : '',
          iconValue: typeof doc['iconValue'] === 'string' ? doc['iconValue'].slice(0, 64) : undefined,
          color:
            typeof doc['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(doc['color'])
              ? doc['color']
              : undefined,
          tags: Array.isArray(doc['tags'])
            ? doc['tags'].filter((t): t is string => typeof t === 'string')
            : [],
          sortOrder: typeof doc['sortOrder'] === 'number' ? doc['sortOrder'] : 0,
          isFavorite: Boolean(doc['isFavorite']),
          isPinned: Boolean(doc['isPinned']),
          isArchived: Boolean(doc['isArchived']),
        }));

      docSummary = await executeDocumentsImport(
        env.DB,
        auth.userId,
        { collections: sanitizedCollections, documents: sanitizedDocs },
        parsed.data.duplicateStrategy ?? 'skip',
      );
    }

    if (d.documentAssociations.length > 0) {
      const assocStmts: D1PreparedStatement[] = [];
      for (const assoc of d.documentAssociations) {
        if (
          typeof assoc['documentId'] !== 'string' ||
          typeof assoc['entityType'] !== 'string' ||
          typeof assoc['entityId'] !== 'string'
        ) {
          continue;
        }
        assocStmts.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO document_associations (id, user_id, document_id, entity_type, entity_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          ).bind(
            typeof assoc['id'] === 'string' ? assoc['id'] : crypto.randomUUID(),
            auth.userId,
            assoc['documentId'],
            assoc['entityType'],
            assoc['entityId'],
            nowIso,
          ),
        );
      }
      for (let i = 0; i < assocStmts.length; i += 50) {
        await env.DB.batch(assocStmts.slice(i, i + 50));
      }
    }

    return jsonResponse({
      ok: true,
      restoredStatements:
        stmts.length + docSummary.createdCollections + docSummary.createdDocuments + docSummary.updatedDocuments,
      documentsSummary: docSummary,
    });
  }

  // Cloud Sync Pull (supports full snapshot or incremental ?since=ISO with tombstones)
  if (url.pathname === '/api/sync/pull' && request.method === 'GET') {
    await reconcileStarterCatalogForUser(env.DB, auth.userId);
    const since = url.searchParams.get('since');
    const isIncremental = Boolean(since && !Number.isNaN(Date.parse(since)));

    const [
      settings,
      categories,
      apps,
      shortcuts,
      reminders,
      events,
      goals,
      areas,
      projects,
      tasks,
      docCollections,
      documents,
      docAssociations,
      tombstones,
    ] = await Promise.all([
      getOrCreateUserSettings(env.DB, auth.userId, env.DEFAULT_TIMEZONE),
      env.DB.prepare('SELECT * FROM categories WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM applications WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM application_shortcuts WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM reminders WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM calendar_events WHERE user_id = ? ORDER BY start_utc ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM goals WHERE user_id = ?').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM areas WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY sort_order ASC').bind(auth.userId).all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY sort_order ASC, due_date ASC').bind(auth.userId).all<Record<string, unknown>>(),
      isIncremental
        ? env.DB.prepare(
            'SELECT * FROM document_collections WHERE user_id = ? AND updated_at > ? ORDER BY sort_order ASC',
          )
            .bind(auth.userId, since!)
            .all<Record<string, unknown>>()
        : env.DB.prepare(
            'SELECT * FROM document_collections WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC',
          )
            .bind(auth.userId)
            .all<Record<string, unknown>>(),
      isIncremental
        ? env.DB.prepare('SELECT * FROM documents WHERE user_id = ? AND updated_at > ? ORDER BY sort_order ASC')
            .bind(auth.userId, since!)
            .all<Record<string, unknown>>()
        : env.DB.prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY sort_order ASC')
            .bind(auth.userId)
            .all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM document_associations WHERE user_id = ? ORDER BY created_at DESC')
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
      isIncremental
        ? env.DB.prepare('SELECT * FROM sync_tombstones WHERE user_id = ? AND deleted_at > ? ORDER BY deleted_at ASC')
            .bind(auth.userId, since!)
            .all<Record<string, unknown>>()
        : env.DB.prepare('SELECT * FROM sync_tombstones WHERE user_id = ? ORDER BY deleted_at DESC LIMIT 200')
            .bind(auth.userId)
            .all<Record<string, unknown>>(),
    ]);

    return jsonResponse({
      serverTimestamp: new Date().toISOString(),
      incremental: isIncremental,
      settings,
      categories: categories.results.map(mapCategoryRow),
      applications: apps.results.map((r) => mapApplicationRow(r)),
      shortcuts: shortcuts.results.map(mapShortcutRow),
      reminders: reminders.results.map(mapReminderRow),
      calendarEvents: events.results.map(mapCalendarEventRow),
      goals: goals.results.map(mapGoalRow),
      areas: areas.results.map(mapAreaRow),
      projects: projects.results.map(mapProjectRow),
      tasks: await hydrateTasksWithSubtasks(env.DB, auth.userId, tasks.results),
      documentCollections: docCollections.results.map(mapDocumentCollectionRow),
      documents: documents.results.map(mapDocumentRow),
      documentAssociations: docAssociations.results.map(mapDocumentAssociationRow),
      tombstones: tombstones.results.map(mapSyncTombstoneRow),
    });
  }

  // Cloud Sync Push (idempotent offline mutation replay with optimistic version conflict detection)
  if (url.pathname === '/api/sync/push' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        mutations: z.array(
          z.object({
            mutationId: z.string().min(1).max(96),
            entityType: z.enum([
              'application',
              'shortcut',
              'reminder',
              'event',
              'goal',
              'settings',
              'area',
              'project',
              'task',
              'document',
              'document_collection',
              'document_association',
            ]),
            operation: z.enum(['upsert', 'delete']),
            entityId: z.string().min(1).max(64),
            baseVersion: z.number().int().nullable(),
            payload: z.record(z.string(), z.unknown()),
            clientTimestamp: z.string(),
          }),
        ),
      })
      .safeParse(body);

    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Danh sách đồng bộ không hợp lệ', 400);

    const appliedIds: string[] = [];
    const conflicts: SyncConflict[] = [];
    const nowIso = new Date().toISOString();

    for (const m of parsed.data.mutations as SyncMutation[]) {
      const seen = await env.DB.prepare(
        'SELECT mutation_id FROM sync_idempotency WHERE user_id = ? AND mutation_id = ?',
      )
        .bind(auth.userId, m.mutationId)
        .first<{ mutation_id: string }>();
      if (seen) {
        appliedIds.push(m.mutationId);
        continue;
      }

      if (m.entityType === 'application') {
        const existing = await env.DB.prepare('SELECT * FROM applications WHERE id = ? AND user_id = ?')
          .bind(m.entityId, auth.userId)
          .first<Record<string, unknown>>();
        if (existing && m.baseVersion !== null && Number(existing['version']) !== m.baseVersion) {
          conflicts.push({
            mutationId: m.mutationId,
            entityType: m.entityType,
            entityId: m.entityId,
            clientVersion: m.baseVersion,
            serverVersion: Number(existing['version']),
            serverRecord: mapApplicationRow(existing),
            reason: 'Dữ liệu trên máy chủ đã được cập nhật mới hơn từ thiết bị khác.',
          });
          continue;
        }
        if (m.operation === 'delete') {
          await env.DB.prepare('DELETE FROM applications WHERE id = ? AND user_id = ?')
            .bind(m.entityId, auth.userId)
            .run();
          if (existing?.['catalog_key']) {
            await markCatalogAppDismissed(env.DB, auth.userId, String(existing['catalog_key']));
          }
        } else if (existing) {
          const p = m.payload;
          const nextIconType =
            p['iconType'] === 'lucide' || p['iconType'] === 'favicon' || p['iconType'] === 'monogram'
              ? p['iconType']
              : null;
          await env.DB.prepare(
            `UPDATE applications SET
               name = COALESCE(?, name), description = COALESCE(?, description),
               url = ?, url_configured = ?,
               icon_type = COALESCE(?, icon_type), icon_value = COALESCE(?, icon_value),
               color = COALESCE(?, color),
               is_pinned = COALESCE(?, is_pinned), is_favorite = COALESCE(?, is_favorite),
               is_hidden = COALESCE(?, is_hidden), is_archived = COALESCE(?, is_archived),
               version = version + 1, updated_at = ?
             WHERE id = ? AND user_id = ?`,
          )
            .bind(
              typeof p['name'] === 'string' ? p['name'] : null,
              typeof p['description'] === 'string' ? p['description'] : null,
              typeof p['url'] === 'string' ? p['url'] : (existing['url'] as string | null),
              typeof p['url'] === 'string' && p['url'] ? 1 : existing['url_configured'],
              nextIconType,
              typeof p['iconValue'] === 'string' ? p['iconValue'] : null,
              typeof p['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(p['color']) ? p['color'] : null,
              typeof p['isPinned'] === 'boolean' ? (p['isPinned'] ? 1 : 0) : null,
              typeof p['isFavorite'] === 'boolean' ? (p['isFavorite'] ? 1 : 0) : null,
              typeof p['isHidden'] === 'boolean' ? (p['isHidden'] ? 1 : 0) : null,
              typeof p['isArchived'] === 'boolean' ? (p['isArchived'] ? 1 : 0) : null,
              nowIso,
              m.entityId,
              auth.userId,
            )
            .run();
        }
      } else if (m.entityType === 'event' && m.operation === 'delete') {
        await env.DB.prepare('DELETE FROM calendar_events WHERE id = ? AND user_id = ?')
          .bind(m.entityId, auth.userId)
          .run();
      } else if (m.entityType === 'reminder' && m.operation === 'delete') {
        await env.DB.prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?')
          .bind(m.entityId, auth.userId)
          .run();
      } else if (m.entityType === 'task') {
        if (m.operation === 'delete') {
          await deleteTaskWithLinkedEntities(env.DB, auth.userId, m.entityId);
        } else {
          const p = m.payload;
          const existingTask = await env.DB.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
            .bind(m.entityId, auth.userId)
            .first<Record<string, unknown>>();

          if (existingTask) {
            if (m.baseVersion !== null && Number(existingTask['version']) !== m.baseVersion) {
              const conflictList = await hydrateTasksWithSubtasks(env.DB, auth.userId, [existingTask]);
              conflicts.push({
                mutationId: m.mutationId,
                entityType: m.entityType,
                entityId: m.entityId,
                clientVersion: m.baseVersion,
                serverVersion: Number(existingTask['version']),
                serverRecord: conflictList[0] ?? existingTask,
                reason: 'Công việc này đã được cập nhật mới hơn từ thiết bị khác.',
              });
              continue;
            }
            if (p['status'] === 'done' && String(existingTask['status']) !== 'done') {
              await completeTaskWithIntegration(
                env.DB,
                auth.userId,
                m.entityId,
                env.DEFAULT_TIMEZONE ?? 'Asia/Ho_Chi_Minh',
              );
            } else {
              await env.DB.prepare(
                `UPDATE tasks SET
                   title = COALESCE(?, title),
                   description = COALESCE(?, description),
                   status = COALESCE(?, status),
                   priority = COALESCE(?, priority),
                   due_date = COALESCE(?, due_date),
                   version = version + 1,
                   updated_at = ?
                 WHERE id = ? AND user_id = ?`,
              )
                .bind(
                  typeof p['title'] === 'string' ? p['title'].slice(0, 160) : null,
                  typeof p['description'] === 'string' ? p['description'].slice(0, 1500) : null,
                  typeof p['status'] === 'string' ? p['status'] : null,
                  typeof p['priority'] === 'string' ? p['priority'] : null,
                  typeof p['dueDate'] === 'string' ? p['dueDate'] : null,
                  nowIso,
                  m.entityId,
                  auth.userId,
                )
                .run();
            }
          } else if (typeof p['title'] === 'string' && p['title'].trim()) {
            await env.DB.prepare(
              `INSERT INTO tasks
               (id, user_id, project_id, area_id, app_id, title, description, status, priority, due_date, due_time, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
              .bind(
                m.entityId,
                auth.userId,
                typeof p['projectId'] === 'string' ? p['projectId'] : null,
                typeof p['areaId'] === 'string' ? p['areaId'] : null,
                typeof p['appId'] === 'string' ? p['appId'] : null,
                p['title'].trim().slice(0, 160),
                typeof p['description'] === 'string' ? p['description'].slice(0, 1500) : '',
                typeof p['status'] === 'string' ? p['status'] : 'todo',
                typeof p['priority'] === 'string' ? p['priority'] : 'normal',
                typeof p['dueDate'] === 'string' ? p['dueDate'] : null,
                typeof p['dueTime'] === 'string' ? p['dueTime'] : null,
                nowIso,
                nowIso,
              )
              .run();
          }
        }
      } else if (m.entityType === 'project') {
        if (m.operation === 'delete') {
          await env.DB.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?')
            .bind(m.entityId, auth.userId)
            .run();
        } else if (typeof m.payload['name'] === 'string') {
          await env.DB.prepare(
            `INSERT INTO projects (id, user_id, area_id, app_id, name, description, status, color, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               description = excluded.description,
               status = excluded.status,
               version = projects.version + 1,
               updated_at = excluded.updated_at`,
          )
            .bind(
              m.entityId,
              auth.userId,
              typeof m.payload['areaId'] === 'string' ? m.payload['areaId'] : null,
              typeof m.payload['appId'] === 'string' ? m.payload['appId'] : null,
              m.payload['name'].slice(0, 96),
              typeof m.payload['description'] === 'string' ? m.payload['description'].slice(0, 400) : '',
              typeof m.payload['status'] === 'string' ? m.payload['status'] : 'active',
              typeof m.payload['color'] === 'string' ? m.payload['color'] : '#0D6E6E',
              nowIso,
              nowIso,
            )
            .run();
        }
      } else if (m.entityType === 'area') {
        if (m.operation === 'delete') {
          await env.DB.prepare('DELETE FROM areas WHERE id = ? AND user_id = ?')
            .bind(m.entityId, auth.userId)
            .run();
        } else if (typeof m.payload['name'] === 'string') {
          await env.DB.prepare(
            `INSERT INTO areas (id, user_id, name, description, color, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               description = excluded.description,
               version = areas.version + 1,
               updated_at = excluded.updated_at`,
          )
            .bind(
              m.entityId,
              auth.userId,
              m.payload['name'].slice(0, 64),
              typeof m.payload['description'] === 'string' ? m.payload['description'].slice(0, 240) : '',
              typeof m.payload['color'] === 'string' ? m.payload['color'] : '#0D6E6E',
              nowIso,
              nowIso,
            )
            .run();
        }
      } else if (m.entityType === 'document_collection') {
        const existingCol = await env.DB.prepare(
          'SELECT * FROM document_collections WHERE id = ? AND user_id = ?',
        )
          .bind(m.entityId, auth.userId)
          .first<Record<string, unknown>>();
        if (existingCol && m.baseVersion !== null && Number(existingCol['version']) !== m.baseVersion) {
          conflicts.push({
            mutationId: m.mutationId,
            entityType: m.entityType,
            entityId: m.entityId,
            clientVersion: m.baseVersion,
            serverVersion: Number(existingCol['version']),
            serverRecord: mapDocumentCollectionRow(existingCol),
            reason: 'Bộ sưu tập đã được cập nhật mới hơn từ thiết bị khác.',
          });
          continue;
        }
        if (m.operation === 'delete') {
          await env.DB.prepare(
            'UPDATE document_collections SET deleted_at = ?, is_pinned = 0, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
          )
            .bind(nowIso, nowIso, m.entityId, auth.userId)
            .run();
          await recordSyncTombstone(env.DB, auth.userId, 'document_collection', m.entityId, nowIso);
        } else {
          const p = m.payload;
          if (existingCol) {
            const curCol = mapDocumentCollectionRow(existingCol);
            const nextParent =
              p['parentId'] !== undefined
                ? typeof p['parentId'] === 'string'
                  ? p['parentId']
                  : null
                : curCol.parentId;
            const cycleCheck = await validateCollectionParent(
              env.DB,
              auth.userId,
              m.entityId,
              nextParent,
            );
            await env.DB.prepare(
              `UPDATE document_collections SET
                 parent_id = ?, name = ?, description = ?, icon_value = ?, color = ?,
                 sort_order = ?, is_pinned = ?, version = version + 1, updated_at = ?
               WHERE id = ? AND user_id = ?`,
            )
              .bind(
                cycleCheck.valid ? nextParent : curCol.parentId,
                typeof p['name'] === 'string' && p['name'].trim() ? p['name'].trim().slice(0, 80) : curCol.name,
                typeof p['description'] === 'string' ? p['description'].slice(0, 300) : curCol.description,
                typeof p['iconValue'] === 'string' ? p['iconValue'].slice(0, 64) : curCol.iconValue,
                typeof p['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(p['color'])
                  ? p['color']
                  : curCol.color,
                typeof p['sortOrder'] === 'number' ? p['sortOrder'] : curCol.sortOrder,
                typeof p['isPinned'] === 'boolean' ? (p['isPinned'] ? 1 : 0) : curCol.isPinned ? 1 : 0,
                nowIso,
                m.entityId,
                auth.userId,
              )
              .run();
          } else if (typeof p['name'] === 'string' && p['name'].trim()) {
            const candidateParent = typeof p['parentId'] === 'string' ? p['parentId'] : null;
            const cycleCheck = await validateCollectionParent(
              env.DB,
              auth.userId,
              m.entityId,
              candidateParent,
            );
            await env.DB.prepare(
              `INSERT INTO document_collections
               (id, user_id, parent_id, name, description, icon_value, color, sort_order, is_pinned, version, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
            )
              .bind(
                m.entityId,
                auth.userId,
                cycleCheck.valid ? candidateParent : null,
                p['name'].trim().slice(0, 80),
                typeof p['description'] === 'string' ? p['description'].slice(0, 300) : '',
                typeof p['iconValue'] === 'string' ? p['iconValue'].slice(0, 64) : 'Folder',
                typeof p['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(p['color'])
                  ? p['color']
                  : '#315C49',
                typeof p['sortOrder'] === 'number' ? p['sortOrder'] : 0,
                p['isPinned'] ? 1 : 0,
                nowIso,
                nowIso,
              )
              .run();
          }
        }
      } else if (m.entityType === 'document') {
        const existingDoc = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
          .bind(m.entityId, auth.userId)
          .first<Record<string, unknown>>();
        if (existingDoc && m.baseVersion !== null && Number(existingDoc['version']) !== m.baseVersion) {
          conflicts.push({
            mutationId: m.mutationId,
            entityType: m.entityType,
            entityId: m.entityId,
            clientVersion: m.baseVersion,
            serverVersion: Number(existingDoc['version']),
            serverRecord: mapDocumentRow(existingDoc),
            reason: 'Tài liệu này đã được chỉnh sửa từ thiết bị khác.',
          });
          continue;
        }
        if (m.operation === 'delete') {
          const permanent = Boolean(m.payload['permanent']);
          if (permanent) {
            await env.DB.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?')
              .bind(m.entityId, auth.userId)
              .run();
            await recordSyncTombstone(env.DB, auth.userId, 'document', m.entityId, nowIso);
          } else {
            await env.DB.prepare(
              'UPDATE documents SET deleted_at = ?, is_pinned = 0, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
            )
              .bind(nowIso, nowIso, m.entityId, auth.userId)
              .run();
          }
        } else {
          const p = m.payload;
          if (existingDoc) {
            const curDoc = mapDocumentRow(existingDoc);
            if (typeof p['url'] === 'string' && !isValidDocumentUrl(p['url'])) {
              continue;
            }
            const nextUrl = typeof p['url'] === 'string' ? p['url'] : curDoc.url;
            const nextNorm = nextUrl !== curDoc.url ? normalizeDocumentUrl(nextUrl) : curDoc.normalizedUrl;
            const nextType = DocumentTypeSchema.safeParse(p['docType']).success
              ? (p['docType'] as DocumentType)
              : nextUrl !== curDoc.url
                ? detectDocumentTypeFromUrl(nextUrl)
                : curDoc.docType;
            const nextTags = Array.isArray(p['tags'])
              ? cleanTagsList(p['tags'].filter((t): t is string => typeof t === 'string'))
              : curDoc.tags;

            await env.DB.prepare(
              `UPDATE documents SET
                 collection_id = ?, title = ?, url = ?, normalized_url = ?, doc_type = ?,
                 description = ?, notes = ?, icon_value = ?, color = ?, tags_json = ?,
                 sort_order = ?, is_favorite = ?, is_pinned = ?, is_archived = ?, deleted_at = ?,
                 version = version + 1, updated_at = ?
               WHERE id = ? AND user_id = ?`,
            )
              .bind(
                p['collectionId'] !== undefined
                  ? typeof p['collectionId'] === 'string'
                    ? p['collectionId']
                    : null
                  : curDoc.collectionId,
                typeof p['title'] === 'string' && p['title'].trim()
                  ? p['title'].trim().slice(0, 140)
                  : curDoc.title,
                nextUrl,
                nextNorm,
                nextType,
                typeof p['description'] === 'string' ? p['description'].slice(0, 400) : curDoc.description,
                typeof p['notes'] === 'string' ? p['notes'].slice(0, 2000) : curDoc.notes,
                typeof p['iconValue'] === 'string' ? p['iconValue'].slice(0, 64) : curDoc.iconValue,
                typeof p['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(p['color'])
                  ? p['color']
                  : curDoc.color,
                JSON.stringify(nextTags),
                typeof p['sortOrder'] === 'number' ? p['sortOrder'] : curDoc.sortOrder,
                typeof p['isFavorite'] === 'boolean' ? (p['isFavorite'] ? 1 : 0) : curDoc.isFavorite ? 1 : 0,
                typeof p['isPinned'] === 'boolean' ? (p['isPinned'] ? 1 : 0) : curDoc.isPinned ? 1 : 0,
                typeof p['isArchived'] === 'boolean' ? (p['isArchived'] ? 1 : 0) : curDoc.isArchived ? 1 : 0,
                p['deletedAt'] !== undefined
                  ? typeof p['deletedAt'] === 'string'
                    ? p['deletedAt']
                    : null
                  : curDoc.deletedAt,
                nowIso,
                m.entityId,
                auth.userId,
              )
              .run();
            if (Array.isArray(p['tags'])) {
              await syncDocumentTags(env.DB, auth.userId, m.entityId, nextTags, nowIso);
            }
          } else if (
            typeof p['title'] === 'string' &&
            p['title'].trim() &&
            typeof p['url'] === 'string' &&
            isValidDocumentUrl(p['url'])
          ) {
            const urlStr = p['url'].trim();
            const docType = DocumentTypeSchema.safeParse(p['docType']).success
              ? (p['docType'] as DocumentType)
              : detectDocumentTypeFromUrl(urlStr);
            const meta = DOCUMENT_TYPE_META[docType];
            const cleanedTags = Array.isArray(p['tags'])
              ? cleanTagsList(p['tags'].filter((t): t is string => typeof t === 'string'))
              : [];
            await env.DB.prepare(
              `INSERT INTO documents
               (id, user_id, collection_id, title, url, normalized_url, doc_type, description, notes, icon_value, color, tags_json, sort_order, is_favorite, is_pinned, is_archived, open_count, version, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
            )
              .bind(
                m.entityId,
                auth.userId,
                typeof p['collectionId'] === 'string' ? p['collectionId'] : null,
                p['title'].trim().slice(0, 140),
                urlStr,
                normalizeDocumentUrl(urlStr),
                docType,
                typeof p['description'] === 'string' ? p['description'].slice(0, 400) : '',
                typeof p['notes'] === 'string' ? p['notes'].slice(0, 2000) : '',
                typeof p['iconValue'] === 'string' ? p['iconValue'].slice(0, 64) : meta.defaultIcon,
                typeof p['color'] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(p['color'])
                  ? p['color']
                  : meta.defaultColor,
                JSON.stringify(cleanedTags),
                typeof p['sortOrder'] === 'number' ? p['sortOrder'] : 0,
                p['isFavorite'] ? 1 : 0,
                p['isPinned'] ? 1 : 0,
                p['isArchived'] ? 1 : 0,
                nowIso,
                nowIso,
              )
              .run();
            await syncDocumentTags(env.DB, auth.userId, m.entityId, cleanedTags, nowIso);
          }
        }
      } else if (m.entityType === 'document_association') {
        if (m.operation === 'delete') {
          await env.DB.prepare('DELETE FROM document_associations WHERE id = ? AND user_id = ?')
            .bind(m.entityId, auth.userId)
            .run();
          await recordSyncTombstone(env.DB, auth.userId, 'document_association', m.entityId, nowIso);
        } else if (
          typeof m.payload['documentId'] === 'string' &&
          typeof m.payload['entityType'] === 'string' &&
          typeof m.payload['entityId'] === 'string'
        ) {
          await env.DB.prepare(
            `INSERT OR IGNORE INTO document_associations (id, user_id, document_id, entity_type, entity_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
            .bind(
              m.entityId,
              auth.userId,
              m.payload['documentId'],
              m.payload['entityType'],
              m.payload['entityId'],
              nowIso,
            )
            .run();
        }
      }

      await env.DB.prepare(
        `INSERT OR IGNORE INTO sync_idempotency (user_id, mutation_id, applied_at, response_json)
         VALUES (?, ?, ?, '{"ok":true}')`,
      )
        .bind(auth.userId, m.mutationId, nowIso)
        .run();
      appliedIds.push(m.mutationId);
    }

    return jsonResponse({ appliedIds, conflicts });
  }

  // Integrations (Level 2 & Level 3)
  if (url.pathname === '/api/integrations' && request.method === 'GET') {
    const rows = await env.DB.prepare('SELECT * FROM integrations WHERE user_id = ?')
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    return jsonResponse({ integrations: rows.results.map(mapIntegrationRow) });
  }

  if (url.pathname === '/api/integrations/register' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        appId: z.string().min(1).max(64),
        manifestUrl: z
          .string()
          .trim()
          .refine((v) => isHttpsOnlyPublicUrl(v))
          .nullable()
          .optional(),
      })
      .safeParse(body);
    if (!parsed.success) return errorResponse('VALIDATION_ERROR', 'Cấu hình tích hợp không hợp lệ', 400);

    const apiKey = `lh_int_${generateRandomToken(24)}`;
    const apiKeyHash = await sha256Base64Url(apiKey);
    const nowIso = new Date().toISOString();
    const id = crypto.randomUUID();

    await env.DB.prepare(
      `INSERT INTO integrations (id, user_id, app_id, manifest_url, api_key_hash, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
       ON CONFLICT(user_id, app_id) DO UPDATE SET
         manifest_url = COALESCE(excluded.manifest_url, integrations.manifest_url),
         api_key_hash = excluded.api_key_hash,
         status = 'active',
         updated_at = excluded.updated_at`,
    )
      .bind(id, auth.userId, parsed.data.appId, parsed.data.manifestUrl ?? null, apiKeyHash, nowIso, nowIso)
      .run();

    const row = await env.DB.prepare('SELECT * FROM integrations WHERE user_id = ? AND app_id = ?')
      .bind(auth.userId, parsed.data.appId)
      .first<Record<string, unknown>>();

    return jsonResponse({
      integration: row ? mapIntegrationRow(row) : null,
      apiKeyOnce: apiKey, // Displayed once to the owner, never stored in plaintext
    });
  }

  const syncManifestMatch = /^\/api\/integrations\/([^/]+)\/sync-manifest$/.exec(url.pathname);
  if (syncManifestMatch && request.method === 'POST') {
    const integrationId = syncManifestMatch[1]!;
    const row = await env.DB.prepare('SELECT * FROM integrations WHERE id = ? AND user_id = ?')
      .bind(integrationId, auth.userId)
      .first<Record<string, unknown>>();
    if (!row) return errorResponse('NOT_FOUND', 'Không tìm thấy tích hợp', 404);
    const integration = mapIntegrationRow(row);
    if (!integration.manifestUrl || !isHttpsOnlyPublicUrl(integration.manifestUrl)) {
      return errorResponse('INVALID_URL', 'Thiếu URL manifest HTTPS hợp lệ', 400);
    }

    try {
      const { text } = await safeFetchText(integration.manifestUrl, 65_536, 4000);
      const manifestRaw = JSON.parse(text) as unknown;
      const manifest = IntegrationManifestV1Schema.parse(manifestRaw);
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE integrations SET manifest_version = ?, manifest_json = ?, last_synced_at = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(manifest.schemaVersion, JSON.stringify(manifest), nowIso, nowIso, integrationId)
        .run();
      return jsonResponse({ ok: true, manifest });
    } catch (err) {
      return errorResponse(
        'MANIFEST_SYNC_FAILED',
        err instanceof Error ? err.message : 'Không thể đọc integration manifest',
        422,
      );
    }
  }

  return null;
}
