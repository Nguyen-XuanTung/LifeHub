import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  CalendarDays,
  Check,
  Download,
  ExternalLink,
  FileText,
  Pause,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import { parseCivilDate, zonedWallClockToUtcMs } from '@shared/domain/recurrence';
import {
  STARTER_GOAL_TEMPLATES,
  STARTER_REMINDER_TEMPLATES,
} from '@shared/domain/starterCatalog';
import type { CalendarEvent, Goal, Reminder, ScheduleKind } from '@shared/domain/types';
import { isValidSafeWebUrl } from '@shared/domain/validation';
import { launchAppUrl } from '../components/AppLauncherModal';
import { ModalDialog } from '../components/ModalDialog';
import { useAppState } from '../context/AppStateContext';
import { ApiError, apiFetch } from '../lib/apiClient';

type CalendarTab = 'agenda' | 'week' | 'month' | 'deadlines';

const SCHEDULE_LABELS: Record<ScheduleKind, string> = {
  once: 'Một lần',
  daily: 'Hằng ngày',
  weekdays: 'Theo thứ trong tuần',
  weekly: 'Hằng tuần',
  interval_days: 'Chu kỳ N ngày',
  monthly_day: 'Ngày trong tháng',
  before_deadline: 'Trước hạn chót',
  inactivity: 'Sau thời gian chưa mở app',
  unfinished_goal: 'Mục tiêu chưa hoàn thành',
  personal: 'Nhắc nhở cá nhân',
};

const WEEKDAY_NAMES = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

