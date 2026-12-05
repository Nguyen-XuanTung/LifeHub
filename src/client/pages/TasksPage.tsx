import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  Check,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  FolderKanban,
  Kanban,
  ListChecks,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { isTaskOverdue } from '@shared/domain/analytics';
import { formatCivilDate, getLocalParts } from '@shared/domain/recurrence';
import type { Task, TaskPriority, TaskRecurrenceKind, TaskStatus } from '@shared/domain/types';
import { GlyphIcon } from '../components/AppIcon';
import { launchAppUrl } from '../components/AppLauncherModal';
import { IconColorPicker } from '../components/IconColorPicker';
import { ModalDialog } from '../components/ModalDialog';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/apiClient';

type SmartView =
  | 'inbox'
  | 'today'
  | 'upcoming'
  | 'overdue'
  | 'all'
  | 'done'
  | 'projects'
  | 'archived';

const VIEW_TABS: Array<{ key: SmartView; label: string }> = [
  { key: 'inbox', label: 'Inbox' },
  { key: 'today', label: 'Hôm nay' },
  { key: 'upcoming', label: 'Sắp tới' },
  { key: 'overdue', label: 'Quá hạn' },
  { key: 'all', label: 'Tất cả' },
  { key: 'done', label: 'Đã hoàn thành' },
  { key: 'projects', label: 'Dự án' },
  { key: 'archived', label: 'Lưu trữ' },
];

const PRIORITY_META: Record<TaskPriority, { label: string; badgeClass: string }> = {
  urgent: { label: 'Khẩn cấp', badgeClass: 'bg-[var(--danger-soft)] text-[var(--danger)]' },
  high: { label: 'Cao', badgeClass: 'bg-[var(--warning-soft)] text-[var(--warning)]' },
  normal: { label: 'Bình thường', badgeClass: 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]' },
  low: { label: 'Thấp', badgeClass: 'bg-[var(--surface-subtle)] text-[var(--muted)]' },
};

const KANBAN_COLUMNS: Array<{ status: TaskStatus; title: string }> = [
  { status: 'inbox', title: 'Inbox' },
  { status: 'todo', title: 'Cần làm' },
  { status: 'in_progress', title: 'Đang làm' },
  { status: 'done', title: 'Hoàn thành' },
];

