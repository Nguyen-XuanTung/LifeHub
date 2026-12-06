import { ExternalLink } from 'lucide-react';
import type { Application, ApplicationShortcut } from '@shared/domain/types';
import { isValidSafeWebUrl, resolveShortcutTargetUrl } from '@shared/domain/validation';
import { apiFetch } from '../lib/apiClient';
import { ModalDialog } from './ModalDialog';

export function launchAppUrl(
  app: Application,
  shortcut?: ApplicationShortcut,
  onAfterRecord?: () => void,
): boolean {
  const target = shortcut
    ? resolveShortcutTargetUrl(app.url, shortcut.pathOrUrl)
    : app.url && isValidSafeWebUrl(app.url, true)
      ? app.url
      : null;

  if (!target) return false;

  let launchTarget = target;
  const isAiCockpit =
    app.catalogKey === 'aicockpit' || target.startsWith('https://ai-cockpit.hanpath.workers.dev');
  if (isAiCockpit) {
    try {
      const parsed = new URL(target);
      const rel = `${parsed.pathname}${parsed.search}` || '/';
      launchTarget = `/api/ai-cockpit/sso-start?returnPath=${encodeURIComponent(rel)}`;
    } catch {
      launchTarget = '/api/ai-cockpit/sso-start?returnPath=%2F';
    }
  }

  // Record launch asynchronously with keepalive so iOS PWA switching to Safari retains telemetry
  if (navigator.onLine) {
    void apiFetch(`/api/apps/${encodeURIComponent(app.id)}/launch`, {
      method: 'POST',
      keepalive: true,
      json: { shortcutId: shortcut?.id ?? null },
    })
      .then(() => onAfterRecord?.())
      .catch(() => undefined);
  }

  const opened = window.open(launchTarget, '_blank', 'noopener,noreferrer');
  if (!opened) {
    const a = document.createElement('a');
    a.href = launchTarget;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  }
  return true;
}

export function ShortcutPickerDialog({
  app,
  open,
  onOpenChange,
  onConfigureUrl,
  onAfterLaunch,
}: {
  app: Application | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfigureUrl: (app: Application) => void;
  onAfterLaunch?: () => void;
}) {
  if (!app) return null;

  const hasUrl = Boolean(app.url && isValidSafeWebUrl(app.url, true));
  const shortcuts = app.shortcuts ?? [];

  return (
    <ModalDialog
      open={open}
      onOpenChange={onOpenChange}
      title={app.name}
      description={
        hasUrl
          ? 'Chọn lối tắt để mở nhanh hoặc truy cập trang chính.'
          : 'Ứng dụng này chưa cấu hình URL production.'
      }
    >
      {!hasUrl ? (
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            Vui lòng nhập URL hợp lệ cho {app.name} trước khi mở website.
          </p>
          <button
            type="button"
            className="lh-btn-primary w-full"
            onClick={() => {
              onOpenChange(false);
              onConfigureUrl(app);
            }}
          >
            Nhập URL ngay
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <button
            type="button"
            className="lh-btn-primary w-full justify-between"
            onClick={() => {
              launchAppUrl(app, undefined, onAfterLaunch);
              onOpenChange(false);
            }}
          >
            <span>Mở trang chính</span>
            <ExternalLink size={16} aria-hidden="true" />
          </button>

          {shortcuts.length > 0 ? (
            <div className="pt-2">
              <p className="mb-2 text-xs font-medium text-[var(--muted)]">Lối tắt nhanh</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {shortcuts.map((sc) => {
                  const target = resolveShortcutTargetUrl(app.url, sc.pathOrUrl);
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      disabled={!target}
                      className="lh-btn-secondary justify-between text-left"
                      onClick={() => {
                        launchAppUrl(app, sc, onAfterLaunch);
                        onOpenChange(false);
                      }}
                    >
                      <span className="truncate">{sc.label}</span>
                      <ExternalLink size={14} className="shrink-0 text-[var(--muted)]" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </ModalDialog>
  );
}
