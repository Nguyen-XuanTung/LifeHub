import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Info, PlusCircle } from 'lucide-react';
import type { AnalyticsSummary } from '@shared/domain/analytics';
import { FocusTimerCard } from '../components/FocusTimerCard';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/apiClient';

export function AnalyticsPage() {
  const { apps, refreshAll } = useAppState();
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [logMinutes, setLogMinutes] = useState(25);
  const [logAppId, setLogAppId] = useState('');
  const [logNote, setLogNote] = useState('');
  const [logSuccess, setLogSuccess] = useState(false);

  const loadSummary = async () => {
    try {
      const res = await apiFetch<{ summary: AnalyticsSummary }>('/api/analytics/summary');
      setSummary(res.summary);
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void apiFetch<{ summary: AnalyticsSummary }>('/api/analytics/summary')
      .then((res) => {
        if (active) setSummary(res.summary);
      })
      .catch(() => {
        if (active) setSummary(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSelfReport(e: React.FormEvent) {
    e.preventDefault();
    setLogSuccess(false);
    await apiFetch('/api/activities/self-report', {
      method: 'POST',
      json: {
        appId: logAppId || null,
        minutes: logMinutes,
        note: logNote.trim(),
      },
    });
    setLogNote('');
    setLogSuccess(true);
    await loadSummary();
    await refreshAll();
  }

  const maxBarMinutes = Math.max(
    10,
    ...(summary?.weeklyBars.map((b) => b.focusMinutes) ?? [10]),
  );

  return (
    <div className="lh-fade-in space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Tập trung và thống kê</h1>
        <p className="text-sm text-[var(--muted)]">
          Số liệu được tính từ lượt mở ứng dụng, phiên tập trung và dữ liệu tự khai báo hoặc tích hợp xác thực.
        </p>
      </div>

      <FocusTimerCard apps={apps} />

      {/* Honest Metric Cards */}
      {loading ? (
        <div className="lh-card p-6 text-sm text-[var(--muted)]">Đang tải thống kê thực tế...</div>
      ) : !summary ? (
        <div className="lh-card p-6 text-sm text-[var(--muted)]">
          Chưa thể tải thống kê khi đang ngoại tuyến.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="lh-card p-4">
              <div className="text-xs text-[var(--muted)]">Lượt mở website (90 ngày)</div>
              <div className="tabular-nums mt-1 text-2xl font-bold">{summary.totalAppLaunches}</div>
            </div>
            <div className="lh-card p-4">
              <div className="text-xs text-[var(--muted)]">Phút tập trung (Timer)</div>
              <div className="tabular-nums mt-1 text-2xl font-bold">{summary.focusMinutesTotal}</div>
            </div>
            <div className="lh-card p-4">
              <div className="text-xs text-[var(--muted)]">Phút tự khai báo</div>
              <div className="tabular-nums mt-1 text-2xl font-bold">{summary.selfReportedMinutesTotal}</div>
            </div>
            <div className="lh-card p-4">
              <div className="text-xs text-[var(--muted)]">Ngày có hoạt động</div>
              <div className="tabular-nums mt-1 text-2xl font-bold">{summary.activeDaysCount}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* 12-week SVG Heatmap */}
            <section className="lh-card p-4 sm:p-5 lg:col-span-7" aria-labelledby="heatmap-heading">
              <div className="mb-3 flex items-center justify-between">
                <h2 id="heatmap-heading" className="text-base font-semibold">
                  Hoạt động 12 tuần gần nhất
                </h2>
                <span className="text-xs text-[var(--muted)]">84 ngày</span>
              </div>
              <div className="overflow-x-auto pb-1">
                <svg
                  viewBox="0 0 384 112"
                  className="h-auto w-full min-w-[320px]"
                  role="img"
                  aria-label="Biểu đồ nhiệt hoạt động 12 tuần"
                >
                  {summary.heatmap.map((day, idx) => {
                    const col = Math.floor(idx / 7);
                    const row = idx % 7;
                    const fill =
                      day.count === 0
                        ? 'var(--surface-subtle)'
                        : day.count <= 2
                          ? 'var(--accent)'
                          : 'var(--primary)';
                    return (
                      <rect
                        key={day.date}
                        x={col * 32 + 2}
                        y={row * 16 + 2}
                        width={13}
                        height={13}
                        rx={3}
                        fill={fill}
                      >
                        <title>{`${day.date}: ${day.count} hoạt động, ${day.focusMinutes} phút`}</title>
                      </rect>
                    );
                  })}
                </svg>
              </div>
            </section>

            {/* Weekly Bar Chart + Reminder/Goal ratio */}
            <section className="lh-card p-4 sm:p-5 lg:col-span-5" aria-labelledby="weekly-summary-heading">
              <div className="mb-3 flex items-center gap-2">
                <BarChart3 size={18} className="text-[var(--primary)]" aria-hidden="true" />
                <h2 id="weekly-summary-heading" className="text-base font-semibold">
                  Tổng kết 4 tuần
                </h2>
              </div>

              <div className="space-y-3">
                {summary.weeklyBars.map((w) => {
                  const pct = Math.round((w.focusMinutes / maxBarMinutes) * 100);
                  return (
                    <div key={w.weekLabel} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-medium text-[var(--text-secondary)]">{w.weekLabel}</span>
                        <span className="tabular-nums text-[var(--muted)]">
                          {w.focusMinutes} phút, {w.launches} lượt mở, {w.tasksDone} việc xong
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--primary)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3 text-xs">
                <div>
                  <span className="text-[var(--muted)]">Nhắc nhở hoàn thành / bỏ qua</span>
                  <div className="tabular-nums mt-0.5 text-sm font-semibold">
                    {summary.remindersCompleted} / {summary.remindersSkipped}
                  </div>
                </div>
                <div>
                  <span className="text-[var(--muted)]">Tỷ lệ đạt mục tiêu</span>
                  <div className="tabular-nums mt-0.5 text-sm font-semibold">
                    {summary.goalCompletionRatePercent !== null
                      ? `${summary.goalCompletionRatePercent}%`
                      : 'Chưa có mục tiêu'}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Top Apps & Self-reported study form */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="lh-card p-4 sm:p-5 lg:col-span-7" aria-labelledby="top-apps-heading">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="top-apps-heading" className="text-base font-semibold">
                  Tần suất theo ứng dụng
                </h2>
                <span className="text-[11px] text-[var(--muted)]">
                  Chỉ đo hành động ghi nhận trong LifeHub
                </span>
              </div>
              {summary.topApps.length === 0 ? (
                <div className="flex items-start gap-2.5 text-sm text-[var(--muted)]">
                  <Info size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    Chưa có dữ liệu mở ứng dụng hoặc phiên tập trung. LifeHub chỉ đếm lượt mở, phiên tập trung, công việc, mục tiêu và tài liệu đã lưu tại đây, không đọc tiến độ bài học bên trong ứng dụng ngoài.
                  </span>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border)]">
                  {summary.topApps.map((st) => (
                    <li key={st.appId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: st.color }}
                          aria-hidden="true"
                        />
                        <span className="font-medium">{st.appName}</span>
                      </div>
                      <div className="tabular-nums text-xs text-[var(--muted)]">
                        {st.launches} lượt mở, {st.focusSessionsCount} phiên ({st.focusMinutes}p),{' '}
                        {st.tasksDoneCount} việc, {st.goalCheckinsCount} mục tiêu, {st.savedDocumentsCount} tài liệu
                        {st.externalMinutes > 0 ? `, ${st.externalMinutes}p tích hợp` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="lh-card p-4 sm:p-5 lg:col-span-5" aria-labelledby="self-report-heading">
              <div className="mb-3 flex items-center gap-2">
                <PlusCircle size={17} className="text-[var(--primary)]" aria-hidden="true" />
                <h2 id="self-report-heading" className="text-base font-semibold">
                  Ghi nhận phiên tự khai báo
                </h2>
              </div>
              <form onSubmit={(e) => void handleSelfReport(e)} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs text-[var(--muted)]">
                    Ứng dụng
                    <select value={logAppId} onChange={(e) => setLogAppId(e.target.value)} className="lh-input mt-1">
                      <option value="">Chung</option>
                      {apps.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-[var(--muted)]">
                    Số phút
                    <input
                      type="number"
                      min={1}
                      max={600}
                      value={logMinutes}
                      onChange={(e) => setLogMinutes(Number(e.target.value) || 25)}
                      className="lh-input mt-1"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={logNote}
                  onChange={(e) => setLogNote(e.target.value)}
                  placeholder="Ghi chú buổi học..."
                  aria-label="Ghi chú buổi học"
                  className="lh-input"
                />
                <button type="submit" className="lh-btn-secondary w-full">
                  Lưu phiên tự khai báo
                </button>
                {logSuccess ? (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--primary)]" role="status">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>Đã ghi nhận vào thống kê.</span>
                  </p>
                ) : null}
              </form>
            </section>
          </div>

          {/* Task & Project Breakdown */}
          <section className="lh-card space-y-4 p-4 sm:p-5" aria-labelledby="tasks-analytics-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="tasks-analytics-heading" className="text-base font-semibold">
                Tiến độ công việc và dự án
              </h2>
              <span className="text-xs text-[var(--muted)]">
                Tỷ lệ hoàn thành:{' '}
                {summary.taskCompletionRatePercent !== null
                  ? `${summary.taskCompletionRatePercent}%`
                  : 'Chưa có dữ liệu'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="lh-surface-subtle p-3">
                <div className="text-xs text-[var(--muted)]">Đang mở</div>
                <div className="tabular-nums mt-0.5 text-xl font-bold">{summary.tasksTotalActive}</div>
              </div>
              <div className="lh-surface-subtle p-3">
                <div className="text-xs text-[var(--muted)]">Đã xong</div>
                <div className="tabular-nums mt-0.5 text-xl font-bold text-[var(--success)]">
                  {summary.tasksCompletedCount}
                </div>
              </div>
              <div className="lh-surface-subtle p-3">
                <div className="text-xs text-[var(--muted)]">Quá hạn</div>
                <div className="tabular-nums mt-0.5 text-xl font-bold text-[var(--danger)]">
                  {summary.tasksOverdueCount}
                </div>
              </div>
            </div>

            {summary.tasksByProject.length > 0 ? (
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[var(--muted)]">Theo dự án</div>
                {summary.tasksByProject.map((pr) => {
                  const pct = pr.total > 0 ? Math.round((pr.done / pr.total) * 100) : 0;
                  return (
                    <div key={pr.id} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-medium">{pr.name}</span>
                        <span className="tabular-nums text-[var(--muted)]">
                          {pr.done}/{pr.total} việc ({pct}%)
                          {pr.overdue > 0 ? `, ${pr.overdue} quá hạn` : ''}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: pr.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
