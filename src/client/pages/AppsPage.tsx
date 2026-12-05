import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Download,
  ExternalLink,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  Pin,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  STARTER_APP_CATALOG,
  normalizeAppUrl,
} from '@shared/domain/starterCatalog';
import type { Application, ApplicationShortcut } from '@shared/domain/types';
import { isValidSafeWebUrl } from '@shared/domain/validation';
import { AVAILABLE_ICON_NAMES, AppIcon } from '../components/AppIcon';
import { ShortcutPickerDialog, launchAppUrl } from '../components/AppLauncherModal';
import { IconColorPicker } from '../components/IconColorPicker';
import { ModalDialog } from '../components/ModalDialog';
import { useAppState } from '../context/AppStateContext';
import { ApiError, apiFetch } from '../lib/apiClient';

interface AppFormState {
  id?: string;
  name: string;
  description: string;
  url: string;
  repoUrl: string;
  docsUrl: string;
  categoryId: string;
  tagsText: string;
  color: string;
  iconType: Application['iconType'];
  iconValue: string;
  isPinned: boolean;
  isFavorite: boolean;
  isHidden: boolean;
  isArchived: boolean;
}

const EMPTY_APP_FORM: AppFormState = {
  name: '',
  description: '',
  url: '',
  repoUrl: '',
  docsUrl: '',
  categoryId: '',
  tagsText: '',
  color: '#315C49',
  iconType: 'lucide',
  iconValue: 'Globe',
  isPinned: false,
  isFavorite: false,
  isHidden: false,
  isArchived: false,
};

