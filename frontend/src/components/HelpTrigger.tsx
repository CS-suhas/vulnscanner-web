import { HelpCircle } from 'lucide-react';

interface HelpTriggerProps {
  topicId: string;
  label?: string;
  onOpenHelp: (topicId: string) => void;
}

export function HelpTrigger({ topicId, label, onOpenHelp }: HelpTriggerProps) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpenHelp(topicId);
      }}
      title={`Open guide: ${label ?? topicId}`}
      aria-label={`Help for ${label ?? topicId}`}
      className="inline-flex items-center gap-1 rounded p-0.5 text-zinc-400 transition hover:bg-zinc-200/70 hover:text-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
    >
      <HelpCircle className="h-3.5 w-3.5" />
      {label ? <span className="text-xs font-medium">{label}</span> : null}
    </button>
  );
}
