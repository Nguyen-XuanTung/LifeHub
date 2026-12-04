import { useState } from 'react';
import { Code2, ExternalLink, GitBranch, Save } from 'lucide-react';
import type { Application } from '@shared/domain/types';
import { useAppState } from '../context/AppStateContext';
import { apiFetch } from '../lib/apiClient';

export function DeveloperPage() {
  const { apps, refreshAll } = useAppState();
  const projects = apps.filter((a) => a.repoUrl || a.devProvider || a.devBranch || !a.isArchived);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [branch, setBranch] = useState('');
  const [provider, setProvider] = useState('');
  const [version, setVersion] = useState('');
  const [status, setStatus] = useState<Application['devStatus']>('active');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  function startEdit(app: Application) {
    setEditingId(app.id);
    setBranch(app.devBranch ?? 'main');
    setProvider(app.devProvider ?? '');
    setVersion(app.devVersion ?? '');
    setStatus(app.devStatus ?? 'active');
    setNotes(app.devNotes ?? '');
  }

  async function handleSave(appId: string) {
    setSaving(true);
    try {
      await apiFetch(`/api/apps/${encodeURIComponent(appId)}`, {
        method: 'PATCH',
        json: {
          devBranch: branch.trim() || null,
          devProvider: provider.trim() || null,
          devVersion: version.trim() || null,
          devStatus: status,
          devNotes: notes.trim(),
        },
      });
      setEditingId(null);
      await refreshAll();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="lh-fade-in space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Trung tâm phát triển</h1>
        <p className="text-sm text-[var(--muted)]">
          Theo dõi thông số repository, branch, nơi triển khai và ghi chú kỹ thuật cho từng ứng dụng.
        </p>
      </div>

      {projects.length === 0 ? (
        <div className="lh-card p-6 text-sm text-[var(--muted)]">
          Chưa có dự án phần mềm nào trong thư viện.
        </div>
      ) : (
        <div className="space-y-4">
          {projects.map((app) => (
            <article key={app.id} className="lh-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Code2 size={18} className="text-[var(--primary)]" aria-hidden="true" />
                    <h2 className="text-base font-semibold">{app.name}</h2>
                    {app.devStatus ? (
                      <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary)]">
                        {app.devStatus}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
                    <span className="inline-flex items-center gap-1">
                      <GitBranch size={13} aria-hidden="true" />
                      {app.devBranch ?? 'main'}
                    </span>
                    {app.devProvider ? <span>Nền tảng: {app.devProvider}</span> : null}
                    {app.devVersion ? <span>Phiên bản: {app.devVersion}</span> : null}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {app.repoUrl ? (
                    <a
                      href={app.repoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lh-btn-secondary min-h-[38px] px-3 text-xs no-underline"
                    >
                      <span>GitHub</span>
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  ) : null}
                  {app.url ? (
                    <a
                      href={app.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lh-btn-secondary min-h-[38px] px-3 text-xs no-underline"
                    >
                      <span>Production</span>
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="lh-btn-secondary min-h-[38px] px-3 text-xs"
                    onClick={() => (editingId === app.id ? setEditingId(null) : startEdit(app))}
                  >
                    {editingId === app.id ? 'Đóng' : 'Cập nhật ghi chú'}
                  </button>
                </div>
              </div>

              {app.devNotes && editingId !== app.id ? (
                <p className="mt-3 rounded-lg bg-[var(--surface-subtle)] p-3 text-xs text-[var(--text-secondary)]">
                  {app.devNotes}
                </p>
              ) : null}

              {editingId === app.id ? (
                <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <input
                      type="text"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="Branch"
                      className="lh-input"
                    />
                    <input
                      type="text"
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                      placeholder="Deployment provider"
                      className="lh-input"
                    />
                    <input
                      type="text"
                      value={version}
                      onChange={(e) => setVersion(e.target.value)}
                      placeholder="Phiên bản"
                      className="lh-input"
                    />
                    <select
                      value={status ?? 'active'}
                      onChange={(e) => setStatus(e.target.value as Application['devStatus'])}
                      className="lh-input"
                    >
                      <option value="active">Đang hoạt động</option>
                      <option value="maintenance">Đang bảo trì</option>
                      <option value="planning">Đang lên kế hoạch</option>
                      <option value="archived">Lưu trữ</option>
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ghi chú kỹ thuật..."
                    className="lh-input py-2"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saving}
                      className="lh-btn-primary min-h-[40px] px-4 text-xs"
                      onClick={() => void handleSave(app.id)}
                    >
                      <Save size={14} aria-hidden="true" />
                      <span>Lưu thông tin</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
