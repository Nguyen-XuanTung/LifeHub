import React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckSquare,
  Code2,
  FileText,
  Gauge,
  Grid2X2,
  Home,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  WifiOff,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { CommandPalette } from './CommandPalette';
import { QuickCaptureDialog } from './QuickCaptureDialog';

const MOBILE_NAV = [
  { to: '/', label: 'Hôm nay', icon: Home },
  { to: '/apps', label: 'Ứng dụng', icon: Grid2X2 },
  { to: '/documents', label: 'Tài liệu', icon: FileText },
  { to: '/tasks', label: 'Công việc', icon: CheckSquare },
  { to: '/calendar', label: 'Lịch', icon: CalendarDays },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    isOnline,
    isSyncing,
    pendingOutboxCount,
    settings,
    isDark,
    conflicts,
    updateAvailable,
    updateDismissed,
    updateStatus,
    applyAppUpdate,
    dismissUpdateBanner,
    resolveConflictKeepServer,
    setThemePreference,
    refreshAll,
    setQuickCaptureOpen,
    setCommandPaletteOpen,
  } = useAppState();

  const devCenterVisible = settings?.developerCenterEnabled ?? false;

  const desktopNav = [
    ...MOBILE_NAV,
    { to: '/ai-cockpit', label: 'AI Cockpit', icon: Gauge },
    { to: '/analytics', label: 'Thống kê', icon: BarChart3 },
    ...(devCenterVisible ? [{ to: '/developer', label: 'Phát triển', icon: Code2 }] : []),
    { to: '/settings', label: 'Cài đặt', icon: Settings },
  ];

  const pageTitleMap: Record<string, string> = {
    '/': 'Hôm nay',
    '/apps': 'Ứng dụng',
    '/documents': 'Tài liệu',
    '/tasks': 'Công việc và dự án',
    '/calendar': 'Lịch và mục tiêu',
    '/ai-cockpit': 'AI Cockpit',
    '/analytics': 'Thống kê và tập trung',
    '/settings': 'Cài đặt',
    '/developer': 'Trung tâm phát triển',
  };
  const currentTitle = pageTitleMap[location.pathname] ?? 'LifeHub';

  return (
    <div className="flex min-h-[100dvh] bg-[var(--bg)] text-[var(--text)]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--border)] lg:bg-[var(--surface)]">
        <div className="flex items-center gap-3 px-5 py-5">
          <img src="/icons/logo.svg" alt="" width={32} height={32} className="rounded-lg" />
          <div>
            <div className="text-base font-bold tracking-tight">LifeHub</div>
            <div className="text-xs text-[var(--muted)]">Hệ sinh thái cá nhân</div>
          </div>
        </div>

        <div className="space-y-2 px-3 pb-3">
          <button
            type="button"
            className="lh-btn-primary w-full justify-center"
            onClick={() => setQuickCaptureOpen(true)}
          >
            <Plus size={16} aria-hidden="true" />
            <span>Thêm công việc</span>
          </button>
          <button
            type="button"
            className="lh-btn-secondary w-full justify-between px-3 text-xs text-[var(--muted)]"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Tìm kiếm và điều hướng nhanh"
          >
            <span className="inline-flex items-center gap-2">
              <Search size={14} aria-hidden="true" />
              <span>Tìm kiếm nhanh</span>
            </span>
            <kbd className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px]">Ctrl+K</kbd>
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-1" aria-label="Điều hướng chính">
          {desktopNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                  }`
                }
              >
                <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-[var(--border)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="flex items-center gap-1.5">
              {isOnline ? (
                <>
                  <span className="h-2 w-2 rounded-full bg-[var(--success)]" aria-hidden="true" />
                  <span>Trực tuyến</span>
                </>
              ) : (
                <>
                  <WifiOff size={14} className="text-[var(--warning)]" aria-hidden="true" />
                  <span>Ngoại tuyến</span>
                </>
              )}
            </span>
            {pendingOutboxCount > 0 ? (
              <span className="tabular-nums font-medium text-[var(--warning)]">
                {pendingOutboxCount} chờ đồng bộ
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className="lh-btn-secondary flex-1 justify-center"
              onClick={() => void setThemePreference(isDark ? 'light' : 'dark')}
              aria-label={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            >
              {isDark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
              <span>{isDark ? 'Sáng' : 'Tối'}</span>
            </button>
            <button
              type="button"
              className="lh-btn-secondary touch-target px-3"
              onClick={() => void refreshAll()}
              aria-label="Đồng bộ ngay"
              disabled={!isOnline || isSyncing}
            >
              <RefreshCw
                size={16}
                className={isSyncing ? 'animate-spin' : ''}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header
          className="sticky top-0 z-30 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 py-2.5 backdrop-blur-sm lg:hidden"
          style={{ paddingTop: 'calc(10px + var(--safe-top))' }}
        >
          <div className="flex items-center gap-2.5">
            <img src="/icons/logo.svg" alt="" width={26} height={26} className="rounded-md" />
            <span className="text-base font-semibold tracking-tight">{currentTitle}</span>
          </div>
          <div className="flex items-center gap-1">
            {!isOnline ? (
              <span
                className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-1 text-xs font-medium text-[var(--warning)]"
                role="status"
              >
                <WifiOff size={13} aria-hidden="true" />
                <span>Offline</span>
              </span>
            ) : null}
            <button
              type="button"
              className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Tìm kiếm nhanh"
            >
              <Search size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--primary)] hover:bg-[var(--primary-soft)]"
              onClick={() => setQuickCaptureOpen(true)}
              aria-label="Thêm công việc nhanh"
            >
              <Plus size={19} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              onClick={() => void setThemePreference(isDark ? 'light' : 'dark')}
              aria-label={isDark ? 'Chuyển giao diện sáng' : 'Chuyển giao diện tối'}
            >
              {isDark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              onClick={() => navigate('/ai-cockpit')}
              aria-label="AI Cockpit"
            >
              <Gauge size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              onClick={() => navigate('/settings')}
              aria-label="Cài đặt"
            >
              <Settings size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Update & Sync Banners */}
        {updateAvailable && !updateDismissed ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--primary-soft)] px-4 py-2 text-sm"
            role="status"
          >
            <span className="font-medium text-[var(--primary)]">Đã có phiên bản mới</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                onClick={dismissUpdateBanner}
                disabled={updateStatus === 'updating'}
              >
                Để sau
              </button>
              <button
                type="button"
                className="lh-btn-primary min-h-[34px] px-3 text-xs"
                onClick={applyAppUpdate}
                disabled={updateStatus === 'updating' || !isOnline}
              >
                {updateStatus === 'updating' ? 'Đang cập nhật...' : 'Cập nhật và mở lại'}
              </button>
            </div>
          </div>
        ) : null}

        {conflicts.length > 0 ? (
          <div className="border-b border-[var(--border)] bg-[var(--warning-soft)] px-4 py-3 text-sm text-[var(--warning)]">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  Có {conflicts.length} thay đổi ngoại tuyến xung đột với bản mới hơn trên máy chủ.
                </span>
              </div>
              <button
                type="button"
                className="lh-btn-secondary min-h-[36px] px-3 text-xs"
                onClick={() => void resolveConflictKeepServer(conflicts[0]!.mutationId)}
              >
                Dùng bản mới từ máy chủ
              </button>
            </div>
          </div>
        ) : null}

        <main
          className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 pb-24 sm:px-6 lg:py-6 lg:pb-8"
          style={{ paddingBottom: 'calc(84px + var(--safe-bottom))' }}
        >
          {children}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-sm lg:hidden"
          style={{ paddingBottom: 'var(--safe-bottom)' }}
          aria-label="Điều hướng chính trên điện thoại"
        >
          <div className="grid grid-cols-5">
            {MOBILE_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                      isActive ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
                    }`
                  }
                >
                  <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>
      </div>
      <QuickCaptureDialog />
      <CommandPalette />
    </div>
  );
}
