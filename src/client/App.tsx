import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { AppStateProvider, useAppState } from './context/AppStateContext';
import { LoginPage } from './pages/LoginPage';
import { TodayPage } from './pages/TodayPage';

const AppsPage = lazy(() => import('./pages/AppsPage').then((m) => ({ default: m.AppsPage })));
const DocumentsPage = lazy(() =>
  import('./pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage })),
);
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const CalendarPage = lazy(() =>
  import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })),
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const DeveloperPage = lazy(() =>
  import('./pages/DeveloperPage').then((m) => ({ default: m.DeveloperPage })),
);
const NotificationHandoffPage = lazy(() =>
  import('./pages/NotificationHandoffPage').then((m) => ({ default: m.NotificationHandoffPage })),
);
const AiCockpitPage = lazy(() =>
  import('./pages/AiCockpitPage').then((m) => ({ default: m.AiCockpitPage })),
);

function RouteFallback() {
  return <div className="p-6 text-sm text-[var(--muted)]">Đang tải màn hình...</div>;
}

function AuthenticatedRoutes() {
  const { user, authChecked } = useAppState();

  if (!authChecked) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--bg)] text-sm text-[var(--muted)]">
        Đang khởi tạo LifeHub...
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <AppShell>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/apps" element={<AppsPage />} />
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/developer" element={<DeveloperPage />} />
          <Route path="/ai-cockpit" element={<AiCockpitPage />} />
          <Route path="/open/reminder/:occurrenceId" element={<NotificationHandoffPage />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppStateProvider>
        <AuthenticatedRoutes />
      </AppStateProvider>
    </BrowserRouter>
  );
}
