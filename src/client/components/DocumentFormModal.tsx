import React, { useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Info } from 'lucide-react';
import {
  DOCUMENT_TYPE_META,
  detectDocumentTypeFromUrl,
  detectKnowledgeVerseResource,
  findDuplicateDocuments,
  suggestDocumentTitleFromUrl,
} from '@shared/domain/documents';
import type { DocumentCollection, DocumentItem, DocumentType } from '@shared/domain/types';
import { isValidDocumentUrl } from '@shared/domain/validation';
import { useAppState } from '../context/AppStateContext';
import { ApiError } from '../lib/apiClient';
import { IconColorPicker } from './IconColorPicker';
import { ModalDialog } from './ModalDialog';

export interface DocumentFormInitialValues {
  id?: string;
  collectionId?: string | null;
  title?: string;
  url?: string;
  docType?: DocumentType;
  description?: string;
  notes?: string;
  iconValue?: string;
  color?: string;
  tags?: string[];
  isFavorite?: boolean;
  isPinned?: boolean;
}

export function buildIndentedCollectionOptions(
  collections: DocumentCollection[],
): Array<{ id: string; label: string; depth: number }> {
  const active = collections.filter((c) => !c.deletedAt);
  const childrenByParent = new Map<string | null, DocumentCollection[]>();
  for (const col of active) {
    const key = col.parentId ?? null;
    const list = childrenByParent.get(key) ?? [];
    list.push(col);
    childrenByParent.set(key, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  const out: Array<{ id: string; label: string; depth: number }> = [];
  const visited = new Set<string>();

  function visit(parentId: string | null, depth: number) {
    const list = childrenByParent.get(parentId) ?? [];
    for (const col of list) {
      if (visited.has(col.id)) continue;
      visited.add(col.id);
      const prefix = depth > 0 ? `${'-- '.repeat(depth)}` : '';
      out.push({ id: col.id, label: `${prefix}${col.name}`, depth });
      visit(col.id, depth + 1);
    }
  }

  visit(null, 0);
  for (const col of active) {
    if (!visited.has(col.id)) {
      out.push({ id: col.id, label: col.name, depth: 0 });
    }
  }
  return out;
}

function DocumentFormBody({
  initial,
  onClose,
  onSaved,
}: {
  initial?: DocumentFormInitialValues | null;
  onClose: () => void;
  onSaved?: ((doc: DocumentItem) => void) | undefined;
}) {
  const { documentCollections, documents, createDocument, updateDocument, openDocument } = useAppState();

  const initUrl = initial?.url ?? '';
  const kvInit = initUrl && isValidDocumentUrl(initUrl) ? detectKnowledgeVerseResource(initUrl) : null;
  const detectedInit = initUrl && isValidDocumentUrl(initUrl) ? detectDocumentTypeFromUrl(initUrl) : 'link';
  const resolvedInitType = initial?.docType ?? detectedInit;
  const initMeta = DOCUMENT_TYPE_META[resolvedInitType];

  const [url, setUrl] = useState(initUrl);
  const [title, setTitle] = useState(
    () => initial?.title ?? (initUrl ? suggestDocumentTitleFromUrl(initUrl) ?? '' : ''),
  );
  const [docType, setDocType] = useState<DocumentType>(resolvedInitType);
  const [docTypeOverridden, setDocTypeOverridden] = useState(Boolean(initial?.id && initial?.docType));
  const [collectionId, setCollectionId] = useState(initial?.collectionId ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [tagsText, setTagsText] = useState(() =>
    (initial?.tags && initial.tags.length > 0 ? initial.tags : kvInit?.suggestedTags ?? []).join(', '),
  );
  const [iconValue, setIconValue] = useState(
    initial?.iconValue ?? kvInit?.suggestedIcon ?? initMeta.defaultIcon,
  );
  const [color, setColor] = useState(
    initial?.color ?? kvInit?.suggestedColor ?? initMeta.defaultColor,
  );
  const [iconColorOverridden, setIconColorOverridden] = useState(Boolean(initial?.id));
  const [isFavorite, setIsFavorite] = useState(Boolean(initial?.isFavorite));
  const [isPinned, setIsPinned] = useState(Boolean(initial?.isPinned));
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const collectionOptions = useMemo(
    () => buildIndentedCollectionOptions(documentCollections),
    [documentCollections],
  );

  const duplicateMatches = useMemo(() => {
    if (!isValidDocumentUrl(url)) return [];
    const found = findDuplicateDocuments(documents, url, initial?.id);
    return found
      .map((m) => documents.find((d) => d.id === m.id))
      .filter((d): d is DocumentItem => Boolean(d));
  }, [documents, initial?.id, url]);

  function handleUrlChange(nextUrl: string) {
    setUrl(nextUrl);
    if (errorMsg) setErrorMsg(null);

    if (!docTypeOverridden && isValidDocumentUrl(nextUrl)) {
      const detected = detectDocumentTypeFromUrl(nextUrl);
      const kvMeta = detectKnowledgeVerseResource(nextUrl);
      setDocType(detected);
      if (!iconColorOverridden) {
        const meta = DOCUMENT_TYPE_META[detected];
        setIconValue(kvMeta?.suggestedIcon ?? meta.defaultIcon);
        setColor(kvMeta?.suggestedColor ?? meta.defaultColor);
      }
      if (!tagsText.trim() && kvMeta?.suggestedTags.length) {
        setTagsText(kvMeta.suggestedTags.join(', '));
      }
      if (!title.trim()) {
        const suggested = suggestDocumentTitleFromUrl(nextUrl);
        if (suggested) setTitle(suggested);
      }
    }
  }

  const kvResourceMeta = useMemo(
    () => (isValidDocumentUrl(url) ? detectKnowledgeVerseResource(url) : null),
    [url],
  );

  function handleDocTypeChange(nextType: DocumentType) {
    setDocType(nextType);
    setDocTypeOverridden(true);
    if (!iconColorOverridden) {
      const meta = DOCUMENT_TYPE_META[nextType];
      setIconValue(meta.defaultIcon);
      setColor(meta.defaultColor);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedUrl = url.trim();
    if (!isValidDocumentUrl(trimmedUrl)) {
      setErrorMsg('Đường dẫn tài liệu phải dùng giao thức https hoặc http hợp lệ.');
      return;
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg('Tên tài liệu không được để trống.');
      return;
    }

    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 15);

    setSaving(true);
    setErrorMsg(null);
    try {
      let savedDoc: DocumentItem | null = null;
      if (initial?.id) {
        savedDoc = await updateDocument(initial.id, {
          collectionId: collectionId || null,
          title: trimmedTitle,
          url: trimmedUrl,
          docType,
          description: description.trim(),
          notes: notes.trim(),
          iconValue,
          color,
          tags,
          isFavorite,
          isPinned,
        });
      } else {
        const res = await createDocument({
          collectionId: collectionId || null,
          title: trimmedTitle,
          url: trimmedUrl,
          docType,
          description: description.trim(),
          notes: notes.trim(),
          iconValue,
          color,
          tags,
          isFavorite,
          isPinned,
        });
        savedDoc = res.document;
      }

      if (savedDoc && onSaved) {
        onSaved(savedDoc);
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Không thể lưu tài liệu lúc này.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
      <div>
        <label htmlFor="doc-form-url" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Đường dẫn tài liệu (URL) *
        </label>
        <input
          id="doc-form-url"
          type="url"
          required
          className="lh-input"
          placeholder="https://drive.google.com/drive/folders/..."
          value={url}
          onChange={(e) => handleUrlChange(e.target.value)}
        />
        {isValidDocumentUrl(url) ? (
          <p className="mt-1 text-xs text-[var(--primary)]">
            Nhận diện loại tài liệu:{' '}
            {kvResourceMeta ? kvResourceMeta.resourceLabel : DOCUMENT_TYPE_META[docType].label}
          </p>
        ) : null}
      </div>

      {duplicateMatches.length > 0 ? (
        <div
          className="rounded-xl border border-[var(--warning)] bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning)]"
          role="status"
        >
          <div className="flex items-start gap-2 font-semibold">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>Đường dẫn này đã tồn tại trong thư viện của bạn:</span>
          </div>
          <ul className="mt-1.5 space-y-1">
            {duplicateMatches.slice(0, 3).map((match) => (
              <li key={match.id} className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{match.title}</span>
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1 underline"
                  onClick={() => openDocument(match)}
                >
                  <span>Mở bản đã có</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] opacity-90">
            Bạn vẫn có thể tiếp tục lưu nếu muốn giữ một mục riêng trong bộ sưu tập khác.
          </p>
        </div>
      ) : null}

      {docType === 'gdrive_folder' ? (
        <div className="flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-xs text-[var(--text-secondary)]">
          <Info size={15} className="mt-0.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
          <span>
            LifeHub nhận diện đây là thư mục Google Drive. Quyền truy cập được giữ nguyên theo Drive; khi tải tệp lên, hệ thống sẽ mở đúng thư mục này trên Google Drive.
          </span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="doc-form-title" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Tên hiển thị *
          </label>
          <input
            id="doc-form-title"
            type="text"
            required
            className="lh-input"
            placeholder="Ví dụ: Đề thi Kiến trúc phần mềm"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="doc-form-type" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Loại tài liệu
          </label>
          <select
            id="doc-form-type"
            className="lh-input"
            value={docType}
            onChange={(e) => handleDocTypeChange(e.target.value as DocumentType)}
          >
            {Object.values(DOCUMENT_TYPE_META).map((item) => (
              <option key={item.type} value={item.type}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="doc-form-collection" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Bộ sưu tập
          </label>
          <select
            id="doc-form-collection"
            className="lh-input"
            value={collectionId}
            onChange={(e) => setCollectionId(e.target.value)}
          >
            <option value="">Chưa phân loại</option>
            {collectionOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="doc-form-tags" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
            Thẻ (cách nhau bởi dấu phẩy)
          </label>
          <input
            id="doc-form-tags"
            type="text"
            className="lh-input"
            placeholder="ielts, giao-trinh, on-thi"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
          />
        </div>
      </div>

      <div>
        <label htmlFor="doc-form-desc" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Mô tả ngắn
        </label>
        <input
          id="doc-form-desc"
          type="text"
          className="lh-input"
          placeholder="Nội dung chính hoặc phạm vi học..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div>
        <label htmlFor="doc-form-notes" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
          Ghi chú cá nhân
        </label>
        <textarea
          id="doc-form-notes"
          rows={2}
          className="lh-input min-h-[68px] py-2"
          placeholder="Chương cần đọc, ghi nhớ hoặc tiến độ xem..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </div>

      <IconColorPicker
        idPrefix="doc-form"
        iconValue={iconValue}
        color={color}
        previewLabel={title || DOCUMENT_TYPE_META[docType].label}
        onChangeIcon={(next) => {
          setIconColorOverridden(true);
          setIconValue(next);
        }}
        onChangeColor={(next) => {
          setIconColorOverridden(true);
          setColor(next);
        }}
      />

      <div className="flex flex-wrap gap-4 pt-1 text-sm">
        <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={isPinned}
            onChange={(e) => setIsPinned(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span>Ghim lên Hôm nay</span>
        </label>
        <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={isFavorite}
            onChange={(e) => setIsFavorite(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span>Yêu thích</span>
        </label>
      </div>

      {errorMsg ? (
        <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]" role="alert">
          {errorMsg}
        </p>
      ) : null}

      <div className="flex justify-end gap-2 pt-2">
        <button type="button" className="lh-btn-secondary" onClick={onClose}>
          Hủy
        </button>
        <button type="submit" className="lh-btn-primary" disabled={saving}>
          {saving ? 'Đang lưu...' : initial?.id ? 'Lưu thay đổi' : 'Lưu tài liệu'}
        </button>
      </div>
    </form>
  );
}

export function DocumentFormModal({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: DocumentFormInitialValues | null;
  onSaved?: (doc: DocumentItem) => void;
}) {
  const formKey = `${open ? '1' : '0'}-${initial?.id ?? 'new'}-${initial?.url ?? ''}-${initial?.collectionId ?? ''}`;
  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      title={initial?.id ? 'Chỉnh sửa tài liệu' : 'Thêm tài liệu mới'}
      description="Lưu đường dẫn Google Drive, Docs, PDF hoặc tài nguyên học tập vào thư viện cá nhân."
    >
      {open ? (
        <DocumentFormBody
          key={formKey}
          initial={initial ?? null}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
        />
      ) : null}
    </ModalDialog>
  );
}
