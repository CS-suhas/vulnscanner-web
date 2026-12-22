import type { SeverityCountsSchema } from '../api/generated/model';

export type SeverityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';

export const SEVERITY_ORDER: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  UNKNOWN: 0,
};

export interface SeverityMeta {
  key: keyof SeverityCountsSchema;
  label: SeverityLevel;
  badge: string;
  accentBar: string;
  countText: string;
}

export const SEVERITIES: SeverityMeta[] = [
  {
    key: 'critical',
    label: 'CRITICAL',
    badge: 'bg-red-50 text-red-800 border-red-200',
    accentBar: 'border-t-red-600',
    countText: 'text-red-700',
  },
  {
    key: 'high',
    label: 'HIGH',
    badge: 'bg-orange-50 text-orange-800 border-orange-200',
    accentBar: 'border-t-orange-600',
    countText: 'text-orange-700',
  },
  {
    key: 'medium',
    label: 'MEDIUM',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    accentBar: 'border-t-amber-500',
    countText: 'text-amber-700',
  },
  {
    key: 'low',
    label: 'LOW',
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
    accentBar: 'border-t-sky-600',
    countText: 'text-sky-700',
  },
  {
    key: 'unknown',
    label: 'UNKNOWN',
    badge: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    accentBar: 'border-t-zinc-400',
    countText: 'text-zinc-700',
  },
];

const SEVERITY_BADGE_MAP: Record<string, string> = Object.fromEntries(
  SEVERITIES.map((s) => [s.label, s.badge]),
);

export function severityBadgeClass(sev?: string | null): string {
  return (sev && SEVERITY_BADGE_MAP[sev]) || 'bg-zinc-100 text-zinc-700 border-zinc-200';
}

export function advisoryUrl(id: string): string {
  return `https://osv.dev/vulnerability/${encodeURIComponent(id)}`;
}
