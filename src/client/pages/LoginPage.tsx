import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, LogIn } from 'lucide-react';
import { ApiError, apiFetch } from '../lib/apiClient';
import { useAppState, type AuthUser } from '../context/AppStateContext';

interface AuthStatusResponse {
  accessKeyEnabled: boolean;
  googleOAuthEnabled: boolean;
  devLoginEnabled: boolean;
  environment: string;
}

function getSafeSsoNextPath(): string | null {
  const raw = new URLSearchParams(window.location.search).get('next')?.trim() ?? '';
  if (/^\/api\/ai-cockpit\/sso-start(\?[^#]*)?$/.test(raw)) {
    return raw;
  }
  return null;
}

export function LoginPage() {
  const { setAuthenticatedUser, refreshAll } = useAppState();
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [accessKey, setAccessKey] = useState('');
  const [showAccessKey, setShowAccessKey] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [pairCode, setPairCode] = useState('');
  const [deviceLabel, setDeviceLabel] = useState('iPhone PWA');
  const [showPairForm, setShowPairForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    const oauthError = new URLSearchParams(window.location.search).get('error');
    if (!oauthError) return null;
    if (oauthError === 'access_denied') {
      return 'Bạn đã hủy quyền đăng nhập Google.';
    }
    return `Đăng nhập không thành công (${oauthError}).`;
  });

  useEffect(() => {
    void apiFetch<AuthStatusResponse>('/api/auth/status', { cache: 'no-store' })
      .then((res) => setStatus(res))
      .catch(() =>
        setStatus({
          accessKeyEnabled: false,
          googleOAuthEnabled: false,
          devLoginEnabled: false,
          environment: 'production',
        }),
      );
  }, []);

  async function handleAccessKeyLogin(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = accessKey.trim();
    if (!trimmed) {
      setErrorMsg('Vui lòng nhập mã truy cập cá nhân.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/access-key', {
        method: 'POST',
        json: {
          accessKey: trimmed,
          rememberDevice,
        },
      });
      setAccessKey('');
      const ssoNext = getSafeSsoNextPath();
      if (ssoNext) {
        window.location.assign(ssoNext);
        return;
      }
      setAuthenticatedUser(res.user);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Đăng nhập thất bại. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDevLogin() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/dev-login', { method: 'POST' });
      const ssoNext = getSafeSsoNextPath();
      if (ssoNext) {
        window.location.assign(ssoNext);
        return;
      }
      setAuthenticatedUser(res.user);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Đăng nhập cục bộ thất bại.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRedeemPairCode(e: React.FormEvent) {
    e.preventDefault();
    if (!pairCode.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/pair/redeem', {
        method: 'POST',
        json: { code: pairCode.trim(), deviceLabel: deviceLabel.trim() || 'iPhone PWA' },
      });
      const ssoNext = getSafeSsoNextPath();
      if (ssoNext) {
        window.location.assign(ssoNext);
        return;
      }
      setAuthenticatedUser(res.user);
      await refreshAll();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Mã liên kết không hợp lệ hoặc đã hết hạn.',
      );
    } finally {
      setBusy(false);
    }
  }

  const noAuthConfigured =
    status !== null &&
    !status.accessKeyEnabled &&
    !status.googleOAuthEnabled &&
    !status.devLoginEnabled;

  return (
    <div className="lh-fade-in flex min-h-[100dvh] items-center justify-center bg-[var(--bg)] px-4 py-10">
      <div className="lh-card w-full max-w-sm p-6 sm:p-8">
        <div className="flex items-center gap-3.5">
          <img src="/icons/logo.svg" alt="LifeHub" width={42} height={42} className="rounded-xl" />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text)]">LifeHub</h1>
            <p className="text-sm text-[var(--muted)]">Trung tâm ứng dụng và nhắc nhở cá nhân</p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleAccessKeyLogin(e)}
          className="mt-7 space-y-4"
          autoComplete="on"
        >
          {/* Hidden owner username anchors iOS Keychain and browser password managers to this origin */}
          <input
            type="text"
            name="username"
            value="lifehub-owner"
            readOnly
            tabIndex={-1}
            autoComplete="username"
            aria-hidden="true"
            className="sr-only"
          />

          <div className="space-y-1.5">
            <label
              htmlFor="lifehub-access-key"
              className="block text-sm font-medium text-[var(--text)]"
            >
              Mã truy cập cá nhân
            </label>
            <div className="relative">
              <input
                id="lifehub-access-key"
                name="password"
                type={showAccessKey ? 'text' : 'password'}
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value)}
                placeholder="Nhập mã truy cập của bạn"
                autoComplete="current-password"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={busy || noAuthConfigured}
                className="lh-input pr-12"
              />
              <button
                type="button"
                onClick={() => setShowAccessKey((prev) => !prev)}
                aria-label={showAccessKey ? 'Ẩn mã truy cập' : 'Hiện mã truy cập'}
                aria-pressed={showAccessKey}
                className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
              >
                {showAccessKey ? (
                  <EyeOff size={18} aria-hidden="true" />
                ) : (
                  <Eye size={18} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={rememberDevice}
              onChange={(e) => setRememberDevice(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--primary)]"
            />
            <span>Duy trì đăng nhập trên thiết bị này</span>
          </label>

          <button
            type="submit"
            className="lh-btn-primary w-full"
            disabled={busy || noAuthConfigured}
          >
            <Lock size={16} aria-hidden="true" />
            <span>{busy ? 'Đang xác thực...' : 'Đăng nhập'}</span>
          </button>
        </form>

        {noAuthConfigured ? (
          <p
            className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]"
            role="status"
          >
            Mã truy cập cá nhân chưa được khởi tạo trên máy chủ. Hãy chạy lệnh{' '}
            <code className="font-mono text-[var(--text)]">npm run auth:setup-key</code> trong
            terminal để thiết lập.
          </p>
        ) : null}

        {errorMsg ? (
          <p
            className="mt-4 rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-sm text-[var(--danger)]"
            role="alert"
          >
            {errorMsg}
          </p>
        ) : null}

        {status?.devLoginEnabled || status?.googleOAuthEnabled ? (
          <div className="mt-4 space-y-2.5 border-t border-[var(--border)] pt-4">
            {status.googleOAuthEnabled ? (
              <a href="/api/auth/google/start" className="lh-btn-secondary w-full no-underline">
                <LogIn size={16} aria-hidden="true" />
                <span>Đăng nhập bằng Google</span>
              </a>
            ) : null}

            {status.devLoginEnabled ? (
              <button
                type="button"
                className="lh-btn-secondary w-full"
                disabled={busy}
                onClick={() => void handleDevLogin()}
              >
                <LogIn size={16} aria-hidden="true" />
                <span>Đăng nhập phiên phát triển (Localhost)</span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <button
            type="button"
            className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
            onClick={() => setShowPairForm((prev) => !prev)}
            aria-expanded={showPairForm}
          >
            <KeyRound size={15} aria-hidden="true" />
            <span>Liên kết nhanh bằng mã từ thiết bị khác</span>
          </button>

          {showPairForm ? (
            <form onSubmit={(e) => void handleRedeemPairCode(e)} className="mt-3 space-y-3">
              <p className="text-xs text-[var(--muted)]">
                Mở LifeHub trên thiết bị đã đăng nhập, vào Cài đặt để tạo mã liên kết dùng một lần
                có hiệu lực 120 giây.
              </p>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Mã liên kết
                <input
                  type="text"
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value)}
                  placeholder="ABCD-2345"
                  className="lh-input mt-1 uppercase tracking-wider"
                  autoComplete="one-time-code"
                />
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Tên thiết bị
                <input
                  type="text"
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  className="lh-input mt-1"
                />
              </label>
              <button type="submit" className="lh-btn-primary w-full" disabled={busy}>
                Xác nhận liên kết
              </button>
            </form>
          ) : null}
        </div>
      </div>
    </div>
  );
}
