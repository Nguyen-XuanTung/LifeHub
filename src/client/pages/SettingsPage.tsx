import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Code2,
  Download,
  FileText,
  KeyRound,
  LogOut,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { STARTER_APP_CATALOG } from '@shared/domain/starterCatalog';
import type { IntegrationConfig, PushSubscriptionSummary, ThemeMode } from '@shared/domain/types';
import { DocumentImportModal } from '../components/DocumentImportModal';
import { useAppState } from '../context/AppStateContext';
import { ApiError, apiFetch } from '../lib/apiClient';
import { detectPwaCapabilities, subscribePushFromUserGesture } from '../lib/pwa';

interface SessionItem {
  id: string;
  deviceLabel: string;
  lastSeenAt: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export function SettingsPage() {
  const {
    user,
    apps,
    settings,
    isOnline,
    lastSyncedAt,
    pendingOutboxCount,
    appVersion,
    appBuiltAt,
    latestVersion,
    updateStatus,
    lastUpdateCheckAt,
    updateAvailable,
    autoUpdateWhenSafe,
    setAutoUpdateWhenSafe,
    checkForUpdates,
    applyAppUpdate,
    setThemePreference,
    refreshAll,
    logout,
  } = useAppState();

  const [caps, setCaps] = useState(() => detectPwaCapabilities());
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionSummary[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationConfig[]>([]);

  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState(() =>
    /iPhone|iPad/i.test(navigator.userAgent) ? 'iPhone của tôi' : 'Trình duyệt máy tính',
  );

  const [pairCode, setPairCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [docImportOpen, setDocImportOpen] = useState(false);
  const [restoreCatalogMessage, setRestoreCatalogMessage] = useState<string | null>(null);
  const [restoringCatalog, setRestoringCatalog] = useState(false);
  const [integrationAppId, setIntegrationAppId] = useState('');
  const [integrationManifestUrl, setIntegrationManifestUrl] = useState('');
  const [generatedApiKey, setGeneratedApiKey] = useState<string | null>(null);

  const loadSettingsData = useCallback(async () => {
    try {
      const [vapidRes, subsRes, sessRes, intRes] = await Promise.all([
        apiFetch<{ configured: boolean; publicKey: string | null }>('/api/push/vapid-public-key'),
        apiFetch<{ subscriptions: PushSubscriptionSummary[] }>('/api/push/subscriptions'),
        apiFetch<{ sessions: SessionItem[] }>('/api/auth/sessions'),
        apiFetch<{ integrations: IntegrationConfig[] }>('/api/integrations'),
      ]);
      setCaps(detectPwaCapabilities());
      setVapidPublicKey(vapidRes.publicKey);
      setSubscriptions(subsRes.subscriptions);
      setSessions(sessRes.sessions);
      setIntegrations(intRes.integrations);
    } catch {
      // Offline or unavailable
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiFetch<{ configured: boolean; publicKey: string | null }>('/api/push/vapid-public-key'),
      apiFetch<{ subscriptions: PushSubscriptionSummary[] }>('/api/push/subscriptions'),
      apiFetch<{ sessions: SessionItem[] }>('/api/auth/sessions'),
      apiFetch<{ integrations: IntegrationConfig[] }>('/api/integrations'),
    ])
      .then(([vapidRes, subsRes, sessRes, intRes]) => {
        if (!active) return;
        setVapidPublicKey(vapidRes.publicKey);
        setSubscriptions(subsRes.subscriptions);
        setSessions(sessRes.sessions);
        setIntegrations(intRes.integrations);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function handleEnablePush() {
    setPushError(null);
    setPushMessage(null);
    if (!vapidPublicKey) {
      setPushError('Máy chủ chưa cấu hình VAPID public key.');
      return;
    }
    try {
      const sub = await subscribePushFromUserGesture(vapidPublicKey);
      await apiFetch('/api/push/subscriptions', {
        method: 'POST',
        json: {
          endpoint: sub.endpoint,
          keys: sub.keys,
          deviceName: deviceName.trim() || 'Thiết bị của tôi',
          isStandalone: caps.isStandalone,
        },
      });
      setPushMessage('Đã bật và lưu đăng ký Web Push cho thiết bị này.');
      await loadSettingsData();
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Không thể bật thông báo');
      setCaps(detectPwaCapabilities());
    }
  }

  async function handleSendTestPush() {
    setPushError(null);
    setPushMessage(null);
    try {
      const res = await apiFetch<{ results: Array<{ kind: string; status: number }> }>(
        '/api/push/test',
        { method: 'POST', json: {} },
      );
      const accepted = res.results.filter((r) => r.kind === 'accepted').length;
      setPushMessage(
        `Đã gửi yêu cầu tới nhà cung cấp push: ${accepted}/${res.results.length} thiết bị được chấp nhận.`,
      );
      await loadSettingsData();
    } catch (err) {
      setPushError(err instanceof ApiError ? err.message : 'Gửi thông báo kiểm tra thất bại');
    }
  }

  async function handleDeleteSubscription(id: string) {
    await apiFetch(`/api/push/subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadSettingsData();
  }

  async function handleUpdateSetting(patch: Record<string, unknown>) {
    await apiFetch('/api/settings', { method: 'PATCH', json: patch });
    await refreshAll();
  }

  async function handleCreatePairCode() {
    const res = await apiFetch<{ code: string; expiresAt: string }>('/api/auth/pair/create', {
      method: 'POST',
    });
    setPairCode(res);
  }

  async function handleRevokeSession(id: string) {
    await apiFetch(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadSettingsData();
  }

  async function handleExportBackup() {
    const data = await apiFetch<Record<string, unknown>>('/api/backup/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifehub-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupMessage(null);
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      const res = await apiFetch<{ restoredStatements: number }>('/api/backup/import', {
        method: 'POST',
        json: raw,
      });
      setBackupMessage(`Đã khôi phục thành công (${res.restoredStatements} mục).`);
      await refreshAll();
    } catch (err) {
      setBackupMessage(err instanceof ApiError ? err.message : 'Tệp sao lưu không hợp lệ');
    } finally {
      e.target.value = '';
    }
  }

  async function handleRestoreDefaultApps() {
    setRestoringCatalog(true);
    setRestoreCatalogMessage(null);
    try {
      const res = await apiFetch<{ restoredCount: number; linkedCount: number }>(
        '/api/apps/restore-defaults',
        { method: 'POST' },
      );
      await refreshAll();
      setRestoreCatalogMessage(
        res.restoredCount > 0
          ? `Đã khôi phục ${res.restoredCount} ứng dụng mặc định mà không làm mất tùy chỉnh của bạn.`
          : `Danh sách ${STARTER_APP_CATALOG.length} ứng dụng mặc định đã đầy đủ trong thư viện.`,
      );
    } catch (err) {
      setRestoreCatalogMessage(
        err instanceof ApiError ? err.message : 'Không thể khôi phục danh sách ứng dụng mặc định.',
      );
    } finally {
      setRestoringCatalog(false);
    }
  }

  async function handleRegisterIntegration(e: React.FormEvent) {
    e.preventDefault();
    if (!integrationAppId) return;
    const res = await apiFetch<{ apiKeyOnce: string }>('/api/integrations/register', {
      method: 'POST',
      json: {
        appId: integrationAppId,
        manifestUrl: integrationManifestUrl.trim() || null,
      },
    });
    setGeneratedApiKey(res.apiKeyOnce);
    await loadSettingsData();
  }

  return (
    <div className="lh-fade-in space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Cài đặt</h1>
          <p className="text-sm text-[var(--muted)]">
            Tài khoản: {user?.email ?? 'Chưa xác định'}
          </p>
        </div>
        <button type="button" className="lh-btn-secondary text-[var(--danger)]" onClick={() => void logout()}>
          <LogOut size={16} aria-hidden="true" />
          <span>Đăng xuất</span>
        </button>
      </div>

      {/* Web Push Notifications */}
      <section className="lh-card space-y-4 p-5" aria-labelledby="push-settings-heading">
        <div className="flex items-center gap-2">
          <Bell size={18} className="text-[var(--primary)]" aria-hidden="true" />
          <h2 id="push-settings-heading" className="text-base font-semibold">
            Thông báo Web Push (iPhone và máy tính)
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="lh-surface-subtle p-3 text-xs">
            <div className="text-[var(--muted)]">Chế độ PWA</div>
            <div className="mt-0.5 font-semibold">
              {caps.isStandalone ? 'Đã cài Màn hình chính' : 'Đang mở trong trình duyệt'}
            </div>
          </div>
          <div className="lh-surface-subtle p-3 text-xs">
            <div className="text-[var(--muted)]">Hỗ trợ Push API</div>
            <div className="mt-0.5 font-semibold">{caps.pushSupported ? 'Có hỗ trợ' : 'Không hỗ trợ'}</div>
          </div>
          <div className="lh-surface-subtle p-3 text-xs">
            <div className="text-[var(--muted)]">Quyền hiện tại</div>
            <div className="mt-0.5 font-semibold">{caps.permission}</div>
          </div>
          <div className="lh-surface-subtle p-3 text-xs">
            <div className="text-[var(--muted)]">VAPID máy chủ</div>
            <div className="mt-0.5 font-semibold">{vapidPublicKey ? 'Đã cấu hình' : 'Chưa cấu hình'}</div>
          </div>
        </div>

        {caps.isIosDevice && !caps.isStandalone ? (
          <div className="rounded-xl border border-[var(--warning)] bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning)]">
            Trên iPhone, Safari yêu cầu bạn nhấn Chia sẻ và chọn Thêm vào Màn hình chính, sau đó mở LifeHub từ biểu tượng mới để bật thông báo Web Push.
          </div>
        ) : null}

        {caps.permission === 'denied' ? (
          <div className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger)]">
            Quyền thông báo đang bị chặn. Trên iPhone: mở Cài đặt iOS, chọn Thông báo, tìm LifeHub và bật Cho phép thông báo. Trên máy tính: nhấn vào biểu tượng ổ khóa trên thanh địa chỉ để cấp lại quyền.
          </div>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="block flex-1 text-xs text-[var(--muted)]">
            Tên thiết bị khi đăng ký
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="lh-input mt-1"
            />
          </label>
          <button
            type="button"
            className="lh-btn-primary"
            disabled={!caps.pushSupported || !vapidPublicKey}
            onClick={() => void handleEnablePush()}
          >
            <Bell size={16} aria-hidden="true" />
            <span>Bật thông báo</span>
          </button>
          <button
            type="button"
            className="lh-btn-secondary"
            disabled={subscriptions.length === 0}
            onClick={() => void handleSendTestPush()}
          >
            <Send size={15} aria-hidden="true" />
            <span>Gửi thông báo kiểm tra</span>
          </button>
        </div>

        {pushMessage ? (
          <p className="text-xs font-medium text-[var(--primary)]" role="status">
            {pushMessage}
          </p>
        ) : null}
        {pushError ? (
          <p className="text-xs font-medium text-[var(--danger)]" role="alert">
            {pushError}
          </p>
        ) : null}

        {/* Registered Devices */}
        <div>
          <h3 className="mb-2 text-xs font-semibold text-[var(--muted)]">
            Thiết bị đã đăng ký ({subscriptions.length})
          </h3>
          {subscriptions.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Chưa có thiết bị nào đăng ký nhận thông báo.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
              {subscriptions.map((sub) => (
                <li key={sub.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-medium">
                      <Smartphone size={15} aria-hidden="true" />
                      <span>{sub.deviceName}</span>
                      <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--muted)]">
                        {sub.status}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--muted)]">
                      Đăng ký: {new Date(sub.createdAt).toLocaleString('vi-VN')}
                      {sub.lastSuccessAt ? `, thành công gần nhất: ${new Date(sub.lastSuccessAt).toLocaleString('vi-VN')}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSubscription(sub.id)}
                    aria-label={`Hủy đăng ký ${sub.deviceName}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Quiet Hours & Lockscreen Privacy */}
        {settings ? (
          <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={settings.quietHoursEnabled}
                  onChange={(e) => void handleUpdateSetting({ quietHoursEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                <span>Bật giờ yên tĩnh (Quiet hours)</span>
              </label>
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="time"
                  value={settings.quietHoursStart}
                  onChange={(e) => void handleUpdateSetting({ quietHoursStart: e.target.value })}
                  aria-label="Giờ bắt đầu yên tĩnh"
                  className="lh-input"
                />
                <span>đến</span>
                <input
                  type="time"
                  value={settings.quietHoursEnd}
                  onChange={(e) => void handleUpdateSetting({ quietHoursEnd: e.target.value })}
                  aria-label="Giờ kết thúc yên tĩnh"
                  className="lh-input"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-start gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={settings.lockscreenPrivacy}
                  onChange={(e) => void handleUpdateSetting({ lockscreenPrivacy: e.target.checked })}
                  className="mt-1 h-4 w-4 accent-[var(--primary)]"
                />
                <span>
                  Ẩn nội dung chi tiết trên màn hình khóa
                  <span className="block text-xs font-normal text-[var(--muted)]">
                    Thông báo chỉ hiển thị tiêu đề chung khi bật tùy chọn này.
                  </span>
                </span>
              </label>
            </div>
          </div>
        ) : null}
      </section>

      {/* Theme, Timezone, Developer Center */}
      {settings ? (
        <section className="lh-card space-y-4 p-5" aria-labelledby="general-settings-heading">
          <h2 id="general-settings-heading" className="text-base font-semibold">
            Giao diện và múi giờ
          </h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs text-[var(--muted)]">
              Chế độ màu
              <select
                value={settings.theme}
                onChange={(e) => void setThemePreference(e.target.value as ThemeMode)}
                className="lh-input mt-1"
              >
                <option value="system">Theo hệ thống</option>
                <option value="light">Sáng (Light)</option>
                <option value="dark">Tối (Dark)</option>
              </select>
            </label>

            <label className="block text-xs text-[var(--muted)]">
              Múi giờ mặc định
              <select
                value={settings.timezone}
                onChange={(e) => void handleUpdateSetting({ timezone: e.target.value })}
                className="lh-input mt-1"
              >
                <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh (GMT+7)</option>
                <option value="Asia/Tokyo">Asia/Tokyo (GMT+9)</option>
                <option value="UTC">UTC</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={settings.developerCenterEnabled}
                onChange={(e) => void handleUpdateSetting({ developerCenterEnabled: e.target.checked })}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>Hiển thị Trung tâm phát triển (Developer Center)</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Link to="/analytics" className="lh-btn-secondary min-h-[38px] px-3 text-xs no-underline">
                <BarChart3 size={14} aria-hidden="true" />
                <span>Tập trung và Thống kê</span>
              </Link>
              <Link to="/developer" className="lh-btn-secondary min-h-[38px] px-3 text-xs no-underline">
                <Code2 size={14} aria-hidden="true" />
                <span>Mở Developer Center</span>
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      {/* Sync, iPhone Pairing & Active Sessions */}
      <section className="lh-card space-y-4 p-5" aria-labelledby="sync-sessions-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield size={18} className="text-[var(--primary)]" aria-hidden="true" />
            <h2 id="sync-sessions-heading" className="text-base font-semibold">
              Đồng bộ và phiên đăng nhập
            </h2>
          </div>
          <button type="button" className="lh-btn-secondary min-h-[38px] px-3 text-xs" onClick={() => void refreshAll()}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>Đồng bộ ngay</span>
          </button>
        </div>

        <p className="text-xs text-[var(--muted)]">
          Đồng bộ gần nhất: {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('vi-VN') : 'Chưa có'}, hàng đợi ngoại tuyến: {pendingOutboxCount}
        </p>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">Liên kết nhanh iPhone PWA</div>
              <p className="text-xs text-[var(--muted)]">
                Tạo mã dùng một lần (hiệu lực 120 giây) để đăng nhập trực tiếp trong ứng dụng Màn hình chính trên iPhone.
              </p>
            </div>
            <button type="button" className="lh-btn-primary min-h-[40px] px-3.5 text-xs" onClick={() => void handleCreatePairCode()}>
              <KeyRound size={15} aria-hidden="true" />
              <span>Tạo mã liên kết</span>
            </button>
          </div>
          {pairCode ? (
            <div className="mt-3 rounded-lg border border-[var(--primary)] bg-[var(--surface)] px-4 py-2.5 text-center">
              <div className="tabular-nums text-xl font-bold tracking-widest text-[var(--primary)]">
                {pairCode.code}
              </div>
              <div className="text-xs text-[var(--muted)]">
                Hết hạn lúc {new Date(pairCode.expiresAt).toLocaleTimeString('vi-VN')}
              </div>
            </div>
          ) : null}
        </div>

        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
              <div>
                <div className="font-medium">
                  {s.deviceLabel} {s.isCurrent ? '(Phiên hiện tại)' : ''}
                </div>
                <div className="text-xs text-[var(--muted)]">
                  Tạo lúc: {new Date(s.createdAt).toLocaleString('vi-VN')}
                </div>
              </div>
              {!s.isCurrent ? (
                <button
                  type="button"
                  onClick={() => void handleRevokeSession(s.id)}
                  className="lh-btn-secondary min-h-[34px] px-2.5 text-xs text-[var(--danger)]"
                >
                  Thu hồi
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {/* App Updates (PWA Version Lifecycle) */}
      <section className="lh-card space-y-4 p-5" aria-labelledby="app-update-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="app-update-heading" className="text-base font-semibold">
              Cập nhật ứng dụng
            </h2>
            <p className="text-xs text-[var(--muted)]">
              Kiểm tra và áp dụng phiên bản LifeHub mới mà không cần xóa ứng dụng khỏi màn hình chính.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="lh-btn-secondary min-h-[38px] px-3 text-xs"
              disabled={!isOnline || updateStatus === 'checking' || updateStatus === 'updating'}
              onClick={() => void checkForUpdates({ manual: true, allowAutoApply: false })}
            >
              <RefreshCw
                size={14}
                className={updateStatus === 'checking' ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              <span>
                {updateStatus === 'checking' ? 'Đang kiểm tra...' : 'Kiểm tra cập nhật ngay'}
              </span>
            </button>
            {updateAvailable ? (
              <button
                type="button"
                className="lh-btn-primary min-h-[38px] px-3 text-xs"
                disabled={!isOnline || updateStatus === 'updating'}
                onClick={applyAppUpdate}
              >
                {updateStatus === 'updating' ? 'Đang cập nhật...' : 'Cập nhật và mở lại'}
              </button>
            ) : null}
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
            <dt className="text-[var(--muted)]">Phiên bản hiện tại</dt>
            <dd className="mt-1 font-mono text-sm font-semibold text-[var(--text)]" data-testid="app-current-version">
              {appVersion}
            </dd>
            <dd className="mt-0.5 text-[11px] text-[var(--muted)]">
              Build: {new Date(appBuiltAt).toLocaleString('vi-VN')}
            </dd>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
            <dt className="text-[var(--muted)]">Trạng thái cập nhật</dt>
            <dd className="mt-1 text-sm font-semibold text-[var(--text)]" data-testid="app-update-status">
              {updateAvailable
                ? `Đã có phiên bản mới${latestVersion ? ` (${latestVersion})` : ''}`
                : updateStatus === 'checking'
                  ? 'Đang kiểm tra...'
                  : updateStatus === 'updating'
                    ? 'Đang áp dụng bản mới...'
                    : updateStatus === 'offline'
                      ? 'Đang ngoại tuyến'
                      : updateStatus === 'error'
                        ? 'Chưa thể kiểm tra'
                        : 'Đang dùng phiên bản mới nhất'}
            </dd>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
            <dt className="text-[var(--muted)]">Kiểm tra gần nhất</dt>
            <dd className="mt-1 text-sm font-medium text-[var(--text)]">
              {lastUpdateCheckAt ? new Date(lastUpdateCheckAt).toLocaleString('vi-VN') : 'Chưa kiểm tra'}
            </dd>
          </div>
        </dl>

        <label className="flex items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={autoUpdateWhenSafe}
            onChange={(e) => setAutoUpdateWhenSafe(e.target.checked)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          <span>
            Tự động cập nhật khi an toàn
            <span className="block text-xs text-[var(--muted)]">
              Chỉ tự tải lại khi mở hoặc quay lại ứng dụng mà không có hộp thoại hay dữ liệu ngoại tuyến chưa đồng bộ.
            </span>
          </span>
        </label>
      </section>

      {/* Backup & Integrations */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="lh-card space-y-3 p-5" aria-labelledby="backup-heading">
          <h2 id="backup-heading" className="text-base font-semibold">
            Sao lưu và khôi phục dữ liệu
          </h2>
          <p className="text-xs text-[var(--muted)]">
            Xuất toàn bộ ứng dụng, tài liệu, bộ sưu tập, shortcut, lịch nhắc, sự kiện và mục tiêu ra tệp JSON chuẩn lifehub-backup/v1 hoặc khôi phục lại các website mặc định đã xóa.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="lh-btn-secondary" onClick={() => void handleExportBackup()}>
              <Download size={16} aria-hidden="true" />
              <span>Xuất bản sao lưu JSON</span>
            </button>
            <label className="lh-btn-secondary cursor-pointer">
              <Upload size={16} aria-hidden="true" />
              <span>Khôi phục từ JSON</span>
              <input type="file" accept="application/json" className="hidden" onChange={(e) => void handleImportBackup(e)} />
            </label>
            <button
              type="button"
              className="lh-btn-secondary"
              disabled={!isOnline}
              onClick={() => setDocImportOpen(true)}
            >
              <FileText size={15} aria-hidden="true" />
              <span>Nhập metadata Tài liệu</span>
            </button>
            <button
              type="button"
              className="lh-btn-secondary"
              disabled={!isOnline || restoringCatalog}
              onClick={() => void handleRestoreDefaultApps()}
            >
              <RefreshCw size={15} className={restoringCatalog ? 'animate-spin' : ''} aria-hidden="true" />
              <span>Khôi phục danh sách ứng dụng mặc định</span>
            </button>
          </div>
          {restoreCatalogMessage ? (
            <p className="text-xs font-medium text-[var(--primary)]" role="status">
              {restoreCatalogMessage}
            </p>
          ) : null}
          {backupMessage ? (
            <p className="text-xs font-medium text-[var(--primary)]" role="status">
              {backupMessage}
            </p>
          ) : null}
        </section>

        <section className="lh-card space-y-3 p-5" aria-labelledby="integrations-heading">
          <h2 id="integrations-heading" className="text-base font-semibold">
            Tích hợp ứng dụng (Level 2 & 3)
          </h2>
          <form onSubmit={(e) => void handleRegisterIntegration(e)} className="space-y-2.5">
            <select
              required
              value={integrationAppId}
              onChange={(e) => setIntegrationAppId(e.target.value)}
              aria-label="Chọn ứng dụng tích hợp"
              className="lh-input"
            >
              <option value="">Chọn ứng dụng...</option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <input
              type="url"
              value={integrationManifestUrl}
              onChange={(e) => setIntegrationManifestUrl(e.target.value)}
              placeholder="URL manifest (tùy chọn, HTTPS)"
              className="lh-input"
            />
            <button type="submit" className="lh-btn-secondary w-full">
              Tạo API key tích hợp
            </button>
          </form>
          {generatedApiKey ? (
            <div className="rounded-lg border border-[var(--primary)] bg-[var(--primary-soft)] p-3 text-xs">
              <div className="font-semibold text-[var(--primary)]">
                API key mới (chỉ hiển thị một lần):
              </div>
              <code className="mt-1 block break-all font-mono text-[var(--text)]">{generatedApiKey}</code>
            </div>
          ) : null}
          {integrations.length > 0 ? (
            <p className="text-xs text-[var(--muted)]">
              Đã cấu hình {integrations.length} tích hợp.
            </p>
          ) : null}
        </section>
      </div>
      <DocumentImportModal
        open={docImportOpen}
        onOpenChange={setDocImportOpen}
        onImported={(msg) => setBackupMessage(msg)}
      />
    </div>
  );
}
