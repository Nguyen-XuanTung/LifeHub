import React, { useState } from 'react';
import { Upload } from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { ApiError, apiFetch } from '../lib/apiClient';
import { ModalDialog } from './ModalDialog';

interface PreviewResponse {
  preview: {
    totalCollections: number;
    newCollections: number;
    totalDocuments: number;
    newDocuments: number;
    duplicateDocuments: number;
    duplicateSamples: Array<{ title: string; url: string; existingTitle: string }>;
  };
}

interface ImportResponse {
  ok: boolean;
  summary: {
    createdCollections: number;
    createdDocuments: number;
    updatedDocuments: number;
    skippedDocuments: number;
  };
}

export function DocumentImportModal({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported?: (message: string) => void;
}) {
  const { refreshAll } = useAppState();
  const [rawPayload, setRawPayload] = useState<unknown | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<PreviewResponse['preview'] | null>(null);
  const [duplicateStrategy, setDuplicateStrategy] = useState<'skip' | 'update'>('skip');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setPreview(null);
    setRawPayload(null);
    setFileName(file.name);

    if (file.size > 2_000_000) {
      setErrorMsg('Tệp JSON vượt quá giới hạn tối đa 2 MB.');
      e.target.value = '';
      return;
    }

    setBusy(true);
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const res = await apiFetch<PreviewResponse>('/api/documents/import/preview', {
        method: 'POST',
        json: parsed,
      });
      setRawPayload(parsed);
      setPreview(res.preview);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'Không thể đọc tệp JSON. Vui lòng kiểm tra định dạng lifehub-documents/v1.',
      );
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleConfirmImport() {
    if (!rawPayload || typeof rawPayload !== 'object') return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<ImportResponse>('/api/documents/import', {
        method: 'POST',
        json: {
          ...(rawPayload as Record<string, unknown>),
          duplicateStrategy,
        },
      });
      await refreshAll();
      const s = res.summary;
      const msg = `Đã nhập ${s.createdCollections} bộ sưu tập mới, ${s.createdDocuments} tài liệu mới, cập nhật ${s.updatedDocuments} và bỏ qua ${s.skippedDocuments} mục trùng.`;
      if (onImported) onImported(msg);
      setPreview(null);
      setRawPayload(null);
      setFileName('');
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Nhập dữ liệu tài liệu thất bại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Nhập metadata tài liệu từ JSON"
      description="Kiểm tra trước các bộ sưu tập, tài liệu mới và đường dẫn trùng lặp trước khi ghi vào dữ liệu hiện có."
    >
      <div className="space-y-4">
        <label className="lh-surface-subtle flex cursor-pointer flex-col items-center justify-center gap-2 border-dashed p-5 text-center text-sm hover:border-[var(--primary)]">
          <Upload size={20} className="text-[var(--primary)]" aria-hidden="true" />
          <span className="font-medium">
            {fileName ? `Đã chọn: ${fileName}` : 'Chọn tệp JSON chuẩn lifehub-documents/v1'}
          </span>
          <span className="text-xs text-[var(--muted)]">Tối đa 2 MB, 200 bộ sưu tập và 1000 tài liệu</span>
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => void handleFileSelect(e)}
          />
        </label>

        {busy && !preview ? (
          <p className="text-xs text-[var(--muted)]">Đang phân tích tệp và kiểm tra trùng lặp...</p>
        ) : null}

        {preview ? (
          <div className="space-y-3 rounded-xl border border-[var(--border)] p-3.5 text-xs">
            <div className="font-semibold text-sm">Kết quả xem trước</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="lh-surface-subtle p-2.5">
                <div className="text-[var(--muted)]">Bộ sưu tập</div>
                <div className="tabular-nums mt-0.5 text-sm font-semibold">
                  {preview.newCollections} mới / {preview.totalCollections} trong tệp
                </div>
              </div>
              <div className="lh-surface-subtle p-2.5">
                <div className="text-[var(--muted)]">Tài liệu</div>
                <div className="tabular-nums mt-0.5 text-sm font-semibold">
                  {preview.newDocuments} mới, {preview.duplicateDocuments} trùng
                </div>
              </div>
            </div>

            {preview.duplicateSamples.length > 0 ? (
              <div className="space-y-1.5">
                <div className="font-medium text-[var(--warning)]">
                  Một số đường dẫn đã có trong thư viện:
                </div>
                <ul className="space-y-1 text-[11px] text-[var(--muted)]">
                  {preview.duplicateSamples.map((s, idx) => (
                    <li key={idx} className="truncate">
                      {s.title} (trùng với &quot;{s.existingTitle}&quot;)
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="space-y-1.5 border-t border-[var(--border)] pt-2.5">
              <div className="font-medium">Xử lý khi gặp đường dẫn trùng lặp</div>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="doc-import-strategy"
                  checked={duplicateStrategy === 'skip'}
                  onChange={() => setDuplicateStrategy('skip')}
                />
                <span>Bỏ qua đường dẫn đã có (khuyên dùng)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="doc-import-strategy"
                  checked={duplicateStrategy === 'update'}
                  onChange={() => setDuplicateStrategy('update')}
                />
                <span>Cập nhật metadata cho đường dẫn đã có</span>
              </label>
            </div>
          </div>
        ) : null}

        {errorMsg ? (
          <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]" role="alert">
            {errorMsg}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <button type="button" className="lh-btn-secondary" onClick={() => onOpenChange(false)}>
            Đóng
          </button>
          <button
            type="button"
            className="lh-btn-primary"
            disabled={!preview || busy}
            onClick={() => void handleConfirmImport()}
          >
            {busy ? 'Đang nhập...' : 'Xác nhận nhập'}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
