import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Trash2,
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

  async function handleOpenFullDashboard() {
    setErrorMessage(null);
    try {
      const res = await apiFetch<{ url: string }>('/api/ai-cockpit/handoff', {
        method: 'POST',
        json: {},
      });
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch {
      const fallbackUrl = data?.dashboardUrl || 'https://ai-cockpit.hanpath.workers.dev/';
      window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    }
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

  async function handleDeleteAccount(id: string, name: string) {
    setErrorMessage(null);
    try {
      await apiFetch(`/api/ai-cockpit/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setStatusMessage(`Đã xóa ${name}.`);
      await loadCockpit();
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Không thể xóa tài khoản.');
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
          <button
            type="button"
            className="lh-btn-primary"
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
                    Để bắt đầu: 1. Tải Windows Companion mới nhất · 2. Mở tab Kết nối để tạo mã ghép nối WIN-XXXXX-XXXXX · 3. Thêm các tài khoản Google trực tiếp trong Companion.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="lh-btn-primary text-xs" onClick={() => setTab('connections')}>
                      Đi tới Kết nối và tạo mã
                    </button>
                    <a
                      href="https://github.com/Nguyen-XuanTung/AI_Cockpit/releases/latest"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lh-btn-secondary text-xs no-underline"
                    >
                      Tải Windows Companion (v1.0.2)
                    </a>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredAccounts.map((acc) => (
                    <div key={acc.id} className="lh-card space-y-2.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--text)]">{acc.displayName}</div>
                          <div className="text-xs text-[var(--muted)]">
                            {acc.planTier === 'paid' ? 'TRẢ PHÍ' : acc.planTier === 'unknown' ? 'CHƯA RÕ' : acc.planTier.toUpperCase()} · {acc.connectionStatus}
                            {acc.isStale ? ' · Dữ liệu đệm cũ' : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAccount(acc.id, acc.displayName)}
                          aria-label={`Xóa ${acc.displayName}`}
                          className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>

                      {acc.quotaGroups.length === 0 ? (
                        <div className="text-xs text-[var(--muted)]">Chưa có dữ liệu hạn mức</div>
                      ) : (
                        <div className="space-y-2">
                          {acc.quotaGroups.map((g) => (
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
                                    : g.quotaCategory === 'google_ai_credits'
                                      ? `${g.remainingAmount ?? 0} credits`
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
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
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
                  <li>Tải gói Windows Companion và chạy file cài đặt trên máy Windows có Antigravity CLI.</li>
                  <li>Nhấn Tạo mã ghép nối (định dạng WIN-XXXXX-XXXXX) rồi dán vào Windows Companion.</li>
                  <li>Mặc định Companion chỉ đọc tài khoản đang đăng nhập trong OS Keyring chính thức qua agy.exe usage --json; các tài khoản khác theo dõi qua CLI chính thức hoặc nhập snapshot thủ công.</li>
                </ol>
                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href="https://github.com/Nguyen-XuanTung/AI_Cockpit/releases/latest"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lh-btn-secondary min-h-[34px] px-3 text-xs no-underline"
                  >
                    Tải Windows Companion (v1.0.2)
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
    </div>
  );
}
