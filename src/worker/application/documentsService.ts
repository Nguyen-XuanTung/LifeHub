import {
  DOCUMENT_TYPE_META,
  detectDocumentTypeFromUrl,
  normalizeDocumentUrl,
  wouldCreateCollectionCycle,
} from '../../shared/domain/documents';
import type {
  DocumentAssociationEntityType,
  DocumentCollection,
  DocumentItem,
} from '../../shared/domain/types';
import { isValidDocumentUrl } from '../../shared/domain/validation';
import { mapDocumentCollectionRow, mapDocumentRow } from '../infrastructure/db';

export function cleanTagsList(rawTags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of rawTags) {
    const trimmed = tag.trim().toLowerCase().slice(0, 32);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= 15) break;
  }
  return out;
}

export async function syncDocumentTags(
  db: D1Database,
  userId: string,
  documentId: string,
  tags: string[],
  nowIso: string,
): Promise<void> {
  const cleaned = cleanTagsList(tags);
  const stmts: D1PreparedStatement[] = [
    db.prepare('DELETE FROM document_tags WHERE document_id = ? AND user_id = ?').bind(documentId, userId),
  ];
  for (const tag of cleaned) {
    stmts.push(
      db
        .prepare(
          'INSERT OR IGNORE INTO document_tags (user_id, document_id, tag, created_at) VALUES (?, ?, ?, ?)',
        )
        .bind(userId, documentId, tag, nowIso),
    );
  }
  await db.batch(stmts);
}

export async function replaceEntityDocumentAssociations(
  db: D1Database,
  userId: string,
  entityType: DocumentAssociationEntityType,
  entityId: string,
  documentIds: string[],
  nowIso: string,
): Promise<void> {
  const uniqueIds = Array.from(new Set(documentIds.filter(Boolean))).slice(0, 30);
  const stmts: D1PreparedStatement[] = [
    db
      .prepare('DELETE FROM document_associations WHERE user_id = ? AND entity_type = ? AND entity_id = ?')
      .bind(userId, entityType, entityId),
  ];

  if (uniqueIds.length > 0) {
    const ownedRows = await db
      .prepare('SELECT id FROM documents WHERE user_id = ? AND deleted_at IS NULL')
      .bind(userId)
      .all<{ id: string }>();
    const ownedSet = new Set(ownedRows.results.map((r) => r.id));

    for (const docId of uniqueIds) {
      if (!ownedSet.has(docId)) continue;
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO document_associations (id, user_id, document_id, entity_type, entity_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .bind(crypto.randomUUID(), userId, docId, entityType, entityId, nowIso),
      );
    }
  }

  await db.batch(stmts);
}

