import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, Clock, ExternalLink, FileText, SkipForward } from 'lucide-react';
import type {
  Application,
  DocumentItem,
  Reminder,
  ReminderOccurrence,
  Task,
} from '@shared/domain/types';
import { isValidDocumentUrl, isValidSafeWebUrl, resolveShortcutTargetUrl } from '@shared/domain/validation';
import { launchAppUrl } from '../components/AppLauncherModal';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/apiClient';

interface OccurrenceDetailResponse {
  occurrence: ReminderOccurrence;
  reminder: Reminder | null;
  app: Application | null;
  shortcut: { id: string; label: string; pathOrUrl: string } | null;
  task?: Task | null;
  document?: DocumentItem | null;
}

export function NotificationHandoffPage() {
  const { occurrenceId } = useParams<{ occurrenceId: string }>();
  const navigate = useNavigate();
  const { refreshAll, openDocument } = useAppState();
  const [data, setData] = useState<OccurrenceDetailResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!occurrenceId) return;
    void apiFetch<OccurrenceDetailResponse>(
      `/api/reminders/occurrences/${encodeURIComponent(occurrenceId)}`,
    )
      .then((res) => setData(res))
      .catch(() => setErrorMsg('Không tìm thấy thông tin nhắc nhở này hoặc liên kết đã hết hạn.'));
  }, [occurrenceId]);

  const targetUrl =
    data?.app && data.shortcut
      ? resolveShortcutTargetUrl(data.app.url, data.shortcut.pathOrUrl)
      : data?.app?.url && isValidSafeWebUrl(data.app.url, true)
        ? data.app.url
        : null;

  async function handleAction(action: 'complete' | 'skip' | 'snooze') {
    if (!data?.reminder || !occurrenceId) return;
    setBusy(true);
    try {
      await apiFetch(`/api/reminders/${encodeURIComponent(data.reminder.id)}/${action}`, {
        method: 'POST',
        json: { occurrenceId, ...(action === 'snooze' ? { preset: '15m' } : {}) },
      });
      await refreshAll();
      navigate('/');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lh-fade-in mx-auto max-w-lg py-4">
      <div className="lh-card p-6">
        {errorMsg ? (
          <div className="space-y-4">
            <h1 className="text-lg font-semibold">Không mở được nhắc nhở</h1>
            <p className="text-sm text-[var(--muted)]">{errorMsg}</p>
            <Link to="/" className="lh-btn-primary no-underline">
              Về màn hình Hôm nay
            </Link>
          </div>
        ) : !data ? (
          <p className="text-sm text-[var(--muted)]">Đang tải thông tin nhắc nhở...</p>
        ) : (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-medium text-[var(--primary)]">
                Nhắc nhở từ thông báo
              </p>
              <h1 className="mt-1 text-xl font-bold">{data.reminder?.title ?? 'Nhắc nhở'}</h1>
              {data.reminder?.body ? (
                <p className="mt-2 text-sm text-[var(--text-secondary)]">{data.reminder.body}</p>
              ) : null}
            </div>

            {data.app ? (
              <div className="lh-surface-subtle p-3.5 text-sm">
                <div className="font-semibold">{data.app.name}</div>
                {data.shortcut ? (
                  <div className="text-xs text-[var(--muted)]">Lối tắt: {data.shortcut.label}</div>
                ) : null}
                {!targetUrl ? (
                  <div className="mt-1 text-xs text-[var(--warning)]">
                    Ứng dụng chưa cấu hình URL production.
                  </div>
                ) : null}
              </div>
            ) : null}

            {data.task ? (
              <div className="lh-surface-subtle space-y-2 p-3.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">Công việc: {data.task.title}</span>
                  {data.task.dueDate ? (
                    <span className="text-xs text-[var(--muted)]">{data.task.dueDate}</span>
                  ) : null}
                </div>
                {data.task.subtasks && data.task.subtasks.length > 0 ? (
                  <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                    {data.task.subtasks.map((s) => (
                      <li key={s.id}>
                        [{s.isCompleted ? 'x' : ' '}] {s.title}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {data.task.status !== 'done' ? (
                  <button
                    type="button"
                    disabled={busy}
                    className="lh-btn-secondary w-full text-xs"
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await apiFetch(`/api/tasks/${encodeURIComponent(data.task!.id)}/complete`, {
                          method: 'POST',
                        });
                        await refreshAll();
                        navigate('/tasks');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Check size={14} aria-hidden="true" />
                    <span>Hoàn thành công việc này</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {data.document && isValidDocumentUrl(data.document.url) ? (
              <div className="lh-surface-subtle space-y-2 p-3.5 text-sm">
                <div className="flex items-center gap-2 font-semibold">
                  <FileText size={16} className="text-[var(--primary)]" aria-hidden="true" />
                  <span>{data.document.title}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="lh-btn-primary min-h-[38px] px-3 text-xs"
                    onClick={() => openDocument(data.document!)}
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>Mở tài liệu</span>
                  </button>
                  <Link
                    to={`/documents?docId=${encodeURIComponent(data.document.id)}`}
                    className="lh-btn-secondary min-h-[38px] px-3 text-xs no-underline"
                  >
                    Xem trong Tài liệu
                  </Link>
                </div>
              </div>
            ) : null}

            <div className="space-y-2.5">
              {targetUrl && data.app ? (
                <button
                  type="button"
                  className="lh-btn-primary w-full"
                  onClick={() => {
                    launchAppUrl(
                      data.app!,
                      data.shortcut
                        ? {
                            ...data.shortcut,
                            appId: data.app!.id,
                            userId: data.app!.userId,
                            sortOrder: 0,
                            createdAt: '',
                            updatedAt: '',
                          }
                        : undefined,
                    );
                  }}
                >
                  <ExternalLink size={16} aria-hidden="true" />
                  <span>Mở {data.app.name}</span>
                </button>
              ) : null}

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="lh-btn-secondary px-2 text-xs"
                  onClick={() => void handleAction('complete')}
                >
                  <Check size={14} aria-hidden="true" />
                  <span>Hoàn thành</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="lh-btn-secondary px-2 text-xs"
                  onClick={() => void handleAction('snooze')}
                >
                  <Clock size={14} aria-hidden="true" />
                  <span>+15 phút</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="lh-btn-secondary px-2 text-xs"
                  onClick={() => void handleAction('skip')}
                >
                  <SkipForward size={14} aria-hidden="true" />
                  <span>Bỏ qua</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
