import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Application,
  ApplicationShortcut,
  CalendarEvent,
  Category,
  FocusSession,
  Goal,
  Reminder,
  ReminderOccurrence,
  SyncConflict,
  SyncMutation,
  ThemeMode,
  UserSettings,
} from '@shared/domain/types';
import { ApiError, apiFetch } from '../lib/apiClient';
import {
  clearAllLocalData,
  loadOfflineSnapshot,
  offlineDb,
  saveOfflineSnapshot,
} from '../lib/offlineDb';
import { registerLifeHubServiceWorker } from '../lib/pwa';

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
  categories: Category[];
  apps: Application[];
  reminders: Reminder[];
  occurrences: ReminderOccurrence[];
  events: CalendarEvent[];
  goals: Goal[];
  focusSessions: FocusSession[];
  settings: UserSettings | null;
  isDark: boolean;
  refreshAll: () => Promise<void>;
  enqueueOfflineMutation: (mutation: Omit<SyncMutation, 'mutationId' | 'clientTimestamp'>) => Promise<void>;
  flushOutbox: () => Promise<void>;
  resolveConflictKeepServer: (mutationId: string) => Promise<void>;
  applyWaitingSw: () => void;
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

  const [categories, setCategories] = useState<Category[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [occurrences, setOccurrences] = useState<ReminderOccurrence[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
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
      }
    },
    [],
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
  }, []);

  const applyWaitingSw = useCallback(() => {
    if (!waitingSw) return;
    waitingSw.postMessage({ type: 'SKIP_WAITING' });
    setWaitingSw(null);
    window.location.reload();
  }, [waitingSw]);

  useEffect(() => {
    void registerLifeHubServiceWorker((sw) => setWaitingSw(sw));

    const handleOnline = () => {
      setIsOnline(true);
      void refreshAll();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshAll]);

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
      categories,
      apps,
      reminders,
      occurrences,
      events,
      goals,
      focusSessions,
      settings,
      isDark,
      refreshAll,
      enqueueOfflineMutation,
      flushOutbox,
      resolveConflictKeepServer,
      applyWaitingSw,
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
      categories,
      apps,
      reminders,
      occurrences,
      events,
      goals,
      focusSessions,
      settings,
      isDark,
      refreshAll,
      enqueueOfflineMutation,
      flushOutbox,
      resolveConflictKeepServer,
      applyWaitingSw,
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
