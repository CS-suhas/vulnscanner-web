import { severityBadgeClass } from '../utils/severity';

interface SeverityBadgeProps {
  severity?: string | null;
}

export function SeverityBadge({ severity }: SeverityBadgeProps) {
  const label = severity ?? 'UNKNOWN';
  return (
    <span
      className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${severityBadgeClass(label)}`}
    >
      {label}
    </span>
  );
}
