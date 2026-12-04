import { z } from 'zod';
import {
  DOCUMENT_TYPE_META,
  detectDocumentTypeFromUrl,
  normalizeDocumentUrl,
} from '../../shared/domain/documents';
import {
  BulkDocumentActionSchema,
  CreateCollectionSchema,
  CreateDocumentSchema,
  DeleteCollectionOptionsSchema,
  DocumentAssociationInputSchema,
  DocumentImportSchema,
  ReorderCollectionsSchema,
  ReorderDocumentsSchema,
  UpdateCollectionSchema,
  UpdateDocumentSchema,
  isValidDocumentUrl,
} from '../../shared/domain/validation';
import {
  cleanTagsList,
  executeDocumentsImport,
  findServerDuplicateDocuments,
  previewDocumentsImport,
  recordSyncTombstone,
  syncDocumentTags,
  validateCollectionParent,
} from '../application/documentsService';
import type { AuthenticatedContext, Env } from '../env';
import {
  mapDocumentAssociationRow,
  mapDocumentCollectionRow,
  mapDocumentRow,
} from '../infrastructure/db';
import { checkRateLimit } from '../middleware/rateLimit';
import { errorResponse, jsonResponse } from '../middleware/securityHeaders';

export async function handleDocumentsRoutes(
  request: Request,
  url: URL,
  env: Env,
  auth: AuthenticatedContext,
): Promise<Response | null> {
  // Collections List & Create
  if (url.pathname === '/api/document-collections' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT * FROM document_collections WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    )
      .bind(auth.userId)
      .all<Record<string, unknown>>();
    return jsonResponse({ collections: rows.results.map(mapDocumentCollectionRow) });
  }

  if (url.pathname === '/api/document-collections' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = CreateCollectionSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Thông tin bộ sưu tập không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    const id = d.id ?? crypto.randomUUID();
    if (d.parentId) {
      const parentCheck = await validateCollectionParent(env.DB, auth.userId, id, d.parentId);
      if (!parentCheck.valid) {
        return errorResponse('COLLECTION_CYCLE', parentCheck.reason ?? 'Thư mục cha không hợp lệ', 400);
      }
    }

    const maxRow = await env.DB.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM document_collections WHERE user_id = ? AND deleted_at IS NULL',
    )
      .bind(auth.userId)
      .first<{ max_order: number }>();

    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO document_collections
       (id, user_id, parent_id, name, description, icon_value, color, sort_order, is_pinned, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        d.parentId ?? null,
        d.name,
        d.description,
        d.iconValue,
        d.color,
        d.sortOrder ?? (maxRow?.max_order ?? -1) + 10,
        d.isPinned ? 1 : 0,
        nowIso,
        nowIso,
      )
      .run();

    const row = await env.DB.prepare('SELECT * FROM document_collections WHERE id = ? AND user_id = ?')
      .bind(id, auth.userId)
      .first<Record<string, unknown>>();
    return jsonResponse({ collection: row ? mapDocumentCollectionRow(row) : null }, 201);
  }

  if (url.pathname === '/api/document-collections/reorder' && request.method === 'PUT') {
    const body = await request.json().catch(() => null);
    const parsed = ReorderCollectionsSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Danh sách sắp xếp bộ sưu tập không hợp lệ', 400);
    }

    for (const item of parsed.data.items) {
      if (item.parentId !== undefined) {
        const check = await validateCollectionParent(env.DB, auth.userId, item.id, item.parentId);
        if (!check.valid) {
          return errorResponse('COLLECTION_CYCLE', check.reason ?? 'Phát hiện vòng lặp thư mục', 400);
        }
      }
    }

    const nowIso = new Date().toISOString();
    const stmts = parsed.data.items.map((item) =>
      item.parentId !== undefined
        ? env.DB.prepare(
            `UPDATE document_collections SET sort_order = ?, parent_id = ?, version = version + 1, updated_at = ?
             WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
          ).bind(item.sortOrder, item.parentId, nowIso, item.id, auth.userId)
        : env.DB.prepare(
            `UPDATE document_collections SET sort_order = ?, version = version + 1, updated_at = ?
             WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
          ).bind(item.sortOrder, nowIso, item.id, auth.userId),
    );
    if (stmts.length > 0) await env.DB.batch(stmts);
    return jsonResponse({ ok: true });
  }

  const collectionMatch = /^\/api\/document-collections\/([^/]+)$/.exec(url.pathname);
  if (collectionMatch) {
    const collectionId = collectionMatch[1]!;

    if (request.method === 'PATCH' || request.method === 'PUT') {
      const existing = await env.DB.prepare(
        'SELECT * FROM document_collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      )
        .bind(collectionId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy bộ sưu tập', 404);

      const body = await request.json().catch(() => null);
      const parsed = UpdateCollectionSchema.safeParse(body);
      if (!parsed.success) {
        return errorResponse(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Cập nhật bộ sưu tập không hợp lệ',
          400,
        );
      }

      const cur = mapDocumentCollectionRow(existing);
      const u = parsed.data;
      const nextParentId = u.parentId !== undefined ? u.parentId : cur.parentId;
      if (u.parentId !== undefined) {
        const parentCheck = await validateCollectionParent(
          env.DB,
          auth.userId,
          collectionId,
          nextParentId,
        );
        if (!parentCheck.valid) {
          return errorResponse('COLLECTION_CYCLE', parentCheck.reason ?? 'Thư mục cha không hợp lệ', 400);
        }
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE document_collections SET
           parent_id = ?, name = ?, description = ?, icon_value = ?, color = ?,
           sort_order = ?, is_pinned = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(
          nextParentId,
          u.name ?? cur.name,
          u.description ?? cur.description,
          u.iconValue ?? cur.iconValue,
          u.color ?? cur.color,
          u.sortOrder ?? cur.sortOrder,
          (u.isPinned ?? cur.isPinned) ? 1 : 0,
          nowIso,
          collectionId,
          auth.userId,
        )
        .run();

      const updated = await env.DB.prepare('SELECT * FROM document_collections WHERE id = ?')
        .bind(collectionId)
        .first<Record<string, unknown>>();
      return jsonResponse({ collection: updated ? mapDocumentCollectionRow(updated) : null });
    }

    if (request.method === 'DELETE') {
      const existing = await env.DB.prepare(
        'SELECT * FROM document_collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      )
        .bind(collectionId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy bộ sưu tập', 404);

      const rawBody = await request.json().catch(() => ({}));
      const parsed = DeleteCollectionOptionsSchema.safeParse(rawBody);
      if (!parsed.success) {
        return errorResponse('VALIDATION_ERROR', 'Tùy chọn xóa bộ sưu tập không hợp lệ', 400);
      }

      const opts = parsed.data;
      const cur = mapDocumentCollectionRow(existing);
      const nowIso = new Date().toISOString();

      let targetCollectionId: string | null = null;
      if (opts.mode === 'move_to_collection') {
        if (!opts.targetCollectionId || opts.targetCollectionId === collectionId) {
          return errorResponse('VALIDATION_ERROR', 'Vui lòng chọn bộ sưu tập đích khác', 400);
        }
        const targetRow = await env.DB.prepare(
          'SELECT id FROM document_collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        )
          .bind(opts.targetCollectionId, auth.userId)
          .first<{ id: string }>();
        if (!targetRow) {
          return errorResponse('NOT_FOUND', 'Bộ sưu tập đích không tồn tại', 404);
        }
        targetCollectionId = targetRow.id;
      }

      // Safely reparent child collections so nested folders are never lost
      const reparentTarget = opts.mode === 'move_to_collection' ? targetCollectionId : cur.parentId;
      await env.DB.prepare(
        `UPDATE document_collections
         SET parent_id = ?, version = version + 1, updated_at = ?
         WHERE user_id = ? AND parent_id = ? AND deleted_at IS NULL`,
      )
        .bind(reparentTarget, nowIso, auth.userId, collectionId)
        .run();

      if (opts.mode === 'trash_documents') {
        await env.DB.prepare(
          `UPDATE documents
           SET collection_id = NULL, deleted_at = ?, version = version + 1, updated_at = ?
           WHERE user_id = ? AND collection_id = ? AND deleted_at IS NULL`,
        )
          .bind(nowIso, nowIso, auth.userId, collectionId)
          .run();
      } else {
        await env.DB.prepare(
          `UPDATE documents
           SET collection_id = ?, version = version + 1, updated_at = ?
           WHERE user_id = ? AND collection_id = ? AND deleted_at IS NULL`,
        )
          .bind(targetCollectionId, nowIso, auth.userId, collectionId)
          .run();
      }

      await env.DB.prepare(
        `UPDATE document_collections
         SET deleted_at = ?, is_pinned = 0, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(nowIso, nowIso, collectionId, auth.userId)
        .run();
      await recordSyncTombstone(env.DB, auth.userId, 'document_collection', collectionId, nowIso);

      return jsonResponse({ ok: true, mode: opts.mode });
    }
  }

  // Documents List & Create
  if (url.pathname === '/api/documents' && request.method === 'GET') {
    const includeDeleted = url.searchParams.get('includeDeleted') !== 'false';
    const [colRows, docRows, assocRows] = await Promise.all([
      env.DB.prepare(
        'SELECT * FROM document_collections WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
      )
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        includeDeleted
          ? 'SELECT * FROM documents WHERE user_id = ? ORDER BY sort_order ASC, updated_at DESC'
          : 'SELECT * FROM documents WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, updated_at DESC',
      )
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
      env.DB.prepare('SELECT * FROM document_associations WHERE user_id = ? ORDER BY created_at DESC')
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
    ]);

    return jsonResponse({
      collections: colRows.results.map(mapDocumentCollectionRow),
      documents: docRows.results.map(mapDocumentRow),
      associations: assocRows.results.map(mapDocumentAssociationRow),
    });
  }

  if (url.pathname === '/api/documents/check-duplicate' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = z
      .object({
        url: z.string().trim().min(1).max(2048),
        excludeId: z.string().max(64).optional(),
      })
      .safeParse(body);
    if (!parsed.success || !isValidDocumentUrl(parsed.data.url)) {
      return errorResponse('INVALID_URL', 'Đường dẫn không hợp lệ', 400);
    }

    const matches = await findServerDuplicateDocuments(
      env.DB,
      auth.userId,
      parsed.data.url,
      parsed.data.excludeId,
    );
    return jsonResponse({
      isDuplicate: matches.length > 0,
      matches,
      detectedType: detectDocumentTypeFromUrl(parsed.data.url),
    });
  }

  if (url.pathname === '/api/documents' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = CreateDocumentSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Thông tin tài liệu không hợp lệ',
        400,
      );
    }

    const d = parsed.data;
    if (d.collectionId) {
      const colExists = await env.DB.prepare(
        'SELECT id FROM document_collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      )
        .bind(d.collectionId, auth.userId)
        .first<{ id: string }>();
      if (!colExists) {
        return errorResponse('NOT_FOUND', 'Bộ sưu tập không tồn tại', 404);
      }
    }

    const docType = d.docType ?? detectDocumentTypeFromUrl(d.url);
    const meta = DOCUMENT_TYPE_META[docType];
    const normUrl = normalizeDocumentUrl(d.url);
    const duplicateMatches = await findServerDuplicateDocuments(env.DB, auth.userId, d.url);
    const maxRow = await env.DB.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM documents WHERE user_id = ? AND deleted_at IS NULL',
    )
      .bind(auth.userId)
      .first<{ max_order: number }>();

    const id = d.id ?? crypto.randomUUID();
    const cleanedTags = cleanTagsList(d.tags);
    const nowIso = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO documents
       (id, user_id, collection_id, title, url, normalized_url, doc_type, description, notes, icon_value, color, tags_json, sort_order, is_favorite, is_pinned, is_archived, open_count, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
    )
      .bind(
        id,
        auth.userId,
        d.collectionId ?? null,
        d.title,
        d.url,
        normUrl,
        docType,
        d.description,
        d.notes,
        d.iconValue ?? meta.defaultIcon,
        d.color ?? meta.defaultColor,
        JSON.stringify(cleanedTags),
        d.sortOrder ?? (maxRow?.max_order ?? -1) + 10,
        d.isFavorite ? 1 : 0,
        d.isPinned ? 1 : 0,
        d.isArchived ? 1 : 0,
        nowIso,
        nowIso,
      )
      .run();

    await syncDocumentTags(env.DB, auth.userId, id, cleanedTags, nowIso);
    const row = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .bind(id, auth.userId)
      .first<Record<string, unknown>>();
    return jsonResponse(
      {
        document: row ? mapDocumentRow(row) : null,
        duplicateMatches,
      },
      201,
    );
  }

  // Reorder documents
  if (url.pathname === '/api/documents/reorder' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = ReorderDocumentsSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Danh sách sắp xếp tài liệu không hợp lệ', 400);
    }

    const nowIso = new Date().toISOString();
    const stmts = parsed.data.orderedIds.map((docId, idx) =>
      env.DB.prepare(
        `UPDATE documents SET sort_order = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      ).bind(idx * 10, nowIso, docId, auth.userId),
    );
    if (stmts.length > 0) await env.DB.batch(stmts);
    return jsonResponse({ ok: true });
  }

  // Bulk document actions
  if (url.pathname === '/api/documents/bulk' && request.method === 'POST') {
    const rl = await checkRateLimit(env.DB, `doc-bulk:${auth.userId}`, 40, 60_000);
    if (!rl.allowed) {
      return errorResponse('RATE_LIMITED', 'Quá nhiều thao tác hàng loạt, vui lòng chờ giây lát', 429);
    }

    const body = await request.json().catch(() => null);
    const parsed = BulkDocumentActionSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Thao tác hàng loạt không hợp lệ', 400);
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();

    if (d.action === 'permanent_delete' && !d.confirmPermanentDelete) {
      return errorResponse(
        'CONFIRM_REQUIRED',
        'Cần xác nhận rõ ràng trước khi xóa vĩnh viễn tài liệu',
        400,
      );
    }

    if (d.action === 'move' && d.collectionId) {
      const targetCol = await env.DB.prepare(
        'SELECT id FROM document_collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
      )
        .bind(d.collectionId, auth.userId)
        .first<{ id: string }>();
      if (!targetCol) {
        return errorResponse('NOT_FOUND', 'Bộ sưu tập đích không tồn tại', 404);
      }
    }

    for (const docId of d.documentIds) {
      if (d.action === 'move') {
        await env.DB.prepare(
          'UPDATE documents SET collection_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(d.collectionId ?? null, nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'archive') {
        await env.DB.prepare(
          'UPDATE documents SET is_archived = 1, is_pinned = 0, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'unarchive') {
        await env.DB.prepare(
          'UPDATE documents SET is_archived = 0, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'favorite') {
        await env.DB.prepare(
          'UPDATE documents SET is_favorite = 1, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'unfavorite') {
        await env.DB.prepare(
          'UPDATE documents SET is_favorite = 0, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'pin') {
        await env.DB.prepare(
          'UPDATE documents SET is_pinned = 1, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'unpin') {
        await env.DB.prepare(
          'UPDATE documents SET is_pinned = 0, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'trash') {
        await env.DB.prepare(
          'UPDATE documents SET deleted_at = ?, is_pinned = 0, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(nowIso, nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'restore') {
        await env.DB.prepare(
          'UPDATE documents SET deleted_at = NULL, is_archived = 0, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
        )
          .bind(nowIso, docId, auth.userId)
          .run();
      } else if (d.action === 'add_tag' && d.tag) {
        const row = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
          .bind(docId, auth.userId)
          .first<Record<string, unknown>>();
        if (row) {
          const cur = mapDocumentRow(row);
          const nextTags = cleanTagsList([...cur.tags, d.tag]);
          await env.DB.prepare(
            'UPDATE documents SET tags_json = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?',
          )
            .bind(JSON.stringify(nextTags), nowIso, docId, auth.userId)
            .run();
          await syncDocumentTags(env.DB, auth.userId, docId, nextTags, nowIso);
        }
      } else if (d.action === 'permanent_delete') {
        await env.DB.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?')
          .bind(docId, auth.userId)
          .run();
        await recordSyncTombstone(env.DB, auth.userId, 'document', docId, nowIso);
      }
    }

    return jsonResponse({ ok: true });
  }

  // Export Documents JSON
  if (url.pathname === '/api/documents/export' && request.method === 'GET') {
    const [colRows, docRows] = await Promise.all([
      env.DB.prepare(
        'SELECT * FROM document_collections WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC',
      )
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
      env.DB.prepare(
        'SELECT * FROM documents WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC',
      )
        .bind(auth.userId)
        .all<Record<string, unknown>>(),
    ]);

    return jsonResponse({
      schemaVersion: 'lifehub-documents/v1',
      exportedAt: new Date().toISOString(),
      data: {
        collections: colRows.results.map(mapDocumentCollectionRow),
        documents: docRows.results.map(mapDocumentRow),
      },
    });
  }

  // Import Preview & Execution (size & count bounded, never overwrites unrelated data)
  if (url.pathname === '/api/documents/import/preview' && request.method === 'POST') {
    const rl = await checkRateLimit(env.DB, `doc-import:${auth.userId}`, 20, 60_000);
    if (!rl.allowed) return errorResponse('RATE_LIMITED', 'Quá nhiều yêu cầu kiểm tra nhập liệu', 429);

    const rawText = await request.text();
    if (rawText.length > 2_000_000) {
      return errorResponse('PAYLOAD_TOO_LARGE', 'Tệp JSON vượt quá giới hạn 2 MB', 413);
    }
    const body = (() => {
      try {
        return JSON.parse(rawText) as unknown;
      } catch {
        return null;
      }
    })();

    const parsed = DocumentImportSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'INVALID_IMPORT',
        parsed.error.issues[0]?.message ?? 'Tệp không đúng chuẩn lifehub-documents/v1',
        400,
      );
    }

    const preview = await previewDocumentsImport(env.DB, auth.userId, parsed.data.data);
    return jsonResponse({ preview });
  }

  if (url.pathname === '/api/documents/import' && request.method === 'POST') {
    const rl = await checkRateLimit(env.DB, `doc-import:${auth.userId}`, 20, 60_000);
    if (!rl.allowed) return errorResponse('RATE_LIMITED', 'Quá nhiều yêu cầu nhập tài liệu', 429);

    const rawText = await request.text();
    if (rawText.length > 2_000_000) {
      return errorResponse('PAYLOAD_TOO_LARGE', 'Tệp JSON vượt quá giới hạn 2 MB', 413);
    }
    const body = (() => {
      try {
        return JSON.parse(rawText) as unknown;
      } catch {
        return null;
      }
    })();

    const parsed = DocumentImportSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        'INVALID_IMPORT',
        parsed.error.issues[0]?.message ?? 'Tệp không đúng chuẩn lifehub-documents/v1',
        400,
      );
    }

    const summary = await executeDocumentsImport(
      env.DB,
      auth.userId,
      parsed.data.data,
      parsed.data.duplicateStrategy ?? 'skip',
    );
    return jsonResponse({ ok: true, summary }, 201);
  }

  // Document Associations
  if (url.pathname === '/api/document-associations' && request.method === 'GET') {
    const entityType = url.searchParams.get('entityType');
    const entityId = url.searchParams.get('entityId');
    const rows =
      entityType && entityId
        ? await env.DB.prepare(
            'SELECT * FROM document_associations WHERE user_id = ? AND entity_type = ? AND entity_id = ? ORDER BY created_at DESC',
          )
            .bind(auth.userId, entityType, entityId)
            .all<Record<string, unknown>>()
        : await env.DB.prepare('SELECT * FROM document_associations WHERE user_id = ? ORDER BY created_at DESC')
            .bind(auth.userId)
            .all<Record<string, unknown>>();
    return jsonResponse({ associations: rows.results.map(mapDocumentAssociationRow) });
  }

  if (url.pathname === '/api/document-associations' && request.method === 'POST') {
    const body = await request.json().catch(() => null);
    const parsed = DocumentAssociationInputSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Thông tin liên kết tài liệu không hợp lệ', 400);
    }

    const d = parsed.data;
    const docRow = await env.DB.prepare(
      'SELECT id FROM documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    )
      .bind(d.documentId, auth.userId)
      .first<{ id: string }>();
    if (!docRow) {
      return errorResponse('NOT_FOUND', 'Không tìm thấy tài liệu để liên kết', 404);
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT OR IGNORE INTO document_associations (id, user_id, document_id, entity_type, entity_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), auth.userId, d.documentId, d.entityType, d.entityId, nowIso)
      .run();

    const row = await env.DB.prepare(
      `SELECT * FROM document_associations
       WHERE user_id = ? AND document_id = ? AND entity_type = ? AND entity_id = ?`,
    )
      .bind(auth.userId, d.documentId, d.entityType, d.entityId)
      .first<Record<string, unknown>>();
    return jsonResponse({ association: row ? mapDocumentAssociationRow(row) : null }, 201);
  }

  if (url.pathname === '/api/document-associations' && request.method === 'DELETE') {
    const body = await request.json().catch(() => null);
    const parsed = DocumentAssociationInputSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', 'Thiếu thông tin hủy liên kết tài liệu', 400);
    }
    const existing = await env.DB.prepare(
      `SELECT id FROM document_associations
       WHERE user_id = ? AND document_id = ? AND entity_type = ? AND entity_id = ?`,
    )
      .bind(auth.userId, parsed.data.documentId, parsed.data.entityType, parsed.data.entityId)
      .first<{ id: string }>();
    if (existing) {
      await env.DB.prepare('DELETE FROM document_associations WHERE id = ? AND user_id = ?')
        .bind(existing.id, auth.userId)
        .run();
      await recordSyncTombstone(env.DB, auth.userId, 'document_association', existing.id, new Date().toISOString());
    }
    return jsonResponse({ ok: true });
  }

  const assocDeleteMatch = /^\/api\/document-associations\/([^/]+)$/.exec(url.pathname);
  if (assocDeleteMatch && request.method === 'DELETE') {
    const assocId = assocDeleteMatch[1]!;
    await env.DB.prepare('DELETE FROM document_associations WHERE id = ? AND user_id = ?')
      .bind(assocId, auth.userId)
      .run();
    await recordSyncTombstone(env.DB, auth.userId, 'document_association', assocId, new Date().toISOString());
    return jsonResponse({ ok: true });
  }

  // Document Actions: open, duplicate, restore
  const docActionMatch = /^\/api\/documents\/([^/]+)\/(open|duplicate|restore)$/.exec(url.pathname);
  if (docActionMatch && request.method === 'POST') {
    const docId = docActionMatch[1]!;
    const action = docActionMatch[2]!;
    const row = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
      .bind(docId, auth.userId)
      .first<Record<string, unknown>>();
    if (!row) return errorResponse('NOT_FOUND', 'Không tìm thấy tài liệu', 404);

    const cur = mapDocumentRow(row);
    const nowIso = new Date().toISOString();

    if (action === 'open') {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE documents
           SET last_opened_at = ?, open_count = open_count + 1, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        ).bind(nowIso, nowIso, docId, auth.userId),
        env.DB.prepare(
          `INSERT INTO activity_events (id, user_id, app_id, event_type, source_type, duration_seconds, metadata_json, occurred_at)
           VALUES (?, ?, NULL, 'document_opened', 'document_open', 0, ?, ?)`,
        ).bind(
          crypto.randomUUID(),
          auth.userId,
          JSON.stringify({ documentId: docId, docType: cur.docType }),
          nowIso,
        ),
      ]);
      return jsonResponse({ ok: true, lastOpenedAt: nowIso, openCount: cur.openCount + 1 });
    }

    if (action === 'duplicate') {
      const newId = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO documents
         (id, user_id, collection_id, title, url, normalized_url, doc_type, description, notes, icon_value, color, tags_json, sort_order, is_favorite, is_pinned, is_archived, open_count, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 1, ?, ?)`,
      )
        .bind(
          newId,
          auth.userId,
          cur.collectionId,
          `${cur.title} (bản sao)`.slice(0, 140),
          cur.url,
          cur.normalizedUrl,
          cur.docType,
          cur.description,
          cur.notes,
          cur.iconValue,
          cur.color,
          JSON.stringify(cur.tags),
          cur.sortOrder + 1,
          nowIso,
          nowIso,
        )
        .run();
      await syncDocumentTags(env.DB, auth.userId, newId, cur.tags, nowIso);
      const copyRow = await env.DB.prepare('SELECT * FROM documents WHERE id = ?')
        .bind(newId)
        .first<Record<string, unknown>>();
      return jsonResponse({ document: copyRow ? mapDocumentRow(copyRow) : null }, 201);
    }

    if (action === 'restore') {
      let targetCollectionId = cur.collectionId;
      if (targetCollectionId) {
        const col = await env.DB.prepare(
          'SELECT id FROM document_collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        )
          .bind(targetCollectionId, auth.userId)
          .first<{ id: string }>();
        if (!col) targetCollectionId = null;
      }
      await env.DB.prepare(
        `UPDATE documents
         SET deleted_at = NULL, is_archived = 0, collection_id = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(targetCollectionId, nowIso, docId, auth.userId)
        .run();
      const restored = await env.DB.prepare('SELECT * FROM documents WHERE id = ?')
        .bind(docId)
        .first<Record<string, unknown>>();
      return jsonResponse({ document: restored ? mapDocumentRow(restored) : null });
    }
  }

  // Single Document GET / PATCH / DELETE
  const docMatch = /^\/api\/documents\/([^/]+)$/.exec(url.pathname);
  if (docMatch) {
    const docId = docMatch[1]!;

    if (request.method === 'GET') {
      const row = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
        .bind(docId, auth.userId)
        .first<Record<string, unknown>>();
      if (!row) return errorResponse('NOT_FOUND', 'Không tìm thấy tài liệu', 404);
      return jsonResponse({ document: mapDocumentRow(row) });
    }

    if (request.method === 'PATCH' || request.method === 'PUT') {
      const existing = await env.DB.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?')
        .bind(docId, auth.userId)
        .first<Record<string, unknown>>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy tài liệu', 404);

      const body = await request.json().catch(() => null);
      const parsed = UpdateDocumentSchema.safeParse(body);
      if (!parsed.success) {
        return errorResponse(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Cập nhật tài liệu không hợp lệ',
          400,
        );
      }

      const cur = mapDocumentRow(existing);
      const u = parsed.data;
      const nextUrl = u.url ?? cur.url;
      const nextNormUrl = u.url ? normalizeDocumentUrl(u.url) : cur.normalizedUrl;
      const nextDocType =
        u.docType ?? (u.url && u.url !== cur.url ? detectDocumentTypeFromUrl(u.url) : cur.docType);
      const nextCollectionId = u.collectionId !== undefined ? u.collectionId : cur.collectionId;
      if (u.collectionId) {
        const colExists = await env.DB.prepare(
          'SELECT id FROM document_collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
        )
          .bind(u.collectionId, auth.userId)
          .first<{ id: string }>();
        if (!colExists) {
          return errorResponse('NOT_FOUND', 'Bộ sưu tập không tồn tại', 404);
        }
      }

      const nextTags = u.tags !== undefined ? cleanTagsList(u.tags) : cur.tags;
      const nowIso = new Date().toISOString();

      await env.DB.prepare(
        `UPDATE documents SET
           collection_id = ?, title = ?, url = ?, normalized_url = ?, doc_type = ?,
           description = ?, notes = ?, icon_value = ?, color = ?, tags_json = ?,
           sort_order = ?, is_favorite = ?, is_pinned = ?, is_archived = ?,
           version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(
          nextCollectionId,
          u.title ?? cur.title,
          nextUrl,
          nextNormUrl,
          nextDocType,
          u.description ?? cur.description,
          u.notes ?? cur.notes,
          u.iconValue ?? cur.iconValue,
          u.color ?? cur.color,
          JSON.stringify(nextTags),
          u.sortOrder ?? cur.sortOrder,
          (u.isFavorite ?? cur.isFavorite) ? 1 : 0,
          (u.isPinned ?? cur.isPinned) ? 1 : 0,
          (u.isArchived ?? cur.isArchived) ? 1 : 0,
          nowIso,
          docId,
          auth.userId,
        )
        .run();

      if (u.tags !== undefined) {
        await syncDocumentTags(env.DB, auth.userId, docId, nextTags, nowIso);
      }

      const updated = await env.DB.prepare('SELECT * FROM documents WHERE id = ?')
        .bind(docId)
        .first<Record<string, unknown>>();
      const duplicateMatches =
        u.url && u.url !== cur.url
          ? await findServerDuplicateDocuments(env.DB, auth.userId, nextUrl, docId)
          : [];
      return jsonResponse({
        document: updated ? mapDocumentRow(updated) : null,
        duplicateMatches,
      });
    }

    if (request.method === 'DELETE') {
      const existing = await env.DB.prepare('SELECT id FROM documents WHERE id = ? AND user_id = ?')
        .bind(docId, auth.userId)
        .first<{ id: string }>();
      if (!existing) return errorResponse('NOT_FOUND', 'Không tìm thấy tài liệu', 404);

      const permanent = url.searchParams.get('permanent') === 'true';
      const nowIso = new Date().toISOString();

      if (permanent) {
        await env.DB.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?')
          .bind(docId, auth.userId)
          .run();
        await recordSyncTombstone(env.DB, auth.userId, 'document', docId, nowIso);
        return jsonResponse({ ok: true, permanent: true });
      }

      await env.DB.prepare(
        `UPDATE documents
         SET deleted_at = ?, is_pinned = 0, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
        .bind(nowIso, nowIso, docId, auth.userId)
        .run();
      return jsonResponse({ ok: true, permanent: false });
    }
  }

  return null;
}
