import { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Flag, Inbox, Layers, Plus, Repeat, Tag, X } from 'lucide-react';
import { parseQuickCaptureText } from '@shared/domain/quickCapture';
import type { TaskPriority } from '@shared/domain/types';
import { useAppState } from '../context/AppStateContext';

const PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: 'Khẩn cấp',
  high: 'Cao',
  normal: 'Bình thường',
  low: 'Thấp',
};

export function QuickCaptureDialog() {
  const {
    quickCaptureOpen,
    setQuickCaptureOpen,
    apps,
    projects,
    areas,
    settings,
    createTask,
  } = useAppState();

  const [rawText, setRawText] = useState('');
  const [projectId, setProjectId] = useState<string>('');
  const [areaId, setAreaId] = useState<string>('');
  const [reminderChoice, setReminderChoice] = useState<boolean | null>(null);
  const [createCalendarEvent, setCreateCalendarEvent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const timezone = settings?.timezone ?? 'Asia/Ho_Chi_Minh';
  const parsed = useMemo(
    () => parseQuickCaptureText(rawText, apps, timezone),
    [rawText, apps, timezone],
  );
  const effectiveCreateReminder = reminderChoice ?? (parsed.remindBeforeMinutes !== null);

  useEffect(() => {
    if (!quickCaptureOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setErrorMsg(null);
        setQuickCaptureOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickCaptureOpen, setQuickCaptureOpen]);

  if (!quickCaptureOpen) return null;

  function closeDialog() {
    setErrorMsg(null);
    setQuickCaptureOpen(false);
  }

  async function handleSubmit(saveToInbox: boolean) {
    if (!rawText.trim()) {
      setErrorMsg('Hãy nhập nội dung công việc trước khi lưu.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const targetTitle = parsed.title || rawText.trim();
      const chosenProject = projects.find((p) => p.id === projectId) ?? null;
      await createTask({
        title: targetTitle,
        status: saveToInbox ? 'inbox' : 'todo',
        priority: parsed.priority,
        projectId: projectId || null,
        areaId: areaId || chosenProject?.areaId || null,
        appId: parsed.matchedAppId ?? chosenProject?.appId ?? null,
        dueDate: parsed.dueDate,
        dueTime: parsed.dueTime,
        recurrenceKind: parsed.recurrenceKind,
        recurrenceWeekdays: parsed.recurrenceWeekdays,
        remindBeforeMinutes: parsed.remindBeforeMinutes,
        tags: parsed.tags,
        createReminder: !saveToInbox && effectiveCreateReminder,
        createCalendarEvent: !saveToInbox && createCalendarEvent && Boolean(parsed.dueDate),
      });
      setRawText('');
      setProjectId('');
      setAreaId('');
      setReminderChoice(null);
      setCreateCalendarEvent(false);
      closeDialog();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tạo công việc lúc này.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-capture-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDialog();
      }}
    >
      <div className="lh-sheet-in w-full rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl sm:max-w-lg sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 id="quick-capture-title" className="text-base font-bold">
              Ghi nhận nhanh công việc
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Ví dụ: &quot;Ôn HanPath hôm nay 20:00 hằng ngày !cao #hsk&quot;
            </p>
          </div>
          <button
            type="button"
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
            onClick={closeDialog}
            aria-label="Đóng ghi nhận nhanh"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit(false);
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="quick-capture-input" className="sr-only">
              Nội dung công việc
            </label>
            <input
              id="quick-capture-input"
              type="text"
              autoFocus
              className="lh-input"
              placeholder="Nhập việc cần làm, ngày giờ, #thẻ hoặc !cao..."
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
            />
          </div>

          {rawText.trim() ? (
            <div className="lh-surface-subtle space-y-2 p-3 text-xs">
              <div className="font-semibold text-[var(--text)]">
                {parsed.title || rawText.trim()}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {parsed.dueDate ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface)] px-2 py-1 text-[var(--text-secondary)]">
                    <Calendar size={12} aria-hidden="true" />
                    {parsed.dueDate}
                  </span>
                ) : null}
                {parsed.dueTime ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface)] px-2 py-1 text-[var(--text-secondary)]">
                    <Clock size={12} aria-hidden="true" />
                    {parsed.dueTime}
                  </span>
                ) : null}
                {parsed.priority !== 'normal' ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-1 font-medium text-[var(--warning)]">
                    <Flag size={12} aria-hidden="true" />
                    {PRIORITY_LABELS[parsed.priority]}
                  </span>
                ) : null}
                {parsed.recurrenceKind !== 'none' ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-1 text-[var(--primary)]">
                    <Repeat size={12} aria-hidden="true" />
                    {parsed.recurrenceKind}
                  </span>
                ) : null}
                {parsed.matchedAppName ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-1 text-[var(--primary)]">
                    <Layers size={12} aria-hidden="true" />
                    {parsed.matchedAppName}
                  </span>
                ) : null}
                {parsed.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--surface)] px-2 py-1 text-[var(--muted)]"
                  >
                    <Tag size={12} aria-hidden="true" />
                    #{tag}
                  </span>
                ))}
              </div>
              {parsed.ambiguousDateNote ? (
                <p className="text-[11px] text-[var(--warning)]">{parsed.ambiguousDateNote}</p>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="qc-project" className="mb-1 block text-xs font-medium text-[var(--muted)]">
                Dự án
              </label>
              <select
                id="qc-project"
                className="lh-input"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                <option value="">Không gắn dự án</option>
                {projects
                  .filter((p) => p.status === 'active')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label htmlFor="qc-area" className="mb-1 block text-xs font-medium text-[var(--muted)]">
                Lĩnh vực
              </label>
              <select
                id="qc-area"
                className="lh-input"
                value={areaId}
                onChange={(e) => setAreaId(e.target.value)}
              >
                <option value="">Tự động theo dự án</option>
                {areas
                  .filter((a) => !a.isArchived)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={effectiveCreateReminder}
                onChange={(e) => setReminderChoice(e.target.checked)}
              />
              <span>Tạo nhắc nhở tự động</span>
            </label>
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={createCalendarEvent}
                onChange={(e) => setCreateCalendarEvent(e.target.checked)}
                disabled={!parsed.dueDate}
              />
              <span>Đưa lên lịch {parsed.dueDate ? '' : '(cần có ngày)'}</span>
            </label>
          </div>

          {errorMsg ? (
            <p className="text-xs font-medium text-[var(--danger)]" role="alert">
              {errorMsg}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              className="lh-btn-secondary"
              disabled={saving}
              onClick={() => void handleSubmit(true)}
            >
              <Inbox size={16} aria-hidden="true" />
              <span>Lưu vào Inbox</span>
            </button>
            <button type="submit" className="lh-btn-primary" disabled={saving}>
              <Plus size={16} aria-hidden="true" />
              <span>{saving ? 'Đang lưu...' : 'Tạo công việc'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
