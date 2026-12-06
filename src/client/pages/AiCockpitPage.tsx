import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Laptop,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Unlink,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { ApiError, apiFetch } from '../lib/apiClient';

interface QuotaGroupDto {
  id: string;
  quotaCategory: 'antigravity_quota' | 'google_ai_credits' | 'gemini_web' | 'gemini_api';
  groupKey: string;
  groupName: string;
  bucketId: string;
  bucketName: string;
  windowType: string;
  modelNames: string[];
  remainingPercent: number | null;
  remainingAmount: number | null;
  unit: string;
  resetAtUtc: string | null;
  availabilityStatus: string;
  dataSource: string;
  fetchedAt: string;
}

interface AccountDto {
  id: string;
  displayName: string;
  email: string | null;
  planTier: 'free' | 'paid' | 'pro' | 'ultra' | 'unknown';
  planSource?: string;
  connectionStatus: string;
  accountGroup: string;
  notes: string;
  isStale?: boolean;
  lastSyncedAt: string | null;
  lastLiveDataAt?: string | null;
  lastErrorMessage?: string | null;
  quotaGroups: QuotaGroupDto[];
}

interface OverviewDto {
  totalAccounts: number;
  planCounts: { ultra: number; pro: number; paid?: number; free: number; unknown: number };
  needsReauthCount: number;
  lowQuotaCount: number;
  exhaustedCount: number;
  staleAccountsCount: number;
  lastSyncedAt: string | null;
  companionOnline: boolean;
}

interface CompanionCommandDto {
  id: string;
  commandType: 'connect_google_account' | 'reauth_account' | 'refresh_now';
  targetAccountId: string | null;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'expired';
  statusMessage: string;
  resultAccountId: string | null;
  resultEmail: string | null;
  resultPlanTier: 'free' | 'paid' | 'pro' | 'ultra' | 'unknown' | null;
  errorCode: string | null;
}

const PLAN_LABELS: Record<string, string> = {
  ultra: 'Ultra',
  pro: 'Pro',
  paid: 'Trả phí',
  free: 'Free',
  unknown: 'Chưa rõ',
};

const PLAN_SOURCE_LABELS: Record<string, string> = {
  provider_verified: 'Xác minh từ Google ACP',
  inferred: 'Từ CLI',
  user_declared: 'Tự khai báo',
  unknown: 'Chưa rõ nguồn',
};

const STATUS_LABELS: Record<string, string> = {
  connected: 'Đang kết nối',
  stale: 'Dữ liệu cũ',
  switched_away: 'Đã chuyển tài khoản CLI',
  unlinked_cli: 'Chưa liên kết CLI',
  needs_reauth: 'Cần kết nối lại',
  error: 'Lỗi đồng bộ',
  offline: 'Ngoại tuyến',
  disconnected: 'Đã ngắt kết nối',
  manual_only: 'Thủ công',
  pending: 'Chờ đồng bộ',
};

const COMPANION_DOWNLOAD_URL = 'https://github.com/Nguyen-XuanTung/AI_Cockpit/releases/latest';

interface SnapshotDto {
  id: string;
  accountId: string;
  groupName: string;
  windowType: string;
  remainingPercent: number | null;
  resetObserved: boolean;
  capturedAt: string;
}

interface OverviewResponse {
  available: boolean;
  configured: boolean;
  reason?: string;
  dashboardUrl: string;
  overview?: OverviewDto;
  accounts?: AccountDto[];
}

