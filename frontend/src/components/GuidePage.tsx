import { ArrowLeft, BookOpen, Check, Copy, Lightbulb, Link2, Search, X } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  DOC_CATEGORIES,
  DOC_TOPICS,
  resolveTopicId,
  type DocCategory,
  type DocExample,
  type DocTopic,
} from '../docs/topics';

interface GuidePageProps {
  activeTopicId: string | null;
  backLabel: string;
  onSelectTopic: (topicId: string) => void;
  onBack: () => void;
}

function renderInlineCode(text: string) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[11px] text-zinc-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function CodeExampleBlock({ example }: { example: DocExample }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(example.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div className="overflow-hidden rounded-md border border-zinc-800 bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800/90 px-3 py-1.5">
        <span className="text-[11px] font-medium text-zinc-400">{example.label}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-teal-400" />
              <span className="text-teal-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-zinc-100">
        <code>{example.code}</code>
      </pre>
    </div>
  );
}

function TopicCard({
  topic,
  isActive,
  registerRef,
  onSelect,
}: {
  topic: DocTopic;
  isActive: boolean;
  registerRef: (el: HTMLElement | null) => void;
  onSelect: () => void;
}) {
  const [linkCopied, setLinkCopied] = useState(false);

  const handleCopyLink = async () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('guide', topic.id);
      await navigator.clipboard.writeText(url.toString());
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <article
      ref={registerRef}
      id={`guide-topic-${topic.id}`}
      onClick={onSelect}
      className={`scroll-mt-6 rounded-md border bg-white p-5 transition ${
        isActive
          ? 'border-zinc-300 border-l-2 border-l-teal-700 ring-1 ring-teal-700/15'
          : 'border-zinc-200 hover:border-zinc-300'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            {topic.category}
          </div>
          <h3 className="mt-0.5 text-base font-semibold tracking-tight text-zinc-900">
            {topic.title}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600">
            {renderInlineCode(topic.summary)}
          </p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleCopyLink();
          }}
          title="Copy direct link to this section"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-200 bg-[#F7F7F5] px-2 py-1 text-[11px] font-medium text-zinc-600 transition hover:border-zinc-300 hover:bg-white hover:text-zinc-900"
        >
          {linkCopied ? (
            <>
              <Check className="h-3 w-3 text-teal-700" />
              <span className="text-teal-800">Copied</span>
            </>
          ) : (
            <>
              <Link2 className="h-3 w-3" />
              <span>Link</span>
            </>
          )}
        </button>
      </div>

      {topic.whenToUse ? (
        <div className="mt-3 rounded-md border border-zinc-200 bg-[#F7F7F5] px-3 py-2 text-xs text-zinc-700">
          <span className="font-semibold text-zinc-900">When to use: </span>
          {renderInlineCode(topic.whenToUse)}
        </div>
      ) : null}

      <ul className="mt-3.5 space-y-1.5 text-xs leading-relaxed text-zinc-700">
        {topic.points.map((point, idx) => (
          <li key={idx} className="flex items-start gap-2">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-sm bg-zinc-400" />
            <span>{renderInlineCode(point)}</span>
          </li>
        ))}
      </ul>

      {topic.examples && topic.examples.length > 0 ? (
        <div className="mt-4 space-y-2.5">
          {topic.examples.map((ex, idx) => (
            <CodeExampleBlock key={idx} example={ex} />
          ))}
        </div>
      ) : null}

      {topic.tip ? (
        <div className="mt-4 flex items-start gap-2 border-l-2 border-amber-500 bg-amber-50/50 py-2 pl-3 pr-3 text-xs leading-relaxed text-zinc-700">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>{renderInlineCode(topic.tip)}</span>
        </div>
      ) : null}
    </article>
  );
}

export function GuidePage({ activeTopicId, backLabel, onSelectTopic, onBack }: GuidePageProps) {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<DocCategory | 'All'>('All');
  const topicRefs = useRef<Record<string, HTMLElement | null>>({});

  const resolvedActiveId = useMemo(() => resolveTopicId(activeTopicId), [activeTopicId]);

  const filteredTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    return DOC_TOPICS.filter((topic) => {
      if (selectedCategory !== 'All' && topic.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        topic.title.toLowerCase().includes(q) ||
        topic.summary.toLowerCase().includes(q) ||
        topic.category.toLowerCase().includes(q) ||
        (topic.whenToUse?.toLowerCase().includes(q) ?? false) ||
        topic.points.some((p) => p.toLowerCase().includes(q)) ||
        (topic.examples?.some(
          (ex) => ex.label.toLowerCase().includes(q) || ex.code.toLowerCase().includes(q),
        ) ??
          false) ||
        (topic.tip?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [query, selectedCategory]);

  // When a specific topic is requested via HelpTrigger or URL, ensure filters don't hide it, then scroll to it.
  useEffect(() => {
    if (!resolvedActiveId) return;
    const isVisible = filteredTopics.some((t) => t.id === resolvedActiveId);
    if (!isVisible) {
      setQuery('');
      setSelectedCategory('All');
      return;
    }
    const timer = window.setTimeout(() => {
      const el = topicRefs.current[resolvedActiveId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [resolvedActiveId, filteredTopics]);

  const groupedCategories = useMemo(() => {
    return DOC_CATEGORIES.map((category) => ({
      category,
      items: filteredTopics.filter((t) => t.category === category),
    })).filter((group) => group.items.length > 0);
  }, [filteredTopics]);

  const handleJumpToTopic = (topicId: string) => {
    onSelectTopic(topicId);
    const el = topicRefs.current[topicId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 pb-5">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </button>
          <div className="flex items-center gap-2 pt-1">
            <BookOpen className="h-4 w-4 text-teal-700" />
            <h2 className="text-lg font-semibold tracking-tight text-zinc-900">
              VulnScanner Guide
            </h2>
            <span className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-500">
              {DOC_TOPICS.length} topics
            </span>
          </div>
          <p className="text-xs text-zinc-600">
            Concise reference and copy-paste examples for repository, container image, and Helm stack scanning.
          </p>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('All')}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
              selectedCategory === 'All'
                ? 'border-zinc-900 bg-zinc-900 text-white'
                : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900'
            }`}
          >
            All
          </button>
          {DOC_CATEGORIES.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900'
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>
      </div>

      {/* Two-Column Documentation Layout */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Sticky Left Rail: Search + Grouped TOC */}
        <aside className="w-full shrink-0 space-y-4 lg:sticky lg:top-0 lg:w-60">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search topics, flags, YAML..."
              className="w-full rounded-md border border-zinc-200 bg-white py-1.5 pl-8 pr-7 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1.5 rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <nav
            aria-label="Guide table of contents"
            className="space-y-4 rounded-md border border-zinc-200 bg-[#F2F2EE] p-3 lg:max-h-[calc(100vh-14rem)] lg:overflow-y-auto"
          >
            {groupedCategories.length === 0 ? (
              <p className="py-2 text-center text-xs text-zinc-500">No matching topics.</p>
            ) : (
              groupedCategories.map(({ category, items }) => (
                <div key={category} className="space-y-1">
                  <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    {category}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((topic) => {
                      const isActive = resolvedActiveId === topic.id;
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => handleJumpToTopic(topic.id)}
                          className={`block w-full truncate rounded-md border-l-2 px-2 py-1 text-left text-xs transition ${
                            isActive
                              ? 'border-l-teal-700 bg-white font-medium text-teal-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                              : 'border-l-transparent text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900'
                          }`}
                        >
                          {topic.title}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </nav>
        </aside>

        {/* Main Content Column */}
        <div className="min-w-0 flex-1 max-w-3xl space-y-8 pb-12">
          {groupedCategories.length === 0 ? (
            <div className="rounded-md border border-zinc-200 bg-white p-8 text-center">
              <p className="text-xs text-zinc-600">
                No guide topics match <span className="font-mono font-medium text-zinc-900">"{query}"</span>.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedCategory('All');
                }}
                className="mt-3 rounded-md border border-zinc-200 bg-[#F7F7F5] px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
              >
                Reset filters
              </button>
            </div>
          ) : (
            groupedCategories.map(({ category, items }) => (
              <section key={category} className="space-y-3">
                <div className="flex items-center justify-between border-b border-zinc-200 pb-1.5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {category}
                  </h3>
                  <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                    {items.length}
                  </span>
                </div>
                <div className="space-y-3.5">
                  {items.map((topic) => (
                    <TopicCard
                      key={topic.id}
                      topic={topic}
                      isActive={resolvedActiveId === topic.id}
                      registerRef={(el) => {
                        topicRefs.current[topic.id] = el;
                      }}
                      onSelect={() => onSelectTopic(topic.id)}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
