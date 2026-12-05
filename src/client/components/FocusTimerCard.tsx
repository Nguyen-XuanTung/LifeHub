import { useEffect, useState } from 'react';
import { Check, ExternalLink, Pause, Play, RotateCcw, Target, Timer } from 'lucide-react';
import {
  computeFocusRemainingSeconds,
  formatDurationClock,
} from '@shared/domain/focus';
import type { Application, FocusSession } from '@shared/domain/types';
import { isValidSafeWebUrl } from '@shared/domain/validation';
import { apiFetch } from '../lib/apiClient';
import { useAppState } from '../context/AppStateContext';
import { launchAppUrl } from './AppLauncherModal';

const PRESETS: Array<{
  key: string;
  mode: FocusSession['mode'];
  label: string;
  minutes: number;
}> = [
  { key: 'short_5', mode: 'short_break', label: '5p', minutes: 5 },
  { key: 'custom_10', mode: 'custom', label: 'Khám phá 10p', minutes: 10 },
  { key: 'long_15', mode: 'long_break', label: '15p', minutes: 15 },
  { key: 'pomodoro_25', mode: 'pomodoro', label: 'Pomodoro 25p', minutes: 25 },
  { key: 'custom_30', mode: 'custom', label: '30p', minutes: 30 },
  { key: 'deep_50', mode: 'deep_work', label: 'Tập trung sâu 50p', minutes: 50 },
];