export function AppsPage() {
  const { apps, categories, isOnline, enqueueOfflineMutation, refreshAll } = useAppState();

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showArchived, setShowArchived] = useState(false);

  const [pickerApp, setPickerApp] = useState<Application | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<AppFormState>(EMPTY_APP_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [saving, setSaving] = useState(false);

  const [shortcutModalAppId, setShortcutModalAppId] = useState<string | null>(null);
  const [newShortcutLabel, setNewShortcutLabel] = useState('');
  const [newShortcutPath, setNewShortcutPath] = useState('');
  const [editingShortcutId, setEditingShortcutId] = useState<string | null>(null);
  const [editShortcutLabel, setEditShortcutLabel] = useState('');
  const [editShortcutPath, setEditShortcutPath] = useState('');

  const [starterOpen, setStarterOpen] = useState(false);
  const [selectedStarterKeys, setSelectedStarterKeys] = useState<string[]>(() =>
    STARTER_APP_CATALOG.map((s) => s.key),
  );
  const [importingStarterKey, setImportingStarterKey] = useState<string | null>(null);
  const [draggedAppId, setDraggedAppId] = useState<string | null>(null);
  const [dragOverAppId, setDragOverAppId] = useState<string | null>(null);

  const shortcutModalApp = useMemo(
    () => apps.find((a) => a.id === shortcutModalAppId) ?? null,
    [apps, shortcutModalAppId],
  );

  const installedStarterKeys = useMemo(() => {
    const installed = new Set<string>();
    for (const tpl of STARTER_APP_CATALOG) {
      const tplUrl = normalizeAppUrl(tpl.url);
      const found = apps.some((a) => {
        if (a.catalogKey && a.catalogKey === tpl.key) return true;
        if (a.repoUrl && a.repoUrl.toLowerCase() === tpl.repoUrl.toLowerCase()) return true;
        if (tplUrl && normalizeAppUrl(a.url) === tplUrl) return true;
        return false;
      });
      if (found) installed.add(tpl.key);
    }
    return installed;
  }, [apps]);

  const missingStarterCount = STARTER_APP_CATALOG.length - installedStarterKeys.size;

  const duplicateAppMatch = useMemo(() => {
    const candidate = normalizeAppUrl(form.url);
    if (!candidate) return null;
    return apps.find((a) => a.id !== form.id && normalizeAppUrl(a.url) === candidate) ?? null;
  }, [apps, form.id, form.url]);

  const matchedStarterFaviconTemplate = useMemo(() => {
    const candidateUrl = normalizeAppUrl(form.url);
    return (
      STARTER_APP_CATALOG.find(
        (tpl) =>
          tpl.iconType === 'favicon' &&
          ((candidateUrl && normalizeAppUrl(tpl.url) === candidateUrl) ||
            (form.repoUrl && tpl.repoUrl.toLowerCase() === form.repoUrl.trim().toLowerCase())),
      ) ?? null
    );
  }, [form.repoUrl, form.url]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps.filter((a) => {
      if (!showArchived && (a.isArchived || a.isHidden)) return false;
      if (selectedCategory !== 'all' && a.categoryId !== selectedCategory) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [apps, query, selectedCategory, showArchived]);

  function openCreateModal() {
    setForm(EMPTY_APP_FORM);
    setFormError(null);
    setFormOpen(true);
  }

  function openEditModal(app: Application) {
    setForm({
      id: app.id,
      name: app.name,
      description: app.description,
      url: app.url ?? '',
      repoUrl: app.repoUrl ?? '',
      docsUrl: app.docsUrl ?? '',
      categoryId: app.categoryId ?? '',
      tagsText: app.tags.join(', '),
      color: app.color,
      iconType: app.iconType,
      iconValue: app.iconValue,
      isPinned: app.isPinned,
      isFavorite: app.isFavorite,
      isHidden: app.isHidden,
      isArchived: app.isArchived,
    });
    setFormError(null);
    setFormOpen(true);
  }

  async function handleFetchMetadata() {
    if (!form.url.trim()) return;
    setFetchingMeta(true);
    setFormError(null);
    try {
      const res = await apiFetch<{
        metadata: { title: string | null; description: string | null; finalUrl: string };
      }>('/api/apps/fetch-metadata', {
        method: 'POST',
        json: { url: form.url.trim() },
      });
      setForm((prev) => ({
        ...prev,
        url: res.metadata.finalUrl,
        name: prev.name.trim() || res.metadata.title || prev.name,
        description: prev.description.trim() || res.metadata.description || prev.description,
      }));
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Không lấy được thông tin tự động, bạn có thể nhập thủ công.',
      );
    } finally {
      setFetchingMeta(false);
    }
  }

  async function handleSaveApp(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      url: form.url.trim() || null,
      repoUrl: form.repoUrl.trim() || null,
      docsUrl: form.docsUrl.trim() || null,
      categoryId: form.categoryId || null,
      tags: form.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      color: form.color,
      iconType: form.iconType,
      iconValue: form.iconValue,
      isPinned: form.isPinned,
      isFavorite: form.isFavorite,
      isHidden: form.isHidden,
      isArchived: form.isArchived,
    };

    try {
      if (!isOnline && form.id) {
        const existing = apps.find((a) => a.id === form.id);
        await enqueueOfflineMutation({
          entityType: 'application',
          operation: 'upsert',
          entityId: form.id,
          baseVersion: existing?.version ?? null,
          payload,
        });
        setFormOpen(false);
        return;
      }

      if (form.id) {
        await apiFetch(`/api/apps/${encodeURIComponent(form.id)}`, {
          method: 'PATCH',
          json: payload,
        });
      } else {
        await apiFetch('/api/apps', {
          method: 'POST',
          json: payload,
        });
      }
      setFormOpen(false);
      await refreshAll();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Không thể lưu ứng dụng');
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickToggle(app: Application, field: 'isPinned' | 'isFavorite' | 'isArchived') {
    if (!isOnline) {
      await enqueueOfflineMutation({
        entityType: 'application',
        operation: 'upsert',
        entityId: app.id,
        baseVersion: app.version,
        payload: { [field]: !app[field] },
      });
      return;
    }
    await apiFetch(`/api/apps/${encodeURIComponent(app.id)}`, {
      method: 'PATCH',
      json: { [field]: !app[field] },
    });
    await refreshAll();
  }

  async function handleDeleteApp(appId: string) {
    await apiFetch(`/api/apps/${encodeURIComponent(appId)}`, { method: 'DELETE' });
    await refreshAll();
  }

  async function handleMoveOrder(index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= filteredApps.length) return;
    const reordered = [...filteredApps];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(targetIdx, 0, moved);
    const orderedIds = reordered.map((a) => a.id);
    await apiFetch('/api/apps/reorder', {
      method: 'PUT',
      json: { orderedIds },
    });
    await refreshAll();
  }

  async function handleDropReorder(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    const fromIdx = filteredApps.findIndex((a) => a.id === sourceId);
    const toIdx = filteredApps.findIndex((a) => a.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const reordered = [...filteredApps];
    const [moved] = reordered.splice(fromIdx, 1);
    if (!moved) return;
    reordered.splice(toIdx, 0, moved);
    await apiFetch('/api/apps/reorder', {
      method: 'PUT',
      json: { orderedIds: reordered.map((a) => a.id) },
    });
    await refreshAll();
  }

  async function handleAddShortcut(e: React.FormEvent) {
    e.preventDefault();
    if (!shortcutModalApp || !newShortcutLabel.trim() || !newShortcutPath.trim()) return;
    await apiFetch(`/api/apps/${encodeURIComponent(shortcutModalApp.id)}/shortcuts`, {
      method: 'POST',
      json: { label: newShortcutLabel.trim(), pathOrUrl: newShortcutPath.trim() },
    });
    setNewShortcutLabel('');
    setNewShortcutPath('');
    await refreshAll();
  }

  async function handleDeleteShortcut(sc: ApplicationShortcut) {
    await apiFetch(`/api/shortcuts/${encodeURIComponent(sc.id)}`, { method: 'DELETE' });
    if (editingShortcutId === sc.id) setEditingShortcutId(null);
    await refreshAll();
  }

  async function handleSaveShortcutEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingShortcutId || !editShortcutLabel.trim() || !editShortcutPath.trim()) return;
    await apiFetch(`/api/shortcuts/${encodeURIComponent(editingShortcutId)}`, {
      method: 'PATCH',
      json: { label: editShortcutLabel.trim(), pathOrUrl: editShortcutPath.trim() },
    });
    setEditingShortcutId(null);
    await refreshAll();
  }

  async function handleMoveShortcutOrder(index: number, delta: -1 | 1) {
    if (!shortcutModalApp) return;
    const list = shortcutModalApp.shortcuts ?? [];
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const reordered = [...list];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(targetIdx, 0, moved);
    await apiFetch(`/api/apps/${encodeURIComponent(shortcutModalApp.id)}/shortcuts/reorder`, {
      method: 'PUT',
      json: { orderedIds: reordered.map((sc) => sc.id) },
    });
    await refreshAll();
  }

  function openStarterCatalogModal() {
    const missingKeys = STARTER_APP_CATALOG.filter((tpl) => !installedStarterKeys.has(tpl.key)).map(
      (tpl) => tpl.key,
    );
    setSelectedStarterKeys(
      missingKeys.length > 0 ? missingKeys : STARTER_APP_CATALOG.map((tpl) => tpl.key),
    );
    setStarterOpen(true);
  }

  async function handleImportSingleStarter(key: string) {
    setImportingStarterKey(key);
    try {
      await apiFetch('/api/apps/import-starter', {
        method: 'POST',
        json: { keys: [key], restoreDismissed: true },
      });
      setSelectedStarterKeys((prev) => prev.filter((k) => k !== key));
      await refreshAll();
    } finally {
      setImportingStarterKey(null);
    }
  }

  async function handleImportStarter() {
    await apiFetch('/api/apps/import-starter', {
      method: 'POST',
      json: { keys: selectedStarterKeys, restoreDismissed: true },
    });
    setStarterOpen(false);
    await refreshAll();
  }

  function handleExportAppsJson() {
    const blob = new Blob(
      [JSON.stringify({ schemaVersion: 'lifehub-apps/v1', applications: apps }, null, 2)],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lifehub-apps.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportAppsJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = JSON.parse(text) as { applications?: Array<Record<string, unknown>> };
    const list = Array.isArray(parsed.applications) ? parsed.applications : [];
    for (const item of list.slice(0, 100)) {
      if (typeof item['name'] !== 'string') continue;
      await apiFetch('/api/apps', {
        method: 'POST',
        json: {
          name: item['name'],
          description: typeof item['description'] === 'string' ? item['description'] : '',
          url: typeof item['url'] === 'string' ? item['url'] : null,
          repoUrl: typeof item['repoUrl'] === 'string' ? item['repoUrl'] : null,
          color: typeof item['color'] === 'string' ? item['color'] : '#315C49',
          iconValue: typeof item['iconValue'] === 'string' ? item['iconValue'] : 'Globe',
          tags: Array.isArray(item['tags']) ? item['tags'] : [],
        },
      });
    }
    e.target.value = '';
    await refreshAll();
  }

  return (
    <div className="lh-fade-in space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Thư viện ứng dụng</h1>
          <p className="text-sm text-[var(--muted)]">
            Quản lý các website học tập, công cụ và lối tắt truy cập nhanh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="lh-btn-secondary"
            onClick={openStarterCatalogModal}
          >
            <Sparkles size={16} aria-hidden="true" />
            <span>
              Gợi ý hệ sinh thái{missingStarterCount > 0 ? ` (${missingStarterCount} mới)` : ''}
            </span>
          </button>
          <button type="button" className="lh-btn-primary" onClick={openCreateModal}>
            <Plus size={16} aria-hidden="true" />
            <span>Thêm ứng dụng</span>
          </button>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="lh-card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên, mô tả hoặc thẻ..."
            aria-label="Tìm ứng dụng"
            className="lh-input pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Lọc theo danh mục"
            className="lh-input w-auto min-w-[140px]"
          >
            <option value="all">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`lh-btn-secondary px-3 ${showArchived ? 'border-[var(--primary)] text-[var(--primary)]' : ''}`}
            onClick={() => setShowArchived((v) => !v)}
            aria-pressed={showArchived}
          >
            <EyeOff size={15} aria-hidden="true" />
            <span className="text-xs">Ẩn / Lưu trữ</span>
          </button>

          <div className="flex rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Chế độ lưới"
              aria-pressed={viewMode === 'grid'}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-md ${
                viewMode === 'grid' ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted)]'
              }`}
            >
              <LayoutGrid size={16} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="Chế độ danh sách"
              aria-pressed={viewMode === 'list'}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-md ${
                viewMode === 'list' ? 'bg-[var(--surface)] text-[var(--primary)] shadow-sm' : 'text-[var(--muted)]'
              }`}
            >
              <List size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Import / Export bar */}
      <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
        <button type="button" className="lh-btn-secondary min-h-[36px] px-3 text-xs" onClick={handleExportAppsJson}>
          <Download size={14} aria-hidden="true" />
          <span>Xuất danh sách JSON</span>
        </button>
        <label className="lh-btn-secondary min-h-[36px] cursor-pointer px-3 text-xs">
          <Upload size={14} aria-hidden="true" />
          <span>Nhập danh sách JSON</span>
          <input type="file" accept="application/json" className="hidden" onChange={(e) => void handleImportAppsJson(e)} />
        </label>
      </div>

      {/* App Grid / List */}
      {filteredApps.length === 0 ? (
        <div className="lh-card p-8 text-center">
          <p className="text-base font-medium text-[var(--text)]">Chưa có ứng dụng phù hợp</p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Thêm một website mới bằng URL hoặc nhập bộ gợi ý các dự án của bạn.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button type="button" className="lh-btn-secondary" onClick={openStarterCatalogModal}>
              Nhập gợi ý hệ sinh thái
            </button>
            <button type="button" className="lh-btn-primary" onClick={openCreateModal}>
              Thêm ứng dụng
            </button>
          </div>
        </div>
      ) : (
        <div
          className={
            viewMode === 'grid'
              ? 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
              : 'space-y-3'
          }
        >
          {filteredApps.map((app, index) => {
            const configured = Boolean(app.url && isValidSafeWebUrl(app.url, true));
            const shortcuts = app.shortcuts ?? [];

            return (
              <article
                key={app.id}
                draggable
                onDragStart={(e) => {
                  setDraggedAppId(app.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', app.id);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverAppId !== app.id) setDragOverAppId(app.id);
                }}
                onDragLeave={() => {
                  if (dragOverAppId === app.id) setDragOverAppId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const srcId = draggedAppId || e.dataTransfer.getData('text/plain');
                  setDraggedAppId(null);
                  setDragOverAppId(null);
                  if (srcId) void handleDropReorder(srcId, app.id);
                }}
                onDragEnd={() => {
                  setDraggedAppId(null);
                  setDragOverAppId(null);
                }}
                className={`lh-card lh-card-hover flex flex-col justify-between p-4 ${
                  dragOverAppId === app.id && draggedAppId !== app.id
                    ? 'border-[var(--primary)] ring-1 ring-[var(--primary)]'
                    : ''
                } ${draggedAppId === app.id ? 'opacity-65' : ''}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        className="inline-flex h-8 w-5 shrink-0 cursor-grab items-center justify-center text-[var(--muted)] active:cursor-grabbing"
                        title="Kéo để đổi thứ tự"
                        aria-hidden="true"
                      >
                        <GripVertical size={15} />
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          configured
                            ? launchAppUrl(app, undefined, () => void refreshAll())
                            : openEditModal(app)
                        }
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <AppIcon
                          iconType={app.iconType}
                          iconValue={app.iconValue}
                          color={app.color}
                          size={20}
                        />
                        <div className="min-w-0">
                          <h2 className="truncate text-base font-semibold text-[var(--text)]">
                            {app.name}
                          </h2>
                          <span
                            className={`inline-block text-xs font-medium ${
                              configured ? 'text-[var(--primary)]' : 'text-[var(--warning)]'
                            }`}
                          >
                            {configured ? 'Đã cấu hình URL' : 'Chưa cấu hình URL'}
                          </span>
                        </div>
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={app.isPinned ? `Bỏ ghim ${app.name}` : `Ghim ${app.name}`}
                        aria-pressed={app.isPinned}
                        onClick={() => void handleQuickToggle(app, 'isPinned')}
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                          app.isPinned
                            ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                            : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)]'
                        }`}
                      >
                        <Pin size={15} />
                      </button>
                      <button
                        type="button"
                        aria-label={app.isFavorite ? `Bỏ yêu thích ${app.name}` : `Yêu thích ${app.name}`}
                        aria-pressed={app.isFavorite}
                        onClick={() => void handleQuickToggle(app, 'isFavorite')}
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${
                          app.isFavorite
                            ? 'text-[var(--warning)]'
                            : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)]'
                        }`}
                      >
                        <Star size={15} fill={app.isFavorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>

                  {app.description ? (
                    <p className="mt-2.5 line-clamp-2 text-sm text-[var(--text-secondary)]">
                      {app.description}
                    </p>
                  ) : null}

                  {app.tags.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {app.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-xs text-[var(--muted)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {configured ? (
                      <button
                        type="button"
                        className="lh-btn-primary min-h-[40px] flex-1 px-3 text-xs"
                        onClick={() => launchAppUrl(app, undefined, () => void refreshAll())}
                      >
                        <ExternalLink size={14} aria-hidden="true" />
                        <span>Mở website</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="lh-btn-secondary min-h-[40px] flex-1 px-3 text-xs"
                        onClick={() => openEditModal(app)}
                      >
                        <span>Nhập URL</span>
                      </button>
                    )}

                    {shortcuts.length > 0 ? (
                      <button
                        type="button"
                        className="lh-btn-secondary min-h-[40px] px-3 text-xs"
                        onClick={() => setPickerApp(app)}
                      >
                        Lối tắt ({shortcuts.length})
                      </button>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between pt-1 text-xs text-[var(--muted)]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(app)}
                        className="inline-flex h-8 items-center gap-1 rounded-md px-2 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                      >
                        <Pencil size={13} aria-hidden="true" />
                        <span>Sửa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShortcutModalAppId(app.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-md px-2 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
                      >
                        <Link2 size={13} aria-hidden="true" />
                        <span>Shortcut</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => void handleMoveOrder(index, -1)}
                        aria-label={`Đưa ${app.name} lên`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)] disabled:opacity-35"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={index === filteredApps.length - 1}
                        onClick={() => void handleMoveOrder(index, 1)}
                        aria-label={`Đưa ${app.name} xuống`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)] disabled:opacity-35"
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQuickToggle(app, 'isArchived')}
                        aria-label={`Lưu trữ ${app.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
                      >
                        <Archive size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteApp(app.id)}
                        aria-label={`Xóa ${app.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Shortcut Picker */}
      <ShortcutPickerDialog
        app={pickerApp}
        open={Boolean(pickerApp)}
        onOpenChange={(o) => !o && setPickerApp(null)}
        onConfigureUrl={(a) => openEditModal(a)}
        onAfterLaunch={() => void refreshAll()}
      />

      {/* Add / Edit App Modal */}
      <ModalDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={form.id ? 'Chỉnh sửa ứng dụng' : 'Thêm ứng dụng mới'}
        description="Nhập URL website và thông tin phân loại để quản lý tập trung."
      >
        <form onSubmit={(e) => void handleSaveApp(e)} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              URL website chính (tùy chọn nếu chưa triển khai)
            </label>
            <div className="mt-1 flex gap-2">
              <input
                type="url"
                value={form.url}
                onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://example.com"
                className="lh-input flex-1"
              />
              <button
                type="button"
                className="lh-btn-secondary shrink-0 px-3 text-xs"
                disabled={fetchingMeta || !form.url.trim()}
                onClick={() => void handleFetchMetadata()}
              >
                {fetchingMeta ? 'Đang lấy...' : 'Lấy thông tin'}
              </button>
            </div>
            {duplicateAppMatch ? (
              <p className="mt-1.5 rounded-lg border border-[var(--warning)] bg-[var(--warning-soft)] px-2.5 py-1.5 text-xs text-[var(--warning)]" role="status">
                Đường dẫn này trùng với ứng dụng đã có: {duplicateAppMatch.name}. Hãy chỉnh sửa bản hiện có thay vì tạo trùng.
              </p>
            ) : null}
          </div>

          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Tên ứng dụng *
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ví dụ: IELTSPathway"
              className="lh-input mt-1"
            />
          </label>

          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Mô tả
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              className="lh-input mt-1 py-2"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Danh mục
              <select
                value={form.categoryId}
                onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value }))}
                className="lh-input mt-1"
              >
                <option value="">Không phân loại</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Thẻ (phân tách bằng dấu phẩy)
              <input
                type="text"
                value={form.tagsText}
                onChange={(e) => setForm((p) => ({ ...p, tagsText: e.target.value }))}
                placeholder="ielts, hoc-tap"
                className="lh-input mt-1"
              />
            </label>
          </div>

          <div className="space-y-2">
            {matchedStarterFaviconTemplate && form.iconType !== 'favicon' ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs">
                <span>Đang dùng biểu tượng tùy chỉnh thay cho logo gốc của {matchedStarterFaviconTemplate.name}.</span>
                <button
                  type="button"
                  className="shrink-0 font-semibold text-[var(--primary)] underline"
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      iconType: 'favicon',
                      iconValue: matchedStarterFaviconTemplate.iconValue,
                      color: matchedStarterFaviconTemplate.color,
                    }))
                  }
                >
                  Khôi phục logo gốc
                </button>
              </div>
            ) : null}
            <IconColorPicker
              idPrefix="app-form"
              iconValue={form.iconValue}
              color={form.color}
              previewLabel={form.name || 'Biểu tượng ứng dụng'}
              onChangeIcon={(nextIcon) =>
                setForm((p) => ({ ...p, iconType: 'lucide', iconValue: nextIcon }))
              }
              onChangeColor={(nextColor) => setForm((p) => ({ ...p, color: nextColor }))}
            />
          </div>
          <span className="hidden" aria-hidden="true">{AVAILABLE_ICON_NAMES.length}</span>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Repository GitHub
              <input
                type="url"
                value={form.repoUrl}
                onChange={(e) => setForm((p) => ({ ...p, repoUrl: e.target.value }))}
                placeholder="https://github.com/..."
                className="lh-input mt-1"
              />
            </label>
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              URL tài liệu
              <input
                type="url"
                value={form.docsUrl}
                onChange={(e) => setForm((p) => ({ ...p, docsUrl: e.target.value }))}
                placeholder="https://..."
                className="lh-input mt-1"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.isPinned}
                onChange={(e) => setForm((p) => ({ ...p, isPinned: e.target.checked }))}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>Ghim lên Hôm nay</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.isFavorite}
                onChange={(e) => setForm((p) => ({ ...p, isFavorite: e.target.checked }))}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>Yêu thích</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.isHidden}
                onChange={(e) => setForm((p) => ({ ...p, isHidden: e.target.checked }))}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>Ẩn khỏi danh sách chính</span>
            </label>
          </div>

          {formError ? (
            <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]" role="alert">
              {formError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="lh-btn-secondary" onClick={() => setFormOpen(false)}>
              Hủy
            </button>
            <button type="submit" className="lh-btn-primary" disabled={saving || Boolean(duplicateAppMatch)}>
              {saving ? 'Đang lưu...' : 'Lưu ứng dụng'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Shortcut Manager Modal */}
      <ModalDialog
        open={Boolean(shortcutModalApp)}
        onOpenChange={(o) => {
          if (!o) {
            setShortcutModalAppId(null);
            setEditingShortcutId(null);
          }
        }}
        title={`Lối tắt: ${shortcutModalApp?.name ?? ''}`}
        description="Thêm, sửa, sắp xếp thứ tự hoặc xóa đường dẫn con và URL truy cập nhanh."
      >
        {shortcutModalApp ? (
          <div className="space-y-4">
            {(shortcutModalApp.shortcuts ?? []).length === 0 ? (
              <p className="text-sm text-[var(--muted)]">Chưa có shortcut nào.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
                {(shortcutModalApp.shortcuts ?? []).map((sc, scIdx, arr) =>
                  editingShortcutId === sc.id ? (
                    <li key={sc.id} className="p-3">
                      <form onSubmit={(e) => void handleSaveShortcutEdit(e)} className="space-y-2">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            required
                            value={editShortcutLabel}
                            onChange={(e) => setEditShortcutLabel(e.target.value)}
                            aria-label="Tên lối tắt đang sửa"
                            className="lh-input min-h-[38px] text-xs"
                          />
                          <input
                            type="text"
                            required
                            value={editShortcutPath}
                            onChange={(e) => setEditShortcutPath(e.target.value)}
                            aria-label="Đường dẫn lối tắt đang sửa"
                            className="lh-input min-h-[38px] text-xs"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            className="lh-btn-secondary min-h-[34px] px-3 text-xs"
                            onClick={() => setEditingShortcutId(null)}
                          >
                            Hủy
                          </button>
                          <button type="submit" className="lh-btn-primary min-h-[34px] px-3 text-xs">
                            Lưu lối tắt
                          </button>
                        </div>
                      </form>
                    </li>
                  ) : (
                    <li key={sc.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{sc.label}</div>
                        <div className="truncate text-xs text-[var(--muted)]">{sc.pathOrUrl}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          disabled={scIdx === 0}
                          onClick={() => void handleMoveShortcutOrder(scIdx, -1)}
                          aria-label={`Đưa lối tắt ${sc.label} lên`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] disabled:opacity-35"
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={scIdx === arr.length - 1}
                          onClick={() => void handleMoveShortcutOrder(scIdx, 1)}
                          aria-label={`Đưa lối tắt ${sc.label} xuống`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] disabled:opacity-35"
                        >
                          <ArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingShortcutId(sc.id);
                            setEditShortcutLabel(sc.label);
                            setEditShortcutPath(sc.pathOrUrl);
                          }}
                          aria-label={`Sửa shortcut ${sc.label}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteShortcut(sc)}
                          aria-label={`Xóa shortcut ${sc.label}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </li>
                  ),
                )}
              </ul>
            )}

            <form onSubmit={(e) => void handleAddShortcut(e)} className="space-y-3 border-t border-[var(--border)] pt-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={newShortcutLabel}
                  onChange={(e) => setNewShortcutLabel(e.target.value)}
                  placeholder="Tên lối tắt (ví dụ: Reading)"
                  className="lh-input"
                />
                <input
                  type="text"
                  required
                  value={newShortcutPath}
                  onChange={(e) => setNewShortcutPath(e.target.value)}
                  placeholder="/reading hoặc https://..."
                  className="lh-input"
                />
              </div>
              <button type="submit" className="lh-btn-primary w-full">
                Thêm lối tắt
              </button>
            </form>
          </div>
        ) : null}
      </ModalDialog>

      {/* Starter Ecosystem Catalog Modal */}
      <ModalDialog
        open={starterOpen}
        onOpenChange={setStarterOpen}
        title="Danh mục ứng dụng hệ sinh thái"
        description="Thêm các ứng dụng chưa có trong tài khoản của bạn mà không tạo trùng hay ghi đè tùy chỉnh đã lưu."
      >
        <div className="space-y-3">
          {STARTER_APP_CATALOG.map((item) => {
            const alreadyInstalled = installedStarterKeys.has(item.key);
            const checked = selectedStarterKeys.includes(item.key);
            return (
              <div
                key={item.key}
                className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-3"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  aria-label={`Chọn ${item.name}`}
                  onChange={(e) => {
                    setSelectedStarterKeys((prev) =>
                      e.target.checked ? [...prev, item.key] : prev.filter((k) => k !== item.key),
                    );
                  }}
                  className="mt-1 h-4 w-4 shrink-0 accent-[var(--primary)]"
                />
                <AppIcon
                  iconType={item.iconType ?? 'lucide'}
                  iconValue={item.iconValue}
                  color={item.color}
                  size={18}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">{item.name}</span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        alreadyInstalled
                          ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                          : 'bg-[var(--warning-soft)] text-[var(--warning)]'
                      }`}
                    >
                      {alreadyInstalled ? 'Đã có trong thư viện' : 'Chưa thêm'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">{item.description}</p>
                  <p className="mt-1 truncate text-xs text-[var(--primary)]">
                    {item.url ? item.url : 'Chưa cấu hình URL production'}
                  </p>
                </div>
                {!alreadyInstalled ? (
                  <button
                    type="button"
                    className="lh-btn-secondary min-h-[36px] shrink-0 px-3 text-xs"
                    disabled={importingStarterKey === item.key}
                    onClick={() => void handleImportSingleStarter(item.key)}
                  >
                    {importingStarterKey === item.key ? 'Đang thêm...' : 'Thêm ngay'}
                  </button>
                ) : null}
              </div>
            );
          })}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="lh-btn-secondary" onClick={() => setStarterOpen(false)}>
              Đóng
            </button>
            <button
              type="button"
              className="lh-btn-primary"
              disabled={selectedStarterKeys.length === 0}
              onClick={() => void handleImportStarter()}
            >
              Nhập {selectedStarterKeys.length} ứng dụng
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
