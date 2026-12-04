import { useState } from 'react';
import {
  BookOpen,
  Brain,
  Code2,
  Compass,
  FileText,
  Gamepad2,
  Globe,
  Languages,
  Network,
  Sparkles,
  Terminal,
  Wallet,
} from 'lucide-react';

const ICON_MAP = {
  BookOpen,
  Languages,
  Gamepad2,
  Network,
  Globe,
  Code2,
  Wallet,
  Brain,
  Sparkles,
  Compass,
  Terminal,
  FileText,
} as const;

export type AppIconName = keyof typeof ICON_MAP;

export const AVAILABLE_ICON_NAMES: AppIconName[] = Object.keys(ICON_MAP) as AppIconName[];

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
          width={size}
          height={size}
          className="object-contain"
          loading="lazy"
          onError={() => setFailedSrc(iconValue)}
        />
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

  const IconComponent = ICON_MAP[iconValue as AppIconName] ?? Globe;
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-xl text-white"
      style={{ width: size + 16, height: size + 16, backgroundColor: color }}
      aria-hidden="true"
    >
      <IconComponent size={size} strokeWidth={1.9} />
    </span>
  );
}