export function FocusTimerCard({ apps }: { apps: Application[] }) {
  const { focusSessions, tasks, goals, documents, documentCollections, refreshAll, openDocument } =
    useAppState();
  const activeSession = focusSessions.find(
    (s) => s.status === 'running' || s.status === 'paused',
  ) ?? null;

  const [selectedPresetKey, setSelectedPresetKey] = useState<string>('pomodoro_25');
  const [customMinutes, setCustomMinutes] = useState(20);
  const [selectedAppId, setSelectedAppId] = useState<string>('');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [selectedDocumentId, setSelectedDocumentId] = useState<string>('');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('');
  const [schedulePushEnd, setSchedulePushEnd] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [completedAppIdPrompt, setCompletedAppIdPrompt] = useState<string | null>(null);

  useEffect(() => {
    if (!activeSession || activeSession.status !== 'running') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeSession]);

  const activePreset = PRESETS.find((p) => p.key === selectedPresetKey) ?? null;
  const selectedMode: FocusSession['mode'] = activePreset ? activePreset.mode : 'custom';
  const plannedMinutes = activePreset
    ? activePreset.minutes
    : Math.min(240, Math.max(1, customMinutes));

  const remainingSeconds = activeSession
    ? computeFocusRemainingSeconds(activeSession, nowMs)
    : plannedMinutes * 60;

  async function handleStart() {
    setBusy(true);
    setFeedback(null);
    setCompletedAppIdPrompt(null);
    try {
      await apiFetch('/api/focus/sessions', {
        method: 'POST',
        json: {
          mode: selectedMode,
          plannedMinutes,
          appId: selectedAppId || null,
          taskId: selectedTaskId || null,
          documentId: selectedDocumentId || null,
          collectionId: selectedCollectionId || null,
        },
      });

      if (schedulePushEnd) {
        const endAt = new Date(Date.now() + plannedMinutes * 60_000);
        const hh = String(endAt.getHours()).padStart(2, '0');
        const mm = String(endAt.getMinutes()).padStart(2, '0');
        const yyyy = endAt.getFullYear();
        const mon = String(endAt.getMonth() + 1).padStart(2, '0');
        const dd = String(endAt.getDate()).padStart(2, '0');
        await apiFetch('/api/reminders', {
          method: 'POST',
          json: {
            title: 'Hoàn thành phiên tập trung',
            body: `Phiên ${plannedMinutes} phút đã đến giờ kết thúc.`,
            scheduleKind: 'once',
            localTime: `${hh}:${mm}`,
            startDate: `${yyyy}-${mon}-${dd}`,
            appId: selectedAppId || null,
            documentId: selectedDocumentId || null,
            priority: 'high',
            bypassQuietHours: false,
          },
        });
      }

      setNowMs(Date.now());
      await refreshAll();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Không thể bắt đầu phiên tập trung');
    } finally {
      setBusy(false);
    }
  }

  async function handleAction(action: 'pause' | 'resume' | 'complete' | 'cancel') {
    if (!activeSession) return;
    const finishedAppId = activeSession.appId;
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/focus/sessions/${encodeURIComponent(activeSession.id)}`, {
        method: 'PATCH',
        json: { action },
      });
      setNowMs(Date.now());
      await refreshAll();
      if (action === 'complete') {
        setFeedback(
          'Đã lưu phiên tập trung trên LifeHub (đo thời lượng bộ đếm, tách biệt với tiến độ đọc trong ứng dụng ngoài).',
        );
        if (finishedAppId) {
          setCompletedAppIdPrompt(finishedAppId);
        }
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Không thể cập nhật phiên tập trung');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickGoalCheckin(goalId: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/goals/${encodeURIComponent(goalId)}/checkin`, {
        method: 'POST',
        json: { countDelta: 1 },
      });
      setCompletedAppIdPrompt(null);
      setFeedback('Đã cộng +1 vào mục tiêu đã chọn.');
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  const promptGoals = completedAppIdPrompt
    ? goals.filter((g) => g.isActive && g.appId === completedAppIdPrompt)
    : [];

  const linkedApp = activeSession?.appId
    ? apps.find((a) => a.id === activeSession.appId)
    : null;
  const linkedDoc = activeSession?.documentId
    ? documents.find((d) => d.id === activeSession.documentId && !d.deletedAt)
    : null;
  const linkedCol = activeSession?.collectionId
    ? documentCollections.find((c) => c.id === activeSession.collectionId && !c.deletedAt)
    : null;

  return (
    <section className="lh-card p-4 sm:p-5" aria-labelledby="focus-timer-heading">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Timer size={18} className="text-[var(--primary)]" aria-hidden="true" />
          <h2 id="focus-timer-heading" className="text-base font-semibold">
            Phiên tập trung
          </h2>
        </div>
        {activeSession ? (
          <span className="rounded-md bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--primary)]">
            {activeSession.status === 'paused' ? 'Đang tạm dừng' : 'Đang chạy'}
          </span>
        ) : null}
      </div>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div
            className="tabular-nums text-4xl font-bold tracking-tight text-[var(--text)]"
            aria-live="off"
          >
            {formatDurationClock(remainingSeconds)}
          </div>
          {linkedApp || linkedDoc || linkedCol ? (
            <div className="mt-1 space-y-1 text-xs text-[var(--muted)]">
              {linkedApp ? (
                <p className="flex flex-wrap items-center gap-2">
                  <span>
                    Gắn với ứng dụng: <span className="font-medium text-[var(--text)]">{linkedApp.name}</span>
                  </span>
                  {linkedApp.url && isValidSafeWebUrl(linkedApp.url, true) ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 font-semibold text-[var(--primary)] underline"
                      onClick={() => launchAppUrl(linkedApp, undefined, () => void refreshAll())}
                    >
                      <span>Mở {linkedApp.name}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </p>
              ) : null}
              {linkedDoc ? (
                <p className="flex flex-wrap items-center gap-2">
                  <span>
                    Tài liệu: <span className="font-medium text-[var(--text)]">{linkedDoc.title}</span>
                  </span>
                  <button
                    type="button"
                    className="font-semibold text-[var(--primary)] underline"
                    onClick={() => openDocument(linkedDoc)}
                  >
                    Mở tài liệu
                  </button>
                </p>
              ) : null}
              {linkedCol ? (
                <p>
                  Bộ sưu tập: <span className="font-medium text-[var(--text)]">{linkedCol.name}</span>
                </p>
              ) : null}
            </div>
          ) : (
            <p className="mt-1 text-xs text-[var(--muted)]">
              Tính thời gian theo mốc giờ thực, tự khôi phục khi mở lại ứng dụng.
            </p>
          )}
        </div>

        {activeSession ? (
          <div className="flex flex-wrap gap-2">
            {activeSession.status === 'running' ? (
              <button
                type="button"
                className="lh-btn-secondary"
                disabled={busy}
                onClick={() => void handleAction('pause')}
              >
                <Pause size={16} aria-hidden="true" />
                <span>Tạm dừng</span>
              </button>
            ) : (
              <button
                type="button"
                className="lh-btn-primary"
                disabled={busy}
                onClick={() => void handleAction('resume')}
              >
                <Play size={16} aria-hidden="true" />
                <span>Tiếp tục</span>
              </button>
            )}
            <button
              type="button"
              className="lh-btn-primary"
              disabled={busy}
              onClick={() => void handleAction('complete')}
            >
              <Check size={16} aria-hidden="true" />
              <span>Hoàn thành</span>
            </button>
            <button
              type="button"
              className="lh-btn-secondary"
              disabled={busy}
              onClick={() => void handleAction('cancel')}
            >
              <RotateCcw size={16} aria-hidden="true" />
              <span>Hủy</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="lh-btn-primary"
            disabled={busy}
            onClick={() => void handleStart()}
          >
            <Play size={16} aria-hidden="true" />
            <span>Bắt đầu</span>
          </button>
        )}
      </div>

      {!activeSession ? (
        <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-3">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Chế độ tập trung">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setSelectedPresetKey(p.key)}
                className={`min-h-[38px] rounded-lg border px-3 text-xs font-medium transition-colors ${
                  selectedPresetKey === p.key
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                    : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedPresetKey('custom_manual')}
              className={`min-h-[38px] rounded-lg border px-3 text-xs font-medium transition-colors ${
                selectedPresetKey === 'custom_manual'
                  ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              Tùy chỉnh
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {selectedPresetKey === 'custom_manual' ? (
              <label className="block text-xs text-[var(--muted)]">
                Số phút
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(Number(e.target.value) || 25)}
                  className="lh-input mt-1"
                />
              </label>
            ) : null}

            <label className="block text-xs text-[var(--muted)]">
              Ứng dụng liên kết
              <select
                value={selectedAppId}
                onChange={(e) => setSelectedAppId(e.target.value)}
                className="lh-input mt-1"
              >
                <option value="">Không gắn ứng dụng</option>
                {apps
                  .filter((a) => !a.isArchived)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </label>

            <label className="block text-xs text-[var(--muted)]">
              Công việc liên kết
              <select
                value={selectedTaskId}
                onChange={(e) => setSelectedTaskId(e.target.value)}
                className="lh-input mt-1"
              >
                <option value="">Không gắn công việc</option>
                {tasks
                  .filter((t) => t.status !== 'done' && t.status !== 'archived')
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
              </select>
            </label>

            <label className="block text-xs text-[var(--muted)]">
              Tài liệu học tập
              <select
                value={selectedDocumentId}
                onChange={(e) => setSelectedDocumentId(e.target.value)}
                className="lh-input mt-1"
              >
                <option value="">Không gắn tài liệu</option>
                {documents
                  .filter((d) => !d.deletedAt && !d.isArchived)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
              </select>
            </label>

            <label className="block text-xs text-[var(--muted)]">
              Bộ sưu tập tài liệu
              <select
                value={selectedCollectionId}
                onChange={(e) => setSelectedCollectionId(e.target.value)}
                className="lh-input mt-1"
              >
                <option value="">Không gắn bộ sưu tập</option>
                {documentCollections
                  .filter((c) => !c.deletedAt)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={schedulePushEnd}
              onChange={(e) => setSchedulePushEnd(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
            />
            <span>
              Tạo nhắc nhở push khi hết giờ (hữu ích nếu đóng ứng dụng trên iPhone, sai số lịch cron khoảng 1 phút).
            </span>
          </label>
        </div>
      ) : null}

      {feedback ? (
        <p className="mt-3 text-xs font-medium text-[var(--primary)]" role="status">
          {feedback}
        </p>
      ) : null}

      {promptGoals.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-xs">
          <div className="flex items-center gap-2 font-medium text-[var(--text-secondary)]">
            <Target size={15} className="text-[var(--primary)]" aria-hidden="true" />
            <span>Ghi nhận thủ công cho mục tiêu liên quan?</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {promptGoals.map((g) => (
              <button
                key={g.id}
                type="button"
                disabled={busy}
                className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                onClick={() => void handleQuickGoalCheckin(g.id)}
              >
                +1 {g.title}
              </button>
            ))}
            <button
              type="button"
              className="text-xs text-[var(--muted)] underline"
              onClick={() => setCompletedAppIdPrompt(null)}
            >
              Để sau
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
