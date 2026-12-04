import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Application,
  ApplicationShortcut,
  Area,
  CalendarEvent,
  Category,
  FocusSession,
  Goal,
  Project,
  Reminder,
  ReminderOccurrence,
  SyncConflict,
  SyncMutation,
  Task,
  ThemeMode,
  UserSettings,
} from '@shared/domain/types';
import { ApiError, apiFetch } from '../lib/apiClient';
import { APP_BUILD_INFO, fetchLatestBuildInfo } from '../lib/buildInfo';
import {
  clearAllLocalData,
  loadOfflineSnapshot,
  offlineDb,
  saveOfflineSnapshot,
} from '../lib/offlineDb';
import {
  AUTO_UPDATE_STORAGE_KEY,
  canTriggerAutoReload,
  isSafeToAutoApplyUpdate,
  markAutoReloadAttempt,
  registerLifeHubServiceWorker,
} from '../lib/pwa';

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'updating'
  | 'offline'
  | 'error';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  sessionId?: string;
}

interface AppStateContextValue {
  user: AuthUser | null;
  authChecked: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  pendingOutboxCount: number;
  lastSyncedAt: string | null;
  conflicts: SyncConflict[];
  waitingSw: ServiceWorker | null;
  appVersion: string;
  appBuiltAt: string;
  latestVersion: string | null;
  updateStatus: AppUpdateStatus;
  lastUpdateCheckAt: string | null;
  updateAvailable: boolean;
  updateDismissed: boolean;
  autoUpdateWhenSafe: boolean;
  categories: Category[];
  apps: Application[];
  reminders: Reminder[];
  occurrences: ReminderOccurrence[];
  events: CalendarEvent[];
  goals: Goal[];
  focusSessions: FocusSession[];
  areas: Area[];
  projects: Project[];
  tasks: Task[];
  settings: UserSettings | null;
  isDark: boolean;
  quickCaptureOpen: boolean;
  setQuickCaptureOpen: (open: boolean) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  refreshAll: () => Promise<void>;
  enqueueOfflineMutation: (mutation: Omit<SyncMutation, 'mutationId' | 'clientTimestamp'>) => Promise<void>;
  createTask: (input: {
    title: string;
    description?: string;
    status?: Task['status'];
    priority?: Task['priority'];
    projectId?: string | null;
    areaId?: string | null;
    appId?: string | null;
    dueDate?: string | null;
    dueTime?: string | null;
    estimatedMinutes?: number | null;
    recurrenceKind?: Task['recurrenceKind'];
    recurrenceWeekdays?: number[];
    recurrenceIntervalDays?: number | null;
    remindBeforeMinutes?: number | null;
    tags?: string[];
    createReminder?: boolean;
    createCalendarEvent?: boolean;
    subtasks?: Array<{ title: string; isCompleted?: boolean }>;
  }) => Promise<Task | null>;
  updateTask: (taskId: string, patch: Partial<Task> & { syncReminder?: boolean; syncCalendarEvent?: boolean }) => Promise<Task | null>;
  toggleTaskComplete: (task: Task) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  flushOutbox: () => Promise<void>;
  resolveConflictKeepServer: (mutationId: string) => Promise<void>;
  applyWaitingSw: () => void;
  applyAppUpdate: () => void;
  checkForUpdates: (options?: { manual?: boolean; allowAutoApply?: boolean }) => Promise<void>;
  dismissUpdateBanner: () => void;
  setAutoUpdateWhenSafe: (enabled: boolean) => void;
  setThemePreference: (theme: ThemeMode) => Promise<void>;
  logout: () => Promise<void>;
  setAuthenticatedUser: (u: AuthUser | null) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

function resolveIsDark(theme: ThemeMode): boolean {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  return theme === 'dark' || (theme === 'system' && prefersDark);
}

function applyThemeToDocument(theme: ThemeMode): boolean {
  const root = document.documentElement;
  const useDark = resolveIsDark(theme);
  root.classList.toggle('dark', useDark);
  try {
    localStorage.setItem('lh_theme', theme);
  } catch {
    // Ignore storage restriction
  }
  return useDark;
}

const initialCachedTheme = (() => {
  try {
    const saved = localStorage.getItem('lh_theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // Ignore
  }
  return null;
})();
if (initialCachedTheme && typeof document !== 'undefined') {
  applyThemeToDocument(initialCachedTheme);
}

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [waitingSw, setWaitingSw] = useState<ServiceWorker | null>(null);
  const [latestVersion, setLatestVersion] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus>('idle');
  const [lastUpdateCheckAt, setLastUpdateCheckAt] = useState<string | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [autoUpdateWhenSafe, setAutoUpdateWhenSafeState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(AUTO_UPDATE_STORAGE_KEY);
      if (saved === 'false') return false;
    } catch {
      // Ignore storage restriction
    }
    return true;
  });

  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const waitingSwRef = useRef<ServiceWorker | null>(null);
  const lastCheckMsRef = useRef<number>(0);
  const reloadingRef = useRef<boolean>(false);
  const pendingOutboxRef = useRef<number>(0);
  const autoUpdateRef = useRef<boolean>(autoUpdateWhenSafe);

  const [categories, setCategories] = useState<Category[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [occurrences, setOccurrences] = useState<ReminderOccurrence[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  );
  const themeGenRef = useRef(0);

  const attachShortcutsToApps = useCallback(
    (appList: Application[], shortcutList: ApplicationShortcut[]): Application[] => {
      const map = new Map<string, ApplicationShortcut[]>();
      for (const sc of shortcutList) {
        const list = map.get(sc.appId) ?? [];
        list.push(sc);
        map.set(sc.appId, list);
      }
      return appList.map((a) => ({
        ...a,
        shortcuts: a.shortcuts ?? map.get(a.id) ?? [],
      }));
    },
    [],
  );

  const hydrateFromOfflineCache = useCallback(async () => {
    const snap = await loadOfflineSnapshot();
    setCategories(snap.categories);
    setApps(attachShortcutsToApps(snap.applications, snap.shortcuts));
    setReminders(snap.reminders);
    setEvents(snap.calendarEvents);
    setGoals(snap.goals);
    setAreas(snap.areas);
    setProjects(snap.projects);
    setTasks(snap.tasks);
    if (snap.settings) {
      setSettings(snap.settings);
      setIsDark(applyThemeToDocument(snap.settings.theme));
    }
    setLastSyncedAt(snap.lastSyncedAt);
    const count = await offlineDb.outbox.count();
    setPendingOutboxCount(count);
  }, [attachShortcutsToApps]);

  const flushOutbox = useCallback(async () => {
    if (!navigator.onLine) return;
    const queued = await offlineDb.outbox.orderBy('id').toArray();
    if (queued.length === 0) {
      setPendingOutboxCount(0);
      return;
    }

    try {
      const res = await apiFetch<{ appliedIds: string[]; conflicts: SyncConflict[] }>(
        '/api/sync/push',
        {
          method: 'POST',
          json: {
            mutations: queued.map((q) => ({
              mutationId: q.mutationId,
              entityType: q.entityType,
              operation: q.operation,
              entityId: q.entityId,
              baseVersion: q.baseVersion,
              payload: q.payload,
              clientTimestamp: q.clientTimestamp,
            })),
          },
        },
      );

      const appliedSet = new Set(res.appliedIds);
      const idsToDelete = queued.filter((q) => appliedSet.has(q.mutationId)).map((q) => q.id!);
      if (idsToDelete.length > 0) {
        await offlineDb.outbox.bulkDelete(idsToDelete);
      }
      if (res.conflicts.length > 0) {
        setConflicts(res.conflicts);
      }
      setPendingOutboxCount(await offlineDb.outbox.count());
    } catch {
      // Retain outbox for next reconnect
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!navigator.onLine) {
      await hydrateFromOfflineCache();
      return;
    }

    setIsSyncing(true);
    const themeGen = themeGenRef.current;
    try {
      await flushOutbox();

      const [pullRes, remRes, focusRes] = await Promise.all([
        apiFetch<{
          serverTimestamp: string;
          settings: UserSettings;
          categories: Category[];
          applications: Application[];
          shortcuts: ApplicationShortcut[];
          reminders: Reminder[];
          calendarEvents: CalendarEvent[];
          goals: Goal[];
          areas: Area[];
          projects: Project[];
          tasks: Task[];
        }>('/api/sync/pull'),
        apiFetch<{ reminders: Reminder[]; occurrences: ReminderOccurrence[] }>('/api/reminders'),
        apiFetch<{ sessions: FocusSession[] }>('/api/focus/sessions'),
      ]);

      const appsWithShortcuts = attachShortcutsToApps(pullRes.applications, pullRes.shortcuts);
      setCategories(pullRes.categories);
      setApps(appsWithShortcuts);
      setReminders(remRes.reminders);
      setOccurrences(remRes.occurrences);
      setEvents(pullRes.calendarEvents);
      setGoals(pullRes.goals);
      setAreas(pullRes.areas ?? []);
      setProjects(pullRes.projects ?? []);
      setTasks(pullRes.tasks ?? []);
      setFocusSessions(focusRes.sessions);
      if (themeGen === themeGenRef.current) {
        setSettings(pullRes.settings);
        setIsDark(applyThemeToDocument(pullRes.settings.theme));
      }
      setLastSyncedAt(pullRes.serverTimestamp);

      await saveOfflineSnapshot({
        categories: pullRes.categories,
        applications: appsWithShortcuts,
        shortcuts: pullRes.shortcuts,
        reminders: remRes.reminders,
        calendarEvents: pullRes.calendarEvents,
        goals: pullRes.goals,
        areas: pullRes.areas ?? [],
        projects: pullRes.projects ?? [],
        tasks: pullRes.tasks ?? [],
        settings: pullRes.settings,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        await clearAllLocalData();
      } else {
        await hydrateFromOfflineCache();
      }
    } finally {
      setIsSyncing(false);
    }
  }, [attachShortcutsToApps, flushOutbox, hydrateFromOfflineCache]);

  const enqueueOfflineMutation = useCallback(
    async (mutation: Omit<SyncMutation, 'mutationId' | 'clientTimestamp'>) => {
      const record: SyncMutation = {
        ...mutation,
        mutationId: crypto.randomUUID(),
        clientTimestamp: new Date().toISOString(),
      };
      await offlineDb.outbox.add(record);
      setPendingOutboxCount(await offlineDb.outbox.count());

      if (mutation.entityType === 'application' && mutation.operation === 'upsert') {
        setApps((prev) =>
          prev.map((a) => (a.id === mutation.entityId ? { ...a, ...mutation.payload } : a)),
        );
      } else if (mutation.entityType === 'task') {
        if (mutation.operation === 'delete') {
          setTasks((prev) => prev.filter((t) => t.id !== mutation.entityId));
          await offlineDb.tasks.delete(mutation.entityId);
        } else {
          setTasks((prev) => {
            const exists = prev.some((t) => t.id === mutation.entityId);
            if (exists) {
              return prev.map((t) =>
                t.id === mutation.entityId ? ({ ...t, ...mutation.payload } as Task) : t,
              );
            }
            return [mutation.payload as unknown as Task, ...prev];
          });
        }
      }
    },
    [],
  );

  const createTask: AppStateContextValue['createTask'] = useCallback(
    async (input) => {
      if (navigator.onLine) {
        try {
          const res = await apiFetch<{ task: Task }>('/api/tasks', {
            method: 'POST',
            json: input,
          });
          setTasks((prev) => [res.task, ...prev.filter((t) => t.id !== res.task.id)]);
          await offlineDb.tasks.put(res.task);
          if (input.createReminder || input.createCalendarEvent) {
            await refreshAll();
          }
          return res.task;
        } catch (err) {
          if (err instanceof ApiError) throw err;
        }
      }

      const nowIso = new Date().toISOString();
      const id = crypto.randomUUID();
      const offlineTask: Task = {
        id,
        userId: user?.id ?? 'offline',
        projectId: input.projectId ?? null,
        areaId: input.areaId ?? null,
        appId: input.appId ?? null,
        shortcutId: null,
        reminderId: null,
        calendarEventId: null,
        title: input.title,
        description: input.description ?? '',
        status: input.status ?? 'todo',
        priority: input.priority ?? 'normal',
        startDate: null,
        dueDate: input.dueDate ?? null,
        dueTime: input.dueTime ?? null,
        deadlineUtc: null,
        estimatedMinutes: input.estimatedMinutes ?? null,
        recurrenceKind: input.recurrenceKind ?? 'none',
        recurrenceWeekdays: input.recurrenceWeekdays ?? [],
        recurrenceIntervalDays: input.recurrenceIntervalDays ?? null,
        remindBeforeMinutes: input.remindBeforeMinutes ?? null,
        tags: input.tags ?? [],
        sortOrder: 100,
        completedAt: null,
        version: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
        subtasks: [],
      };
      await offlineDb.tasks.put(offlineTask);
      await enqueueOfflineMutation({
        entityType: 'task',
        operation: 'upsert',
        entityId: id,
        baseVersion: null,
        payload: offlineTask as unknown as Record<string, unknown>,
      });
      return offlineTask;
    },
    [enqueueOfflineMutation, refreshAll, user?.id],
  );

  const updateTask: AppStateContextValue['updateTask'] = useCallback(
    async (taskId, patch) => {
      const existing = tasks.find((t) => t.id === taskId);
      if (navigator.onLine) {
        try {
          const res = await apiFetch<{ task: Task }>(`/api/tasks/${taskId}`, {
            method: 'PATCH',
            json: patch,
          });
          setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
          await offlineDb.tasks.put(res.task);
          if (patch.syncReminder || patch.syncCalendarEvent) {
            await refreshAll();
          }
          return res.task;
        } catch (err) {
          if (err instanceof ApiError) throw err;
        }
      }

      if (!existing) return null;
      const merged: Task = { ...existing, ...patch, updatedAt: new Date().toISOString() };
      await offlineDb.tasks.put(merged);
      await enqueueOfflineMutation({
        entityType: 'task',
        operation: 'upsert',
        entityId: taskId,
        baseVersion: existing.version,
        payload: patch as Record<string, unknown>,
      });
      return merged;
    },
    [enqueueOfflineMutation, refreshAll, tasks],
  );

  const toggleTaskComplete: AppStateContextValue['toggleTaskComplete'] = useCallback(
    async (task) => {
      if (navigator.onLine) {
        if (task.status === 'done') {
          const res = await apiFetch<{ task: Task }>(`/api/tasks/${task.id}/reopen`, {
            method: 'POST',
          });
          setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
          await offlineDb.tasks.put(res.task);
        } else {
          const res = await apiFetch<{ task: Task; advancedRecurring: boolean }>(
            `/api/tasks/${task.id}/complete`,
            { method: 'POST' },
          );
          setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
          await offlineDb.tasks.put(res.task);
        }
        if (task.reminderId || task.calendarEventId) {
          await refreshAll();
        }
        return;
      }

      const nextStatus: Task['status'] = task.status === 'done' ? 'todo' : 'done';
      const updated: Task = {
        ...task,
        status: nextStatus,
        completedAt: nextStatus === 'done' ? new Date().toISOString() : null,
        updatedAt: new Date().toISOString(),
      };
      await offlineDb.tasks.put(updated);
      await enqueueOfflineMutation({
        entityType: 'task',
        operation: 'upsert',
        entityId: task.id,
        baseVersion: task.version,
        payload: { status: nextStatus },
      });
    },
    [enqueueOfflineMutation, refreshAll],
  );

  const deleteTask: AppStateContextValue['deleteTask'] = useCallback(
    async (taskId) => {
      if (navigator.onLine) {
        try {
          await apiFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
          setTasks((prev) => prev.filter((t) => t.id !== taskId));
          await offlineDb.tasks.delete(taskId);
          return;
        } catch (err) {
          if (err instanceof ApiError) throw err;
        }
      }

      const existing = tasks.find((t) => t.id === taskId);
      await enqueueOfflineMutation({
        entityType: 'task',
        operation: 'delete',
        entityId: taskId,
        baseVersion: existing?.version ?? null,
        payload: {},
      });
    },
    [enqueueOfflineMutation, tasks],
  );

  const resolveConflictKeepServer = useCallback(
    async (mutationId: string) => {
      const target = await offlineDb.outbox.where('mutationId').equals(mutationId).first();
      if (target?.id !== undefined) {
        await offlineDb.outbox.delete(target.id);
      }
      setConflicts((prev) => prev.filter((c) => c.mutationId !== mutationId));
      setPendingOutboxCount(await offlineDb.outbox.count());
      await refreshAll();
    },
    [refreshAll],
  );

  const setThemePreference = useCallback(async (theme: ThemeMode) => {
    themeGenRef.current += 1;
    setIsDark(applyThemeToDocument(theme));
    setSettings((prev) => (prev ? { ...prev, theme } : prev));
    if (navigator.onLine) {
      const res = await apiFetch<{ settings: UserSettings }>('/api/settings', {
        method: 'PATCH',
        json: { theme },
      });
      setSettings(res.settings);
      setIsDark(applyThemeToDocument(res.settings.theme));
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Still wipe local state
    }
    try {
      localStorage.removeItem('lh_theme');
    } catch {
      // Ignore
    }
    await clearAllLocalData();
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_PRIVATE_CACHE' });
    }
    setUser(null);
    setApps([]);
    setReminders([]);
    setEvents([]);
    setGoals([]);
    setFocusSessions([]);
    setAreas([]);
    setProjects([]);
    setTasks([]);
  }, []);

  useEffect(() => {
    pendingOutboxRef.current = pendingOutboxCount;
  }, [pendingOutboxCount]);

  useEffect(() => {
    autoUpdateRef.current = autoUpdateWhenSafe;
  }, [autoUpdateWhenSafe]);

  const setAutoUpdateWhenSafe = useCallback((enabled: boolean) => {
    setAutoUpdateWhenSafeState(enabled);
    autoUpdateRef.current = enabled;
    try {
      localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage restriction
    }
  }, []);

  const dismissUpdateBanner = useCallback(() => {
    setUpdateDismissed(true);
  }, []);

  const triggerReloadOnce = useCallback(() => {
    if (reloadingRef.current) return;
    reloadingRef.current = true;
    window.location.reload();
  }, []);

  const applyAppUpdate = useCallback(() => {
    if (!navigator.onLine) {
      setUpdateStatus('offline');
      return;
    }

    const targetVer = latestVersion ?? 'sw-update';
    markAutoReloadAttempt(targetVer, typeof sessionStorage !== 'undefined' ? sessionStorage : null);
    setUpdateStatus('updating');

    const activateWorker = (sw: ServiceWorker) => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('controllerchange', triggerReloadOnce, {
          once: true,
        });
      }
      sw.postMessage({ type: 'SKIP_WAITING' });
      waitingSwRef.current = null;
      setWaitingSw(null);
      window.setTimeout(triggerReloadOnce, 2500);
    };

    const readyWaiting = waitingSwRef.current ?? swRegRef.current?.waiting ?? null;
    if (readyWaiting) {
      activateWorker(readyWaiting);
      return;
    }

    const reg = swRegRef.current;
    if (reg) {
      void reg
        .update()
        .catch(() => undefined)
        .then(() => {
          if (reg.waiting) {
            activateWorker(reg.waiting);
          } else {
            triggerReloadOnce();
          }
        });
      return;
    }

    triggerReloadOnce();
  }, [latestVersion, triggerReloadOnce]);

  const applyWaitingSw = applyAppUpdate;

  const checkForUpdates = useCallback(
    async (options?: { manual?: boolean; allowAutoApply?: boolean }) => {
      const manual = options?.manual ?? false;
      const allowAutoApply = options?.allowAutoApply ?? false;

      if (!navigator.onLine) {
        setUpdateStatus('offline');
        return;
      }

      const nowMs = Date.now();
      if (!manual && nowMs - lastCheckMsRef.current < 30_000) {
        return;
      }
      lastCheckMsRef.current = nowMs;
      setUpdateStatus('checking');

      try {
        if (swRegRef.current) {
          await swRegRef.current.update().catch(() => undefined);
          if (swRegRef.current.waiting) {
            waitingSwRef.current = swRegRef.current.waiting;
            setWaitingSw(swRegRef.current.waiting);
          }
        }

        const remote = await fetchLatestBuildInfo();
        const checkedIso = new Date().toISOString();
        setLastUpdateCheckAt(checkedIso);

        const hasNewVersion =
          Boolean(waitingSwRef.current) ||
          Boolean(remote && remote.version && remote.version !== APP_BUILD_INFO.version);

        if (remote?.version) {
          setLatestVersion(remote.version);
        }

        if (hasNewVersion) {
          const targetVersion = remote?.version ?? 'sw-update';
          setUpdateStatus('available');
          if (manual) {
            setUpdateDismissed(false);
          }

          if (allowAutoApply && autoUpdateRef.current) {
            const activeEl = document.activeElement as HTMLElement | null;
            const activeTag = activeEl?.tagName?.toLowerCase() ?? '';
            const hasActiveFormInput =
              activeTag === 'input' ||
              activeTag === 'textarea' ||
              activeTag === 'select' ||
              Boolean(activeEl?.isContentEditable);
            const hasOpenDialog = Boolean(document.querySelector('[role="dialog"]'));
            const safe = isSafeToAutoApplyUpdate({
              isOnline: navigator.onLine,
              pendingOutboxCount: pendingOutboxRef.current,
              hasOpenDialog,
              hasActiveFormInput,
            });
            const storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
            if (safe && canTriggerAutoReload(targetVersion, storage)) {
              markAutoReloadAttempt(targetVersion, storage);
              if (waitingSwRef.current) {
                if ('serviceWorker' in navigator) {
                  navigator.serviceWorker.addEventListener('controllerchange', triggerReloadOnce, {
                    once: true,
                  });
                }
                waitingSwRef.current.postMessage({ type: 'SKIP_WAITING' });
                waitingSwRef.current = null;
                setWaitingSw(null);
                window.setTimeout(triggerReloadOnce, 2500);
              } else {
                triggerReloadOnce();
              }
            }
          }
        } else {
          setUpdateStatus('up-to-date');
        }
      } catch {
        setUpdateStatus('error');
      }
    },
    [triggerReloadOnce],
  );

  useEffect(() => {
    void registerLifeHubServiceWorker((sw) => {
      waitingSwRef.current = sw;
      setWaitingSw(sw);
      setUpdateStatus('available');
      setUpdateDismissed(false);
    }).then((reg) => {
      swRegRef.current = reg;
      void checkForUpdates({ allowAutoApply: true });
    });

    const handleOnline = () => {
      setIsOnline(true);
      void refreshAll();
      void checkForUpdates({ allowAutoApply: false });
    };
    const handleOffline = () => {
      setIsOnline(false);
      setUpdateStatus('offline');
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates({ allowAutoApply: true });
      }
    };
    const handlePageShow = (ev: PageTransitionEvent) => {
      if (ev.persisted) {
        void checkForUpdates({ allowAutoApply: true });
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }
      if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase() ?? '';
        const isEditable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          Boolean(target?.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          setQuickCaptureOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [checkForUpdates, refreshAll]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!navigator.onLine) {
        await hydrateFromOfflineCache();
        const snap = await loadOfflineSnapshot();
        if (active && snap.settings) {
          setUser({ id: snap.settings.userId, email: 'offline@local', displayName: 'Chế độ ngoại tuyến' });
        }
        if (active) setAuthChecked(true);
        return;
      }

      try {
        const res = await apiFetch<{ user: AuthUser }>('/api/auth/me');
        if (!active) return;
        setUser(res.user);
        setAuthChecked(true);
        await refreshAll();
      } catch {
        if (!active) return;
        setUser(null);
        setAuthChecked(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [hydrateFromOfflineCache, refreshAll]);

  const updateAvailable =
    Boolean(waitingSw) ||
    Boolean(latestVersion && latestVersion !== APP_BUILD_INFO.version);

  const value = useMemo<AppStateContextValue>(
    () => ({
      user,
      authChecked,
      isOnline,
      isSyncing,
      pendingOutboxCount,
      lastSyncedAt,
      conflicts,
      waitingSw,
      appVersion: APP_BUILD_INFO.version,
      appBuiltAt: APP_BUILD_INFO.builtAt,
      latestVersion,
      updateStatus,
      lastUpdateCheckAt,
      updateAvailable,
      updateDismissed,
      autoUpdateWhenSafe,
      categories,
      apps,
      reminders,
      occurrences,
      events,
      goals,
      focusSessions,
      areas,
      projects,
      tasks,
      settings,
      isDark,
      quickCaptureOpen,
      setQuickCaptureOpen,
      commandPaletteOpen,
      setCommandPaletteOpen,
      refreshAll,
      enqueueOfflineMutation,
      createTask,
      updateTask,
      toggleTaskComplete,
      deleteTask,
      flushOutbox,
      resolveConflictKeepServer,
      applyWaitingSw,
      applyAppUpdate,
      checkForUpdates,
      dismissUpdateBanner,
      setAutoUpdateWhenSafe,
      setThemePreference,
      logout,
      setAuthenticatedUser: setUser,
    }),
    [
      user,
      authChecked,
      isOnline,
      isSyncing,
      pendingOutboxCount,
      lastSyncedAt,
      conflicts,
      waitingSw,
      latestVersion,
      updateStatus,
      lastUpdateCheckAt,
      updateAvailable,
      updateDismissed,
      autoUpdateWhenSafe,
      categories,
      apps,
      reminders,
      occurrences,
      events,
      goals,
      focusSessions,
      areas,
      projects,
      tasks,
      settings,
      isDark,
      quickCaptureOpen,
      commandPaletteOpen,
      refreshAll,
      enqueueOfflineMutation,
      createTask,
      updateTask,
      toggleTaskComplete,
      deleteTask,
      flushOutbox,
      resolveConflictKeepServer,
      applyWaitingSw,
      applyAppUpdate,
      checkForUpdates,
      dismissUpdateBanner,
      setAutoUpdateWhenSafe,
      setThemePreference,
      logout,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider');
  return ctx;
}