function formatVnTime(isoUtc: string | null, timezone = 'Asia/Ho_Chi_Minh'): string {
  if (!isoUtc) return 'Chưa kích hoạt';
  const ms = Date.parse(isoUtc);
  if (!Number.isFinite(ms)) return 'Chưa kích hoạt';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

function formatCountdown(isoUtc: string | null): string {
  if (!isoUtc) return 'Chưa bắt đầu chu kỳ';
  const target = Date.parse(isoUtc);
  if (!Number.isFinite(target)) return 'Chưa xác định';
  const diff = target - Date.now();
  if (diff <= 0) return 'Đã qua mốc reset (chờ đồng bộ mới)';
  const mins = Math.floor(diff / 60_000);
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const remMins = mins % 60;
  if (days > 0) return hours > 0 ? `Còn ${days} ngày ${hours} giờ` : `Còn ${days} ngày`;
  if (hours > 0) return remMins > 0 ? `Còn ${hours} giờ ${remMins} phút` : `Còn ${hours} giờ`;
  return `Còn ${Math.max(1, remMins)} phút`;
}

export function AiCockpitPage() {
  const { settings } = useAppState();
  const timezone = settings?.timezone ?? 'Asia/Ho_Chi_Minh';

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [tab, setTab] = useState<'accounts' | 'history' | 'connections'>('accounts');
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [historySnapshots, setHistorySnapshots] = useState<SnapshotDto[]>([]);
  const [showManualForm, setShowManualForm] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [reconnectTarget, setReconnectTarget] = useState<AccountDto | null>(null);
  const [newName, setNewName] = useState('');
  const [newPlan, setNewPlan] = useState<'unknown' | 'free' | 'paid' | 'pro' | 'ultra'>('unknown');
  const [newGroup, setNewGroup] = useState('Cá nhân');
  const [pairCodeInfo, setPairCodeInfo] = useState<{ pairCode: string; expiresAt: string } | null>(null);
  const [copiedPair, setCopiedPair] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadCockpit = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiFetch<OverviewResponse>('/api/ai-cockpit/overview');
      setData(res);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Không thể tải dữ liệu AI Cockpit lúc này.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void apiFetch<OverviewResponse>('/api/ai-cockpit/overview')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) {
          setErrorMessage(
            err instanceof ApiError ? err.message : 'Không thể tải dữ liệu AI Cockpit.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (tab !== 'history' || !data?.available) return;
    let active = true;
    void apiFetch<{ snapshots: SnapshotDto[] }>('/api/ai-cockpit/history?range=7d')
      .then((res) => {
        if (active) setHistorySnapshots(res.snapshots);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [data?.available, tab]);

  const accounts = useMemo(() => data?.accounts ?? [], [data?.accounts]);
  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (planFilter !== 'all' && a.planTier !== planFilter) return false;
      if (q) {
        const hay = `${a.displayName} ${a.email ?? ''} ${a.accountGroup} ${a.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [accounts, planFilter, search]);

  function handleOpenFullDashboard() {
    setErrorMessage(null);
    window.open('/api/ai-cockpit/sso-start?returnPath=%2F', '_blank', 'noopener,noreferrer');
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await apiFetch('/api/ai-cockpit/accounts', {
        method: 'POST',
        json: {
          displayName: newName.trim(),
          planTier: newPlan,
          accountGroup: newGroup.trim() || 'Cá nhân',
        },
      });
      setNewName('');
      setStatusMessage('Đã thêm tài khoản mới. Mở Windows Companion để đăng nhập Google chính thức.');
      await loadCockpit();
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Không thể thêm tài khoản.');
    }
  }

  async function handleRefreshAccount(acc: AccountDto) {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (data?.overview?.companionOnline) {
        try {
          await apiFetch('/api/ai-cockpit/devices/commands', {
            method: 'POST',
            json: { commandType: 'refresh_now', targetAccountId: acc.id },
          });
          setStatusMessage(`Đã gửi lệnh làm mới ngay cho ${acc.displayName} tới Windows Companion.`);
          return;
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 409)) {
            throw err;
          }
        }
      }
      await apiFetch(`/api/ai-cockpit/accounts/${encodeURIComponent(acc.id)}/request-refresh`, {
        method: 'POST',
        json: {},
      });
      setStatusMessage(`Đã đánh dấu làm mới ${acc.displayName} cho lần đồng bộ tiếp theo.`);
      await loadCockpit();
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : `Không thể làm mới ${acc.displayName}.`);
    }
  }

  async function handleDeleteAccount(id: string, name: string) {
    setErrorMessage(null);
    try {
      await apiFetch(`/api/ai-cockpit/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setStatusMessage(`Đã gỡ liên kết ${name}.`);
      await loadCockpit();
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Không thể gỡ liên kết tài khoản.');
    }
  }

  async function handleCreateCompanionPairCode() {
    setErrorMessage(null);
    try {
      const res = await apiFetch<{ pairCode: string; expiresAt: string }>(
        '/api/ai-cockpit/devices/pair-code',
        { method: 'POST', json: {} },
      );
      setPairCodeInfo(res);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Không tạo được mã ghép nối.');
    }
  }

  async function handleCopyPairCode() {
    if (!pairCodeInfo) return;
    try {
      await navigator.clipboard.writeText(pairCodeInfo.pairCode);
      setCopiedPair(true);
      setTimeout(() => setCopiedPair(false), 2000);
    } catch {
      setCopiedPair(false);
    }
  }

  return (
    <div className="lh-fade-in space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Cockpit</h1>
          <p className="text-sm text-[var(--muted)]">
            Theo dõi hạn mức Antigravity, thời điểm reset và trạng thái các tài khoản Google AI của bạn.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="lh-btn-secondary"
            onClick={() => void loadCockpit()}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          {data?.available ? (
            <button
              type="button"
              className="lh-btn-primary"
              onClick={() => {
                setReconnectTarget(null);
                setConnectModalOpen(true);
              }}
            >
              <Plus size={15} aria-hidden="true" />
              <span>Thêm tài khoản Google</span>
            </button>
          ) : null}
          <button
            type="button"
            className="lh-btn-secondary"
            onClick={() => void handleOpenFullDashboard()}
          >
            <ExternalLink size={15} aria-hidden="true" />
            <span>Mở dashboard đầy đủ</span>
          </button>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-3.5 text-sm text-[var(--danger)]"
        >
          {errorMessage}
        </div>
      ) : null}

      {statusMessage ? (
        <div
          role="status"
          className="rounded-xl border border-[var(--primary)] bg-[var(--primary-soft)] p-3.5 text-sm text-[var(--primary)]"
        >
          {statusMessage}
        </div>
      ) : null}

      {loading ? (
        <div className="lh-card p-6 text-sm text-[var(--muted)]">Đang kết nối AI Cockpit...</div>
      ) : data && !data.available ? (
        <section className="lh-card space-y-3 p-5" aria-label="Trạng thái AI Cockpit">
          <div className="flex items-center gap-2 text-[var(--warning)]">
            <AlertTriangle size={18} aria-hidden="true" />
            <h2 className="text-base font-semibold">AI Cockpit API hiện chưa sẵn sàng</h2>
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            {data.reason ?? 'Dịch vụ AI Cockpit đang ngoại tuyến hoặc chưa được liên kết.'} Các chức năng khác của LifeHub vẫn hoạt động bình thường.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="lh-btn-secondary" onClick={() => void loadCockpit()}>
              Thử kết nối lại
            </button>
            <a
              href={data.dashboardUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="lh-btn-primary no-underline"
            >
              Mở AI Cockpit trực tiếp
            </a>
          </div>
        </section>
      ) : data?.overview ? (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Tóm tắt AI Cockpit">
            <div className="lh-card p-4">
              <div className="text-xs text-[var(--muted)]">Tổng tài khoản</div>
              <div className="mt-1 tabular-nums text-2xl font-bold">{data.overview.totalAccounts}</div>
            </div>
            <div className="lh-card p-4">
              <div className="text-xs text-[var(--muted)]">Trả phí / Free</div>
              <div className="mt-1 tabular-nums text-sm font-semibold">
                {data.overview.planCounts.ultra} Ultra · {data.overview.planCounts.pro} Pro · {data.overview.planCounts.paid ?? 0} Trả phí · {data.overview.planCounts.free} Free
              </div>
            </div>
            <div className="lh-card p-4">
              <div className="text-xs text-[var(--muted)]">Cần xác thực lại</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--danger)]">
                {data.overview.needsReauthCount}
              </div>
            </div>
            <div className="lh-card p-4">
              <div className="text-xs text-[var(--muted)]">Hạn mức thấp (&lt;20%)</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-[var(--warning)]">
                {data.overview.lowQuotaCount + data.overview.exhaustedCount}
              </div>
            </div>
            <div className="lh-card p-4 col-span-2 lg:col-span-1">
              <div className="text-xs text-[var(--muted)]">Cập nhật gần nhất</div>
              <div className="mt-1 text-xs font-semibold tabular-nums">
                {data.overview.lastSyncedAt
                  ? formatVnTime(data.overview.lastSyncedAt, timezone)
                  : 'Chưa đồng bộ'}
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                {data.overview.companionOnline ? 'Companion đang trực tuyến' : 'Dữ liệu đệm (Companion offline)'}
              </div>
            </div>
          </section>

          <div className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-2">
            {[
              { id: 'accounts', label: `Tài khoản (${accounts.length})` },
              { id: 'history', label: 'Lịch sử 7 ngày' },
              { id: 'connections', label: 'Kết nối và Thông báo' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`min-h-[38px] rounded-lg px-3.5 text-sm font-medium ${
                  tab === item.id
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'accounts' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[var(--muted)]">
                  Nhấn <strong>Thêm tài khoản Google</strong> để đăng nhập Google chính thức qua Windows Companion, tự nhận diện email, gói và hạn mức.
                </div>
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--text-secondary)] underline hover:text-[var(--text)]"
                  onClick={() => setShowManualForm((v) => !v)}
                >
                  {showManualForm ? 'Ẩn biểu mẫu thủ công' : 'Thêm hồ sơ ghi chép thủ công'}
                </button>
              </div>

              {showManualForm ? (
                <form
                  onSubmit={(e) => void handleCreateAccount(e)}
                  className="lh-card grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-4"
                >
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Tên tài khoản mới (ví dụ: Pro Chính)"
                    className="lh-input sm:col-span-2"
                  />
                  <select
                    value={newPlan}
                    onChange={(e) => setNewPlan(e.target.value as typeof newPlan)}
                    aria-label="Chọn gói AI"
                    className="lh-input"
                  >
                    <option value="unknown">Gói: Chưa rõ</option>
                    <option value="free">Free</option>
                    <option value="paid">Trả phí (chưa rõ Pro/Ultra)</option>
                    <option value="pro">Google AI Pro</option>
                    <option value="ultra">Google AI Ultra</option>
                  </select>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newGroup}
                      onChange={(e) => setNewGroup(e.target.value)}
                      placeholder="Nhóm"
                      className="lh-input"
                    />
                    <button type="submit" className="lh-btn-primary shrink-0">
                      <Plus size={16} aria-hidden="true" />
                      <span>Thêm</span>
                    </button>
                  </div>
                </form>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Tìm tài khoản..."
                    className="lh-input pl-9"
                  />
                </div>
                <select
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value)}
                  aria-label="Lọc theo gói"
                  className="lh-input w-auto"
                >
                  <option value="all">Tất cả gói</option>
                  <option value="ultra">Ultra</option>
                  <option value="pro">Pro</option>
                  <option value="paid">Trả phí</option>
                  <option value="free">Free</option>
                </select>
              </div>

              {filteredAccounts.length === 0 ? (
                <div className="lh-card p-6 space-y-3 text-sm text-[var(--muted)]">
                  <div className="font-medium text-[var(--text)]">Chưa có tài khoản phù hợp hoặc chưa kết nối Windows Companion.</div>
                  <p className="text-xs">
                    Để bắt đầu: 1. Tải Windows Companion v1.1.0 · 2. Mở tab Kết nối để tạo mã ghép nối WIN-XXXXX-XXXXX · 3. Nhấn Thêm tài khoản Google để đăng nhập từng Gmail.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="lh-btn-primary text-xs"
                      onClick={() => {
                        setReconnectTarget(null);
                        setConnectModalOpen(true);
                      }}
                    >
                      Thêm tài khoản Google
                    </button>
                    <button type="button" className="lh-btn-secondary text-xs" onClick={() => setTab('connections')}>
                      Đi tới Kết nối và tạo mã
                    </button>
                    <a
                      href={COMPANION_DOWNLOAD_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lh-btn-secondary text-xs no-underline"
                    >
                      Tải Windows Companion (v1.1.0)
                    </a>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredAccounts.map((acc) => {
                    const antigravityGroups = acc.quotaGroups.filter(
                      (g) => g.quotaCategory === 'antigravity_quota',
                    );
                    const creditGroups = acc.quotaGroups.filter(
                      (g) => g.quotaCategory === 'google_ai_credits',
                    );
                    const lastSync = acc.lastLiveDataAt ?? acc.lastSyncedAt;

                    return (
                      <div key={acc.id} className="lh-card flex flex-col justify-between gap-3 p-4">
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[var(--text)]">
                                {acc.displayName}
                              </div>
                              <div className="truncate text-xs text-[var(--muted)]">
                                {acc.email ?? 'Ẩn email trên đám mây'}
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="text-xs font-semibold text-[var(--text)]">
                                {PLAN_LABELS[acc.planTier] ?? acc.planTier}
                              </div>
                              <div className="text-[11px] text-[var(--muted)]">
                                {PLAN_SOURCE_LABELS[acc.planSource ?? 'unknown'] ?? acc.planSource}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span
                              className={
                                acc.connectionStatus === 'needs_reauth' || acc.connectionStatus === 'error'
                                  ? 'font-semibold text-[var(--danger)]'
                                  : acc.connectionStatus === 'switched_away' || acc.isStale
                                    ? 'font-medium text-[var(--warning)]'
                                    : 'text-[var(--text-secondary)]'
                              }
                            >
                              {STATUS_LABELS[acc.connectionStatus] ?? acc.connectionStatus}
                              {acc.isStale && acc.connectionStatus !== 'stale' ? ' (Dữ liệu cũ)' : ''}
                            </span>
                            <span className="tabular-nums text-[11px] text-[var(--muted)]">
                              {lastSync
                                ? `Đồng bộ: ${formatVnTime(lastSync, timezone)}`
                                : 'Chưa đồng bộ'}
                            </span>
                          </div>

                          {acc.connectionStatus === 'switched_away' ? (
                            <p className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                              Giữ nguyên hạn mức đã lưu. Nhấn Kết nối lại khi muốn đồng bộ mới cho Gmail này.
                            </p>
                          ) : acc.lastErrorMessage ? (
                            <p className="rounded-lg border border-[var(--danger)] bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--danger)]">
                              {acc.lastErrorMessage}
                            </p>
                          ) : null}

                          {antigravityGroups.length === 0 && creditGroups.length === 0 ? (
                            <div className="text-xs text-[var(--muted)]">Chưa có dữ liệu hạn mức</div>
                          ) : (
                            <div className="space-y-2">
                              {antigravityGroups.map((g) => (
                                <div
                                  key={g.id}
                                  className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-2.5 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2 font-medium">
                                    <span>
                                      {g.groupName} ({g.windowType})
                                    </span>
                                    <span className="tabular-nums font-semibold">
                                      {g.availabilityStatus === 'disabled'
                                        ? 'Tạm vô hiệu hóa'
                                        : g.remainingPercent !== null
                                          ? `${g.remainingPercent}%`
                                          : 'Chưa rõ'}
                                    </span>
                                  </div>
                                  {g.remainingPercent !== null ? (
                                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
                                      <div
                                        className={`h-full rounded-full ${
                                          g.remainingPercent < 10
                                            ? 'bg-[var(--danger)]'
                                            : g.remainingPercent < 20
                                              ? 'bg-[var(--warning)]'
                                              : 'bg-[var(--primary)]'
                                        }`}
                                        style={{ width: `${Math.max(0, Math.min(100, g.remainingPercent))}%` }}
                                      />
                                    </div>
                                  ) : null}
                                  <div className="mt-1 flex justify-between text-[11px] text-[var(--muted)] tabular-nums">
                                    <span>
                                      {g.resetAtUtc
                                        ? `Reset ${formatVnTime(g.resetAtUtc, timezone)} (${formatCountdown(g.resetAtUtc)})`
                                        : 'Chưa kích hoạt chu kỳ'}
                                    </span>
                                    <span>{g.dataSource === 'live_cli' ? 'Trực tiếp' : g.dataSource}</span>
                                  </div>
                                  {g.modelNames.length > 0 ? (
                                    <div className="mt-1 text-[11px] text-[var(--muted)]">
                                      Nhóm mô hình: {g.modelNames.join(', ')}
                                    </div>
                                  ) : null}
                                </div>
                              ))}
                              {creditGroups.map((g) => (
                                <div
                                  key={g.id}
                                  className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs flex items-center justify-between"
                                >
                                  <span>Google AI Credits</span>
                                  <span className="tabular-nums font-semibold">
                                    {g.remainingAmount ?? 0} credits
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2.5">
                          <button
                            type="button"
                            className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                            onClick={() => void handleRefreshAccount(acc)}
                            aria-label={`Làm mới ${acc.displayName}`}
                          >
                            <RefreshCw size={13} aria-hidden="true" />
                            <span>Làm mới</span>
                          </button>
                          <button
                            type="button"
                            className="lh-btn-secondary min-h-[34px] px-2.5 text-xs"
                            onClick={() => {
                              setReconnectTarget(acc);
                              setConnectModalOpen(true);
                            }}
                            aria-label={`Kết nối lại ${acc.displayName}`}
                          >
                            <Link2 size={13} aria-hidden="true" />
                            <span>Kết nối lại</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAccount(acc.id, acc.displayName)}
                            aria-label={`Xóa ${acc.displayName}`}
                            className="lh-btn-secondary min-h-[34px] px-2.5 text-xs text-[var(--danger)] ml-auto"
                          >
                            <Unlink size={13} aria-hidden="true" />
                            <span>Xóa liên kết</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : tab === 'history' ? (
            <section className="lh-card space-y-3 p-4">
              <h2 className="text-base font-semibold">Lịch sử thay đổi hạn mức (7 ngày gần nhất)</h2>
              {historySnapshots.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">Chưa có bản ghi lịch sử nào.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                        <th className="py-2 pr-3 font-medium">Thời điểm (VN)</th>
                        <th className="py-2 pr-3 font-medium">Nhóm mô hình</th>
                        <th className="py-2 pr-3 font-medium">Còn lại</th>
                        <th className="py-2 font-medium">Sự kiện</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {historySnapshots.slice(-30).reverse().map((s) => (
                        <tr key={s.id}>
                          <td className="py-2 pr-3 tabular-nums">{formatVnTime(s.capturedAt, timezone)}</td>
                          <td className="py-2 pr-3">
                            {s.groupName} ({s.windowType})
                          </td>
                          <td className="py-2 pr-3 tabular-nums font-semibold">
                            {s.remainingPercent !== null ? `${s.remainingPercent}%` : 'N/A'}
                          </td>
                          <td className="py-2">
                            {s.resetObserved ? 'Đã xác nhận reset' : 'Ghi nhận snapshot'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : (
            <section className="lh-card space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">Ghép nối Windows Companion</h2>
                  <p className="text-xs text-[var(--muted)]">
                    Tạo mã ghép nối để đồng bộ từ ứng dụng khay hệ thống Windows mà không đưa token Google lên đám mây.
                  </p>
                </div>
                <button
                  type="button"
                  className="lh-btn-primary"
                  onClick={() => void handleCreateCompanionPairCode()}
                >
                  <KeyRound size={15} aria-hidden="true" />
                  <span>Tạo mã ghép nối</span>
                </button>
              </div>

              {pairCodeInfo ? (
                <div className="rounded-xl border border-[var(--primary)] bg-[var(--primary-soft)] p-3 text-center space-y-2">
                  <div className="font-mono text-xl font-bold tracking-widest">{pairCodeInfo.pairCode}</div>
                  <div>
                    <button
                      type="button"
                      className="lh-btn-secondary min-h-[34px] px-3 text-xs"
                      onClick={() => void handleCopyPairCode()}
                    >
                      {copiedPair ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      <span>{copiedPair ? 'Đã sao chép mã' : 'Sao chép mã'}</span>
                    </button>
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    Hết hạn lúc {formatVnTime(pairCodeInfo.expiresAt, timezone)}
                  </div>
                </div>
              ) : null}

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5 text-xs space-y-2">
                <div className="font-semibold text-[var(--text)]">Hướng dẫn ghép nối nhanh (không cần mở terminal):</div>
                <ol className="list-decimal pl-5 space-y-1 text-[var(--text-secondary)]">
                  <li>Tải gói Windows Companion v1.1.0 và chạy trên máy Windows có Antigravity CLI (không cần mở terminal khi sử dụng).</li>
                  <li>Nhấn Tạo mã ghép nối (định dạng WIN-XXXXX-XXXXX) rồi dán vào Windows Companion.</li>
                  <li>Nhấn Thêm tài khoản Google ngay trên web để mở trình duyệt đăng nhập Google chính thức qua agy.exe acp mà không trích xuất token OAuth. Các Gmail thêm trước đó giữ nguyên dữ liệu với trạng thái Đã chuyển tài khoản CLI.</li>
                </ol>
                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={COMPANION_DOWNLOAD_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lh-btn-secondary min-h-[34px] px-3 text-xs no-underline"
                  >
                    Tải Windows Companion (v1.1.0)
                  </a>
                  <a
                    href="https://antigravity.google/docs/install"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lh-btn-secondary min-h-[34px] px-3 text-xs no-underline"
                  >
                    Cài Google Antigravity CLI
                  </a>
                </div>
              </div>

              <div className="border-t border-[var(--border)] pt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                  <Bell size={15} className="text-[var(--primary)]" aria-hidden="true" />
                  <span>
                    Thông báo Web Push và Giờ yên tĩnh của AI Cockpit dùng chung cấu hình thiết bị trong Cài đặt LifeHub.
                  </span>
                </div>
                <Link to="/settings" className="lh-btn-secondary min-h-[36px] px-3 text-xs no-underline">
                  Mở cài đặt thông báo
                </Link>
              </div>
            </section>
          )}
        </>
      ) : null}

      {connectModalOpen ? (
        <LifeHubConnectGoogleModal
          key={reconnectTarget?.id ?? 'new'}
          companionOnline={data?.overview?.companionOnline ?? false}
          targetAccount={reconnectTarget}
          timezone={timezone}
          onCompleted={loadCockpit}
          onClose={() => {
            setConnectModalOpen(false);
            setReconnectTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}

function LifeHubConnectGoogleModal({
  companionOnline,
  targetAccount,
  timezone,
  onCompleted,
  onClose,
}: {
  companionOnline: boolean;
  targetAccount: AccountDto | null;
  timezone: string;
  onCompleted: () => Promise<void>;
  onClose: () => void;
}) {
  const [command, setCommand] = useState<CompanionCommandDto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [forceOffline, setForceOffline] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pairInfo, setPairInfo] = useState<{ pairCode: string; expiresAt: string } | null>(null);
  const [pairBusy, setPairBusy] = useState(false);
  const [copiedPair, setCopiedPair] = useState(false);
  const completedRef = useRef<string | null>(null);

  const isReauth = Boolean(targetAccount);
  const effectiveOffline = forceOffline || !companionOnline;

  useEffect(() => {
    if (!command) return;
    if (command.status !== 'pending' && command.status !== 'running') {
      if (command.status === 'completed' && completedRef.current !== command.id) {
        completedRef.current = command.id;
        void onCompleted();
      }
      return;
    }
    let cancelled = false;
    const timer = setInterval(() => {
      void apiFetch<{ command: CompanionCommandDto }>(
        `/api/ai-cockpit/devices/commands/${encodeURIComponent(command.id)}`,
      )
        .then((res) => {
          if (!cancelled) setCommand(res.command);
        })
        .catch(() => undefined);
    }, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [command, onCompleted]);

  async function handleStart() {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ command: CompanionCommandDto }>('/api/ai-cockpit/devices/commands', {
        method: 'POST',
        json: {
          commandType: isReauth ? 'reauth_account' : 'connect_google_account',
          targetAccountId: targetAccount?.id,
        },
      });
      setCommand(res.command);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.code === 'COMPANION_OFFLINE')) {
        setForceOffline(true);
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof ApiError ? err.message : 'Không thể gửi lệnh đăng nhập tới Windows Companion.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePairCode() {
    setPairBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ pairCode: string; expiresAt: string }>(
        '/api/ai-cockpit/devices/pair-code',
        { method: 'POST', json: {} },
      );
      setPairInfo(res);
      setCopiedPair(false);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Không tạo được mã ghép nối.');
    } finally {
      setPairBusy(false);
    }
  }

  async function handleCopyPair() {
    if (!pairInfo) return;
    try {
      await navigator.clipboard.writeText(pairInfo.pairCode);
      setCopiedPair(true);
      setTimeout(() => setCopiedPair(false), 2000);
    } catch {
      setCopiedPair(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isReauth ? 'Kết nối lại tài khoản Google' : 'Thêm tài khoản Google'}
    >
      <div className="lh-card w-full max-w-lg max-h-[90dvh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-start justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div>
            <h2 className="text-base font-semibold">
              {isReauth ? 'Kết nối lại tài khoản Google' : 'Thêm tài khoản Google'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {isReauth && targetAccount
                ? `Đăng nhập lại đúng Gmail cho ${targetAccount.displayName}.`
                : 'Mở trình duyệt Google chính thức trên Windows Companion để tự nhận diện email, gói và hạn mức.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)]"
          >
            <X size={18} />
          </button>
        </div>

        {errorMsg ? (
          <div className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
            {errorMsg}
          </div>
        ) : null}

        {command && (command.status === 'pending' || command.status === 'running') ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
              <Loader2 size={16} className="animate-spin text-[var(--primary)]" />
              <span>Đang chờ xác thực Google trên Windows...</span>
            </div>
            <p className="text-[var(--text-secondary)]">{command.statusMessage}</p>
          </div>
        ) : command && command.status === 'completed' ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-[var(--primary)] bg-[var(--primary-soft)] p-4 space-y-1.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-[var(--primary)]">
                <CheckCircle2 size={16} />
                <span>Kết nối Google thành công</span>
              </div>
              <div>Email: <strong>{command.resultEmail ?? 'Đã ẩn email trên đám mây'}</strong></div>
              <div>Gói: <strong>{PLAN_LABELS[command.resultPlanTier ?? 'unknown'] ?? 'Chưa rõ'}</strong></div>
            </div>
            <div className="flex justify-end gap-2">
              {!isReauth ? (
                <button
                  type="button"
                  className="lh-btn-secondary text-xs"
                  onClick={() => {
                    setCommand(null);
                    setErrorMsg(null);
                    completedRef.current = null;
                  }}
                >
                  Thêm tài khoản Google khác
                </button>
              ) : null}
              <button type="button" className="lh-btn-primary text-xs" onClick={onClose}>
                Hoàn tất
              </button>
            </div>
          </div>
        ) : command && (command.status === 'failed' || command.status === 'expired') ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger)]">
              {command.statusMessage || 'Không thể hoàn tất kết nối Google.'}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="lh-btn-secondary text-xs" onClick={onClose}>
                Đóng
              </button>
              <button
                type="button"
                className="lh-btn-primary text-xs"
                onClick={() => {
                  setCommand(null);
                  void handleStart();
                }}
              >
                Thử lại
              </button>
            </div>
          </div>
        ) : effectiveOffline ? (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                <Laptop size={15} className="text-[var(--primary)]" />
                <span>Cần ghép nối Windows Companion v1.1.0 (1 lần)</span>
              </div>
              <p className="text-[var(--text-secondary)]">
                Tải Windows Companion trên máy Windows, tạo mã WIN-XXXXX-XXXXX rồi dán vào ứng dụng Companion.
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={COMPANION_DOWNLOAD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lh-btn-secondary min-h-[34px] px-3 text-xs no-underline"
                >
                  Tải Windows Companion (v1.1.0)
                </a>
                <button
                  type="button"
                  className="lh-btn-primary min-h-[34px] px-3 text-xs"
                  onClick={() => void handlePairCode()}
                  disabled={pairBusy}
                >
                  <KeyRound size={14} />
                  <span>Tạo mã ghép nối</span>
                </button>
              </div>
            </div>
            {pairInfo ? (
              <div className="rounded-xl border border-[var(--primary)] bg-[var(--primary-soft)] p-3 text-center space-y-2">
                <div className="font-mono text-lg font-bold tracking-widest">{pairInfo.pairCode}</div>
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    className="lh-btn-secondary min-h-[32px] px-3 text-xs"
                    onClick={() => void handleCopyPair()}
                  >
                    {copiedPair ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedPair ? 'Đã sao chép mã' : 'Sao chép mã'}</span>
                  </button>
                  <button
                    type="button"
                    className="lh-btn-secondary min-h-[32px] px-3 text-xs"
                    onClick={() => {
                      setForceOffline(false);
                      void onCompleted();
                    }}
                  >
                    Kiểm tra lại kết nối
                  </button>
                </div>
                <div className="text-[11px] text-[var(--muted)] tabular-nums">
                  Hết hạn lúc {formatVnTime(pairInfo.expiresAt, timezone)}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5 space-y-1.5 text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 font-semibold text-[var(--text)]">
                <Laptop size={15} className="text-[var(--primary)]" />
                <span>Windows Companion đang trực tuyến</span>
              </div>
              <p>
                Cửa sổ đăng nhập Google chính thức sẽ mở trên máy Windows để tự nhận diện email, gói đăng ký và hạn mức Antigravity.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="lh-btn-secondary text-xs" onClick={onClose}>
                Hủy
              </button>
              <button
                type="button"
                className="lh-btn-primary text-xs"
                onClick={() => void handleStart()}
                disabled={submitting}
              >
                {submitting ? 'Đang gửi lệnh...' : isReauth ? 'Mở trình duyệt kết nối lại Google' : 'Mở đăng nhập Google trên trình duyệt'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
