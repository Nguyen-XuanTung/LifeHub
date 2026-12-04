import React, { useEffect, useState } from 'react';
import { KeyRound, LogIn, ShieldCheck } from 'lucide-react';
import { ApiError, apiFetch } from '../lib/apiClient';
import { useAppState, type AuthUser } from '../context/AppStateContext';

interface AuthStatusResponse {
  googleOAuthEnabled: boolean;
  devLoginEnabled: boolean;
  environment: string;
}

export function LoginPage() {
  const { setAuthenticatedUser, refreshAll } = useAppState();
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [pairCode, setPairCode] = useState('');
  const [deviceLabel, setDeviceLabel] = useState('iPhone PWA');
  const [showPairForm, setShowPairForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() => {
    const oauthError = new URLSearchParams(window.location.search).get('error');
    if (!oauthError) return null;
    if (oauthError === 'access_denied') {
      return 'Bạn đã hủy hoặc từ chối quyền đăng nhập Google.';
    }
    return `Đăng nhập Google không thành công (${oauthError}).`;
  });

  useEffect(() => {
    void apiFetch<AuthStatusResponse>('/api/auth/status', { cache: 'no-store' })
      .then((res) => setStatus(res))
      .catch(() => setStatus({ googleOAuthEnabled: false, devLoginEnabled: false, environment: 'production' }));
  }, []);

  async function handleDevLogin() {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/dev-login', { method: 'POST' });
      setAuthenticatedUser(res.user);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Đăng nhập cục bộ thất bại');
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
      setAuthenticatedUser(res.user);
      await refreshAll();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Mã liên kết không hợp lệ hoặc đã hết hạn');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lh-fade-in flex min-h-[100dvh] items-center justify-center bg-[var(--bg)] px-4 py-10">
      <div className="lh-card w-full max-w-md p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <img src="/icons/logo.svg" alt="" width={40} height={40} className="rounded-xl" />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text)]">LifeHub</h1>
            <p className="text-sm text-[var(--muted)]">Trung tâm ứng dụng và nhắc nhở cá nhân</p>
          </div>
        </div>

        <div className="mt-6 space-y-3">
          {status?.googleOAuthEnabled ? (
            <a
              href="/api/auth/google/start"
              className="lh-btn-primary w-full no-underline"
            >
              <LogIn size={18} aria-hidden="true" />
              <span>Đăng nhập bằng Google</span>
            </a>
          ) : (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5 text-sm text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 font-medium text-[var(--text)]">
                <ShieldCheck size={16} className="text-[var(--primary)]" aria-hidden="true" />
                <span>Chưa cấu hình Google OAuth trên môi trường này</span>
              </div>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Trong môi trường production, hãy thiết lập GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET và OWNER_EMAIL bằng Wrangler secret.
              </p>
            </div>
          )}

          {status?.devLoginEnabled ? (
            <button
              type="button"
              className="lh-btn-primary w-full"
              disabled={busy}
              onClick={() => void handleDevLogin()}
            >
              <LogIn size={18} aria-hidden="true" />
              <span>Đăng nhập phiên phát triển (Localhost)</span>
            </button>
          ) : null}

          <button
            type="button"
            className="lh-btn-secondary w-full"
            onClick={() => setShowPairForm((prev) => !prev)}
            aria-expanded={showPairForm}
          >
            <KeyRound size={17} aria-hidden="true" />
            <span>Đăng nhập bằng mã liên kết thiết bị (iPhone PWA)</span>
          </button>
        </div>

        {showPairForm ? (
          <form onSubmit={(e) => void handleRedeemPairCode(e)} className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
            <p className="text-xs text-[var(--muted)]">
              Mở LifeHub trên máy tính hoặc Safari đã đăng nhập, vào Cài đặt để tạo mã liên kết dùng một lần (hiệu lực 120 giây).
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

        {errorMsg ? (
          <p className="mt-4 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]" role="alert">
            {errorMsg}
          </p>
        ) : null}
      </div>
    </div>
  );
}