export async function recordSyncTombstone(
  db: D1Database,
  userId: string,
  entityType: string,
  entityId: string,
  nowIso: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sync_tombstones (id, user_id, entity_type, entity_id, deleted_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(crypto.randomUUID(), userId, entityType, entityId, nowIso)
    .run();
}

export async function validateCollectionParent(
  db: D1Database,
  userId: string,
  movingId: string,
  newParentId: string | null,
): Promise<{ valid: boolean; reason?: string }> {
  if (!newParentId) return { valid: true };
  if (movingId === newParentId) {
    return { valid: false, reason: 'Không thể đặt bộ sưu tập làm thư mục con của chính nó' };
  }

  const rows = await db
    .prepare('SELECT * FROM document_collections WHERE user_id = ? AND deleted_at IS NULL')
    .bind(userId)
    .all<Record<string, unknown>>();
  const collections = rows.results.map(mapDocumentCollectionRow);
  const parentExists = collections.some((c) => c.id === newParentId);
  if (!parentExists) {
    return { valid: false, reason: 'Bộ sưu tập cha không tồn tại' };
  }
  if (wouldCreateCollectionCycle(collections, movingId, newParentId)) {
    return { valid: false, reason: 'Không thể di chuyển bộ sưu tập vào bên trong thư mục con của chính nó' };
  }
  return { valid: true };
}

export async function findServerDuplicateDocuments(
  db: D1Database,
  userId: string,
  url: string,
  excludeId?: string,
): Promise<DocumentItem[]> {
  const norm = normalizeDocumentUrl(url);
  const rows = await db
    .prepare(
      'SELECT * FROM documents WHERE user_id = ? AND normalized_url = ? AND deleted_at IS NULL',
    )
    .bind(userId, norm)
    .all<Record<string, unknown>>();
  return rows.results
    .map(mapDocumentRow)
    .filter((doc) => !excludeId || doc.id !== excludeId);
}

export interface DocumentImportInput {
  collections: Array<{
    id?: string | undefined;
    parentId?: string | null | undefined;
    name: string;
    description?: string | undefined;
    iconValue?: string | undefined;
    color?: string | undefined;
    sortOrder?: number | undefined;
    isPinned?: boolean | undefined;
  }>;
  documents: Array<{
    id?: string | undefined;
    collectionId?: string | null | undefined;
    title: string;
    url: string;
    docType?: DocumentItem['docType'] | undefined;
    description?: string | undefined;
    notes?: string | undefined;
    iconValue?: string | undefined;
    color?: string | undefined;
    tags?: string[] | undefined;
    sortOrder?: number | undefined;
    isFavorite?: boolean | undefined;
    isPinned?: boolean | undefined;
    isArchived?: boolean | undefined;
  }>;
}

export interface DocumentImportPreviewResult {
  totalCollections: number;
  newCollections: number;
  totalDocuments: number;
  newDocuments: number;
  duplicateDocuments: number;
  duplicateSamples: Array<{ title: string; url: string; existingTitle: string }>;
}

export async function previewDocumentsImport(
  db: D1Database,
  userId: string,
  input: DocumentImportInput,
): Promise<DocumentImportPreviewResult> {
  const [colRows, docRows] = await Promise.all([
    db
      .prepare('SELECT * FROM document_collections WHERE user_id = ? AND deleted_at IS NULL')
      .bind(userId)
      .all<Record<string, unknown>>(),
    db
      .prepare('SELECT * FROM documents WHERE user_id = ? AND deleted_at IS NULL')
      .bind(userId)
      .all<Record<string, unknown>>(),
  ]);

  const existingCols = colRows.results.map(mapDocumentCollectionRow);
  const existingColKeys = new Set(
    existingCols.map((c) => `${c.parentId ?? ''}::${c.name.trim().toLowerCase()}`),
  );
  const existingColIds = new Set(existingCols.map((c) => c.id));

  let newCollections = 0;
  for (const c of input.collections) {
    if (c.id && existingColIds.has(c.id)) continue;
    const key = `${c.parentId ?? ''}::${c.name.trim().toLowerCase()}`;
    if (!existingColKeys.has(key)) {
      newCollections += 1;
    }
  }

  const existingDocs = docRows.results.map(mapDocumentRow);
  const byNormUrl = new Map<string, DocumentItem>();
  for (const d of existingDocs) {
    byNormUrl.set(d.normalizedUrl, d);
  }

  let newDocuments = 0;
  let duplicateDocuments = 0;
  const duplicateSamples: Array<{ title: string; url: string; existingTitle: string }> = [];

  for (const doc of input.documents) {
    if (!isValidDocumentUrl(doc.url)) continue;
    const norm = normalizeDocumentUrl(doc.url);
    const matched = byNormUrl.get(norm);
    if (matched) {
      duplicateDocuments += 1;
      if (duplicateSamples.length < 10) {
        duplicateSamples.push({
          title: doc.title,
          url: doc.url,
          existingTitle: matched.title,
        });
      }
    } else {
      newDocuments += 1;
    }
  }

  return {
    totalCollections: input.collections.length,
    newCollections,
    totalDocuments: input.documents.length,
    newDocuments,
    duplicateDocuments,
    duplicateSamples,
  };
}

export async function executeDocumentsImport(
  db: D1Database,
  userId: string,
  input: DocumentImportInput,
  duplicateStrategy: 'skip' | 'update',
): Promise<{ createdCollections: number; createdDocuments: number; updatedDocuments: number; skippedDocuments: number }> {
  const nowIso = new Date().toISOString();
  const [colRows, docRows] = await Promise.all([
    db
      .prepare('SELECT * FROM document_collections WHERE user_id = ? AND deleted_at IS NULL')
      .bind(userId)
      .all<Record<string, unknown>>(),
    db
      .prepare('SELECT * FROM documents WHERE user_id = ? AND deleted_at IS NULL')
      .bind(userId)
      .all<Record<string, unknown>>(),
  ]);

  const existingCols = colRows.results.map(mapDocumentCollectionRow);
  const existingColById = new Map<string, DocumentCollection>(existingCols.map((c) => [c.id, c]));
  const existingColByKey = new Map<string, DocumentCollection>(
    existingCols.map((c) => [`${c.parentId ?? ''}::${c.name.trim().toLowerCase()}`, c]),
  );

  const importedIdToActualId = new Map<string, string>();
  let createdCollections = 0;

  // Insert collections first (root or unresolved parent first, then resolve parentId safely)
  for (const col of input.collections) {
    const candidateKey = `${col.parentId ?? ''}::${col.name.trim().toLowerCase()}`;
    const existing = (col.id ? existingColById.get(col.id) : undefined) ?? existingColByKey.get(candidateKey);
    if (existing) {
      if (col.id) importedIdToActualId.set(col.id, existing.id);
      continue;
    }

    const newId = col.id && !existingColById.has(col.id) ? col.id : crypto.randomUUID();
    if (col.id) importedIdToActualId.set(col.id, newId);
    const resolvedParent =
      col.parentId && importedIdToActualId.has(col.parentId)
        ? (importedIdToActualId.get(col.parentId) ?? null)
        : col.parentId && existingColById.has(col.parentId)
          ? col.parentId
          : null;

    await db
      .prepare(
        `INSERT INTO document_collections
         (id, user_id, parent_id, name, description, icon_value, color, sort_order, is_pinned, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(
        newId,
        userId,
        resolvedParent,
        col.name.trim().slice(0, 80),
        (col.description ?? '').trim().slice(0, 300),
        col.iconValue ?? 'Folder',
        col.color ?? '#315C49',
        col.sortOrder ?? createdCollections * 10,
        col.isPinned ? 1 : 0,
        nowIso,
        nowIso,
      )
      .run();

    const created: DocumentCollection = {
      id: newId,
      userId,
      parentId: resolvedParent,
      name: col.name.trim().slice(0, 80),
      description: (col.description ?? '').trim().slice(0, 300),
      iconValue: col.iconValue ?? 'Folder',
      color: col.color ?? '#315C49',
      sortOrder: col.sortOrder ?? createdCollections * 10,
      isPinned: Boolean(col.isPinned),
      deletedAt: null,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    existingColById.set(newId, created);
    existingColByKey.set(candidateKey, created);
    createdCollections += 1;
  }

  const existingDocs = docRows.results.map(mapDocumentRow);
  const existingDocByNormUrl = new Map<string, DocumentItem>(existingDocs.map((d) => [d.normalizedUrl, d]));
  const existingDocIds = new Set(existingDocs.map((d) => d.id));

  let createdDocuments = 0;
  let updatedDocuments = 0;
  let skippedDocuments = 0;

  for (const doc of input.documents) {
    if (!isValidDocumentUrl(doc.url)) {
      skippedDocuments += 1;
      continue;
    }

    const normUrl = normalizeDocumentUrl(doc.url);
    const detectedType = doc.docType ?? detectDocumentTypeFromUrl(doc.url);
    const meta = DOCUMENT_TYPE_META[detectedType];
    const resolvedCollectionId = doc.collectionId
      ? (importedIdToActualId.get(doc.collectionId) ??
        (existingColById.has(doc.collectionId) ? doc.collectionId : null))
      : null;
    const cleanedTags = cleanTagsList(doc.tags ?? []);
    const duplicate = existingDocByNormUrl.get(normUrl);

    if (duplicate) {
      if (duplicateStrategy === 'skip') {
        skippedDocuments += 1;
        continue;
      }
      await db
        .prepare(
          `UPDATE documents SET
             collection_id = COALESCE(?, collection_id),
             title = ?,
             description = ?,
             notes = ?,
             doc_type = ?,
             icon_value = ?,
             color = ?,
             tags_json = ?,
             is_favorite = ?,
             is_pinned = ?,
             is_archived = ?,
             version = version + 1,
             updated_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .bind(
          resolvedCollectionId,
          doc.title.trim().slice(0, 140),
          (doc.description ?? duplicate.description).trim().slice(0, 400),
          (doc.notes ?? duplicate.notes).trim().slice(0, 2000),
          detectedType,
          doc.iconValue ?? duplicate.iconValue,
          doc.color ?? duplicate.color,
          JSON.stringify(cleanedTags),
          (doc.isFavorite ?? duplicate.isFavorite) ? 1 : 0,
          (doc.isPinned ?? duplicate.isPinned) ? 1 : 0,
          (doc.isArchived ?? duplicate.isArchived) ? 1 : 0,
          nowIso,
          duplicate.id,
          userId,
        )
        .run();
      await syncDocumentTags(db, userId, duplicate.id, cleanedTags, nowIso);
      updatedDocuments += 1;
      continue;
    }

    const newDocId = doc.id && !existingDocIds.has(doc.id) ? doc.id : crypto.randomUUID();
    existingDocIds.add(newDocId);

    await db
      .prepare(
        `INSERT INTO documents
         (id, user_id, collection_id, title, url, normalized_url, doc_type, description, notes, icon_value, color, tags_json, sort_order, is_favorite, is_pinned, is_archived, open_count, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
      )
      .bind(
        newDocId,
        userId,
        resolvedCollectionId,
        doc.title.trim().slice(0, 140),
        doc.url.trim(),
        normUrl,
        detectedType,
        (doc.description ?? '').trim().slice(0, 400),
        (doc.notes ?? '').trim().slice(0, 2000),
        doc.iconValue ?? meta.defaultIcon,
        doc.color ?? meta.defaultColor,
        JSON.stringify(cleanedTags),
        doc.sortOrder ?? createdDocuments * 10,
        doc.isFavorite ? 1 : 0,
        doc.isPinned ? 1 : 0,
        doc.isArchived ? 1 : 0,
        nowIso,
        nowIso,
      )
      .run();

    await syncDocumentTags(db, userId, newDocId, cleanedTags, nowIso);
    const createdItem: DocumentItem = {
      id: newDocId,
      userId,
      collectionId: resolvedCollectionId,
      title: doc.title.trim().slice(0, 140),
      url: doc.url.trim(),
      normalizedUrl: normUrl,
      docType: detectedType,
      description: (doc.description ?? '').trim().slice(0, 400),
      notes: (doc.notes ?? '').trim().slice(0, 2000),
      iconValue: doc.iconValue ?? meta.defaultIcon,
      color: doc.color ?? meta.defaultColor,
      tags: cleanedTags,
      sortOrder: doc.sortOrder ?? createdDocuments * 10,
      isFavorite: Boolean(doc.isFavorite),
      isPinned: Boolean(doc.isPinned),
      isArchived: Boolean(doc.isArchived),
      lastOpenedAt: null,
      openCount: 0,
      deletedAt: null,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    existingDocByNormUrl.set(normUrl, createdItem);
    createdDocuments += 1;
  }

  return {
    createdCollections,
    createdDocuments,
    updatedDocuments,
    skippedDocuments,
  };
}
