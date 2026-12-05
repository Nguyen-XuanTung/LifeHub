import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarPlus,
  Check,
  Clock,
  ExternalLink,
  FileText,
  Layers,
  MoreHorizontal,
  Plus,
  SkipForward,
  SlidersHorizontal,
  Target,
  Timer,
} from 'lucide-react';
import { DOCUMENT_TYPE_META } from '@shared/domain/documents';
import { isTaskOverdue } from '@shared/domain/analytics';
import { formatCivilDate, getLocalParts } from '@shared/domain/recurrence';
import type { Application, Reminder } from '@shared/domain/types';
import { isValidSafeWebUrl, resolveShortcutTargetUrl } from '@shared/domain/validation';
import { AppIcon, GlyphIcon } from '../components/AppIcon';
import { ShortcutPickerDialog, launchAppUrl } from '../components/AppLauncherModal';
import { ModalDialog } from '../components/ModalDialog';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/apiClient';

function formatVietnameseToday(timezone: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: timezone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return new Date().toLocaleDateString('vi-VN');
  }
}

function formatTimeHm(isoUtc: string | null, timezone: string): string {
  if (!isoUtc) return '--:--';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(isoUtc));
  } catch {
    return isoUtc.slice(11, 16);
  }
}

export function TodayPage() {
  const navigate = useNavigate();
  const {
    apps,
    reminders,
    events,
    goals,
    tasks,
    documentCollections,
    documents,
    settings,
    refreshAll,
    createTask,
    toggleTaskComplete,
    openDocument,
  } = useAppState();
  const tz = settings?.timezone ?? 'Asia/Ho_Chi_Minh';
  const widgets = settings?.todayWidgets ?? {
    pinnedApps: true,
    pinnedDocuments: true,
    todayTasks: true,
    reminders: true,
    upcomingEvents: true,
    goals: true,
    recentApps: true,
    focusQuickStart: true,
  };
  const showTodayTasks = widgets.todayTasks !== false;
  const showPinnedDocuments = widgets.pinnedDocuments !== false;
  const [inlineTaskTitle, setInlineTaskTitle] = useState('');

  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [pendingHandoff, setPendingHandoff] = useState<{ handoffPath: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    // Check if an iOS closed-PWA notification click stored a handoff path
    if (!('caches' in window)) return;
    void caches
      .open('lifehub-handoff-v1')
      .then((cache) => cache.match('/handoff-pending'))
      .then(async (res) => {
        if (!res) return;
        const data = (await res.json()) as { handoffPath?: string; clickedAt?: number };
        if (
          data.handoffPath &&
          data.handoffPath.startsWith('/open/') &&
          data.clickedAt &&
          Date.now() - data.clickedAt < 120_000
        ) {
          setPendingHandoff({ handoffPath: data.handoffPath });
        }
      })
      .catch(() => undefined);
  }, []);

  const pinnedApps = useMemo(
    () => apps.filter((a) => a.isPinned && !a.isArchived && !a.isHidden),
    [apps],
  );

  const pinnedCollections = useMemo(
    () => documentCollections.filter((c) => c.isPinned && !c.deletedAt),
    [documentCollections],
  );

  const pinnedDocuments = useMemo(
    () => documents.filter((d) => d.isPinned && !d.isArchived && !d.deletedAt),
    [documents],
  );

  const activeDocMap = useMemo(
    () => new Map(documents.filter((d) => !d.deletedAt).map((d) => [d.id, d])),
    [documents],
  );

  const recentApps = useMemo(
    () =>
      apps
        .filter((a) => a.lastOpenedAt && !a.isArchived && !a.isHidden)
        .sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? ''))
        .slice(0, 4),
    [apps],
  );

  const dueOrUpcomingReminders = useMemo(
    () =>
      reminders
        .filter((r) => r.isEnabled && r.status === 'active')
        .sort((a, b) => (a.nextRunUtc ?? '9999').localeCompare(b.nextRunUtc ?? '9999'))
        .slice(0, 6),
    [reminders],
  );

  const todayEvents = useMemo(() => {
    const todayPrefix = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    return events
      .filter((ev) => {
        if (ev.status !== 'scheduled') return false;
        const evDate = new Date(ev.startUtc).toLocaleDateString('en-CA', { timeZone: tz });
        return evDate >= todayPrefix;
      })
      .slice(0, 5);
  }, [events, tz]);

  const activeGoals = useMemo(() => goals.filter((g) => g.isActive), [goals]);

  const [nowMs] = useState(() => Date.now());
  const todayParts = useMemo(() => getLocalParts(nowMs, tz), [nowMs, tz]);
  const todayStr = useMemo(
    () => formatCivilDate(todayParts.year, todayParts.month, todayParts.day),
    [todayParts],
  );
  const todayOrOverdueTasks = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            t.status !== 'done' &&
            t.status !== 'archived' &&
            (t.dueDate === todayStr || isTaskOverdue(t, todayStr, nowMs)),
        )
        .slice(0, 6),
    [nowMs, tasks, todayStr],
  );

  async function handleReminderAction(
    rem: Reminder,
    action: 'complete' | 'skip' | 'snooze',
  ) {
    setBusyId(rem.id);
    try {
      await apiFetch(`/api/reminders/${encodeURIComponent(rem.id)}/${action}`, {
        method: 'POST',
        json: action === 'snooze' ? { preset: '15m' } : {},
      });
      await refreshAll();
    } finally {
      setBusyId(null);
    }
  }

  async function handleGoalCheckin(goalId: string) {
    setBusyId(goalId);
    try {
      await apiFetch(`/api/goals/${encodeURIComponent(goalId)}/checkin`, {
        method: 'POST',
        json: { countDelta: 1 },
      });
      await refreshAll();
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleWidget(key: keyof typeof widgets) {
    const next = { ...widgets, [key]: !widgets[key] };
    await apiFetch('/api/settings', {
      method: 'PATCH',
      json: { todayWidgets: next },
    });
    await refreshAll();
  }

  function handleOpenAppPrimary(app: Application) {
    if (!app.url || !isValidSafeWebUrl(app.url, true)) {
      setSelectedApp(app);
      return;
    }
    launchAppUrl(app, undefined, () => void refreshAll());
  }

  return (
    <div className="lh-fade-in space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[var(--muted)]">Tổng quan hôm nay</p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight capitalize text-[var(--text)]">
            {formatVietnameseToday(tz)}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="lh-btn-secondary"
            onClick={() => setCustomizeOpen(true)}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>Tùy chỉnh</span>
          </button>
          <Link to="/apps" className="lh-btn-primary no-underline">
            <Plus size={16} aria-hidden="true" />
            <span>Thêm ứng dụng</span>
          </Link>
        </div>
      </div>

      {/* Closed PWA fallback notification banner */}
      {pendingHandoff ? (
        <div className="lh-card flex flex-wrap items-center justify-between gap-3 border-[var(--primary)] bg-[var(--primary-soft)] p-4">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--primary)]">
            <Bell size={18} aria-hidden="true" />
            <span>Bạn vừa chạm một thông báo nhắc nhở.</span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="lh-btn-primary min-h-[38px] px-3"
              onClick={() => {
                const path = pendingHandoff.handoffPath;
                setPendingHandoff(null);
                navigate(path);
              }}
            >
              Mở hoạt động
            </button>
            <button
              type="button"
              className="lh-btn-secondary min-h-[38px] px-3"
              onClick={() => setPendingHandoff(null)}
            >
              Đóng
            </button>
          </div>
        </div>
      ) : null}

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2">
        <Link to="/calendar" className="lh-btn-secondary no-underline text-xs sm:text-sm">
          <CalendarPlus size={15} aria-hidden="true" />
          <span>Thêm lịch</span>
        </Link>
        <Link to="/analytics" className="lh-btn-secondary no-underline text-xs sm:text-sm">
          <Timer size={15} aria-hidden="true" />
          <span>Bắt đầu tập trung</span>
        </Link>
        <Link to="/documents" className="lh-btn-secondary no-underline text-xs sm:text-sm">
          <FileText size={15} aria-hidden="true" />
          <span>Tài liệu</span>
        </Link>
        <Link to="/apps" className="lh-btn-secondary no-underline text-xs sm:text-sm">
          <Layers size={15} aria-hidden="true" />
          <span>Quản lý ứng dụng</span>
        </Link>
      </div>

      {/* Pinned Apps - <= 2 taps to launch */}
      {widgets.pinnedApps ? (
        <section aria-labelledby="pinned-apps-heading">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="pinned-apps-heading" className="text-base font-semibold">
              Ứng dụng đã ghim
            </h2>
            <Link to="/apps" className="text-xs font-medium text-[var(--primary)] no-underline hover:underline">
              Tất cả ({apps.filter((a) => !a.isArchived).length})
            </Link>
          </div>

          {pinnedApps.length === 0 ? (
            <div className="lh-surface-subtle p-4 text-sm text-[var(--muted)]">
              Chưa ghim ứng dụng nào. Vào mục Ứng dụng để ghim website thường dùng hoặc nhập danh sách hệ sinh thái ban đầu.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {pinnedApps.map((app) => {
                const configured = Boolean(app.url && isValidSafeWebUrl(app.url, true));
                const shortcuts = app.shortcuts ?? [];
                return (
                  <div
                    key={app.id}
                    className="lh-card lh-card-hover flex min-h-[76px] items-center gap-1 pr-2 transition-colors hover:border-[var(--primary)]"
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setSelectedApp(app);
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenAppPrimary(app)}
                      className="flex min-w-0 flex-1 items-center gap-3 p-3.5 pr-1 text-left"
                    >
                      <AppIcon
                        iconType={app.iconType}
                        iconValue={app.iconValue}
                        color={app.color}
                        size={20}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[var(--text)]">
                          {app.name}
                        </div>
                        <div className="truncate text-xs text-[var(--muted)]">
                          {configured ? 'Mở trực tiếp' : 'Chưa cấu hình URL'}
                        </div>
                      </div>
                    </button>
                    {shortcuts.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setSelectedApp(app)}
                        aria-label={`Lối tắt ${app.name}`}
                        title={`Lối tắt (${shortcuts.length})`}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                      >
                        <MoreHorizontal size={16} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* Pinned Documents & Collections */}
      {showPinnedDocuments ? (
        <section aria-labelledby="pinned-docs-heading">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="pinned-docs-heading" className="text-base font-semibold">
              Tài liệu và bộ sưu tập đã ghim
            </h2>
            <Link to="/documents" className="text-xs font-medium text-[var(--primary)] no-underline hover:underline">
              Mở Tài liệu ({documents.filter((d) => !d.deletedAt && !d.isArchived).length})
            </Link>
          </div>

          {pinnedCollections.length === 0 && pinnedDocuments.length === 0 ? (
            <div className="lh-surface-subtle p-4 text-sm text-[var(--muted)]">
              Chưa ghim tài liệu hay bộ sưu tập nào. Bạn có thể ghim tài liệu thường dùng trong mục Tài liệu để mở trong 1 lần chạm.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {pinnedCollections.map((col) => (
                <Link
                  key={col.id}
                  to={`/documents?collectionId=${encodeURIComponent(col.id)}`}
                  className="lh-card lh-card-hover flex min-h-[68px] items-center gap-3 p-3.5 no-underline transition-colors hover:border-[var(--primary)]"
                >
                  <span
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                    style={{ backgroundColor: col.color }}
                    aria-hidden="true"
                  >
                    <GlyphIcon name={col.iconValue} size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[var(--text)]">{col.name}</div>
                    <div className="truncate text-xs text-[var(--muted)]">Bộ sưu tập tài liệu</div>
                  </div>
                </Link>
              ))}

              {pinnedDocuments.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => openDocument(doc)}
                  className="lh-card lh-card-hover flex min-h-[68px] items-center gap-3 p-3.5 text-left transition-colors hover:border-[var(--primary)]"
                >
                  <span
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                    style={{ backgroundColor: doc.color }}
                    aria-hidden="true"
                  >
                    <GlyphIcon name={doc.iconValue} size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[var(--text)]">{doc.title}</div>
                    <div className="truncate text-xs text-[var(--muted)]">
                      {DOCUMENT_TYPE_META[doc.docType].shortLabel}
                    </div>
                  </div>
                  <ExternalLink size={14} className="shrink-0 text-[var(--muted)]" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* Today & Overdue Tasks Widget */}
      {showTodayTasks ? (
        <section className="lh-card p-4 sm:p-5" aria-labelledby="today-tasks-heading">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="today-tasks-heading" className="text-base font-semibold">
              Việc hôm nay và quá hạn ({todayOrOverdueTasks.length})
            </h2>
            <Link to="/tasks" className="text-xs font-medium text-[var(--primary)] no-underline hover:underline">
              Mở Công việc
            </Link>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!inlineTaskTitle.trim()) return;
              await createTask({ title: inlineTaskTitle.trim(), dueDate: todayStr, status: 'todo' });
              setInlineTaskTitle('');
            }}
            className="mb-3 flex gap-2"
          >
            <input
              type="text"
              className="lh-input min-h-[40px] flex-1 text-sm"
              placeholder="Thêm nhanh việc cho hôm nay..."
              aria-label="Thêm nhanh việc cho hôm nay"
              value={inlineTaskTitle}
              onChange={(e) => setInlineTaskTitle(e.target.value)}
            />
            <button type="submit" className="lh-btn-primary min-h-[40px] px-3 text-xs">
              Thêm
            </button>
          </form>

          {todayOrOverdueTasks.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              Chưa có công việc nào đến hạn hôm nay. Bạn có thể tạo việc mới ở ô phía trên.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {todayOrOverdueTasks.map((tk) => {
                const overdue = isTaskOverdue(tk, todayStr, nowMs);
                return (
                  <li key={tk.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => void toggleTaskComplete(tk)}
                        aria-label={`Hoàn thành ${tk.title}`}
                        className="lh-check-pop flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--primary)]"
                      >
                        <Check size={14} className="opacity-40" aria-hidden="true" />
                      </button>
                      <Link
                        to={`/tasks?taskId=${encodeURIComponent(tk.id)}`}
                        className="truncate text-sm font-medium text-[var(--text)] no-underline hover:text-[var(--primary)]"
                      >
                        {tk.title}
                      </Link>
                    </div>
                    {tk.dueDate ? (
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-xs ${
                          overdue
                            ? 'bg-[var(--danger-soft)] font-medium text-[var(--danger)]'
                            : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                        }`}
                      >
                        {overdue ? `Quá hạn ${tk.dueDate}` : tk.dueTime ? tk.dueTime : 'Hôm nay'}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Reminders */}
        {widgets.reminders ? (
          <section className="lh-card p-4 sm:p-5 lg:col-span-7" aria-labelledby="today-reminders-heading">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="today-reminders-heading" className="text-base font-semibold">
                Nhắc nhở sắp tới
              </h2>
              <Link to="/calendar" className="text-xs font-medium text-[var(--primary)] no-underline hover:underline">
                Quản lý lịch nhắc
              </Link>
            </div>

            {dueOrUpcomingReminders.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">
                Chưa có nhắc nhở đang bật. Tạo nhắc nhở học tập hoặc thói quen trong mục Lịch.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {dueOrUpcomingReminders.map((rem) => {
                  const linkedApp = rem.appId ? apps.find((a) => a.id === rem.appId) : null;
                  const linkedDoc = rem.documentId ? (activeDocMap.get(rem.documentId) ?? null) : null;
                  const matchedShortcut =
                    rem.shortcutId && linkedApp?.shortcuts
                      ? (linkedApp.shortcuts.find((s) => s.id === rem.shortcutId) ?? undefined)
                      : undefined;
                  const canOpen = Boolean(
                    linkedApp?.url &&
                      (matchedShortcut
                        ? resolveShortcutTargetUrl(linkedApp.url, matchedShortcut.pathOrUrl)
                        : isValidSafeWebUrl(linkedApp.url, true)),
                  );
                  return (
                    <li key={rem.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-semibold text-[var(--text-secondary)]">
                              {formatTimeHm(rem.nextRunUtc, rem.timezone)}
                            </span>
                            <span className="truncate text-sm font-medium text-[var(--text)]">
                              {rem.title}
                            </span>
                          </div>
                          {rem.body ? (
                            <p className="mt-1 line-clamp-1 text-xs text-[var(--muted)]">{rem.body}</p>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {linkedDoc ? (
                            <button
                              type="button"
                              className="lh-btn-secondary min-h-[38px] px-2.5 text-xs"
                              onClick={() => openDocument(linkedDoc)}
                            >
                              <FileText size={13} aria-hidden="true" />
                              <span>Mở tài liệu</span>
                            </button>
                          ) : null}
                          {canOpen && linkedApp ? (
                            <button
                              type="button"
                              className="lh-btn-secondary min-h-[38px] px-2.5 text-xs"
                              onClick={() =>
                                launchAppUrl(linkedApp, matchedShortcut, () => void refreshAll())
                              }
                            >
                              <ExternalLink size={13} aria-hidden="true" />
                              <span>{matchedShortcut ? matchedShortcut.label : 'Mở'}</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            disabled={busyId === rem.id}
                            className="lh-btn-primary min-h-[38px] px-2.5 text-xs"
                            onClick={() => void handleReminderAction(rem, 'complete')}
                          >
                            <Check size={14} aria-hidden="true" />
                            <span>Hoàn thành</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === rem.id}
                            className="lh-btn-secondary min-h-[38px] px-2.5 text-xs"
                            onClick={() => void handleReminderAction(rem, 'snooze')}
                            title="Nhắc lại sau 15 phút"
                          >
                            <Clock size={13} aria-hidden="true" />
                            <span>+15p</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === rem.id}
                            className="lh-btn-secondary min-h-[38px] px-2.5 text-xs"
                            onClick={() => void handleReminderAction(rem, 'skip')}
                            aria-label={`Bỏ qua ${rem.title}`}
                          >
                            <SkipForward size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}

        {/* Right column: Upcoming Events & Goals */}
        <div className="space-y-5 lg:col-span-5">
          {widgets.goals ? (
            <section className="lh-card p-4 sm:p-5" aria-labelledby="today-goals-heading">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Target size={17} className="text-[var(--primary)]" aria-hidden="true" />
                  <h2 id="today-goals-heading" className="text-base font-semibold">
                    Mục tiêu học tập
                  </h2>
                </div>
                <Link to="/calendar" className="text-xs font-medium text-[var(--primary)] no-underline hover:underline">
                  Chi tiết
                </Link>
              </div>
              {activeGoals.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">Chưa có mục tiêu nào đang theo dõi.</p>
              ) : (
                <ul className="space-y-3">
                  {activeGoals.map((g) => {
                    const count = g.currentPeriodCount ?? 0;
                    const pct = Math.min(100, Math.round((count / g.targetCount) * 100));
                    const goalApp = g.appId ? apps.find((a) => a.id === g.appId && !a.isArchived) : null;
                    const goalAppReady = Boolean(goalApp?.url && isValidSafeWebUrl(goalApp.url, true));
                    return (
                      <li key={g.id} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="truncate font-medium">{g.title}</span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="tabular-nums text-xs text-[var(--muted)]">
                              {count}/{g.targetCount} {g.unit}
                            </span>
                            {goalApp && goalAppReady ? (
                              <button
                                type="button"
                                onClick={() => launchAppUrl(goalApp, undefined, () => void refreshAll())}
                                aria-label={`Mở ${goalApp.name}`}
                                title={`Mở ${goalApp.name}`}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                              >
                                <ExternalLink size={12} aria-hidden="true" />
                                <span>Mở</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              disabled={busyId === g.id}
                              onClick={() => void handleGoalCheckin(g.id)}
                              className="min-h-[32px] rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-xs font-semibold text-[var(--primary)] hover:border-[var(--primary)]"
                            >
                              +1
                            </button>
                          </div>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                          <div
                            className="h-full rounded-full bg-[var(--primary)] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          {widgets.upcomingEvents ? (
            <section className="lh-card p-4 sm:p-5" aria-labelledby="today-events-heading">
              <div className="mb-3 flex items-center justify-between">
                <h2 id="today-events-heading" className="text-base font-semibold">
                  Hoạt động sắp tới
                </h2>
                <Link to="/calendar" className="text-xs font-medium text-[var(--primary)] no-underline hover:underline">
                  Mở lịch
                </Link>
              </div>
              {todayEvents.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">Chưa có hoạt động nào trong lịch.</p>
              ) : (
                <ul className="space-y-2.5">
                  {todayEvents.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-subtle)] px-3 py-2 text-sm"
                    >
                      <span className="truncate font-medium">{ev.title}</span>
                      <span className="tabular-nums shrink-0 text-xs text-[var(--muted)]">
                        {formatTimeHm(ev.startUtc, tz)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {widgets.recentApps && recentApps.length > 0 ? (
            <section className="lh-card p-4 sm:p-5" aria-labelledby="recent-apps-heading">
              <h2 id="recent-apps-heading" className="mb-3 text-base font-semibold">
                Mở gần đây
              </h2>
              <div className="flex flex-wrap gap-2">
                {recentApps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => handleOpenAppPrimary(app)}
                    className="lh-btn-secondary min-h-[40px] px-3 text-xs"
                  >
                    <span>{app.name}</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>

      <ShortcutPickerDialog
        app={selectedApp}
        open={Boolean(selectedApp)}
        onOpenChange={(o) => !o && setSelectedApp(null)}
        onConfigureUrl={() => navigate('/apps')}
        onAfterLaunch={() => void refreshAll()}
      />

      <ModalDialog
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        title="Tùy chỉnh màn hình Hôm nay"
        description="Ẩn hoặc hiện các mục phù hợp với thói quen sử dụng hằng ngày."
      >
        <div className="space-y-3">
          {(
            [
              ['pinnedApps', 'Ứng dụng đã ghim'],
              ['pinnedDocuments', 'Tài liệu và bộ sưu tập đã ghim'],
              ['todayTasks', 'Việc hôm nay và quá hạn'],
              ['reminders', 'Nhắc nhở sắp tới'],
              ['goals', 'Mục tiêu học tập'],
              ['upcomingEvents', 'Hoạt động sắp tới'],
              ['recentApps', 'Ứng dụng mở gần đây'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex min-h-[44px] items-center justify-between rounded-xl border border-[var(--border)] px-3.5 text-sm"
            >
              <span>{label}</span>
              <input
                type="checkbox"
                checked={widgets[key] !== false}
                onChange={() => void handleToggleWidget(key)}
                className="h-4 w-4 accent-[var(--primary)]"
              />
            </label>
          ))}
        </div>
      </ModalDialog>
    </div>
  );
}
