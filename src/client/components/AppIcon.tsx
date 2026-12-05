import { createElement, useState } from 'react';
import { Globe, Orbit } from 'lucide-react';
import { LUCIDE_ICON_MAP, resolveLucideIcon } from './iconMap';

export type AppIconName = keyof typeof LUCIDE_ICON_MAP;

export const AVAILABLE_ICON_NAMES: string[] = Object.keys(LUCIDE_ICON_MAP);

export function GlyphIcon({
  name,
  size = 18,
  className = '',
  strokeWidth = 1.9,
}: {
  name: string;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  return createElement(resolveLucideIcon(name, Globe), {
    size,
    strokeWidth,
    className,
    'aria-hidden': true,
  });
}

export function AppIcon({
  iconType,
  iconValue,
  color,
  size = 20,
}: {
  iconType: 'lucide' | 'favicon' | 'monogram';
  iconValue: string;
  color: string;
  size?: number;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (iconType === 'favicon' && /^https:\/\//i.test(iconValue) && failedSrc !== iconValue) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
        style={{ width: size + 16, height: size + 16 }}
      >
        <img
          src={iconValue}
          alt=""
          aria-hidden="true"
          width={size + 16}
          height={size + 16}
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(iconValue)}
        />
      </span>
    );
  }

  if (iconType === 'favicon' && iconValue.toLowerCase().includes('knowledgeverse')) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-xl text-white"
        style={{ width: size + 16, height: size + 16, backgroundColor: color }}
        aria-hidden="true"
      >
        {createElement(Orbit, { size, strokeWidth: 1.9 })}
      </span>
    );
  }

  if (iconType === 'monogram') {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-xl font-semibold text-white"
        style={{
          width: size + 16,
          height: size + 16,
          backgroundColor: color,
          fontSize: Math.max(12, Math.round(size * 0.65)),
        }}
        aria-hidden="true"
      >
        {iconValue.slice(0, 2).toUpperCase()}
      </span>
    );
  }

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-xl text-white"
      style={{ width: size + 16, height: size + 16, backgroundColor: color }}
      aria-hidden="true"
    >
      {createElement(resolveLucideIcon(iconValue, Globe), { size, strokeWidth: 1.9 })}
    </span>
  );
}
