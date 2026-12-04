import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Folder,
  FolderInput,
  FolderPlus,
  GripVertical,
  LayoutGrid,
  Link2,
  List,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Rows3,
  Search,
  Star,
  Tag,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import {
  DOCUMENT_TYPE_META,
  buildCollectionBreadcrumb,
  computeCollectionDocumentCounts,
  extractSharedUrlFromParams,
  getCollectionDescendantIds,
  getGoogleDriveUploadUrl,
} from '@shared/domain/documents';
import type { DocumentCollection, DocumentItem } from '@shared/domain/types';
import { useAppState } from '../context/AppStateContext';
import { ApiError, apiFetch } from '../lib/apiClient';
import { GlyphIcon } from '../components/AppIcon';
import {
  DocumentFormModal,
  type DocumentFormInitialValues,
  buildIndentedCollectionOptions,
} from '../components/DocumentFormModal';
import { DocumentImportModal } from '../components/DocumentImportModal';
import { IconColorPicker } from '../components/IconColorPicker';
import { ModalDialog } from '../components/ModalDialog';

type DocSmartView = 'all' | 'collections' | 'favorites' | 'recent' | 'archived' | 'trash';
type DocViewMode = 'grid' | 'list' | 'compact';
type DocSortBy = 'manual' | 'updated' | 'opened' | 'name';

const SMART_VIEWS: Array<{ key: DocSmartView; label: string }> = [
  { key: 'all', label: 'Tất cả' },
  { key: 'collections', label: 'Bộ sưu tập' },
  { key: 'favorites', label: 'Yêu thích' },
  { key: 'recent', label: 'Gần đây' },
  { key: 'archived', label: 'Đã lưu trữ' },
  { key: 'trash', label: 'Thùng rác' },
];

