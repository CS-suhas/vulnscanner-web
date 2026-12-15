import { BookOpen, Lightbulb, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DOC_TOPICS } from '../docs/topics';

interface DocsSidebarProps {
  open: boolean;
  activeTopicId: string | null;
  onSelectTopic: (topicId: string) => void;
  onClose: () => void;
}

const CATEGORIES = ['Basics', 'Helm Stacks', 'Results & Gates', 'Configuration'] as const;

export function DocsSidebar({ open, activeTopicId, onSelectTopic, onClose }: DocsSidebarProps) {
  const [query, setQuery] = useState('');
  const topicRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (open && activeTopicId) {
      const el = topicRefs.current[activeTopicId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [open, activeTopicId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DOC_TOPICS;
    return DOC_TOPICS.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.body.some((p) => p.toLowerCase().includes(q)) ||
        t.category.toLowerCase().includes(q),
    );
  }, [query]);

  if (!open) return null;

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-slate-200 bg-white lg:w-96">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-semibold text-slate-900">Guide &amp; Documentation</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          aria-label="Close guide"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-slate-200 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guide topics..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {filtered.length === 0 ? (
          <p className="text-center text-sm text-slate-500">No guide topics match "{query}".</p>
        ) : (
          CATEGORIES.map((category) => {
            const items = filtered.filter((t) => t.category === category);
            if (items.length === 0) return null;
            return (
              <div key={category} className="space-y-2.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{category}</h3>
                {items.map((topic) => {
                  const isActive = activeTopicId === topic.id;
                  return (
                    <article
                      key={topic.id}
                      ref={(node) => {
                        topicRefs.current[topic.id] = node;
                      }}
                      onClick={() => onSelectTopic(topic.id)}
                      className={`cursor-pointer rounded-xl border p-3.5 transition ${
                        isActive
                          ? 'border-indigo-300 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <h4 className="text-sm font-semibold text-slate-900">{topic.title}</h4>
                      <p className="mt-0.5 text-xs text-slate-500">{topic.summary}</p>
                      <div className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-700">
                        {topic.body.map((paragraph, idx) => (
                          <p key={idx}>{paragraph}</p>
                        ))}
                      </div>
                      {topic.examples && topic.examples.length > 0 ? (
                        <div className="mt-3 space-y-1.5 rounded-lg bg-slate-900/95 p-2.5 text-xs text-slate-100">
                          {topic.examples.map((ex, idx) => (
                            <div key={idx}>
                              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                                {ex.label}
                              </div>
                              <code className="block break-all font-mono text-[11px] text-indigo-200">{ex.value}</code>
                            </div>
                          ))}
                        </div>
                      ) : null}
                      {topic.tip ? (
                        <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
                          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                          <span>{topic.tip}</span>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
