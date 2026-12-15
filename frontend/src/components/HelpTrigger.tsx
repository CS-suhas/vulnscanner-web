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
      className="inline-flex items-center gap-1 rounded-full p-0.5 text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
    >
      <HelpCircle className="h-4 w-4" />
      {label ? <span className="text-xs font-medium">{label}</span> : null}
    </button>
  );
}