function todayIsoDate(tz: string): string {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: tz });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function CalendarPage() {
  const {
    apps,
    events,
    reminders,
    goals,
    tasks,
    documents,
    documentAssociations,
    settings,
    refreshAll,
    toggleTaskComplete,
    openDocument,
  } = useAppState();
  const tz = settings?.timezone ?? 'Asia/Ho_Chi_Minh';

  const activeDocs = useMemo(() => documents.filter((d) => !d.deletedAt), [documents]);
  const activeDocMap = useMemo(() => new Map(activeDocs.map((d) => [d.id, d])), [activeDocs]);
  const eventDocsMap = useMemo(() => {
    const map = new Map<string, typeof activeDocs>();
    for (const assoc of documentAssociations) {
      if (assoc.entityType !== 'event') continue;
      const doc = activeDocMap.get(assoc.documentId);
      if (!doc) continue;
      const list = map.get(assoc.entityId) ?? [];
      list.push(doc);
      map.set(assoc.entityId, list);
    }
    return map;
  }, [activeDocMap, documentAssociations]);

  const [tab, setTab] = useState<CalendarTab>('agenda');
  const [selectedDay, setSelectedDay] = useState(() => todayIsoDate(tz));

  // Event modal
  const [eventOpen, setEventOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evKind, setEvKind] = useState<CalendarEvent['eventKind']>('study');
  const [evDate, setEvDate] = useState(() => todayIsoDate(tz));
  const [evTime, setEvTime] = useState('09:00');
  const [evAppId, setEvAppId] = useState('');
  const [evDocumentIds, setEvDocumentIds] = useState<string[]>([]);

  // Reminder modal
  const [remOpen, setRemOpen] = useState(false);
  const [editingRemId, setEditingRemId] = useState<string | null>(null);
  const [remTitle, setRemTitle] = useState('');
  const [remBody, setRemBody] = useState('');
  const [remKind, setRemKind] = useState<ScheduleKind>('daily');
  const [remTime, setRemTime] = useState('07:00');
  const [remStartDate, setRemStartDate] = useState(() => todayIsoDate(tz));
  const [remWeekdays, setRemWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [remIntervalDays, setRemIntervalDays] = useState(3);
  const [remMonthDay, setRemMonthDay] = useState(1);
  const [remInactivityHours, setRemInactivityHours] = useState(48);
  const [remAppId, setRemAppId] = useState('');
  const [remShortcutId, setRemShortcutId] = useState('');
  const [remGoalId, setRemGoalId] = useState('');
  const [remDocumentId, setRemDocumentId] = useState('');
  const [remPriority, setRemPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [remError, setRemError] = useState<string | null>(null);

  // Goal modal & templates
  const [goalOpen, setGoalOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalPeriod, setGoalPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [goalTarget, setGoalTarget] = useState(1);
  const [goalUnit, setGoalUnit] = useState('phiên');
  const [goalAppId, setGoalAppId] = useState('');
  const [goalTemplatesOpen, setGoalTemplatesOpen] = useState(false);

  const [templatesOpen, setTemplatesOpen] = useState(false);

  const selectedReminderApp = useMemo(
    () => (remAppId ? apps.find((a) => a.id === remAppId) ?? null : null),
    [apps, remAppId],
  );

  const visibleEvents = useMemo(() => {
    if (tab === 'deadlines') {
      return events.filter((e) => e.eventKind === 'deadline');
    }
    if (tab === 'month') {
      return events.filter((e) => {
        const d = new Date(e.startUtc).toLocaleDateString('en-CA', { timeZone: tz });
        return d === selectedDay;
      });
    }
    if (tab === 'week') {
      const base = new Date(`${selectedDay}T00:00:00Z`).getTime();
      const end = base + 7 * 86_400_000;
      return events.filter((e) => {
        const ms = Date.parse(e.startUtc);
        return ms >= base && ms <= end;
      });
    }
    return events;
  }, [events, selectedDay, tab, tz]);

  // Build simple 35-day month grid centered on current month
  const monthDays = useMemo(() => {
    const [yStr, mStr] = selectedDay.split('-');
    const y = Number(yStr ?? 2026);
    const m = Number(mStr ?? 1);
    const firstDay = new Date(Date.UTC(y, m - 1, 1));
    const startOffset = firstDay.getUTCDay();
    const cells: Array<{ date: string; day: number; inMonth: boolean; count: number }> = [];
    const eventCountByDay = new Map<string, number>();
    const eventTaskIds = new Set(events.map((e) => e.taskId).filter(Boolean));
    for (const ev of events) {
      const k = new Date(ev.startUtc).toLocaleDateString('en-CA', { timeZone: tz });
      eventCountByDay.set(k, (eventCountByDay.get(k) ?? 0) + 1);
    }
    for (const tk of tasks) {
      if (tk.status === 'done' || tk.status === 'archived' || !tk.dueDate) continue;
      if (eventTaskIds.has(tk.id)) continue;
      eventCountByDay.set(tk.dueDate, (eventCountByDay.get(tk.dueDate) ?? 0) + 1);
    }

    for (let i = 0; i < 35; i += 1) {
      const dt = new Date(Date.UTC(y, m - 1, 1 - startOffset + i));
      const iso = dt.toISOString().slice(0, 10);
      cells.push({
        date: iso,
        day: dt.getUTCDate(),
        inMonth: dt.getUTCMonth() === m - 1,
        count: eventCountByDay.get(iso) ?? 0,
      });
    }
    return cells;
  }, [events, selectedDay, tasks, tz]);

  const dueTasksForTab = useMemo(() => {
    const linkedTaskIds = new Set(events.map((e) => e.taskId).filter(Boolean));
    return tasks.filter((t) => {
      if (t.status === 'done' || t.status === 'archived' || !t.dueDate) return false;
      if (linkedTaskIds.has(t.id)) return false;
      if (tab === 'deadlines') return t.priority === 'urgent' || t.priority === 'high';
      if (tab === 'month') return t.dueDate === selectedDay;
      if (tab === 'week') {
        const base = new Date(`${selectedDay}T00:00:00Z`).getTime();
        const end = base + 7 * 86_400_000;
        const ms = Date.parse(`${t.dueDate}T00:00:00Z`);
        return ms >= base && ms <= end;
      }
      return true;
    });
  }, [events, selectedDay, tab, tasks]);

  function openNewEvent() {
    setEditingEventId(null);
    setEvTitle('');
    setEvDesc('');
    setEvKind('study');
    setEvDate(selectedDay);
    setEvTime('09:00');
    setEvAppId('');
    setEvDocumentIds([]);
    setEventOpen(true);
  }

  function openEditEvent(ev: CalendarEvent) {
    setEditingEventId(ev.id);
    setEvTitle(ev.title);
    setEvDesc(ev.description);
    setEvKind(ev.eventKind);
    setEvDate(new Date(ev.startUtc).toLocaleDateString('en-CA', { timeZone: tz }));
    setEvTime(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(ev.startUtc)),
    );
    setEvAppId(ev.appId ?? '');
    setEvDocumentIds(
      documentAssociations
        .filter((a) => a.entityType === 'event' && a.entityId === ev.id)
        .map((a) => a.documentId),
    );
    setEventOpen(true);
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    const { year, month, day } = parseCivilDate(evDate);
    const [hourStr, minStr] = evTime.split(':');
    const startMs = zonedWallClockToUtcMs(
      year,
      month,
      day,
      Number(hourStr ?? 9),
      Number(minStr ?? 0),
      tz,
    );
    const startUtc = new Date(startMs).toISOString();
    const payload = {
      title: evTitle.trim(),
      description: evDesc.trim(),
      eventKind: evKind,
      startUtc,
      timezone: tz,
      appId: evAppId || null,
      documentIds: evDocumentIds,
    };

    if (editingEventId) {
      await apiFetch(`/api/events/${encodeURIComponent(editingEventId)}`, {
        method: 'PATCH',
        json: payload,
      });
    } else {
      await apiFetch('/api/events', { method: 'POST', json: payload });
    }
    setEventOpen(false);
    await refreshAll();
  }

  async function handleEventStatus(ev: CalendarEvent, status: CalendarEvent['status']) {
    await apiFetch(`/api/events/${encodeURIComponent(ev.id)}`, {
      method: 'PATCH',
      json: { status },
    });
    await refreshAll();
  }

  async function handleDeleteEvent(id: string) {
    await apiFetch(`/api/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await refreshAll();
  }

  function openNewReminder() {
    setEditingRemId(null);
    setRemTitle('');
    setRemBody('');
    setRemKind('daily');
    setRemTime('07:00');
    setRemStartDate(todayIsoDate(tz));
    setRemWeekdays([1, 2, 3, 4, 5]);
    setRemIntervalDays(3);
    setRemMonthDay(1);
    setRemInactivityHours(48);
    setRemAppId('');
    setRemShortcutId('');
    setRemGoalId('');
    setRemDocumentId('');
    setRemPriority('normal');
    setRemError(null);
    setRemOpen(true);
  }

  function openEditReminder(r: Reminder) {
    setEditingRemId(r.id);
    setRemTitle(r.title);
    setRemBody(r.body);
    setRemKind(r.scheduleKind);
    setRemTime(r.localTime);
    setRemStartDate(r.startDate);
    setRemWeekdays(r.weekdays);
    setRemIntervalDays(r.intervalDays ?? 3);
    setRemMonthDay(r.monthDay ?? 1);
    setRemInactivityHours(r.inactivityHours ?? 48);
    setRemAppId(r.appId ?? '');
    setRemShortcutId(r.shortcutId ?? '');
    setRemGoalId(r.goalId ?? '');
    setRemDocumentId(r.documentId ?? '');
    setRemPriority(r.priority);
    setRemError(null);
    setRemOpen(true);
  }

  async function handleSaveReminder(e: React.FormEvent) {
    e.preventDefault();
    setRemError(null);
    const payload = {
      title: remTitle.trim(),
      body: remBody.trim(),
      scheduleKind: remKind,
      localTime: remTime,
      timezone: tz,
      weekdays: remWeekdays,
      intervalDays: remKind === 'interval_days' ? remIntervalDays : null,
      monthDay: remKind === 'monthly_day' ? remMonthDay : null,
      inactivityHours:
        remKind === 'inactivity' || remKind === 'before_deadline' ? remInactivityHours : null,
      startDate: remStartDate,
      appId: remAppId || null,
      shortcutId: remAppId ? (remShortcutId || null) : null,
      goalId: remGoalId || null,
      documentId: remDocumentId || null,
      priority: remPriority,
      isEnabled: true,
    };

    try {
      if (editingRemId) {
        await apiFetch(`/api/reminders/${encodeURIComponent(editingRemId)}`, {
          method: 'PATCH',
          json: payload,
        });
      } else {
        await apiFetch('/api/reminders', { method: 'POST', json: payload });
      }
      setRemOpen(false);
      await refreshAll();
    } catch (err) {
      setRemError(err instanceof ApiError ? err.message : 'Không thể lưu nhắc nhở');
    }
  }

  async function handleTogglePauseReminder(r: Reminder) {
    const nextPaused = r.status !== 'paused';
    await apiFetch(`/api/reminders/${encodeURIComponent(r.id)}`, {
      method: 'PATCH',
      json: {
        isEnabled: !nextPaused,
        status: nextPaused ? 'paused' : 'active',
      },
    });
    await refreshAll();
  }

  async function handleDeleteReminder(id: string) {
    await apiFetch(`/api/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await refreshAll();
  }

  async function handleApplyReminderTemplate(key: string) {
    const tpl = STARTER_REMINDER_TEMPLATES.find((t) => t.key === key);
    if (!tpl) return;
    const matchedApp = tpl.appKey
      ? apps.find(
          (a) =>
            a.catalogKey === tpl.appKey ||
            a.name.toLowerCase().includes(tpl.appKey!),
        )
      : null;

    await apiFetch('/api/reminders', {
      method: 'POST',
      json: {
        title: tpl.title,
        body: tpl.body,
        scheduleKind: tpl.scheduleKind,
        localTime: tpl.localTime,
        timezone: tz,
        weekdays: tpl.weekdays,
        startDate: todayIsoDate(tz),
        appId: matchedApp?.id ?? null,
      },
    });
    setTemplatesOpen(false);
    await refreshAll();
  }

  function openNewGoalModal() {
    setEditingGoalId(null);
    setGoalTitle('');
    setGoalPeriod('daily');
    setGoalTarget(1);
    setGoalUnit('phiên');
    setGoalAppId('');
    setGoalOpen(true);
  }

  function openEditGoalModal(g: Goal) {
    setEditingGoalId(g.id);
    setGoalTitle(g.title);
    setGoalPeriod(g.periodType);
    setGoalTarget(g.targetCount);
    setGoalUnit(g.unit);
    setGoalAppId(g.appId ?? '');
    setGoalOpen(true);
  }

  async function handleSaveGoal(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      title: goalTitle.trim(),
      periodType: goalPeriod,
      targetCount: goalTarget,
      unit: goalUnit.trim() || 'phiên',
      appId: goalAppId || null,
    };
    if (editingGoalId) {
      await apiFetch(`/api/goals/${encodeURIComponent(editingGoalId)}`, {
        method: 'PATCH',
        json: payload,
      });
    } else {
      await apiFetch('/api/goals', { method: 'POST', json: payload });
    }
    setEditingGoalId(null);
    setGoalTitle('');
    setGoalOpen(false);
    await refreshAll();
  }

  async function handleToggleGoalActive(g: Goal) {
    await apiFetch(`/api/goals/${encodeURIComponent(g.id)}`, {
      method: 'PATCH',
      json: { isActive: !g.isActive },
    });
    await refreshAll();
  }

  async function handleCreateGoalFromTemplate(key: string) {
    const tpl = STARTER_GOAL_TEMPLATES.find((t) => t.key === key);
    if (!tpl) return;
    const matchedApp = tpl.appKey
      ? apps.find(
          (a) =>
            a.catalogKey === tpl.appKey ||
            a.name.toLowerCase().includes(tpl.appKey!),
        )
      : null;

    await apiFetch('/api/goals', {
      method: 'POST',
      json: {
        title: tpl.title,
        description: tpl.description,
        periodType: tpl.periodType,
        targetCount: tpl.targetCount,
        unit: tpl.unit,
        appId: matchedApp?.id ?? null,
      },
    });
    setGoalTemplatesOpen(false);
    await refreshAll();
  }

  async function handleImportIcs(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const icsText = await file.text();
    await apiFetch('/api/events/ics', { method: 'POST', json: { icsText } });
    e.target.value = '';
    await refreshAll();
  }

  return (
    <div className="lh-fade-in space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Lịch, nhắc nhở và mục tiêu</h1>
          <p className="text-sm text-[var(--muted)]">
            Lập kế hoạch học tập, lịch nhắc push định kỳ và mục tiêu cá nhân.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" className="lh-btn-secondary" onClick={openNewReminder}>
            <Bell size={16} aria-hidden="true" />
            <span>Thêm nhắc nhở</span>
          </button>
          <button type="button" className="lh-btn-primary" onClick={openNewEvent}>
            <Plus size={16} aria-hidden="true" />
            <span>Thêm hoạt động</span>
          </button>
        </div>
      </div>

      {/* View Switcher + ICS */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1">
          {(
            [
              ['agenda', 'Lịch trình'],
              ['week', 'Tuần'],
              ['month', 'Tháng'],
              ['deadlines', 'Hạn chót'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[38px] rounded-lg px-3.5 text-xs font-medium ${
                tab === id
                  ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <a href="/api/events/ics" className="lh-btn-secondary min-h-[38px] px-3 text-xs no-underline">
            <Download size={14} aria-hidden="true" />
            <span>Xuất ICS</span>
          </a>
          <label className="lh-btn-secondary min-h-[38px] cursor-pointer px-3 text-xs">
            <Upload size={14} aria-hidden="true" />
            <span>Nhập ICS</span>
            <input type="file" accept=".ics,text/calendar" className="hidden" onChange={(e) => void handleImportIcs(e)} />
          </label>
        </div>
      </div>

      {/* Month Grid (clean dot indicators, click day to filter) */}
      {tab === 'month' ? (
        <section className="lh-card p-4" aria-label="Lịch tháng">
          <div className="mb-3 grid grid-cols-7 text-center text-xs font-medium text-[var(--muted)]">
            {WEEKDAY_NAMES.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthDays.map((cell) => (
              <button
                key={cell.date}
                type="button"
                onClick={() => setSelectedDay(cell.date)}
                className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg border text-xs ${
                  selectedDay === cell.date
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]'
                    : cell.inMonth
                      ? 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'
                      : 'border-transparent text-[var(--muted)] opacity-55'
                }`}
              >
                <span className="tabular-nums">{cell.day}</span>
                {cell.count > 0 ? (
                  <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-[var(--primary)]" aria-hidden="true" />
                ) : null}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Events list */}
        <section className="lh-card p-4 sm:p-5 lg:col-span-6" aria-labelledby="events-list-heading">
          <div className="mb-3 flex items-center gap-2">
            <CalendarDays size={18} className="text-[var(--primary)]" aria-hidden="true" />
            <h2 id="events-list-heading" className="text-base font-semibold">
              {tab === 'month' ? `Hoạt động ngày ${selectedDay}` : 'Danh sách hoạt động'}
            </h2>
          </div>

          {visibleEvents.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Chưa có hoạt động nào trong chế độ xem này.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {visibleEvents.map((ev) => {
                const evDocs = eventDocsMap.get(ev.id) ?? [];
                return (
                <li key={ev.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-medium ${
                          ev.status === 'completed' ? 'line-through text-[var(--muted)]' : 'text-[var(--text)]'
                        }`}
                      >
                        {ev.title}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--muted)]">
                      {new Intl.DateTimeFormat('vi-VN', {
                        timeZone: tz,
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }).format(new Date(ev.startUtc))}
                    </div>
                    {evDocs.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {evDocs.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => openDocument(d)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary)] hover:border-[var(--primary)]"
                          >
                            <FileText size={11} aria-hidden="true" />
                            <span>{d.title}</span>
                            <ExternalLink size={10} aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1">
                    {ev.status !== 'completed' ? (
                      <button
                        type="button"
                        onClick={() => void handleEventStatus(ev, 'completed')}
                        aria-label={`Hoàn thành ${ev.title}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--primary)] hover:bg-[var(--primary-soft)]"
                      >
                        <Check size={16} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => openEditEvent(ev)}
                      aria-label={`Sửa ${ev.title}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteEvent(ev.id)}
                      aria-label={`Xóa ${ev.title}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </li>
                );
              })}
            </ul>
          )}

          {dueTasksForTab.length > 0 ? (
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <div className="mb-2 text-xs font-semibold text-[var(--muted)]">
                Công việc đến hạn ({dueTasksForTab.length})
              </div>
              <ul className="space-y-2">
                {dueTasksForTab.map((tk) => (
                  <li
                    key={tk.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-subtle)] px-3 py-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void toggleTaskComplete(tk)}
                        aria-label={`Hoàn thành ${tk.title}`}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--surface)]"
                      >
                        <Check size={12} className="opacity-40" aria-hidden="true" />
                      </button>
                      <span className="truncate font-medium">{tk.title}</span>
                    </div>
                    <span className="tabular-nums shrink-0 text-xs text-[var(--muted)]">
                      {tk.dueDate}
                      {tk.dueTime ? ` ${tk.dueTime}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        {/* Reminders list */}
        <section className="lh-card p-4 sm:p-5 lg:col-span-6" aria-labelledby="reminders-list-heading">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell size={18} className="text-[var(--primary)]" aria-hidden="true" />
              <h2 id="reminders-list-heading" className="text-base font-semibold">
                Lịch nhắc định kỳ
              </h2>
            </div>
            <button
              type="button"
              className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
              onClick={() => setTemplatesOpen(true)}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Mẫu gợi ý</span>
            </button>
          </div>

          {reminders.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Chưa có nhắc nhở nào được tạo.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {reminders.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-semibold">
                        {r.localTime}
                      </span>
                      <span className="truncate text-sm font-medium">{r.title}</span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--muted)]">
                      {SCHEDULE_LABELS[r.scheduleKind]}
                      {r.status === 'paused' ? ' (Đang tạm dừng)' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleTogglePauseReminder(r)}
                      aria-label={r.status === 'paused' ? `Tiếp tục ${r.title}` : `Tạm dừng ${r.title}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
                    >
                      {r.status === 'paused' ? <Play size={15} /> : <Pause size={15} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditReminder(r)}
                      aria-label={`Sửa ${r.title}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteReminder(r.id)}
                      aria-label={`Xóa ${r.title}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Goals section */}
      <section className="lh-card p-4 sm:p-5" aria-labelledby="goals-section-heading">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target size={18} className="text-[var(--primary)]" aria-hidden="true" />
            <h2 id="goals-section-heading" className="text-base font-semibold">
              Mục tiêu cá nhân
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="lh-btn-secondary min-h-[38px] px-3 text-xs"
              onClick={() => setGoalTemplatesOpen(true)}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>Mẫu mục tiêu</span>
            </button>
            <button
              type="button"
              className="lh-btn-secondary min-h-[38px] px-3 text-xs"
              onClick={openNewGoalModal}
            >
              <Plus size={14} aria-hidden="true" />
              <span>Thêm mục tiêu</span>
            </button>
          </div>
        </div>

        {goals.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">
            Chưa có mục tiêu nào. Bạn có thể tự tạo hoặc chọn từ nhóm Mẫu mục tiêu khám phá tri thức.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {goals.map((g) => {
              const goalApp = g.appId ? apps.find((a) => a.id === g.appId) : null;
              const goalAppReady = Boolean(goalApp?.url && isValidSafeWebUrl(goalApp.url, true));
              return (
                <div key={g.id} className="lh-surface-subtle flex items-center justify-between gap-2 p-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold">{g.title}</span>
                      {!g.isActive ? (
                        <span className="shrink-0 rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                          Tạm dừng
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--muted)]">
                      {g.currentPeriodCount ?? 0}/{g.targetCount} {g.unit} (
                      {g.periodType === 'daily'
                        ? 'Hằng ngày'
                        : g.periodType === 'weekly'
                          ? 'Hằng tuần'
                          : 'Hằng tháng'}
                      ){goalApp ? ` · ${goalApp.name}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {goalApp && goalAppReady ? (
                      <button
                        type="button"
                        onClick={() => launchAppUrl(goalApp, undefined, () => void refreshAll())}
                        aria-label={`Mở ${goalApp.name} từ mục tiêu ${g.title}`}
                        title={`Mở ${goalApp.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--primary)] hover:bg-[var(--primary-soft)]"
                      >
                        <ExternalLink size={14} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void handleToggleGoalActive(g)}
                      aria-label={g.isActive ? `Tạm dừng mục tiêu ${g.title}` : `Tiếp tục mục tiêu ${g.title}`}
                      title={g.isActive ? 'Tạm dừng' : 'Tiếp tục'}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface)]"
                    >
                      {g.isActive ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditGoalModal(g)}
                      aria-label={`Sửa mục tiêu ${g.title}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface)]"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void apiFetch(`/api/goals/${encodeURIComponent(g.id)}`, { method: 'DELETE' }).then(
                          () => refreshAll(),
                        )
                      }
                      aria-label={`Xóa mục tiêu ${g.title}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Event Modal */}
      <ModalDialog
        open={eventOpen}
        onOpenChange={setEventOpen}
        title={editingEventId ? 'Chỉnh sửa hoạt động' : 'Thêm hoạt động mới'}
      >
        <form onSubmit={(e) => void handleSaveEvent(e)} className="space-y-3">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Tiêu đề *
            <input type="text" required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} className="lh-input mt-1" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Ngày
              <input type="date" required value={evDate} onChange={(e) => setEvDate(e.target.value)} className="lh-input mt-1" />
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Giờ
              <input type="time" required value={evTime} onChange={(e) => setEvTime(e.target.value)} className="lh-input mt-1" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Loại
              <select value={evKind} onChange={(e) => setEvKind(e.target.value as CalendarEvent['eventKind'])} className="lh-input mt-1">
                <option value="study">Học tập</option>
                <option value="deadline">Hạn chót</option>
                <option value="review">Ôn tập</option>
                <option value="personal">Cá nhân</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Ứng dụng liên kết
              <select value={evAppId} onChange={(e) => setEvAppId(e.target.value)} className="lh-input mt-1">
                <option value="">Không gắn</option>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Ghi chú
            <textarea rows={2} value={evDesc} onChange={(e) => setEvDesc(e.target.value)} className="lh-input mt-1 py-2" />
          </label>
          {activeDocs.length > 0 ? (
            <div className="space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-xs">
              <div className="font-medium">Tài liệu liên kết ({evDocumentIds.length})</div>
              {evDocumentIds.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {evDocumentIds.map((docId) => {
                    const doc = activeDocMap.get(docId);
                    if (!doc) return null;
                    return (
                      <span
                        key={docId}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--surface)] px-2 py-1"
                      >
                        <span>{doc.title}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setEvDocumentIds((prev) => prev.filter((id) => id !== docId))
                          }
                          aria-label={`Gỡ ${doc.title}`}
                          className="text-[var(--danger)]"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              ) : null}
              <select
                value=""
                aria-label="Gắn tài liệu vào sự kiện"
                className="lh-input min-h-[38px] text-xs"
                onChange={(e) => {
                  const id = e.target.value;
                  if (id && !evDocumentIds.includes(id)) {
                    setEvDocumentIds((prev) => [...prev, id]);
                  }
                }}
              >
                <option value="">+ Gắn tài liệu học tập...</option>
                {activeDocs
                  .filter((d) => !evDocumentIds.includes(d.id))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
              </select>
            </div>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="lh-btn-secondary" onClick={() => setEventOpen(false)}>Hủy</button>
            <button type="submit" className="lh-btn-primary">Lưu hoạt động</button>
          </div>
        </form>
      </ModalDialog>

      {/* Reminder Modal */}
      <ModalDialog
        open={remOpen}
        onOpenChange={setRemOpen}
        title={editingRemId ? 'Chỉnh sửa nhắc nhở' : 'Tạo nhắc nhở mới'}
      >
        <form onSubmit={(e) => void handleSaveReminder(e)} className="space-y-3">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Tiêu đề *
            <input type="text" required value={remTitle} onChange={(e) => setRemTitle(e.target.value)} className="lh-input mt-1" />
          </label>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Nội dung thông báo
            <input type="text" value={remBody} onChange={(e) => setRemBody(e.target.value)} className="lh-input mt-1" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Kiểu lặp
              <select value={remKind} onChange={(e) => setRemKind(e.target.value as ScheduleKind)} className="lh-input mt-1">
                {Object.entries(SCHEDULE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Giờ nhắc ({tz})
              <input type="time" required value={remTime} onChange={(e) => setRemTime(e.target.value)} className="lh-input mt-1" />
            </label>
          </div>

          {remKind === 'weekdays' || remKind === 'weekly' ? (
            <div>
              <span className="block text-xs font-medium text-[var(--text-secondary)]">Chọn ngày</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {WEEKDAY_NAMES.map((label, dayIdx) => {
                  const active = remWeekdays.includes(dayIdx);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() =>
                        setRemWeekdays((prev) =>
                          prev.includes(dayIdx) ? prev.filter((x) => x !== dayIdx) : [...prev, dayIdx],
                        )
                      }
                      className={`h-9 w-9 rounded-lg border text-xs font-medium ${
                        active
                          ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                          : 'border-[var(--border)] bg-[var(--surface-subtle)]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {remKind === 'interval_days' ? (
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Lặp mỗi N ngày
              <input type="number" min={1} max={365} value={remIntervalDays} onChange={(e) => setRemIntervalDays(Number(e.target.value) || 2)} className="lh-input mt-1" />
            </label>
          ) : null}

          {remKind === 'monthly_day' ? (
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Ngày trong tháng (1-31)
              <input type="number" min={1} max={31} value={remMonthDay} onChange={(e) => setRemMonthDay(Number(e.target.value) || 1)} className="lh-input mt-1" />
            </label>
          ) : null}

          {remKind === 'inactivity' ? (
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Số giờ chưa mở ứng dụng
              <input type="number" min={1} max={720} value={remInactivityHours} onChange={(e) => setRemInactivityHours(Number(e.target.value) || 48)} className="lh-input mt-1" />
            </label>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Ngày bắt đầu
              <input type="date" required value={remStartDate} onChange={(e) => setRemStartDate(e.target.value)} className="lh-input mt-1" />
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Mức ưu tiên
              <select value={remPriority} onChange={(e) => setRemPriority(e.target.value as 'low' | 'normal' | 'high')} className="lh-input mt-1">
                <option value="low">Thấp</option>
                <option value="normal">Bình thường</option>
                <option value="high">Cao</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Ứng dụng liên kết
              <select
                value={remAppId}
                onChange={(e) => {
                  setRemAppId(e.target.value);
                  setRemShortcutId('');
                }}
                className="lh-input mt-1"
              >
                <option value="">Nhắc nhở cá nhân</option>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            {selectedReminderApp && (selectedReminderApp.shortcuts?.length ?? 0) > 0 ? (
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Lối tắt ứng dụng
                <select
                  value={remShortcutId}
                  onChange={(e) => setRemShortcutId(e.target.value)}
                  className="lh-input mt-1"
                >
                  <option value="">Trang chính ứng dụng</option>
                  {(selectedReminderApp.shortcuts ?? []).map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Tài liệu liên kết
              <select
                value={remDocumentId}
                onChange={(e) => setRemDocumentId(e.target.value)}
                className="lh-input mt-1"
              >
                <option value="">Không gắn tài liệu</option>
                {activeDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </label>
            {remKind === 'unfinished_goal' ? (
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Mục tiêu liên kết
                <select value={remGoalId} onChange={(e) => setRemGoalId(e.target.value)} className="lh-input mt-1">
                  <option value="">Chọn mục tiêu</option>
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {remError ? (
            <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]" role="alert">
              {remError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="lh-btn-secondary" onClick={() => setRemOpen(false)}>Hủy</button>
            <button type="submit" className="lh-btn-primary">Lưu nhắc nhở</button>
          </div>
        </form>
      </ModalDialog>

      {/* Reminder Templates Modal */}
      <ModalDialog
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        title="Mẫu lịch nhắc gợi ý"
        description="Chọn một mẫu để tạo nhanh lịch nhắc và tùy chỉnh lại theo nhu cầu."
      >
        <div className="space-y-2.5">
          {STARTER_REMINDER_TEMPLATES.map((tpl) => (
            <div key={tpl.key} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-3">
              <div>
                <div className="text-sm font-semibold">{tpl.title}</div>
                <div className="text-xs text-[var(--muted)]">
                  {tpl.localTime}: {tpl.body}
                </div>
              </div>
              <button
                type="button"
                className="lh-btn-secondary min-h-[38px] shrink-0 px-3 text-xs"
                onClick={() => void handleApplyReminderTemplate(tpl.key)}
              >
                Thêm
              </button>
            </div>
          ))}
        </div>
      </ModalDialog>

      {/* Goal Modal */}
      <ModalDialog
        open={goalOpen}
        onOpenChange={(o) => {
          setGoalOpen(o);
          if (!o) setEditingGoalId(null);
        }}
        title={editingGoalId ? 'Chỉnh sửa mục tiêu' : 'Tạo mục tiêu mới'}
      >
        <form onSubmit={(e) => void handleSaveGoal(e)} className="space-y-3">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Tên mục tiêu *
            <input type="text" required value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} className="lh-input mt-1" />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Chu kỳ
              <select value={goalPeriod} onChange={(e) => setGoalPeriod(e.target.value as 'daily' | 'weekly' | 'monthly')} className="lh-input mt-1">
                <option value="daily">Ngày</option>
                <option value="weekly">Tuần</option>
                <option value="monthly">Tháng</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Số lượng
              <input type="number" min={1} max={100} value={goalTarget} onChange={(e) => setGoalTarget(Number(e.target.value) || 1)} className="lh-input mt-1" />
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Đơn vị
              <input type="text" value={goalUnit} onChange={(e) => setGoalUnit(e.target.value)} className="lh-input mt-1" />
            </label>
          </div>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Ứng dụng liên kết
            <select value={goalAppId} onChange={(e) => setGoalAppId(e.target.value)} className="lh-input mt-1">
              <option value="">Tất cả</option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="lh-btn-secondary" onClick={() => setGoalOpen(false)}>Hủy</button>
            <button type="submit" className="lh-btn-primary">
              {editingGoalId ? 'Lưu thay đổi' : 'Lưu mục tiêu'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Goal Templates Modal (Opt-in KnowledgeVerse Discovery Goals) */}
      <ModalDialog
        open={goalTemplatesOpen}
        onOpenChange={setGoalTemplatesOpen}
        title="Mẫu mục tiêu khám phá tri thức"
        description="Chọn mục tiêu tùy chọn để thêm vào lịch theo dõi thủ công. LifeHub không tự động tạo mục tiêu khi chưa được bạn chọn."
      >
        <div className="space-y-2.5">
          {STARTER_GOAL_TEMPLATES.map((tpl) => (
            <div key={tpl.key} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold">{tpl.title}</div>
                <p className="mt-0.5 text-xs text-[var(--muted)]">{tpl.description}</p>
                <div className="mt-1 text-[11px] font-medium text-[var(--primary)]">
                  {tpl.targetCount} {tpl.unit} ({tpl.periodType === 'daily' ? 'Hằng ngày' : tpl.periodType === 'weekly' ? 'Hằng tuần' : 'Hằng tháng'})
                </div>
              </div>
              <button
                type="button"
                className="lh-btn-secondary min-h-[38px] shrink-0 px-3 text-xs"
                onClick={() => void handleCreateGoalFromTemplate(tpl.key)}
              >
                Thêm
              </button>
            </div>
          ))}
        </div>
      </ModalDialog>

      {/* Unused icon import safeguard */}
      <span className="hidden" aria-hidden="true">
        <BellOff size={1} />
      </span>
    </div>
  );
}
