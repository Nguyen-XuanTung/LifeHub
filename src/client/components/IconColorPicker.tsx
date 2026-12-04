import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import {
  CURATED_PICKER_COLORS,
  ICON_CATEGORIES,
  ICON_CATALOG,
  searchIconCatalog,
  type IconCategoryKey,
} from '@shared/domain/icons';
import { GlyphIcon } from './AppIcon';

const RECENT_ICONS_KEY = 'lh_recent_icons_v1';

function readRecentIcons(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_ICONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

function recordRecentIcon(iconName: string): string[] {
  const prev = readRecentIcons().filter((x) => x !== iconName);
  const next = [iconName, ...prev].slice(0, 8);
  try {
    localStorage.setItem(RECENT_ICONS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota
  }
  return next;
}

export function IconColorPicker({
  iconValue,
  color,
  onChangeIcon,
  onChangeColor,
  previewLabel,
  idPrefix = 'picker',
}: {
  iconValue: string;
  color: string;
  onChangeIcon: (nextIcon: string) => void;
  onChangeColor: (nextColor: string) => void;
  previewLabel?: string;
  idPrefix?: string;
}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<IconCategoryKey | 'all'>('all');
  const [recentIcons, setRecentIcons] = useState<string[]>(() => readRecentIcons());

  const filteredIcons = useMemo(() => searchIconCatalog(search, category), [category, search]);
  const selectedEntry = useMemo(
    () => ICON_CATALOG.find((item) => item.name === iconValue) ?? null,
    [iconValue],
  );

  function handleSelectIcon(name: string) {
    onChangeIcon(name);
    setRecentIcons(recordRecentIcon(name));
  }

  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
      {/* Live Preview */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          >
            <GlyphIcon name={iconValue} size={22} />
          </span>
          <div>
            <div className="text-sm font-semibold text-[var(--text)]">
              {previewLabel?.trim() || 'Xem trước biểu tượng'}
            </div>
            <div className="text-xs text-[var(--muted)]">
              {selectedEntry ? `${selectedEntry.labelVi} (${selectedEntry.name})` : iconValue}
            </div>
          </div>
        </div>
        <span className="font-mono text-xs text-[var(--muted)]">{color.toUpperCase()}</span>
      </div>

      {/* Color Swatches + Custom Color */}
      <div>
        <span className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
          Màu sắc
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {CURATED_PICKER_COLORS.map((c) => {
            const active = c.hex.toLowerCase() === color.toLowerCase();
            return (
              <button
                key={c.hex}
                type="button"
                onClick={() => onChangeColor(c.hex)}
                aria-label={`Chọn màu ${c.label}`}
                aria-pressed={active}
                title={c.label}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform ${
                  active ? 'scale-105 border-[var(--text)]' : 'border-transparent hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              >
                {active ? <Check size={14} className="text-white" aria-hidden="true" /> : null}
              </button>
            );
          })}
          <label
            htmlFor={`${idPrefix}-custom-color`}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
          >
            <span>Tùy chỉnh</span>
            <input
              id={`${idPrefix}-custom-color`}
              type="color"
              value={/^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#315C49'}
              onChange={(e) => onChangeColor(e.target.value)}
              aria-label="Chọn màu tùy chỉnh"
              className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>
        </div>
      </div>

      {/* Icon Search + Categories */}
      <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm biểu tượng (học tập, drive, code, video...)"
            aria-label="Tìm biểu tượng"
            className="lh-input min-h-[38px] pl-8 text-xs"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`min-h-[32px] shrink-0 rounded-lg px-2.5 text-xs font-medium transition-colors ${
              category === 'all'
                ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
            }`}
          >
            Tất cả
          </button>
          {ICON_CATEGORIES.map((cat) => (
            <button
              key={cat.key}
              type="button"
              onClick={() => setCategory(cat.key)}
              className={`min-h-[32px] shrink-0 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                category === cat.key
                  ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                  : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Recent icons */}
        {recentIcons.length > 0 && category === 'all' && !search.trim() ? (
          <div>
            <div className="mb-1 text-[11px] font-medium text-[var(--muted)]">Gần đây</div>
            <div className="flex flex-wrap gap-1.5">
              {recentIcons.map((name) => {
                const active = iconValue === name;
                return (
                  <button
                    key={`recent-${name}`}
                    type="button"
                    onClick={() => handleSelectIcon(name)}
                    aria-label={`Chọn nhanh biểu tượng ${name}`}
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <GlyphIcon name={name} size={17} />
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Icon Grid */}
        <div
          className="grid max-h-[168px] grid-cols-6 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-8"
          role="listbox"
          aria-label="Danh sách biểu tượng"
        >
          {filteredIcons.length === 0 ? (
            <div className="col-span-full py-4 text-center text-xs text-[var(--muted)]">
              Không tìm thấy biểu tượng phù hợp.
            </div>
          ) : (
            filteredIcons.map((item) => {
              const active = iconValue === item.name;
              return (
                <button
                  key={item.name}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => handleSelectIcon(item.name)}
                  title={`${item.labelVi} (${item.name})`}
                  aria-label={`${item.labelVi} (${item.name})`}
                  className={`inline-flex min-h-[42px] items-center justify-center rounded-lg border transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <GlyphIcon name={item.name} size={18} />
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