export function TasksPage() {
  const {
    tasks,
    projects,
    areas,
    apps,
    documents,
    documentAssociations,
    settings,
    refreshAll,
    createTask,
    updateTask,
    toggleTaskComplete,
    deleteTask,
    openDocument,
    setQuickCaptureOpen,
  } = useAppState();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const tz = settings?.timezone ?? 'Asia/Ho_Chi_Minh';
  const [nowMs] = useState(() => Date.now());
  const nowParts = useMemo(() => getLocalParts(nowMs, tz), [nowMs, tz]);
  const todayStr = useMemo(
    () => formatCivilDate(nowParts.year, nowParts.month, nowParts.day),
    [nowParts],
  );

  const initialViewParam = searchParams.get('view');
  const [view, setView] = useState<SmartView>(() =>
    VIEW_TABS.some((v) => v.key === initialViewParam) ? (initialViewParam as SmartView) : 'today',
  );
  const [displayMode, setDisplayMode] = useState<'list' | 'kanban'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterProjectId, setFilterProjectId] = useState<string>(
    () => searchParams.get('projectId') ?? 'all',
  );
  const [filterAppId, setFilterAppId] = useState<string>('all');

  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create/Edit Form State
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formStatus, setFormStatus] = useState<TaskStatus>('todo');
  const [formPriority, setFormPriority] = useState<TaskPriority>('normal');
  const [formProjectId, setFormProjectId] = useState('');
  const [formAreaId, setFormAreaId] = useState('');
  const [formAppId, setFormAppId] = useState('');
  const [formDueDate, setFormDueDate] = useState('');
  const [formDueTime, setFormDueTime] = useState('');
  const [formEstimatedMinutes, setFormEstimatedMinutes] = useState('');
  const [formRecurrence, setFormRecurrence] = useState<TaskRecurrenceKind>('none');
  const [formRemindBefore, setFormRemindBefore] = useState('');
  const [formTagsText, setFormTagsText] = useState('');
  const [formSyncReminder, setFormSyncReminder] = useState(false);
  const [formSyncCalendar, setFormSyncCalendar] = useState(false);
  const [formDocumentIds, setFormDocumentIds] = useState<string[]>([]);
  const [savingTask, setSavingTask] = useState(false);

  // Project & Area forms
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDesc, setNewProjectDesc] = useState('');
  const [newProjectAreaId, setNewProjectAreaId] = useState('');
  const [newProjectAppId, setNewProjectAppId] = useState('');
  const [newProjectIcon, setNewProjectIcon] = useState('FolderKanban');
  const [newProjectColor, setNewProjectColor] = useState('#0D6E6E');
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaIcon, setNewAreaIcon] = useState('Layers');
  const [newAreaColor, setNewAreaColor] = useState('#0D6E6E');
  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);

  const openTaskEditor = useCallback(
    (task: Task) => {
      setEditingTask(task);
      setFormTitle(task.title);
      setFormDescription(task.description);
      setFormStatus(task.status);
      setFormPriority(task.priority);
      setFormProjectId(task.projectId ?? '');
      setFormAreaId(task.areaId ?? '');
      setFormAppId(task.appId ?? '');
      setFormDueDate(task.dueDate ?? '');
      setFormDueTime(task.dueTime ?? '');
      setFormEstimatedMinutes(task.estimatedMinutes ? String(task.estimatedMinutes) : '');
      setFormRecurrence(task.recurrenceKind);
      setFormRemindBefore(
        task.remindBeforeMinutes !== null && task.remindBeforeMinutes !== undefined
          ? String(task.remindBeforeMinutes)
          : '',
      );
      setFormTagsText(task.tags.join(', '));
      setFormSyncReminder(Boolean(task.reminderId));
      setFormSyncCalendar(Boolean(task.calendarEventId));
      setFormDocumentIds(
        documentAssociations
          .filter((a) => a.entityType === 'task' && a.entityId === task.id)
          .map((a) => a.documentId),
      );
      setCreateOpen(true);
    },
    [documentAssociations],
  );

  useEffect(() => {
    const taskIdParam = searchParams.get('taskId');
    if (!taskIdParam) return;
    const found = tasks.find((t) => t.id === taskIdParam);
    if (!found) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      openTaskEditor(found);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('taskId');
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [openTaskEditor, searchParams, setSearchParams, tasks]);

  function openNewTaskForm() {
    setEditingTask(null);
    setFormTitle('');
    setFormDescription('');
    setFormStatus(view === 'inbox' ? 'inbox' : 'todo');
    setFormPriority('normal');
    setFormProjectId(filterProjectId !== 'all' ? filterProjectId : '');
    setFormAreaId('');
    setFormAppId(filterAppId !== 'all' ? filterAppId : '');
    setFormDueDate(view === 'today' ? todayStr : '');
    setFormDueTime('');
    setFormEstimatedMinutes('');
    setFormRecurrence('none');
    setFormRemindBefore('');
    setFormTagsText('');
    setFormSyncReminder(false);
    setFormSyncCalendar(false);
    setFormDocumentIds([]);
    setCreateOpen(true);
  }

  async function handleSaveTask(e: React.FormEvent) {
    e.preventDefault();
    if (!formTitle.trim()) return;
    setSavingTask(true);
    setFeedback(null);
    const parsedTags = formTagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);
    const estNum = formEstimatedMinutes ? Number(formEstimatedMinutes) : null;
    const remBefore = formRemindBefore !== '' ? Number(formRemindBefore) : null;

    try {
      if (editingTask) {
        const updated = await updateTask(editingTask.id, {
          title: formTitle.trim(),
          description: formDescription.trim(),
          status: formStatus,
          priority: formPriority,
          projectId: formProjectId || null,
          areaId: formAreaId || null,
          appId: formAppId || null,
          dueDate: formDueDate || null,
          dueTime: formDueTime || null,
          estimatedMinutes: estNum,
          recurrenceKind: formRecurrence,
          remindBeforeMinutes: remBefore,
          tags: parsedTags,
          syncReminder: formSyncReminder,
          syncCalendarEvent: formSyncCalendar && Boolean(formDueDate),
          documentIds: formDocumentIds,
        });
        if (updated) setEditingTask(updated);
        await refreshAll();
        setCreateOpen(false);
        setFeedback('Đã cập nhật công việc.');
      } else {
        await createTask({
          title: formTitle.trim(),
          description: formDescription.trim(),
          status: formStatus,
          priority: formPriority,
          projectId: formProjectId || null,
          areaId: formAreaId || null,
          appId: formAppId || null,
          dueDate: formDueDate || null,
          dueTime: formDueTime || null,
          estimatedMinutes: estNum,
          recurrenceKind: formRecurrence,
          remindBeforeMinutes: remBefore,
          tags: parsedTags,
          createReminder: formSyncReminder,
          createCalendarEvent: formSyncCalendar && Boolean(formDueDate),
          documentIds: formDocumentIds,
        });
        await refreshAll();
        setCreateOpen(false);
        setFeedback('Đã tạo công việc mới.');
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Không thể lưu công việc.');
    } finally {
      setSavingTask(false);
    }
  }

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const areaMap = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);
  const appMap = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);
  const activeDocs = useMemo(() => documents.filter((d) => !d.deletedAt), [documents]);
  const activeDocMap = useMemo(() => new Map(activeDocs.map((d) => [d.id, d])), [activeDocs]);
  const taskDocsMap = useMemo(() => {
    const map = new Map<string, typeof activeDocs>();
    for (const assoc of documentAssociations) {
      if (assoc.entityType !== 'task') continue;
      const doc = activeDocMap.get(assoc.documentId);
      if (!doc) continue;
      const list = map.get(assoc.entityId) ?? [];
      list.push(doc);
      map.set(assoc.entityId, list);
    }
    return map;
  }, [activeDocMap, documentAssociations]);

  const counts = useMemo(() => {
    const c = { inbox: 0, today: 0, upcoming: 0, overdue: 0, all: 0, done: 0, archived: 0 };
    for (const t of tasks) {
      if (t.status === 'archived') {
        c.archived += 1;
        continue;
      }
      if (t.status === 'done') {
        c.done += 1;
        continue;
      }
      c.all += 1;
      if (t.status === 'inbox') c.inbox += 1;
      if (isTaskOverdue(t, todayStr, nowMs)) c.overdue += 1;
      if (t.dueDate === todayStr || isTaskOverdue(t, todayStr, nowMs)) c.today += 1;
      if (t.dueDate && t.dueDate > todayStr) c.upcoming += 1;
    }
    return c;
  }, [nowMs, tasks, todayStr]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (view === 'inbox' && t.status !== 'inbox') return false;
      if (view === 'today') {
        const isDoneToday = t.status === 'done' && t.dueDate === todayStr;
        const isTodayOrOverdue =
          t.status !== 'done' &&
          t.status !== 'archived' &&
          (t.dueDate === todayStr || isTaskOverdue(t, todayStr, nowMs));
        if (!isTodayOrOverdue && !isDoneToday) return false;
      }
      if (view === 'upcoming' && (t.status === 'done' || t.status === 'archived' || !t.dueDate || t.dueDate <= todayStr)) {
        return false;
      }
      if (view === 'overdue' && !isTaskOverdue(t, todayStr, nowMs)) return false;
      if (view === 'all' && (t.status === 'done' || t.status === 'archived')) return false;
      if (view === 'done' && t.status !== 'done') return false;
      if (view === 'archived' && t.status !== 'archived') return false;

      if (filterPriority !== 'all' && t.priority !== filterPriority) return false;
      if (filterProjectId !== 'all' && t.projectId !== filterProjectId) return false;
      if (filterAppId !== 'all' && t.appId !== filterAppId) return false;

      if (q) {
        const hay = `${t.title} ${t.description} ${t.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [filterAppId, filterPriority, filterProjectId, nowMs, searchQuery, tasks, todayStr, view]);

  async function handleAddSubtask() {
    if (!editingTask || !newSubtaskTitle.trim()) return;
    const res = await apiFetch<{ subtask: NonNullable<Task['subtasks']>[number] }>(
      `/api/tasks/${editingTask.id}/subtasks`,
      { method: 'POST', json: { title: newSubtaskTitle.trim() } },
    );
    setNewSubtaskTitle('');
    setEditingTask((prev) =>
      prev ? { ...prev, subtasks: [...(prev.subtasks ?? []), res.subtask] } : prev,
    );
    await refreshAll();
  }

  async function handleToggleSubtask(subId: string, isCompleted: boolean) {
    await apiFetch(`/api/subtasks/${subId}`, {
      method: 'PATCH',
      json: { isCompleted: !isCompleted },
    });
    setEditingTask((prev) =>
      prev
        ? {
            ...prev,
            subtasks: (prev.subtasks ?? []).map((s) =>
              s.id === subId ? { ...s, isCompleted: !isCompleted } : s,
            ),
          }
        : prev,
    );
    await refreshAll();
  }

  async function handleMoveOrder(index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= filteredTasks.length) return;
    const a = filteredTasks[index]!;
    const b = filteredTasks[targetIdx]!;
    await apiFetch('/api/tasks/reorder', {
      method: 'POST',
      json: {
        items: [
          { id: a.id, sortOrder: b.sortOrder === a.sortOrder ? targetIdx * 10 : b.sortOrder },
          { id: b.id, sortOrder: b.sortOrder === a.sortOrder ? index * 10 : a.sortOrder },
        ],
      },
    });
    await refreshAll();
  }

  async function handleBulkAction(action: 'set_status' | 'archive' | 'delete', status?: TaskStatus) {
    if (selectedIds.length === 0) return;
    await apiFetch('/api/tasks/bulk', {
      method: 'POST',
      json: { taskIds: selectedIds, action, ...(status ? { status } : {}) },
    });
    setSelectedIds([]);
    setBulkMode(false);
    await refreshAll();
  }

  async function handleStartFocusForTask(task: Task) {
    await apiFetch('/api/focus/sessions', {
      method: 'POST',
      json: {
        appId: task.appId,
        taskId: task.id,
        mode: 'pomodoro',
        plannedMinutes: Math.min(240, Math.max(5, task.estimatedMinutes ?? 25)),
        note: task.title.slice(0, 180),
      },
    });
    await refreshAll();
    navigate('/analytics');
  }

  async function handleImportStarterProjects() {
    const res = await apiFetch<{ createdAreas: number; createdProjects: number }>(
      '/api/tasks/import-starter',
      { method: 'POST' },
    );
    await refreshAll();
    setFeedback(`Đã khởi tạo ${res.createdAreas} lĩnh vực và ${res.createdProjects} dự án mẫu.`);
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    await apiFetch('/api/projects', {
      method: 'POST',
      json: {
        name: newProjectName.trim(),
        description: newProjectDesc.trim(),
        areaId: newProjectAreaId || null,
        appId: newProjectAppId || null,
        iconValue: newProjectIcon,
        color: newProjectColor,
      },
    });
    setNewProjectName('');
    setNewProjectDesc('');
    setProjectModalOpen(false);
    await refreshAll();
  }

  async function handleCreateArea(e: React.FormEvent) {
    e.preventDefault();
    if (!newAreaName.trim()) return;
    if (editingAreaId) {
      await apiFetch(`/api/areas/${encodeURIComponent(editingAreaId)}`, {
        method: 'PATCH',
        json: {
          name: newAreaName.trim(),
          iconValue: newAreaIcon,
          color: newAreaColor,
        },
      });
    } else {
      await apiFetch('/api/areas', {
        method: 'POST',
        json: {
          name: newAreaName.trim(),
          iconValue: newAreaIcon,
          color: newAreaColor,
        },
      });
    }
    setEditingAreaId(null);
    setNewAreaName('');
    setNewAreaIcon('Layers');
    setNewAreaColor('#0D6E6E');
    setAreaModalOpen(false);
    await refreshAll();
  }

  return (
    <div className="lh-fade-in space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Công việc và dự án</h1>
          <p className="text-sm text-[var(--muted)]">
            Tổ chức việc cần làm, bước nhỏ, nhắc nhở và tiến độ từng dự án.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="lh-btn-secondary"
            onClick={() => setQuickCaptureOpen(true)}
          >
            <Sparkles size={16} aria-hidden="true" />
            <span>Nhập nhanh</span>
          </button>
          <button type="button" className="lh-btn-primary" onClick={openNewTaskForm}>
            <Plus size={16} aria-hidden="true" />
            <span>Thêm công việc</span>
          </button>
        </div>
      </div>

      {feedback ? (
        <div
          className="rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] px-4 py-2.5 text-sm text-[var(--primary)]"
          role="status"
        >
          {feedback}
        </div>
      ) : null}

      {/* Smart View Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Chế độ xem công việc">
        {VIEW_TABS.map((tab) => {
          const active = view === tab.key;
          const badgeCount =
            tab.key === 'projects'
              ? projects.filter((p) => p.status === 'active').length
              : counts[tab.key as keyof typeof counts];
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setView(tab.key)}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-medium transition-colors ${
                active
                  ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                  : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`tabular-nums rounded-md px-1.5 py-0.5 text-[11px] ${
                  active ? 'bg-white/20 text-white' : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                }`}
              >
                {badgeCount}
              </span>
            </button>
          );
        })}
      </div>

      {view === 'projects' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Dự án theo lĩnh vực</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="lh-btn-secondary"
                onClick={() => void handleImportStarterProjects()}
              >
                <Sparkles size={16} aria-hidden="true" />
                <span>Khởi tạo mẫu dự án</span>
              </button>
              <button
                type="button"
                className="lh-btn-primary"
                onClick={() => setProjectModalOpen(true)}
              >
                <FolderKanban size={16} aria-hidden="true" />
                <span>Tạo dự án mới</span>
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleCreateArea(e)} className="lh-card flex flex-wrap gap-2 p-4">
            <label htmlFor="new-area-input" className="sr-only">
              Tên lĩnh vực mới
            </label>
            <input
              id="new-area-input"
              type="text"
              className="lh-input min-w-[200px] flex-1"
              placeholder="Thêm lĩnh vực mới (ví dụ: Ngoại ngữ, Sức khỏe)..."
              value={newAreaName}
              onChange={(e) => setNewAreaName(e.target.value)}
            />
            <button
              type="button"
              className="lh-btn-secondary"
              onClick={() => {
                setEditingAreaId(null);
                setNewAreaIcon('Layers');
                setNewAreaColor('#0D6E6E');
                setAreaModalOpen(true);
              }}
            >
              Chọn biểu tượng
            </button>
            <button type="submit" className="lh-btn-secondary">
              Thêm lĩnh vực
            </button>
          </form>

          {areas.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {areas.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setEditingAreaId(a.id);
                    setNewAreaName(a.name);
                    setNewAreaIcon(a.iconValue ?? 'Layers');
                    setNewAreaColor(a.color);
                    setAreaModalOpen(true);
                  }}
                  title="Chỉnh sửa biểu tượng và màu lĩnh vực"
                  className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium hover:border-[var(--primary)]"
                >
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: a.color }}
                    aria-hidden="true"
                  >
                    <GlyphIcon name={a.iconValue ?? 'Layers'} size={11} />
                  </span>
                  <span>{a.name}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {projects.length === 0 ? (
              <div className="lh-card p-6 text-sm text-[var(--muted)] md:col-span-2">
                Chưa có dự án nào. Bạn có thể tạo dự án mới hoặc bấm &quot;Khởi tạo mẫu dự án&quot;.
              </div>
            ) : (
              projects.map((p) => {
                const area = p.areaId ? areaMap.get(p.areaId) : null;
                const app = p.appId ? appMap.get(p.appId) : null;
                const projTasks = tasks.filter((t) => t.projectId === p.id && t.status !== 'archived');
                const doneCount = projTasks.filter((t) => t.status === 'done').length;
                const pct = projTasks.length > 0 ? Math.round((doneCount / projTasks.length) * 100) : 0;

                return (
                  <div key={p.id} className="lh-card lh-card-hover space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-white"
                            style={{ backgroundColor: p.color }}
                            aria-hidden="true"
                          >
                            <GlyphIcon name={p.iconValue ?? 'FolderKanban'} size={13} />
                          </span>
                          <h3 className="font-semibold">{p.name}</h3>
                        </div>
                        {p.description ? (
                          <p className="mt-1 text-xs text-[var(--muted)]">{p.description}</p>
                        ) : null}
                      </div>
                      <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium">
                        {p.status === 'active'
                          ? 'Đang chạy'
                          : p.status === 'completed'
                            ? 'Hoàn thành'
                            : 'Lưu trữ'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 text-xs text-[var(--muted)]">
                      {area ? <span>Lĩnh vực: {area.name}</span> : null}
                      {app ? <span>Ứng dụng: {app.name}</span> : null}
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span>Tiến độ</span>
                        <span className="tabular-nums font-medium">
                          {doneCount}/{projTasks.length} việc ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--primary)] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        className="lh-btn-secondary min-h-[38px] px-3 text-xs"
                        onClick={() => {
                          setFilterProjectId(p.id);
                          setView('all');
                        }}
                      >
                        Xem công việc ({projTasks.length})
                      </button>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className="lh-btn-secondary min-h-[38px] px-2.5 text-xs"
                          onClick={async () => {
                            await apiFetch(`/api/projects/${p.id}`, {
                              method: 'PATCH',
                              json: { status: p.status === 'archived' ? 'active' : 'archived' },
                            });
                            await refreshAll();
                          }}
                        >
                          <Archive size={14} aria-hidden="true" />
                          <span>{p.status === 'archived' ? 'Khôi phục' : 'Lưu trữ'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Toolbar & Filters */}
          <div className="lh-card flex flex-wrap items-center gap-2 p-3">
            <div className="relative min-w-[180px] flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                aria-hidden="true"
              />
              <input
                type="search"
                className="lh-input pl-9"
                placeholder="Tìm công việc..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Tìm công việc"
              />
            </div>

            <select
              className="lh-input w-auto min-w-[130px]"
              value={filterPriority}
              onChange={(e) => setFilterPriority(e.target.value)}
              aria-label="Lọc theo mức ưu tiên"
            >
              <option value="all">Mọi ưu tiên</option>
              <option value="urgent">Khẩn cấp</option>
              <option value="high">Cao</option>
              <option value="normal">Bình thường</option>
              <option value="low">Thấp</option>
            </select>

            <select
              className="lh-input w-auto min-w-[140px]"
              value={filterProjectId}
              onChange={(e) => setFilterProjectId(e.target.value)}
              aria-label="Lọc theo dự án"
            >
              <option value="all">Mọi dự án</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              className="lh-input w-auto min-w-[140px]"
              value={filterAppId}
              onChange={(e) => setFilterAppId(e.target.value)}
              aria-label="Lọc theo ứng dụng"
            >
              <option value="all">Mọi ứng dụng</option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
              <button
                type="button"
                onClick={() => setDisplayMode('list')}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium ${
                  displayMode === 'list' ? 'bg-[var(--surface)] shadow-sm' : 'text-[var(--muted)]'
                }`}
              >
                <ListChecks size={14} aria-hidden="true" />
                <span>Danh sách</span>
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('kanban')}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium ${
                  displayMode === 'kanban' ? 'bg-[var(--surface)] shadow-sm' : 'text-[var(--muted)]'
                }`}
              >
                <Kanban size={14} aria-hidden="true" />
                <span>Kanban</span>
              </button>
            </div>

            <button
              type="button"
              className="lh-btn-secondary min-h-[40px] px-3 text-xs"
              onClick={() => {
                setBulkMode((prev) => !prev);
                setSelectedIds([]);
              }}
            >
              {bulkMode ? 'Hủy chọn' : 'Chọn nhiều'}
            </button>
          </div>

          {bulkMode && selectedIds.length > 0 ? (
            <div className="lh-surface-subtle flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
              <span className="font-semibold">Đã chọn {selectedIds.length} công việc</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="lh-btn-secondary min-h-[36px] px-3 text-xs"
                  onClick={() => void handleBulkAction('set_status', 'done')}
                >
                  Đánh dấu hoàn thành
                </button>
                <button
                  type="button"
                  className="lh-btn-secondary min-h-[36px] px-3 text-xs"
                  onClick={() => void handleBulkAction('archive')}
                >
                  Lưu trữ
                </button>
                <button
                  type="button"
                  className="lh-btn-secondary min-h-[36px] px-3 text-xs text-[var(--danger)]"
                  onClick={() => void handleBulkAction('delete')}
                >
                  Xóa đã chọn
                </button>
              </div>
            </div>
          ) : null}

          {displayMode === 'kanban' ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              {KANBAN_COLUMNS.map((col) => {
                const colTasks = filteredTasks.filter((t) => t.status === col.status);
                return (
                  <div
                    key={col.status}
                    className="lh-surface-subtle flex min-h-[220px] flex-col gap-2.5 p-3"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={async () => {
                      if (!dragTaskId) return;
                      const dragged = tasks.find((t) => t.id === dragTaskId);
                      setDragTaskId(null);
                      if (!dragged || dragged.status === col.status) return;
                      await updateTask(dragged.id, { status: col.status });
                    }}
                  >
                    <div className="flex items-center justify-between px-1">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                        {col.title}
                      </h3>
                      <span className="tabular-nums rounded-md bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--muted)]">
                        {colTasks.length}
                      </span>
                    </div>
                    {colTasks.map((task) => {
                      const proj = task.projectId ? projectMap.get(task.projectId) : null;
                      const overdue = isTaskOverdue(task, todayStr, nowMs);
                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={() => setDragTaskId(task.id)}
                          className="lh-card lh-card-hover space-y-2 p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openTaskEditor(task)}
                              className="text-left text-sm font-medium hover:text-[var(--primary)]"
                            >
                              {task.title}
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleTaskComplete(task)}
                              aria-label={task.status === 'done' ? 'Mở lại' : 'Hoàn thành'}
                              className={`lh-check-pop flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                                task.status === 'done'
                                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                  : 'border-[var(--border-strong)] bg-[var(--surface)]'
                              }`}
                            >
                              {task.status === 'done' ? <Check size={14} aria-hidden="true" /> : null}
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            <span className={`rounded px-1.5 py-0.5 ${PRIORITY_META[task.priority].badgeClass}`}>
                              {PRIORITY_META[task.priority].label}
                            </span>
                            {task.dueDate ? (
                              <span
                                className={`rounded px-1.5 py-0.5 ${
                                  overdue ? 'bg-[var(--danger-soft)] text-[var(--danger)]' : 'bg-[var(--surface-subtle)]'
                                }`}
                              >
                                {task.dueDate}
                              </span>
                            ) : null}
                            {proj ? (
                              <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5">
                                {proj.name}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center justify-end gap-1 pt-1">
                            {col.status !== 'in_progress' && col.status !== 'done' ? (
                              <button
                                type="button"
                                className="rounded-md border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--surface-subtle)]"
                                onClick={() => void updateTask(task.id, { status: 'in_progress' })}
                              >
                                Đang làm
                              </button>
                            ) : null}
                            {col.status !== 'done' ? (
                              <button
                                type="button"
                                className="rounded-md border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--surface-subtle)]"
                                onClick={() => void toggleTaskComplete(task)}
                              >
                                Xong
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredTasks.length === 0 ? (
                <div className="lh-card p-6 text-center text-sm text-[var(--muted)]">
                  Không có công việc nào trong mục này. Nhấn phím N hoặc &quot;Thêm công việc&quot; để tạo mới.
                </div>
              ) : (
                filteredTasks.map((task, idx) => {
                  const proj = task.projectId ? projectMap.get(task.projectId) : null;
                  const app = task.appId ? appMap.get(task.appId) : null;
                  const linkedDocs = taskDocsMap.get(task.id) ?? [];
                  const overdue = isTaskOverdue(task, todayStr, nowMs);
                  const subCount = task.subtasks?.length ?? 0;
                  const subDone = task.subtasks?.filter((s) => s.isCompleted).length ?? 0;
                  const selected = selectedIds.includes(task.id);

                  return (
                    <div
                      key={task.id}
                      className="lh-card lh-card-hover flex items-start justify-between gap-3 p-3.5"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {bulkMode ? (
                          <input
                            type="checkbox"
                            className="mt-1 h-5 w-5"
                            checked={selected}
                            onChange={(e) => {
                              setSelectedIds((prev) =>
                                e.target.checked ? [...prev, task.id] : prev.filter((id) => id !== task.id),
                              );
                            }}
                            aria-label={`Chọn ${task.title}`}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => void toggleTaskComplete(task)}
                            aria-label={
                              task.status === 'done'
                                ? `Mở lại ${task.title}`
                                : `Hoàn thành ${task.title}`
                            }
                            className={`lh-check-pop mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                              task.status === 'done'
                                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                : 'border-[var(--border-strong)] bg-[var(--surface)] hover:border-[var(--primary)]'
                            }`}
                          >
                            {task.status === 'done' ? <Check size={15} aria-hidden="true" /> : null}
                          </button>
                        )}

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => openTaskEditor(task)}
                            className={`text-left text-sm font-semibold hover:text-[var(--primary)] ${
                              task.status === 'done' ? 'line-through text-[var(--muted)]' : ''
                            }`}
                          >
                            {task.title}
                          </button>

                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                            <span className={`rounded-md px-2 py-0.5 font-medium ${PRIORITY_META[task.priority].badgeClass}`}>
                              {PRIORITY_META[task.priority].label}
                            </span>
                            {task.dueDate ? (
                              <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 ${
                                  overdue
                                    ? 'bg-[var(--danger-soft)] font-medium text-[var(--danger)]'
                                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                                }`}
                              >
                                <Calendar size={12} aria-hidden="true" />
                                {task.dueDate}
                                {task.dueTime ? ` ${task.dueTime}` : ''}
                              </span>
                            ) : null}
                            {proj ? (
                              <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--text-secondary)]">
                                {proj.name}
                              </span>
                            ) : null}
                            {app ? (
                              app.url ? (
                                <button
                                  type="button"
                                  onClick={() => launchAppUrl(app)}
                                  className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary)] hover:underline"
                                >
                                  <span>{app.name}</span>
                                  <ExternalLink size={10} aria-hidden="true" />
                                </button>
                              ) : (
                                <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary)]">
                                  {app.name}
                                </span>
                              )
                            ) : null}
                            {subCount > 0 ? (
                              <span className="tabular-nums rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--muted)]">
                                {subDone}/{subCount} bước
                              </span>
                            ) : null}
                            {task.reminderId ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary)]">
                                <Bell size={11} aria-hidden="true" />
                                Nhắc nhở
                              </span>
                            ) : null}
                            {linkedDocs.map((ld) => (
                              <button
                                key={ld.id}
                                type="button"
                                onClick={() => openDocument(ld)}
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary)] hover:border-[var(--primary)]"
                              >
                                <FileText size={11} aria-hidden="true" />
                                <span className="max-w-[140px] truncate">{ld.title}</span>
                                <ExternalLink size={10} aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                          onClick={() => void handleMoveOrder(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Đưa lên trên"
                        >
                          <ArrowUp size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                          onClick={() => void handleMoveOrder(idx, 1)}
                          disabled={idx === filteredTasks.length - 1}
                          aria-label="Đưa xuống dưới"
                        >
                          <ArrowDown size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                          onClick={() => openTaskEditor(task)}
                          aria-label={`Sửa ${task.title}`}
                        >
                          <Edit3 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Task Editor / Creator Modal */}
      <ModalDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={editingTask ? 'Chi tiết công việc' : 'Tạo công việc mới'}
      >
        <form onSubmit={(e) => void handleSaveTask(e)} className="space-y-3.5">
          <div>
            <label htmlFor="task-title" className="mb-1 block text-xs font-medium">
              Tiêu đề
            </label>
            <input
              id="task-title"
              type="text"
              required
              className="lh-input"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="task-desc" className="mb-1 block text-xs font-medium">
              Ghi chú chi tiết
            </label>
            <textarea
              id="task-desc"
              rows={2}
              className="lh-input min-h-[72px]"
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-status" className="mb-1 block text-xs font-medium">
                Trạng thái
              </label>
              <select
                id="task-status"
                className="lh-input"
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as TaskStatus)}
              >
                <option value="inbox">Inbox</option>
                <option value="todo">Cần làm</option>
                <option value="in_progress">Đang làm</option>
                <option value="done">Hoàn thành</option>
                <option value="archived">Lưu trữ</option>
              </select>
            </div>
            <div>
              <label htmlFor="task-priority" className="mb-1 block text-xs font-medium">
                Mức ưu tiên
              </label>
              <select
                id="task-priority"
                className="lh-input"
                value={formPriority}
                onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
              >
                <option value="low">Thấp</option>
                <option value="normal">Bình thường</option>
                <option value="high">Cao</option>
                <option value="urgent">Khẩn cấp</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="task-project" className="mb-1 block text-xs font-medium">
                Dự án
              </label>
              <select
                id="task-project"
                className="lh-input"
                value={formProjectId}
                onChange={(e) => setFormProjectId(e.target.value)}
              >
                <option value="">Không có</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="task-area" className="mb-1 block text-xs font-medium">
                Lĩnh vực
              </label>
              <select
                id="task-area"
                className="lh-input"
                value={formAreaId}
                onChange={(e) => setFormAreaId(e.target.value)}
              >
                <option value="">Tự động</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="task-app" className="mb-1 block text-xs font-medium">
                Ứng dụng
              </label>
              <select
                id="task-app"
                className="lh-input"
                value={formAppId}
                onChange={(e) => setFormAppId(e.target.value)}
              >
                <option value="">Không gắn</option>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="task-due-date" className="mb-1 block text-xs font-medium">
                Ngày hạn
              </label>
              <input
                id="task-due-date"
                type="date"
                className="lh-input"
                value={formDueDate}
                onChange={(e) => setFormDueDate(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="task-due-time" className="mb-1 block text-xs font-medium">
                Giờ
              </label>
              <input
                id="task-due-time"
                type="time"
                className="lh-input"
                value={formDueTime}
                onChange={(e) => setFormDueTime(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="task-est" className="mb-1 block text-xs font-medium">
                Ước lượng (phút)
              </label>
              <input
                id="task-est"
                type="number"
                min={1}
                max={480}
                className="lh-input"
                value={formEstimatedMinutes}
                onChange={(e) => setFormEstimatedMinutes(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-recurrence" className="mb-1 block text-xs font-medium">
                Lặp lại
              </label>
              <select
                id="task-recurrence"
                className="lh-input"
                value={formRecurrence}
                onChange={(e) => setFormRecurrence(e.target.value as TaskRecurrenceKind)}
              >
                <option value="none">Không lặp</option>
                <option value="daily">Hằng ngày</option>
                <option value="weekdays">Ngày làm việc (T2-T6)</option>
                <option value="weekly">Hằng tuần</option>
                <option value="interval_days">Cách ngày</option>
                <option value="monthly_day">Hằng tháng</option>
              </select>
            </div>
            <div>
              <label htmlFor="task-remind-before" className="mb-1 block text-xs font-medium">
                Nhắc trước (phút)
              </label>
              <input
                id="task-remind-before"
                type="number"
                min={0}
                max={1440}
                placeholder="0, 15, 30..."
                className="lh-input"
                value={formRemindBefore}
                onChange={(e) => setFormRemindBefore(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label htmlFor="task-tags" className="mb-1 block text-xs font-medium">
              Thẻ (phân tách dấu phẩy)
            </label>
            <input
              id="task-tags"
              type="text"
              className="lh-input"
              placeholder="ielts, hsk, bai-tap"
              value={formTagsText}
              onChange={(e) => setFormTagsText(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex min-h-[36px] items-center gap-2">
              <input
                type="checkbox"
                checked={formSyncReminder}
                onChange={(e) => setFormSyncReminder(e.target.checked)}
              />
              <span>Đồng bộ nhắc nhở Web Push</span>
            </label>
            <label className="inline-flex min-h-[36px] items-center gap-2">
              <input
                type="checkbox"
                checked={formSyncCalendar}
                onChange={(e) => setFormSyncCalendar(e.target.checked)}
                disabled={!formDueDate}
              />
              <span>Đưa lên lịch</span>
            </label>
          </div>

          <div className="lh-surface-subtle space-y-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Tài liệu liên kết ({formDocumentIds.length})</span>
              {activeDocs.length === 0 ? (
                <span className="text-[11px] text-[var(--muted)]">Chưa có tài liệu trong thư viện</span>
              ) : null}
            </div>
            {formDocumentIds.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {formDocumentIds.map((docId) => {
                  const doc = activeDocMap.get(docId);
                  if (!doc) return null;
                  return (
                    <div
                      key={docId}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => openDocument(doc)}
                        className="inline-flex items-center gap-1 font-medium text-[var(--primary)] hover:underline"
                      >
                        <FileText size={12} aria-hidden="true" />
                        <span>{doc.title}</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFormDocumentIds((prev) => prev.filter((id) => id !== docId))
                        }
                        aria-label={`Gỡ tài liệu ${doc.title}`}
                        className="text-[var(--muted)] hover:text-[var(--danger)]"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
            {activeDocs.length > 0 ? (
              <select
                value=""
                aria-label="Gắn tài liệu vào công việc"
                className="lh-input min-h-[38px] text-xs"
                onChange={(e) => {
                  const chosen = e.target.value;
                  if (chosen && !formDocumentIds.includes(chosen)) {
                    setFormDocumentIds((prev) => [...prev, chosen]);
                  }
                }}
              >
                <option value="">+ Gắn tài liệu từ Tài liệu cá nhân...</option>
                {activeDocs
                  .filter((d) => !formDocumentIds.includes(d.id))
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
              </select>
            ) : null}
          </div>

          {editingTask ? (
            <div className="lh-surface-subtle space-y-2 p-3">
              <div className="text-xs font-semibold">Các bước nhỏ (Subtasks)</div>
              {(editingTask.subtasks ?? []).map((sub) => (
                <div key={sub.id} className="flex items-center justify-between gap-2 text-sm">
                  <label className="flex flex-1 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={sub.isCompleted}
                      onChange={() => void handleToggleSubtask(sub.id, sub.isCompleted)}
                    />
                    <span className={sub.isCompleted ? 'line-through text-[var(--muted)]' : ''}>
                      {sub.title}
                    </span>
                  </label>
                  <button
                    type="button"
                    className="text-xs text-[var(--danger)]"
                    onClick={async () => {
                      await apiFetch(`/api/subtasks/${sub.id}`, { method: 'DELETE' });
                      setEditingTask((prev) =>
                        prev
                          ? { ...prev, subtasks: (prev.subtasks ?? []).filter((s) => s.id !== sub.id) }
                          : prev,
                      );
                      await refreshAll();
                    }}
                    aria-label="Xóa bước nhỏ"
                  >
                    Xóa
                  </button>
                </div>
              ))}
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  className="lh-input min-h-[38px] flex-1 text-sm"
                  placeholder="Thêm bước nhỏ..."
                  value={newSubtaskTitle}
                  onChange={(e) => setNewSubtaskTitle(e.target.value)}
                />
                <button
                  type="button"
                  className="lh-btn-secondary min-h-[38px] px-3 text-xs"
                  onClick={() => void handleAddSubtask()}
                >
                  Thêm bước
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {editingTask ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="lh-btn-secondary min-h-[40px] px-3 text-xs"
                  onClick={() => void handleStartFocusForTask(editingTask)}
                >
                  <Clock size={14} aria-hidden="true" />
                  <span>Tập trung ngay</span>
                </button>
                <button
                  type="button"
                  className="lh-btn-secondary min-h-[40px] px-3 text-xs"
                  onClick={async () => {
                    await apiFetch(`/api/tasks/${editingTask.id}/duplicate`, { method: 'POST' });
                    setCreateOpen(false);
                    await refreshAll();
                  }}
                >
                  <Copy size={14} aria-hidden="true" />
                  <span>Nhân bản</span>
                </button>
                <button
                  type="button"
                  className="lh-btn-secondary min-h-[40px] px-3 text-xs text-[var(--danger)]"
                  onClick={async () => {
                    await deleteTask(editingTask.id);
                    setCreateOpen(false);
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>Xóa</span>
                </button>
              </div>
            ) : (
              <span />
            )}

            <button type="submit" className="lh-btn-primary" disabled={savingTask}>
              {savingTask ? 'Đang lưu...' : editingTask ? 'Lưu thay đổi' : 'Tạo công việc'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* New Project Modal */}
      <ModalDialog
        open={projectModalOpen}
        onOpenChange={setProjectModalOpen}
        title="Tạo dự án mới"
      >
        <form onSubmit={(e) => void handleCreateProject(e)} className="space-y-3">
          <div>
            <label htmlFor="proj-name" className="mb-1 block text-xs font-medium">
              Tên dự án
            </label>
            <input
              id="proj-name"
              type="text"
              required
              className="lh-input"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="proj-desc" className="mb-1 block text-xs font-medium">
              Mô tả mục tiêu
            </label>
            <input
              id="proj-desc"
              type="text"
              className="lh-input"
              value={newProjectDesc}
              onChange={(e) => setNewProjectDesc(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="proj-area" className="mb-1 block text-xs font-medium">
                Lĩnh vực
              </label>
              <select
                id="proj-area"
                className="lh-input"
                value={newProjectAreaId}
                onChange={(e) => setNewProjectAreaId(e.target.value)}
              >
                <option value="">Không có</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="proj-app" className="mb-1 block text-xs font-medium">
                Ứng dụng liên kết
              </label>
              <select
                id="proj-app"
                className="lh-input"
                value={newProjectAppId}
                onChange={(e) => setNewProjectAppId(e.target.value)}
              >
                <option value="">Không gắn</option>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <IconColorPicker
            idPrefix="proj-form"
            iconValue={newProjectIcon}
            color={newProjectColor}
            previewLabel={newProjectName || 'Dự án mới'}
            onChangeIcon={setNewProjectIcon}
            onChangeColor={setNewProjectColor}
          />
          <div className="flex justify-end pt-2">
            <button type="submit" className="lh-btn-primary">
              Lưu dự án
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Area Modal with shared IconColorPicker */}
      <ModalDialog
        open={areaModalOpen}
        onOpenChange={setAreaModalOpen}
        title={editingAreaId ? 'Chỉnh sửa lĩnh vực' : 'Tùy chỉnh lĩnh vực mới'}
      >
        <form onSubmit={(e) => void handleCreateArea(e)} className="space-y-3">
          <div>
            <label htmlFor="area-modal-name" className="mb-1 block text-xs font-medium">
              Tên lĩnh vực
            </label>
            <input
              id="area-modal-name"
              type="text"
              required
              className="lh-input"
              value={newAreaName}
              onChange={(e) => setNewAreaName(e.target.value)}
            />
          </div>
          <IconColorPicker
            idPrefix="area-form"
            iconValue={newAreaIcon}
            color={newAreaColor}
            previewLabel={newAreaName || 'Lĩnh vực'}
            onChangeIcon={setNewAreaIcon}
            onChangeColor={setNewAreaColor}
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="lh-btn-secondary"
              onClick={() => setAreaModalOpen(false)}
            >
              Hủy
            </button>
            <button type="submit" className="lh-btn-primary">
              Lưu lĩnh vực
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