export function DocumentsPage() {
  const {
    documentCollections,
    documents,
    isOnline,
    settings,
    refreshAll,
    updateDocument,
    softDeleteDocument,
    restoreDocument,
    permanentDeleteDocument,
    openDocument,
    createDocumentCollection,
    updateDocumentCollection,
    deleteDocumentCollection,
  } = useAppState();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [smartView, setSmartView] = useState<DocSmartView>('all');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>(
    () => searchParams.get('collectionId') ?? 'all',
  );
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [sortBy, setSortBy] = useState<DocSortBy>('manual');
  const [viewMode, setViewMode] = useState<DocViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);

  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkMoveTarget, setBulkMoveTarget] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Document form modal & context sheet (lazy init covers initial Share Target & ?new=1 without flicker)
  const [docFormOpen, setDocFormOpen] = useState<boolean>(() => {
    const shareUrl = searchParams.get('share_url');
    const shareText = searchParams.get('share_text');
    const shareTitle = searchParams.get('share_title');
    const newParam = searchParams.get('new');
    return Boolean(shareUrl || shareText || shareTitle || newParam === '1');
  });
  const [docFormInitial, setDocFormInitial] = useState<DocumentFormInitialValues | null>(() => {
    const shareUrl = searchParams.get('share_url');
    const shareText = searchParams.get('share_text');
    const shareTitle = searchParams.get('share_title');
    if (shareUrl || shareText || shareTitle) {
      const shared = extractSharedUrlFromParams({
        url: shareUrl,
        text: shareText,
        title: shareTitle,
      });
      return {
        url: shared.url ?? '',
        title: shared.title ?? '',
      };
    }
    return null;
  });
  const [menuDoc, setMenuDoc] = useState<DocumentItem | null>(null);
  const [moveDoc, setMoveDoc] = useState<DocumentItem | null>(null);
  const [moveTargetColId, setMoveTargetColId] = useState<string>('');
  const [permDeleteTarget, setPermDeleteTarget] = useState<{ ids: string[]; label: string } | null>(
    null,
  );
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Reminder quick-link modal for a document
  const [remDoc, setRemDoc] = useState<DocumentItem | null>(null);
  const [remTitle, setRemTitle] = useState('');
  const [remTime, setRemTime] = useState('20:00');
  const [remKind, setRemKind] = useState<'once' | 'daily'>('once');

  // Collection modals
  const [colModalOpen, setColModalOpen] = useState(false);
  const [editingCol, setEditingCol] = useState<DocumentCollection | null>(null);
  const [colName, setColName] = useState('');
  const [colDesc, setColDesc] = useState('');
  const [colParentId, setColParentId] = useState('');
  const [colIcon, setColIcon] = useState('Folder');
  const [colColor, setColColor] = useState('#315C49');
  const [colPinned, setColPinned] = useState(false);
  const [colError, setColError] = useState<string | null>(null);

  const [deletingCol, setDeletingCol] = useState<DocumentCollection | null>(null);
  const [deleteColMode, setDeleteColMode] = useState<
    'move_to_root' | 'move_to_collection' | 'trash_documents'
  >('move_to_root');
  const [deleteColTargetId, setDeleteColTargetId] = useState('');

  // Drag reorder state
  const [dragDocId, setDragDocId] = useState<string | null>(null);
  const [dragOverDocId, setDragOverDocId] = useState<string | null>(null);

  // Keyboard `/` focus for search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() ?? '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Query param synchronization for SPA navigation (?collectionId=..., ?docId=..., ?new=1, Share Target)
  useEffect(() => {
    const colParam = searchParams.get('collectionId');
    const docParam = searchParams.get('docId');
    const newParam = searchParams.get('new');
    const shareUrl = searchParams.get('share_url');
    const shareText = searchParams.get('share_text');
    const shareTitle = searchParams.get('share_title');

    if (!colParam && !docParam && newParam !== '1' && !shareUrl && !shareText && !shareTitle) {
      return;
    }

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (shareUrl || shareText || shareTitle) {
        const shared = extractSharedUrlFromParams({
          url: shareUrl,
          text: shareText,
          title: shareTitle,
        });
        setDocFormInitial({
          url: shared.url ?? '',
          title: shared.title ?? '',
        });
        setDocFormOpen(true);
        setSearchParams({}, { replace: true });
        return;
      }

      if (colParam) {
        setSelectedCollectionId(colParam);
        setSmartView('all');
        setSearchParams({}, { replace: true });
        return;
      }

      if (docParam) {
        const target = documents.find((d) => d.id === docParam);
        if (target) {
          setDocFormInitial({
            id: target.id,
            collectionId: target.collectionId,
            title: target.title,
            url: target.url,
            docType: target.docType,
            description: target.description,
            notes: target.notes,
            iconValue: target.iconValue,
            color: target.color,
            tags: target.tags,
            isFavorite: target.isFavorite,
            isPinned: target.isPinned,
          });
          setDocFormOpen(true);
          setSearchParams({}, { replace: true });
        }
        return;
      }

      if (newParam === '1') {
        setDocFormInitial(null);
        setDocFormOpen(true);
        setSearchParams({}, { replace: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [documents, searchParams, setSearchParams]);

  const activeCollections = useMemo(
    () =>
      documentCollections
        .filter((c) => !c.deletedAt)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [documentCollections],
  );

  const collectionMap = useMemo(
    () => new Map(activeCollections.map((c) => [c.id, c])),
    [activeCollections],
  );

  const collectionCounts = useMemo(
    () => computeCollectionDocumentCounts(activeCollections, documents),
    [activeCollections, documents],
  );

  const indentedCollections = useMemo(
    () => buildIndentedCollectionOptions(activeCollections),
    [activeCollections],
  );

  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const d of documents) {
      if (d.deletedAt) continue;
      for (const t of d.tags) tagSet.add(t);
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }, [documents]);

  const viewCounts = useMemo(() => {
    let all = 0;
    let favorites = 0;
    let recent = 0;
    let archived = 0;
    let trash = 0;
    for (const d of documents) {
      if (d.deletedAt) {
        trash += 1;
        continue;
      }
      if (d.isArchived) {
        archived += 1;
        continue;
      }
      all += 1;
      if (d.isFavorite) favorites += 1;
      if (d.lastOpenedAt) recent += 1;
    }
    return {
      all,
      collections: activeCollections.length,
      favorites,
      recent,
      archived,
      trash,
    };
  }, [activeCollections.length, documents]);

  const breadcrumb = useMemo(
    () =>
      selectedCollectionId !== 'all' && selectedCollectionId !== 'uncategorized'
        ? buildCollectionBreadcrumb(activeCollections, selectedCollectionId)
        : [],
    [activeCollections, selectedCollectionId],
  );

  const selectedScopeCollectionIds = useMemo(() => {
    if (selectedCollectionId === 'all' || selectedCollectionId === 'uncategorized') return null;
    return getCollectionDescendantIds(activeCollections, selectedCollectionId);
  }, [activeCollections, selectedCollectionId]);

  const filteredDocuments = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = documents.filter((doc) => {
      if (smartView === 'trash') {
        if (!doc.deletedAt) return false;
      } else {
        if (doc.deletedAt) return false;
        if (smartView === 'archived') {
          if (!doc.isArchived) return false;
        } else {
          if (doc.isArchived) return false;
        }
        if (smartView === 'favorites' && !doc.isFavorite) return false;
        if (smartView === 'recent' && !doc.lastOpenedAt) return false;
      }

      if (selectedCollectionId === 'uncategorized') {
        if (doc.collectionId) return false;
      } else if (selectedScopeCollectionIds) {
        if (!doc.collectionId || !selectedScopeCollectionIds.has(doc.collectionId)) return false;
      }

      if (selectedType !== 'all' && doc.docType !== selectedType) return false;
      if (selectedTag !== 'all' && !doc.tags.includes(selectedTag)) return false;

      if (q) {
        const colName = doc.collectionId ? (collectionMap.get(doc.collectionId)?.name ?? '') : '';
        const haystack = `${doc.title} ${doc.description} ${doc.notes} ${colName} ${doc.tags.join(' ')} ${DOCUMENT_TYPE_META[doc.docType].label}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (smartView === 'recent' || sortBy === 'opened') {
      sorted.sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? ''));
    } else if (sortBy === 'updated') {
      sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } else if (sortBy === 'name') {
      sorted.sort((a, b) => a.title.localeCompare(b.title, 'vi'));
    } else {
      sorted.sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt));
    }
    return sorted;
  }, [
    collectionMap,
    deferredQuery,
    documents,
    selectedCollectionId,
    selectedScopeCollectionIds,
    selectedTag,
    selectedType,
    smartView,
    sortBy,
  ]);

  function openNewDocumentModal(overrideColId?: string) {
    setDocFormInitial({
      collectionId:
        overrideColId ??
        (selectedCollectionId !== 'all' && selectedCollectionId !== 'uncategorized'
          ? selectedCollectionId
          : null),
    });
    setDocFormOpen(true);
  }

  function openEditDocumentModal(doc: DocumentItem) {
    setDocFormInitial({
      id: doc.id,
      collectionId: doc.collectionId,
      title: doc.title,
      url: doc.url,
      docType: doc.docType,
      description: doc.description,
      notes: doc.notes,
      iconValue: doc.iconValue,
      color: doc.color,
      tags: doc.tags,
      isFavorite: doc.isFavorite,
      isPinned: doc.isPinned,
    });
    setDocFormOpen(true);
  }

  function openNewCollectionModal(parentId = '') {
    setEditingCol(null);
    setColName('');
    setColDesc('');
    setColParentId(parentId);
    setColIcon('Folder');
    setColColor('#315C49');
    setColPinned(false);
    setColError(null);
    setColModalOpen(true);
  }

  function openEditCollectionModal(col: DocumentCollection) {
    setEditingCol(col);
    setColName(col.name);
    setColDesc(col.description);
    setColParentId(col.parentId ?? '');
    setColIcon(col.iconValue);
    setColColor(col.color);
    setColPinned(col.isPinned);
    setColError(null);
    setColModalOpen(true);
  }

  const disallowedParentsForEditingCol = useMemo(() => {
    if (!editingCol) return new Set<string>();
    return getCollectionDescendantIds(activeCollections, editingCol.id);
  }, [activeCollections, editingCol]);

  async function handleSaveCollection(e: React.FormEvent) {
    e.preventDefault();
    if (!colName.trim()) {
      setColError('Tên bộ sưu tập không được để trống.');
      return;
    }
    setColError(null);
    try {
      if (editingCol) {
        await updateDocumentCollection(editingCol.id, {
          name: colName.trim(),
          description: colDesc.trim(),
          parentId: colParentId || null,
          iconValue: colIcon,
          color: colColor,
          isPinned: colPinned,
        });
        setFeedback('Đã cập nhật bộ sưu tập.');
      } else {
        const created = await createDocumentCollection({
          name: colName.trim(),
          description: colDesc.trim(),
          parentId: colParentId || null,
          iconValue: colIcon,
          color: colColor,
          isPinned: colPinned,
        });
        if (created) {
          setFeedback(`Đã tạo bộ sưu tập "${created.name}".`);
        }
      }
      setColModalOpen(false);
    } catch (err) {
      setColError(err instanceof ApiError ? err.message : 'Không thể lưu bộ sưu tập.');
    }
  }

  async function handleConfirmDeleteCollection() {
    if (!deletingCol) return;
    try {
      await deleteDocumentCollection(deletingCol.id, {
        mode: deleteColMode,
        targetCollectionId: deleteColMode === 'move_to_collection' ? deleteColTargetId || null : null,
      });
      if (selectedCollectionId === deletingCol.id) {
        setSelectedCollectionId('all');
      }
      setDeletingCol(null);
      setFeedback('Đã xóa bộ sưu tập an toàn.');
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Không thể xóa bộ sưu tập.');
    }
  }

  async function handleReorderDocs(ordered: DocumentItem[]) {
    if (!isOnline) {
      setFeedback('Cần trực tuyến để lưu thứ tự sắp xếp mới.');
      return;
    }
    await apiFetch('/api/documents/reorder', {
      method: 'POST',
      json: { orderedIds: ordered.map((d) => d.id) },
    });
    await refreshAll();
  }

  async function handleMoveDocOrder(index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= filteredDocuments.length) return;
    const next = [...filteredDocuments];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(targetIdx, 0, moved);
    await handleReorderDocs(next);
  }

  async function handleDropReorderDoc(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    const fromIdx = filteredDocuments.findIndex((d) => d.id === sourceId);
    const toIdx = filteredDocuments.findIndex((d) => d.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...filteredDocuments];
    const [moved] = next.splice(fromIdx, 1);
    if (!moved) return;
    next.splice(toIdx, 0, moved);
    await handleReorderDocs(next);
  }

  async function handleMoveCollectionOrder(col: DocumentCollection, delta: -1 | 1) {
    const siblings = activeCollections.filter((c) => c.parentId === col.parentId);
    const idx = siblings.findIndex((c) => c.id === col.id);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= siblings.length) return;
    const reordered = [...siblings];
    const [moved] = reordered.splice(idx, 1);
    if (!moved) return;
    reordered.splice(targetIdx, 0, moved);
    await apiFetch('/api/document-collections/reorder', {
      method: 'PUT',
      json: {
        items: reordered.map((c, i) => ({ id: c.id, sortOrder: i * 10 })),
      },
    });
    await refreshAll();
  }

  async function handleCopyUrl(doc: DocumentItem) {
    try {
      await navigator.clipboard.writeText(doc.url);
      setFeedback(`Đã sao chép đường dẫn của "${doc.title}".`);
    } catch {
      setFeedback('Trình duyệt chưa cấp quyền sao chép bảng nhớ tạm.');
    }
  }

  async function handleDuplicateDoc(doc: DocumentItem) {
    if (!isOnline) {
      setFeedback('Cần trực tuyến để nhân bản tài liệu.');
      return;
    }
    await apiFetch(`/api/documents/${encodeURIComponent(doc.id)}/duplicate`, { method: 'POST' });
    await refreshAll();
    setFeedback(`Đã tạo bản sao của "${doc.title}".`);
  }

  async function handleBulkAction(
    action: 'move' | 'archive' | 'unarchive' | 'favorite' | 'pin' | 'trash' | 'restore',
  ) {
    if (selectedIds.length === 0) return;
    if (!isOnline) {
      setFeedback('Thao tác hàng loạt yêu cầu kết nối mạng.');
      return;
    }
    await apiFetch('/api/documents/bulk', {
      method: 'POST',
      json: {
        documentIds: selectedIds,
        action,
        ...(action === 'move' ? { collectionId: bulkMoveTarget || null } : {}),
      },
    });
    setSelectedIds([]);
    setBulkMode(false);
    await refreshAll();
    setFeedback('Đã áp dụng thao tác hàng loạt.');
  }

  async function handleConfirmPermanentDelete() {
    if (!permDeleteTarget) return;
    const ids = permDeleteTarget.ids;
    if (ids.length === 1) {
      await permanentDeleteDocument(ids[0]!);
    } else if (isOnline) {
      await apiFetch('/api/documents/bulk', {
        method: 'POST',
        json: {
          documentIds: ids,
          action: 'permanent_delete',
          confirmPermanentDelete: true,
        },
      });
      await refreshAll();
    }
    setPermDeleteTarget(null);
    setSelectedIds([]);
    setBulkMode(false);
    setFeedback('Đã xóa vĩnh viễn metadata tài liệu khỏi LifeHub.');
  }

  async function handleExportDocuments() {
    const res = await apiFetch<Record<string, unknown>>('/api/documents/export');
    const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifehub-documents-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSaveDocumentReminder(e: React.FormEvent) {
    e.preventDefault();
    if (!remDoc || !remTitle.trim()) return;
    const tz = settings?.timezone ?? 'Asia/Ho_Chi_Minh';
    const startDate = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    await apiFetch('/api/reminders', {
      method: 'POST',
      json: {
        title: remTitle.trim(),
        body: `Mở tài liệu: ${remDoc.title}`,
        scheduleKind: remKind,
        localTime: remTime,
        timezone: tz,
        weekdays: [1, 2, 3, 4, 5],
        startDate,
        documentId: remDoc.id,
        priority: 'normal',
        isEnabled: true,
      },
    });
    setRemDoc(null);
    await refreshAll();
    setFeedback('Đã tạo nhắc nhở học tài liệu.');
  }

  function renderCollectionTreeRows(parentId: string | null = null, depth = 0): React.ReactNode {
    const branch = activeCollections.filter((c) => c.parentId === parentId);
    return branch.map((col) => {
      const count = collectionCounts.get(col.id)?.total ?? 0;
      const active = selectedCollectionId === col.id;
      return (
        <React.Fragment key={col.id}>
          <div
            className={`group flex min-h-[40px] items-center justify-between gap-1 rounded-xl px-2.5 text-sm transition-colors ${
              active
                ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
            }`}
            style={{ paddingLeft: `${10 + depth * 14}px` }}
          >
            <button
              type="button"
              onClick={() => {
                setSelectedCollectionId(col.id);
                if (smartView === 'collections') setSmartView('all');
              }}
              className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
            >
              <span
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
                style={{ backgroundColor: col.color }}
                aria-hidden="true"
              >
                <GlyphIcon name={col.iconValue} size={13} />
              </span>
              <span className="truncate">{col.name}</span>
            </button>
            <span className="tabular-nums shrink-0 text-xs text-[var(--muted)]">{count}</span>
          </div>
          {renderCollectionTreeRows(col.id, depth + 1)}
        </React.Fragment>
      );
    });
  }

  const canReorderManually =
    sortBy === 'manual' &&
    smartView !== 'trash' &&
    smartView !== 'recent' &&
    !deferredQuery.trim() &&
    selectedType === 'all' &&
    selectedTag === 'all';

  return (
    <div className="lh-fade-in space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tài liệu cá nhân</h1>
          <p className="text-sm text-[var(--muted)]">
            Tổ chức đường dẫn Google Drive, PDF, Notion và tài nguyên học tập theo bộ sưu tập.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="lh-btn-secondary"
            onClick={() => openNewCollectionModal()}
          >
            <FolderPlus size={16} aria-hidden="true" />
            <span>Tạo bộ sưu tập</span>
          </button>
          <button
            type="button"
            className="lh-btn-primary"
            onClick={() => openNewDocumentModal()}
          >
            <Plus size={16} aria-hidden="true" />
            <span>Thêm tài liệu</span>
          </button>
        </div>
      </div>

      {/* Offline notice */}
      {!isOnline ? (
        <div
          className="flex items-start gap-2.5 rounded-xl border border-[var(--warning)] bg-[var(--warning-soft)] px-4 py-3 text-xs text-[var(--warning)]"
          role="status"
        >
          <WifiOff size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Bạn đang ngoại tuyến. Bạn vẫn có thể thêm hoặc chỉnh sửa metadata tài liệu để tự động đồng bộ khi có mạng; tệp lưu trên Google Drive hoặc web bên ngoài cần Internet để mở xem nội dung.
          </span>
        </div>
      ) : null}

      {feedback ? (
        <div
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] px-4 py-2.5 text-sm text-[var(--primary)]"
          role="status"
        >
          <span>{feedback}</span>
          <button
            type="button"
            className="text-xs font-semibold underline"
            onClick={() => setFeedback(null)}
          >
            Đóng
          </button>
        </div>
      ) : null}

      {/* Smart View Tabs */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto pb-1"
        role="tablist"
        aria-label="Phân nhóm thư viện tài liệu"
      >
        {SMART_VIEWS.map((v) => {
          const active = smartView === v.key;
          const badge = viewCounts[v.key];
          return (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSmartView(v.key)}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-sm font-medium transition-colors ${
                active
                  ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                  : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <span>{v.label}</span>
              <span
                className={`tabular-nums rounded-md px-1.5 py-0.5 text-[11px] ${
                  active ? 'bg-white/20 text-white' : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                }`}
              >
                {badge}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Split Area */}
      <div className="flex flex-col gap-5 lg:flex-row">
        {/* Desktop Collections Sidebar */}
        <aside
          className="hidden lg:block lg:w-64 lg:shrink-0"
          aria-label="Cây bộ sưu tập tài liệu"
        >
          <div className="lh-card space-y-2 p-3">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-xs font-semibold text-[var(--muted)]">Bộ sưu tập</span>
              <button
                type="button"
                onClick={() => openNewCollectionModal()}
                aria-label="Thêm bộ sưu tập mới"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--primary)] hover:bg-[var(--primary-soft)]"
              >
                <Plus size={15} aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedCollectionId('all');
                if (smartView === 'collections') setSmartView('all');
              }}
              className={`flex min-h-[40px] w-full items-center justify-between rounded-xl px-2.5 text-sm ${
                selectedCollectionId === 'all'
                  ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <span>Mọi bộ sưu tập</span>
              <span className="tabular-nums text-xs text-[var(--muted)]">{viewCounts.all}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedCollectionId('uncategorized');
                if (smartView === 'collections') setSmartView('all');
              }}
              className={`flex min-h-[40px] w-full items-center justify-between rounded-xl px-2.5 text-sm ${
                selectedCollectionId === 'uncategorized'
                  ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <span>Chưa phân loại</span>
              <span className="tabular-nums text-xs text-[var(--muted)]">
                {documents.filter((d) => !d.deletedAt && !d.isArchived && !d.collectionId).length}
              </span>
            </button>

            <div className="space-y-0.5 pt-1">{renderCollectionTreeRows(null, 0)}</div>
          </div>
        </aside>

        {/* Right Canvas */}
        <div className="min-w-0 flex-1 space-y-4">
          {smartView === 'collections' ? (
            <section className="space-y-4" aria-label="Quản lý bộ sưu tập">
              {activeCollections.length === 0 ? (
                <div className="lh-card p-8 text-center">
                  <Folder size={28} className="mx-auto text-[var(--muted)]" aria-hidden="true" />
                  <p className="mt-2 text-base font-medium">Chưa có bộ sưu tập nào</p>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Tạo bộ sưu tập như Đại học, IELTS, Lập trình hoặc Thư mục đề thi để phân loại đường dẫn rõ ràng.
                  </p>
                  <button
                    type="button"
                    className="lh-btn-primary mt-4"
                    onClick={() => openNewCollectionModal()}
                  >
                    <FolderPlus size={16} aria-hidden="true" />
                    <span>Tạo bộ sưu tập đầu tiên</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {activeCollections.map((col) => {
                    const counts = collectionCounts.get(col.id) ?? { direct: 0, total: 0 };
                    const parentName = col.parentId ? collectionMap.get(col.parentId)?.name : null;
                    return (
                      <article key={col.id} className="lh-card lh-card-hover flex flex-col justify-between gap-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCollectionId(col.id);
                              setSmartView('all');
                            }}
                            className="flex min-w-0 flex-1 items-start gap-3 text-left"
                          >
                            <span
                              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                              style={{ backgroundColor: col.color }}
                              aria-hidden="true"
                            >
                              <GlyphIcon name={col.iconValue} size={20} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <h2 className="truncate text-sm font-semibold text-[var(--text)]">
                                {col.name}
                              </h2>
                              <div className="mt-0.5 text-xs text-[var(--muted)]">
                                {counts.total} tài liệu
                                {parentName ? `, trong ${parentName}` : ''}
                              </div>
                              {col.description ? (
                                <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                                  {col.description}
                                </p>
                              ) : null}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void updateDocumentCollection(col.id, { isPinned: !col.isPinned })
                            }
                            aria-label={col.isPinned ? `Bỏ ghim ${col.name}` : `Ghim ${col.name}`}
                            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                              col.isPinned
                                ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                                : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)]'
                            }`}
                          >
                            <Pin size={15} />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                              onClick={() => openNewCollectionModal(col.id)}
                            >
                              <Plus size={13} aria-hidden="true" />
                              <span>Thư mục con</span>
                            </button>
                            <button
                              type="button"
                              className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                              onClick={() => openNewDocumentModal(col.id)}
                            >
                              Thêm tài liệu
                            </button>
                          </div>

                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => void handleMoveCollectionOrder(col, -1)}
                              aria-label={`Đưa ${col.name} lên`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleMoveCollectionOrder(col, 1)}
                              aria-label={`Đưa ${col.name} xuống`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                            >
                              <ArrowDown size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditCollectionModal(col)}
                              aria-label={`Sửa ${col.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeletingCol(col);
                                setDeleteColMode('move_to_root');
                                setDeleteColTargetId('');
                              }}
                              aria-label={`Xóa ${col.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <>
              {/* Mobile Collection Quick Chips + Breadcrumb */}
              {activeCollections.length > 0 ? (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:hidden">
                  <button
                    type="button"
                    onClick={() => setSelectedCollectionId('all')}
                    className={`min-h-[36px] shrink-0 rounded-lg px-3 text-xs font-medium ${
                      selectedCollectionId === 'all'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                        : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Tất cả
                  </button>
                  {activeCollections.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCollectionId(c.id)}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${
                        selectedCollectionId === c.id
                          ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                          : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.color }} />
                      <span>{c.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              {breadcrumb.length > 0 ? (
                <nav
                  aria-label="Đường dẫn bộ sưu tập"
                  className="flex flex-wrap items-center gap-1 text-xs text-[var(--muted)]"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCollectionId('all')}
                    className="hover:text-[var(--primary)] hover:underline"
                  >
                    Thư viện
                  </button>
                  {breadcrumb.map((b, i) => (
                    <React.Fragment key={b.id}>
                      <ChevronRight size={13} aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => setSelectedCollectionId(b.id)}
                        className={
                          i === breadcrumb.length - 1
                            ? 'font-semibold text-[var(--text)]'
                            : 'hover:text-[var(--primary)] hover:underline'
                        }
                      >
                        {b.name}
                      </button>
                    </React.Fragment>
                  ))}
                </nav>
              ) : null}

              {/* Toolbar: Search, Filters, Sort, View Switch, Bulk, Import/Export */}
              <div className="lh-card space-y-3 p-3.5">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search
                      size={16}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                      aria-hidden="true"
                    />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm tài liệu, ghi chú, thẻ hoặc bộ sưu tập (phím /)..."
                      aria-label="Tìm tài liệu"
                      className="lh-input pl-9"
                    />
                  </div>

                  <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      aria-label="Chế độ lưới"
                      aria-pressed={viewMode === 'grid'}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                        viewMode === 'grid'
                          ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      <LayoutGrid size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      aria-label="Chế độ danh sách"
                      aria-pressed={viewMode === 'list'}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                        viewMode === 'list'
                          ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      <List size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('compact')}
                      aria-label="Chế độ thu gọn"
                      aria-pressed={viewMode === 'compact'}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                        viewMode === 'compact'
                          ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      <Rows3 size={16} />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedType}
                    onChange={(e) => setSelectedType(e.target.value)}
                    aria-label="Lọc theo loại tài liệu"
                    className="lh-input min-h-[38px] w-auto min-w-[140px] text-xs"
                  >
                    <option value="all">Mọi loại tài liệu</option>
                    {Object.values(DOCUMENT_TYPE_META).map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedCollectionId}
                    onChange={(e) => setSelectedCollectionId(e.target.value)}
                    aria-label="Lọc theo bộ sưu tập"
                    className="lh-input min-h-[38px] w-auto min-w-[140px] text-xs"
                  >
                    <option value="all">Mọi bộ sưu tập</option>
                    <option value="uncategorized">Chưa phân loại</option>
                    {indentedCollections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>

                  {allTags.length > 0 ? (
                    <select
                      value={selectedTag}
                      onChange={(e) => setSelectedTag(e.target.value)}
                      aria-label="Lọc theo thẻ"
                      className="lh-input min-h-[38px] w-auto min-w-[120px] text-xs"
                    >
                      <option value="all">Mọi thẻ</option>
                      {allTags.map((t) => (
                        <option key={t} value={t}>
                          #{t}
                        </option>
                      ))}
                    </select>
                  ) : null}

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as DocSortBy)}
                    aria-label="Sắp xếp tài liệu"
                    className="lh-input min-h-[38px] w-auto min-w-[135px] text-xs"
                  >
                    <option value="manual">Thứ tự thủ công</option>
                    <option value="updated">Cập nhật gần nhất</option>
                    <option value="opened">Mở gần nhất</option>
                    <option value="name">Tên A đến Z</option>
                  </select>

                  <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      className="lh-btn-secondary min-h-[36px] px-2.5 text-xs"
                      onClick={() => {
                        setBulkMode((prev) => !prev);
                        setSelectedIds([]);
                      }}
                    >
                      {bulkMode ? 'Hủy chọn' : 'Chọn nhiều'}
                    </button>
                    <button
                      type="button"
                      className="lh-btn-secondary min-h-[36px] px-2.5 text-xs"
                      onClick={() => void handleExportDocuments()}
                    >
                      <Download size={13} aria-hidden="true" />
                      <span>Xuất JSON</span>
                    </button>
                    <button
                      type="button"
                      className="lh-btn-secondary min-h-[36px] px-2.5 text-xs"
                      disabled={!isOnline}
                      onClick={() => setImportModalOpen(true)}
                    >
                      <Upload size={13} aria-hidden="true" />
                      <span>Nhập JSON</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Bulk Bar */}
              {bulkMode && selectedIds.length > 0 ? (
                <div className="lh-surface-subtle flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <span className="font-semibold">Đã chọn {selectedIds.length} tài liệu</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {smartView === 'trash' ? (
                      <>
                        <button
                          type="button"
                          className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                          onClick={() => void handleBulkAction('restore')}
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          <span>Khôi phục</span>
                        </button>
                        <button
                          type="button"
                          className="lh-btn-secondary min-h-[34px] px-2.5 text-xs text-[var(--danger)]"
                          onClick={() =>
                            setPermDeleteTarget({
                              ids: selectedIds,
                              label: `${selectedIds.length} tài liệu đã chọn`,
                            })
                          }
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          <span>Xóa vĩnh viễn</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <select
                          value={bulkMoveTarget}
                          onChange={(e) => setBulkMoveTarget(e.target.value)}
                          aria-label="Bộ sưu tập đích khi chuyển hàng loạt"
                          className="lh-input min-h-[34px] w-auto text-xs"
                        >
                          <option value="">Chưa phân loại</option>
                          {indentedCollections.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                          onClick={() => void handleBulkAction('move')}
                        >
                          Chuyển
                        </button>
                        <button
                          type="button"
                          className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                          onClick={() => void handleBulkAction('favorite')}
                        >
                          Yêu thích
                        </button>
                        <button
                          type="button"
                          className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                          onClick={() => void handleBulkAction('pin')}
                        >
                          Ghim
                        </button>
                        <button
                          type="button"
                          className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                          onClick={() =>
                            void handleBulkAction(
                              smartView === 'archived' ? 'unarchive' : 'archive',
                            )
                          }
                        >
                          {smartView === 'archived' ? 'Bỏ lưu trữ' : 'Lưu trữ'}
                        </button>
                        <button
                          type="button"
                          className="lh-btn-secondary min-h-[34px] px-2.5 text-xs text-[var(--danger)]"
                          onClick={() => void handleBulkAction('trash')}
                        >
                          Vào thùng rác
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : null}

              {/* Empty State or Document Canvas */}
              {filteredDocuments.length === 0 ? (
                <div className="lh-card p-8 text-center">
                  <Link2 size={28} className="mx-auto text-[var(--muted)]" aria-hidden="true" />
                  <p className="mt-2 text-base font-medium text-[var(--text)]">
                    {smartView === 'trash'
                      ? 'Thùng rác đang trống'
                      : smartView === 'archived'
                        ? 'Chưa có tài liệu lưu trữ'
                        : 'Chưa có tài liệu nào trong mục này'}
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {smartView === 'trash'
                      ? 'Các tài liệu bạn chuyển vào thùng rác sẽ xuất hiện tại đây trước khi xóa vĩnh viễn.'
                      : 'Dán đường dẫn thư mục Google Drive, Docs, PDF hoặc tài liệu học tập để truy cập nhanh trên mọi thiết bị.'}
                  </p>
                  {smartView !== 'trash' ? (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        className="lh-btn-secondary"
                        onClick={() => openNewCollectionModal()}
                      >
                        <FolderPlus size={15} aria-hidden="true" />
                        <span>Tạo bộ sưu tập</span>
                      </button>
                      <button
                        type="button"
                        className="lh-btn-primary"
                        onClick={() => openNewDocumentModal()}
                      >
                        <Plus size={15} aria-hidden="true" />
                        <span>Thêm đường dẫn tài liệu</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div
                  key={`${viewMode}-${smartView}`}
                  className={`lh-view-transition ${
                    viewMode === 'grid'
                      ? 'grid grid-cols-1 gap-3.5 sm:grid-cols-2 2xl:grid-cols-3'
                      : viewMode === 'compact'
                        ? 'divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)]'
                        : 'space-y-2.5'
                  }`}
                >
                  {filteredDocuments.map((doc, idx) => {
                    const meta = DOCUMENT_TYPE_META[doc.docType];
                    const col = doc.collectionId ? collectionMap.get(doc.collectionId) : null;
                    const driveUploadUrl = getGoogleDriveUploadUrl(doc);
                    const checked = selectedIds.includes(doc.id);

                    if (viewMode === 'compact') {
                      return (
                        <div
                          key={doc.id}
                          draggable={canReorderManually}
                          onDragStart={(e) => {
                            setDragDocId(doc.id);
                            e.dataTransfer.setData('text/plain', doc.id);
                          }}
                          onDragOver={(e) => {
                            if (!canReorderManually) return;
                            e.preventDefault();
                            if (dragOverDocId !== doc.id) setDragOverDocId(doc.id);
                          }}
                          onDrop={(e) => {
                            if (!canReorderManually) return;
                            e.preventDefault();
                            const src = dragDocId || e.dataTransfer.getData('text/plain');
                            setDragDocId(null);
                            setDragOverDocId(null);
                            if (src) void handleDropReorderDoc(src, doc.id);
                          }}
                          className={`flex items-center justify-between gap-2 px-3 py-2.5 ${
                            dragOverDocId === doc.id ? 'bg-[var(--primary-soft)]' : ''
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            {bulkMode ? (
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedIds((prev) =>
                                    e.target.checked
                                      ? [...prev, doc.id]
                                      : prev.filter((id) => id !== doc.id),
                                  )
                                }
                                aria-label={`Chọn ${doc.title}`}
                                className="h-4 w-4 accent-[var(--primary)]"
                              />
                            ) : null}
                            <button
                              type="button"
                              onClick={() => openDocument(doc)}
                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                            >
                              <span
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                                style={{ backgroundColor: doc.color }}
                                aria-hidden="true"
                              >
                                <GlyphIcon name={doc.iconValue} size={15} />
                              </span>
                              <span className="truncate text-sm font-medium text-[var(--text)] hover:text-[var(--primary)]">
                                {doc.title}
                              </span>
                            </button>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="hidden rounded bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--muted)] sm:inline-block">
                              {meta.shortLabel}
                            </span>
                            {col ? (
                              <span className="hidden rounded bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] md:inline-block">
                                {col.name}
                              </span>
                            ) : null}
                            {smartView === 'trash' ? (
                              <>
                                <button
                                  type="button"
                                  className="lh-btn-secondary min-h-[32px] px-2 text-xs"
                                  onClick={() => void restoreDocument(doc.id)}
                                >
                                  Khôi phục
                                </button>
                                <button
                                  type="button"
                                  className="lh-btn-secondary min-h-[32px] px-2 text-xs text-[var(--danger)]"
                                  onClick={() =>
                                    setPermDeleteTarget({ ids: [doc.id], label: doc.title })
                                  }
                                >
                                  Xóa hẳn
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateDocument(doc.id, { isFavorite: !doc.isFavorite })
                                  }
                                  aria-label={`Yêu thích ${doc.title}`}
                                  className={`lh-fav-pop inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                                    doc.isFavorite
                                      ? 'text-[var(--warning)]'
                                      : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)]'
                                  }`}
                                >
                                  <Star size={14} fill={doc.isFavorite ? 'currentColor' : 'none'} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMenuDoc(doc)}
                                  aria-label={`Tùy chọn ${doc.title}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                                >
                                  <MoreHorizontal size={15} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <article
                        key={doc.id}
                        draggable={canReorderManually}
                        onDragStart={(e) => {
                          setDragDocId(doc.id);
                          e.dataTransfer.setData('text/plain', doc.id);
                        }}
                        onDragOver={(e) => {
                          if (!canReorderManually) return;
                          e.preventDefault();
                          if (dragOverDocId !== doc.id) setDragOverDocId(doc.id);
                        }}
                        onDragLeave={() => {
                          if (dragOverDocId === doc.id) setDragOverDocId(null);
                        }}
                        onDrop={(e) => {
                          if (!canReorderManually) return;
                          e.preventDefault();
                          const src = dragDocId || e.dataTransfer.getData('text/plain');
                          setDragDocId(null);
                          setDragOverDocId(null);
                          if (src) void handleDropReorderDoc(src, doc.id);
                        }}
                        className={`lh-card lh-card-hover flex flex-col justify-between gap-3 p-4 ${
                          dragOverDocId === doc.id ? 'border-[var(--primary)] ring-2 ring-[var(--primary-soft)]' : ''
                        }`}
                      >
                        <div
                          className={
                            viewMode === 'grid'
                              ? 'space-y-2.5'
                              : 'flex items-start justify-between gap-3'
                          }
                        >
                          {viewMode === 'grid' ? (
                            <>
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  {bulkMode ? (
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) =>
                                        setSelectedIds((prev) =>
                                          e.target.checked
                                            ? [...prev, doc.id]
                                            : prev.filter((id) => id !== doc.id),
                                        )
                                      }
                                      aria-label={`Chọn ${doc.title}`}
                                      className="h-5 w-5 shrink-0 accent-[var(--primary)]"
                                    />
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => openDocument(doc)}
                                    aria-label={`Mở ${doc.title}`}
                                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm transition-transform hover:scale-[1.03]"
                                    style={{ backgroundColor: doc.color }}
                                  >
                                    <GlyphIcon name={doc.iconValue} size={20} />
                                  </button>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                                      <span className="font-medium text-[var(--text-secondary)]">
                                        {meta.shortLabel}
                                      </span>
                                      {doc.openCount > 0 ? (
                                        <span className="tabular-nums">· {doc.openCount} lần mở</span>
                                      ) : null}
                                    </div>
                                    {col ? (
                                      <span className="mt-1 inline-block max-w-full truncate whitespace-nowrap rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                        {col.name}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>

                                {smartView !== 'trash' ? (
                                  <div className="flex shrink-0 items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void updateDocument(doc.id, { isFavorite: !doc.isFavorite })
                                      }
                                      aria-label={
                                        doc.isFavorite
                                          ? `Bỏ yêu thích ${doc.title}`
                                          : `Yêu thích ${doc.title}`
                                      }
                                      className={`lh-fav-pop inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                                        doc.isFavorite
                                          ? 'text-[var(--warning)]'
                                          : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)]'
                                      }`}
                                    >
                                      <Star size={16} fill={doc.isFavorite ? 'currentColor' : 'none'} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setMenuDoc(doc)}
                                      aria-label={`Tùy chọn ${doc.title}`}
                                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                                    >
                                      <MoreHorizontal size={16} />
                                    </button>
                                  </div>
                                ) : null}
                              </div>

                              <button
                                type="button"
                                onClick={() => openDocument(doc)}
                                className="group flex w-full items-start gap-1.5 text-left"
                              >
                                <h2 className="line-clamp-2 flex-1 text-[15px] font-semibold leading-snug text-[var(--text)] group-hover:text-[var(--primary)]">
                                  {doc.title}
                                </h2>
                                <ExternalLink
                                  size={13}
                                  className="mt-1 shrink-0 text-[var(--muted)] group-hover:text-[var(--primary)]"
                                  aria-hidden="true"
                                />
                              </button>
                            </>
                          ) : (
                            <>
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                {bulkMode ? (
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setSelectedIds((prev) =>
                                        e.target.checked
                                          ? [...prev, doc.id]
                                          : prev.filter((id) => id !== doc.id),
                                      )
                                    }
                                    aria-label={`Chọn ${doc.title}`}
                                    className="mt-1 h-5 w-5 shrink-0 accent-[var(--primary)]"
                                  />
                                ) : null}

                                <button
                                  type="button"
                                  onClick={() => openDocument(doc)}
                                  className="group flex min-w-0 flex-1 items-start gap-3 text-left"
                                >
                                  <span
                                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                                    style={{ backgroundColor: doc.color }}
                                    aria-hidden="true"
                                  >
                                    <GlyphIcon name={doc.iconValue} size={20} />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <h2 className="line-clamp-2 text-sm font-semibold text-[var(--text)] group-hover:text-[var(--primary)]">
                                        {doc.title}
                                      </h2>
                                      <ExternalLink
                                        size={12}
                                        className="shrink-0 text-[var(--muted)] group-hover:text-[var(--primary)]"
                                        aria-hidden="true"
                                      />
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                                      <span>{meta.shortLabel}</span>
                                      {col ? (
                                        <span className="max-w-[220px] truncate whitespace-nowrap rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                          {col.name}
                                        </span>
                                      ) : null}
                                      {doc.openCount > 0 ? (
                                        <span className="tabular-nums">· {doc.openCount} lần mở</span>
                                      ) : null}
                                    </div>
                                  </div>
                                </button>
                              </div>

                              {smartView !== 'trash' ? (
                                <div className="flex shrink-0 items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void updateDocument(doc.id, { isFavorite: !doc.isFavorite })
                                    }
                                    aria-label={
                                      doc.isFavorite
                                        ? `Bỏ yêu thích ${doc.title}`
                                        : `Yêu thích ${doc.title}`
                                    }
                                    className={`lh-fav-pop inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                                      doc.isFavorite
                                        ? 'text-[var(--warning)]'
                                        : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)]'
                                    }`}
                                  >
                                    <Star size={16} fill={doc.isFavorite ? 'currentColor' : 'none'} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setMenuDoc(doc)}
                                    aria-label={`Tùy chọn ${doc.title}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                                  >
                                    <MoreHorizontal size={16} />
                                  </button>
                                </div>
                              ) : null}
                            </>
                          )}
                        </div>

                        {doc.description ? (
                          <p className="line-clamp-2 text-xs text-[var(--text-secondary)]">
                            {doc.description}
                          </p>
                        ) : null}

                        {doc.notes ? (
                          <p className="line-clamp-1 rounded-lg bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs text-[var(--muted)]">
                            Ghi chú: {doc.notes}
                          </p>
                        ) : null}

                        {doc.tags.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {doc.tags.map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => setSelectedTag((prev) => (prev === t ? 'all' : t))}
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ${
                                  selectedTag === t
                                    ? 'bg-[var(--primary-soft)] font-medium text-[var(--primary)]'
                                    : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                                }`}
                              >
                                <Tag size={10} aria-hidden="true" />
                                <span>#{t}</span>
                              </button>
                            ))}
                          </div>
                        ) : null}

                        {/* Footer Quick Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                          {smartView === 'trash' ? (
                            <div className="flex w-full items-center justify-end gap-2">
                              <button
                                type="button"
                                className="lh-btn-secondary min-h-[36px] px-3 text-xs"
                                onClick={() => void restoreDocument(doc.id)}
                              >
                                <RotateCcw size={13} aria-hidden="true" />
                                <span>Khôi phục</span>
                              </button>
                              <button
                                type="button"
                                className="lh-btn-secondary min-h-[36px] px-3 text-xs text-[var(--danger)]"
                                onClick={() =>
                                  setPermDeleteTarget({ ids: [doc.id], label: doc.title })
                                }
                              >
                                <Trash2 size={13} aria-hidden="true" />
                                <span>Xóa vĩnh viễn</span>
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  className="lh-btn-secondary min-h-[36px] px-2.5 text-xs"
                                  onClick={() => openDocument(doc)}
                                >
                                  <ExternalLink size={13} aria-hidden="true" />
                                  <span>Mở</span>
                                </button>
                                {driveUploadUrl ? (
                                  <a
                                    href={driveUploadUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="lh-btn-secondary min-h-[36px] px-2.5 text-xs no-underline"
                                    title="Mở thư mục Google Drive để tải tài liệu mới lên"
                                  >
                                    <Upload size={13} aria-hidden="true" />
                                    <span>Tải lên Drive</span>
                                  </a>
                                ) : null}
                              </div>

                              <div className="flex items-center gap-0.5">
                                {canReorderManually ? (
                                  <>
                                    <span
                                      className="hidden h-8 w-6 cursor-grab items-center justify-center text-[var(--muted)] lg:inline-flex"
                                      title="Kéo thả để sắp xếp"
                                      aria-hidden="true"
                                    >
                                      <GripVertical size={14} />
                                    </span>
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => void handleMoveDocOrder(idx, -1)}
                                      aria-label={`Đưa ${doc.title} lên`}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] disabled:opacity-35"
                                    >
                                      <ArrowUp size={14} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === filteredDocuments.length - 1}
                                      onClick={() => void handleMoveDocOrder(idx, 1)}
                                      aria-label={`Đưa ${doc.title} xuống`}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] disabled:opacity-35"
                                    >
                                      <ArrowDown size={14} />
                                    </button>
                                  </>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateDocument(doc.id, { isPinned: !doc.isPinned })
                                  }
                                  aria-label={
                                    doc.isPinned ? `Bỏ ghim ${doc.title}` : `Ghim ${doc.title}`
                                  }
                                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                                    doc.isPinned
                                      ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                                      : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)]'
                                  }`}
                                >
                                  <Pin size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditDocumentModal(doc)}
                                  aria-label={`Sửa ${doc.title}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                                >
                                  <Pencil size={14} />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Add / Edit Document Modal */}
      <DocumentFormModal
        open={docFormOpen}
        onOpenChange={setDocFormOpen}
        initial={docFormInitial}
        onSaved={(saved) => setFeedback(`Đã lưu tài liệu "${saved.title}".`)}
      />

      {/* Document Import Modal */}
      <DocumentImportModal
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        onImported={(msg) => setFeedback(msg)}
      />

      {/* Document Secondary Action Menu Modal */}
      <ModalDialog
        open={Boolean(menuDoc)}
        onOpenChange={(o) => !o && setMenuDoc(null)}
        title={menuDoc?.title ?? 'Tùy chọn tài liệu'}
        {...(menuDoc ? { description: DOCUMENT_TYPE_META[menuDoc.docType].label } : {})}
      >
        {menuDoc ? (
          <div className="space-y-2">
            <button
              type="button"
              className="lh-btn-primary w-full justify-start"
              onClick={() => {
                openDocument(menuDoc);
                setMenuDoc(null);
              }}
            >
              <ExternalLink size={16} aria-hidden="true" />
              <span>Mở tài liệu</span>
            </button>

            {getGoogleDriveUploadUrl(menuDoc) ? (
              <a
                href={getGoogleDriveUploadUrl(menuDoc)!}
                target="_blank"
                rel="noopener noreferrer"
                className="lh-btn-secondary w-full justify-start no-underline"
                onClick={() => setMenuDoc(null)}
              >
                <Upload size={16} aria-hidden="true" />
                <span>Mở thư mục Drive để tải tài liệu lên</span>
              </a>
            ) : null}

            <button
              type="button"
              className="lh-btn-secondary w-full justify-start"
              onClick={() => {
                void handleCopyUrl(menuDoc);
                setMenuDoc(null);
              }}
            >
              <Copy size={16} aria-hidden="true" />
              <span>Sao chép đường dẫn</span>
            </button>

            <button
              type="button"
              className="lh-btn-secondary w-full justify-start"
              onClick={() => {
                openEditDocumentModal(menuDoc);
                setMenuDoc(null);
              }}
            >
              <Pencil size={16} aria-hidden="true" />
              <span>Chỉnh sửa thông tin, icon và màu sắc</span>
            </button>

            <button
              type="button"
              className="lh-btn-secondary w-full justify-start"
              onClick={() => {
                setMoveDoc(menuDoc);
                setMoveTargetColId(menuDoc.collectionId ?? '');
                setMenuDoc(null);
              }}
            >
              <FolderInput size={16} aria-hidden="true" />
              <span>Di chuyển sang bộ sưu tập khác</span>
            </button>

            <button
              type="button"
              className="lh-btn-secondary w-full justify-start"
              onClick={() => {
                void handleDuplicateDoc(menuDoc);
                setMenuDoc(null);
              }}
            >
              <Copy size={16} aria-hidden="true" />
              <span>Nhân bản tài liệu</span>
            </button>

            <button
              type="button"
              className="lh-btn-secondary w-full justify-start"
              onClick={() => {
                setRemDoc(menuDoc);
                setRemTitle(`Đọc ${menuDoc.title}`.slice(0, 120));
                setRemTime('20:00');
                setRemKind('once');
                setMenuDoc(null);
              }}
            >
              <Bell size={16} aria-hidden="true" />
              <span>Tạo nhắc nhở học tài liệu này</span>
            </button>

            <button
              type="button"
              className="lh-btn-secondary w-full justify-start"
              onClick={() => {
                void updateDocument(menuDoc.id, { isArchived: !menuDoc.isArchived });
                setMenuDoc(null);
              }}
            >
              <Archive size={16} aria-hidden="true" />
              <span>{menuDoc.isArchived ? 'Khôi phục khỏi lưu trữ' : 'Lưu trữ tài liệu'}</span>
            </button>

            <button
              type="button"
              className="lh-btn-secondary w-full justify-start text-[var(--danger)]"
              onClick={() => {
                void softDeleteDocument(menuDoc.id);
                setMenuDoc(null);
              }}
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>Chuyển vào Thùng rác</span>
            </button>
          </div>
        ) : null}
      </ModalDialog>

      {/* Move Document Modal */}
      <ModalDialog
        open={Boolean(moveDoc)}
        onOpenChange={(o) => !o && setMoveDoc(null)}
        title="Di chuyển tài liệu"
      >
        {moveDoc ? (
          <div className="space-y-4">
            <div className="text-sm font-medium">{moveDoc.title}</div>
            <select
              value={moveTargetColId}
              onChange={(e) => setMoveTargetColId(e.target.value)}
              aria-label="Chọn bộ sưu tập đích"
              className="lh-input"
            >
              <option value="">Chưa phân loại</option>
              {indentedCollections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" className="lh-btn-secondary" onClick={() => setMoveDoc(null)}>
                Hủy
              </button>
              <button
                type="button"
                className="lh-btn-primary"
                onClick={async () => {
                  await updateDocument(moveDoc.id, { collectionId: moveTargetColId || null });
                  setMoveDoc(null);
                  setFeedback('Đã di chuyển tài liệu.');
                }}
              >
                Lưu vị trí mới
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Reminder Quick-Create for Document */}
      <ModalDialog
        open={Boolean(remDoc)}
        onOpenChange={(o) => !o && setRemDoc(null)}
        title="Nhắc nhở mở hoặc học tài liệu"
      >
        <form onSubmit={(e) => void handleSaveDocumentReminder(e)} className="space-y-3">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Tiêu đề nhắc nhở
            <input
              type="text"
              required
              className="lh-input mt-1"
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Lịch nhắc
              <select
                value={remKind}
                onChange={(e) => setRemKind(e.target.value as 'once' | 'daily')}
                className="lh-input mt-1"
              >
                <option value="once">Một lần</option>
                <option value="daily">Hằng ngày</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Giờ nhắc
              <input
                type="time"
                required
                value={remTime}
                onChange={(e) => setRemTime(e.target.value)}
                className="lh-input mt-1"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="lh-btn-secondary" onClick={() => setRemDoc(null)}>
              Hủy
            </button>
            <button type="submit" className="lh-btn-primary">
              Tạo nhắc nhở
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Permanent Delete Confirmation Modal */}
      <ModalDialog
        open={Boolean(permDeleteTarget)}
        onOpenChange={(o) => !o && setPermDeleteTarget(null)}
        title="Xác nhận xóa vĩnh viễn"
        description="Thao tác này chỉ xóa metadata và đường dẫn trong LifeHub, không tác động tới file gốc trên Google Drive hay nhà cung cấp ngoài."
      >
        {permDeleteTarget ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              Bạn sắp xóa vĩnh viễn: <span className="font-semibold text-[var(--text)]">{permDeleteTarget.label}</span>. Không thể hoàn tác sau khi xác nhận.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="lh-btn-secondary"
                onClick={() => setPermDeleteTarget(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                className="lh-btn-primary bg-[var(--danger)] hover:opacity-90"
                onClick={() => void handleConfirmPermanentDelete()}
              >
                Xóa vĩnh viễn
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Create / Edit Collection Modal */}
      <ModalDialog
        open={colModalOpen}
        onOpenChange={setColModalOpen}
        title={editingCol ? 'Chỉnh sửa bộ sưu tập' : 'Tạo bộ sưu tập mới'}
        description="Tổ chức tài liệu theo môn học, dự án, ngôn ngữ hoặc thư mục con."
      >
        <form onSubmit={(e) => void handleSaveCollection(e)} className="space-y-3.5">
          <div>
            <label htmlFor="col-name" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Tên bộ sưu tập *
            </label>
            <input
              id="col-name"
              type="text"
              required
              className="lh-input"
              placeholder="Ví dụ: IELTS, Machine Learning, Giáo trình..."
              value={colName}
              onChange={(e) => setColName(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="col-parent" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Nằm trong bộ sưu tập (tùy chọn)
            </label>
            <select
              id="col-parent"
              className="lh-input"
              value={colParentId}
              onChange={(e) => setColParentId(e.target.value)}
            >
              <option value="">Cấp cao nhất</option>
              {indentedCollections
                .filter((c) => !disallowedParentsForEditingCol.has(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label htmlFor="col-desc" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Mô tả
            </label>
            <input
              id="col-desc"
              type="text"
              className="lh-input"
              value={colDesc}
              onChange={(e) => setColDesc(e.target.value)}
            />
          </div>

          <IconColorPicker
            idPrefix="col-form"
            iconValue={colIcon}
            color={colColor}
            previewLabel={colName || 'Bộ sưu tập tài liệu'}
            onChangeIcon={setColIcon}
            onChangeColor={setColColor}
          />

          <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={colPinned}
              onChange={(e) => setColPinned(e.target.checked)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>Ghim bộ sưu tập lên trang Hôm nay</span>
          </label>

          {colError ? (
            <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]" role="alert">
              {colError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="lh-btn-secondary"
              onClick={() => setColModalOpen(false)}
            >
              Hủy
            </button>
            <button type="submit" className="lh-btn-primary">
              {editingCol ? 'Lưu bộ sưu tập' : 'Tạo bộ sưu tập'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Safe Delete Collection Modal */}
      <ModalDialog
        open={Boolean(deletingCol)}
        onOpenChange={(o) => !o && setDeletingCol(null)}
        title={`Xóa bộ sưu tập "${deletingCol?.name ?? ''}"`}
        description="Chọn cách xử lý các tài liệu đang nằm trong bộ sưu tập này để tránh mất dữ liệu ngoài ý muốn."
      >
        {deletingCol ? (
          <div className="space-y-3 text-sm">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--border)] p-3">
              <input
                type="radio"
                name="del-col-mode"
                checked={deleteColMode === 'move_to_root'}
                onChange={() => setDeleteColMode('move_to_root')}
                className="mt-1"
              />
              <div>
                <div className="font-medium">Chuyển tài liệu ra ngoài (Chưa phân loại)</div>
                <div className="text-xs text-[var(--muted)]">
                  Toàn bộ tài liệu được giữ nguyên trong thư viện.
                </div>
              </div>
            </label>

            {activeCollections.filter((c) => c.id !== deletingCol.id).length > 0 ? (
              <div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="radio"
                    name="del-col-mode"
                    checked={deleteColMode === 'move_to_collection'}
                    onChange={() => setDeleteColMode('move_to_collection')}
                    className="mt-1"
                  />
                  <div>
                    <div className="font-medium">Chuyển tài liệu sang bộ sưu tập khác</div>
                  </div>
                </label>
                {deleteColMode === 'move_to_collection' ? (
                  <select
                    value={deleteColTargetId}
                    onChange={(e) => setDeleteColTargetId(e.target.value)}
                    aria-label="Chọn bộ sưu tập đích"
                    className="lh-input mt-2"
                  >
                    <option value="">Chọn bộ sưu tập...</option>
                    {indentedCollections
                      .filter((c) => c.id !== deletingCol.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                  </select>
                ) : null}
              </div>
            ) : null}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--border)] p-3">
              <input
                type="radio"
                name="del-col-mode"
                checked={deleteColMode === 'trash_documents'}
                onChange={() => setDeleteColMode('trash_documents')}
                className="mt-1"
              />
              <div>
                <div className="font-medium text-[var(--danger)]">
                  Đưa các tài liệu bên trong vào Thùng rác
                </div>
                <div className="text-xs text-[var(--muted)]">
                  Vẫn có thể khôi phục lại từ Thùng rác trong LifeHub.
                </div>
              </div>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="lh-btn-secondary"
                onClick={() => setDeletingCol(null)}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleteColMode === 'move_to_collection' && !deleteColTargetId}
                className="lh-btn-primary bg-[var(--danger)]"
                onClick={() => void handleConfirmDeleteCollection()}
              >
                Xác nhận xóa bộ sưu tập
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </div>
  );
}
