import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Calendar,
  CheckSquare,
  ExternalLink,
  FileText,
  Folder,
  FolderKanban,
  Gauge,
  Grid2x2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { DOCUMENT_TYPE_META } from '@shared/domain/documents';
import { isValidSafeWebUrl, resolveShortcutTargetUrl } from '@shared/domain/validation';
import { useAppState } from '../context/AppStateContext';
import { launchAppUrl } from './AppLauncherModal';

interface PaletteItem {
  id: string;
  kindLabel: string;
  title: string;
  subtitle: string;
  keywords: string;
  icon: typeof Search;
  onSelect: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setQuickCaptureOpen,
    apps,
    tasks,
    projects,
    reminders,
    events,
    documents,
    documentCollections,
    openDocument,
  } = useAppState();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const closePalette = useCallback(() => {
    setQuery('');
    setSelectedIndex(0);
    setCommandPaletteOpen(false);
  }, [setCommandPaletteOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const result: PaletteItem[] = [
      {
        id: 'action-quick-capture',
        kindLabel: 'Thao tác',
        title: 'Ghi nhận nhanh công việc mới',
        subtitle: 'Mở hộp nhập công việc với phân tích ngày giờ tự động (phím N)',
        keywords: 'tao cong viec moi inbox quick capture them',
        icon: Plus,
        onSelect: () => {
          closePalette();
          setQuickCaptureOpen(true);
        },
      },
      {
        id: 'action-add-doc',
        kindLabel: 'Thao tác',
        title: 'Thêm tài liệu mới',
        subtitle: 'Lưu link Google Drive, Docs, PDF hoặc Notion vào Tài liệu',
        keywords: 'them tai lieu document drive pdf notion link',
        icon: FileText,
        onSelect: () => {
          closePalette();
          navigate('/documents?new=1');
        },
      },
      {
        id: 'nav-documents',
        kindLabel: 'Màn hình',
        title: 'Đi tới Tài liệu cá nhân',
        subtitle: 'Quản lý tài liệu, bộ sưu tập và đường dẫn Google Drive',
        keywords: 'tai lieu documents drive thu muc bo suu tap',
        icon: Folder,
        onSelect: () => {
          closePalette();
          navigate('/documents');
        },
      },
      {
        id: 'nav-tasks',
        kindLabel: 'Màn hình',
        title: 'Đi tới Công việc và Dự án',
        subtitle: 'Xem Inbox, Hôm nay, Kanban và Dự án',
        keywords: 'cong viec tasks du an kanban inbox',
        icon: CheckSquare,
        onSelect: () => {
          closePalette();
          navigate('/tasks');
        },
      },
      {
        id: 'nav-ai-cockpit',
        kindLabel: 'Màn hình',
        title: 'Đi tới AI Cockpit',
        subtitle: 'Theo dõi hạn mức Google Antigravity và quản lý tài khoản AI',
        keywords: 'ai cockpit antigravity quota han muc google',
        icon: Gauge,
        onSelect: () => {
          closePalette();
          navigate('/ai-cockpit');
        },
      },
      {
        id: 'nav-calendar',
        kindLabel: 'Màn hình',
        title: 'Đi tới Lịch và Mục tiêu',
        subtitle: 'Lịch trình, nhắc nhở và mục tiêu cá nhân',
        keywords: 'lich calendar nhac nho muc tieu',
        icon: Calendar,
        onSelect: () => {
          closePalette();
          navigate('/calendar');
        },
      },
    ];

    for (const app of apps.filter((a) => !a.isArchived)) {
      const appKeywords = `${app.name} ${app.description} ${app.tags.join(' ')}`.toLowerCase();
      result.push({
        id: `app-${app.id}`,
        kindLabel: 'Ứng dụng',
        title: app.name,
        subtitle: app.url ?? 'Chưa cấu hình URL',
        keywords: appKeywords,
        icon: app.url && isValidSafeWebUrl(app.url, true) ? ExternalLink : Grid2x2,
        onSelect: () => {
          closePalette();
          if (app.url && isValidSafeWebUrl(app.url, true)) {
            launchAppUrl(app);
          } else {
            navigate('/apps');
          }
        },
      });
      for (const sc of app.shortcuts ?? []) {
        const scTarget = resolveShortcutTargetUrl(app.url, sc.pathOrUrl);
        if (!scTarget) continue;
        result.push({
          id: `app-sc-${sc.id}`,
          kindLabel: `Lối tắt · ${app.name}`,
          title: `${sc.label} (${app.name})`,
          subtitle: scTarget,
          keywords: `${sc.label} ${sc.pathOrUrl} ${appKeywords}`.toLowerCase(),
          icon: ExternalLink,
          onSelect: () => {
            closePalette();
            launchAppUrl(app, sc);
          },
        });
      }
    }

    for (const col of documentCollections.filter((c) => !c.deletedAt)) {
      result.push({
        id: `doc-col-${col.id}`,
        kindLabel: 'Bộ sưu tập',
        title: col.name,
        subtitle: col.description || 'Bộ sưu tập tài liệu',
        keywords: `${col.name} ${col.description} bo suu tap tai lieu`.toLowerCase(),
        icon: Folder,
        onSelect: () => {
          closePalette();
          navigate(`/documents?collectionId=${encodeURIComponent(col.id)}`);
        },
      });
    }

    for (const doc of documents.filter((d) => !d.deletedAt && !d.isArchived).slice(0, 60)) {
      result.push({
        id: `doc-${doc.id}`,
        kindLabel: DOCUMENT_TYPE_META[doc.docType].shortLabel,
        title: doc.title,
        subtitle: doc.description || doc.notes || DOCUMENT_TYPE_META[doc.docType].label,
        keywords: `${doc.title} ${doc.description} ${doc.notes} ${doc.tags.join(' ')} ${DOCUMENT_TYPE_META[doc.docType].label}`.toLowerCase(),
        icon: FileText,
        onSelect: () => {
          closePalette();
          openDocument(doc);
        },
      });
    }

    for (const proj of projects.filter((p) => p.status !== 'archived')) {
      result.push({
        id: `proj-${proj.id}`,
        kindLabel: 'Dự án',
        title: proj.name,
        subtitle: proj.description || 'Dự án cá nhân',
        keywords: `${proj.name} ${proj.description}`.toLowerCase(),
        icon: FolderKanban,
        onSelect: () => {
          closePalette();
          navigate(`/tasks?view=projects&projectId=${encodeURIComponent(proj.id)}`);
        },
      });
    }

    for (const task of tasks.filter((t) => t.status !== 'archived').slice(0, 40)) {
      result.push({
        id: `task-${task.id}`,
        kindLabel: task.status === 'done' ? 'Đã xong' : 'Công việc',
        title: task.title,
        subtitle: task.dueDate ? `Hạn ${task.dueDate}${task.dueTime ? ` lúc ${task.dueTime}` : ''}` : 'Chưa đặt hạn',
        keywords: `${task.title} ${task.description} ${task.tags.join(' ')}`.toLowerCase(),
        icon: CheckSquare,
        onSelect: () => {
          closePalette();
          navigate(`/tasks?taskId=${encodeURIComponent(task.id)}`);
        },
      });
    }

    for (const rem of reminders.slice(0, 20)) {
      result.push({
        id: `rem-${rem.id}`,
        kindLabel: 'Nhắc nhở',
        title: rem.title,
        subtitle: `${rem.localTime} (${rem.scheduleKind})`,
        keywords: `${rem.title} ${rem.body}`.toLowerCase(),
        icon: Bell,
        onSelect: () => {
          closePalette();
          navigate('/calendar');
        },
      });
    }

    for (const ev of events.slice(0, 20)) {
      result.push({
        id: `ev-${ev.id}`,
        kindLabel: 'Sự kiện',
        title: ev.title,
        subtitle: ev.startUtc.slice(0, 10),
        keywords: `${ev.title} ${ev.description}`.toLowerCase(),
        icon: Calendar,
        onSelect: () => {
          closePalette();
          navigate('/calendar');
        },
      });
    }

    return result;
  }, [apps, closePalette, documentCollections, documents, events, navigate, openDocument, projects, reminders, setQuickCaptureOpen, tasks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    return items
      .filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.subtitle.toLowerCase().includes(q) ||
          it.keywords.includes(q),
      )
      .slice(0, 18);
  }, [items, query]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePalette();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault();
        filtered[selectedIndex]!.onSelect();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closePalette, commandPaletteOpen, filtered, selectedIndex]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-3 pt-14 sm:p-6 sm:pt-20"
      role="dialog"
      aria-modal="true"
      aria-label="Tìm kiếm và điều hướng nhanh"
      onClick={(e) => {
        if (e.target === e.currentTarget) closePalette();
      }}
    >
      <div className="lh-sheet-in w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl">
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <Search size={18} className="shrink-0 text-[var(--muted)]" aria-hidden="true" />
          <input
            type="text"
            autoFocus
            className="w-full bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
            placeholder="Tìm ứng dụng, tài liệu, bộ sưu tập, công việc hoặc nhắc nhở..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            aria-label="Từ khóa tìm kiếm nhanh"
          />
          <button
            type="button"
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
            onClick={closePalette}
            aria-label="Đóng bảng tìm kiếm nhanh"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[60dvh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-[var(--muted)]">
              Không tìm thấy mục phù hợp. Nhấn &quot;Tạo công việc&quot; để ghi nhận mới.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onSelect}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex min-h-[46px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                    active ? 'bg-[var(--primary-soft)] text-[var(--primary)]' : 'hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Icon size={16} className="shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{item.title}</div>
                      <div className="truncate text-xs text-[var(--muted)]">{item.subtitle}</div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                    {item.kindLabel}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
