import { ChevronDown, ChevronRight, ExternalLink, Search } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import type { FindingSchema } from '../../api/generated/model';
import { advisoryUrl, SEVERITY_ORDER } from '../../utils/severity';
import { SeverityBadge } from '../SeverityBadge';

export type FindingsSort = 'severity' | 'package' | 'score' | 'id' | 'fixable';

interface FindingsTabProps {
  findings: FindingSchema[];
  severityFilter: string;
  onClearSeverity: () => void;
  ecosystemFilter: string;
  onEcosystemChange: (eco: string) => void;
  fixableOnly: boolean;
  onFixableOnlyChange: (checked: boolean) => void;
  sortBy: FindingsSort;
  onSortChange: (sort: FindingsSort) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
}

export function FindingsTab({
  findings,
  severityFilter,
  onClearSeverity,
  ecosystemFilter,
  onEcosystemChange,
  fixableOnly,
  onFixableOnlyChange,
  sortBy,
  onSortChange,
  searchQuery,
  onSearchChange,
}: FindingsTabProps) {
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const ecosystems = useMemo(
    () => Array.from(new Set(findings.map((f) => f.component.ecosystem))).sort(),
    [findings],
  );

  const filteredFindings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = findings.filter((f) => {
      if (severityFilter !== 'ALL' && (f.vulnerability.severity ?? 'UNKNOWN') !== severityFilter) {
        return false;
      }
      if (ecosystemFilter !== 'ALL' && f.component.ecosystem !== ecosystemFilter) {
        return false;
      }
      if (fixableOnly && (!f.vulnerability.fixed || f.vulnerability.fixed.length === 0)) {
        return false;
      }
      if (!q) return true;
      return (
        f.component.name.toLowerCase().includes(q) ||
        f.component.ecosystem.toLowerCase().includes(q) ||
        f.vulnerability.id.toLowerCase().includes(q) ||
        (f.vulnerability.summary ?? '').toLowerCase().includes(q) ||
        (f.vulnerability.aliases ?? []).some((a) => a.toLowerCase().includes(q))
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'package') return a.component.name.localeCompare(b.component.name);
      if (sortBy === 'score') return (b.vulnerability.score ?? -1) - (a.vulnerability.score ?? -1);
      if (sortBy === 'id') return a.vulnerability.id.localeCompare(b.vulnerability.id);
      if (sortBy === 'fixable') {
        const af = (a.vulnerability.fixed?.length ?? 0) > 0 ? 1 : 0;
        const bf = (b.vulnerability.fixed?.length ?? 0) > 0 ? 1 : 0;
        if (bf !== af) return bf - af;
      }
      const sa = SEVERITY_ORDER[a.vulnerability.severity ?? 'UNKNOWN'] ?? 0;
      const sb = SEVERITY_ORDER[b.vulnerability.severity ?? 'UNKNOWN'] ?? 0;
      return sb - sa || a.component.name.localeCompare(b.component.name);
    });
  }, [findings, severityFilter, ecosystemFilter, fixableOnly, sortBy, searchQuery]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter by package, CVE/GHSA, ecosystem..."
            className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
          />
        </div>

        {ecosystems.length > 1 ? (
          <select
            value={ecosystemFilter}
            onChange={(e) => onEcosystemChange(e.target.value)}
            aria-label="Filter by ecosystem"
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 focus:border-zinc-900 focus:outline-none"
          >
            <option value="ALL">All ecosystems ({ecosystems.length})</option>
            {ecosystems.map((eco) => (
              <option key={eco} value={eco}>
                {eco}
              </option>
            ))}
          </select>
        ) : null}

        <select
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value as FindingsSort)}
          aria-label="Sort findings"
          className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 focus:border-zinc-900 focus:outline-none"
        >
          <option value="severity">Sort: Severity</option>
          <option value="score">Sort: CVSS Score</option>
          <option value="package">Sort: Package</option>
          <option value="fixable">Sort: Fixable First</option>
          <option value="id">Sort: Advisory ID</option>
        </select>

        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
          <input
            type="checkbox"
            checked={fixableOnly}
            onChange={(e) => onFixableOnlyChange(e.target.checked)}
            className="rounded border-zinc-300 accent-zinc-900"
          />
          Fixable only
        </label>

        {severityFilter !== 'ALL' ? (
          <button
            type="button"
            onClick={onClearSeverity}
            className="rounded-md border border-zinc-900 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800"
          >
            {severityFilter} ×
          </button>
        ) : null}
      </div>

      {filteredFindings.length === 0 ? (
        <div className="rounded-md border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
          {findings.length === 0
            ? 'No vulnerability findings in this scan.'
            : 'No findings match the current filter.'}
        </div>
      ) : (
        <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
              <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="w-8 px-3 py-2.5" />
                  <th className="px-4 py-2.5">Severity</th>
                  <th className="px-4 py-2.5">Advisory</th>
                  <th className="px-4 py-2.5">Package</th>
                  <th className="px-4 py-2.5">Installed</th>
                  <th className="px-4 py-2.5">Fixed In</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredFindings.map((f, idx) => {
                  const rowKey = `${f.vulnerability.id}-${f.component.purl}-${idx}`;
                  const isOpen = !!expandedKeys[rowKey];
                  return (
                    <Fragment key={rowKey}>
                      <tr
                        onClick={() => toggleExpand(rowKey)}
                        className="cursor-pointer transition hover:bg-zinc-50"
                      >
                        <td className="px-3 py-2.5 text-zinc-400">
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <SeverityBadge severity={f.vulnerability.severity} />
                        </td>
                        <td className="px-4 py-2.5">
                          <a
                            href={advisoryUrl(f.vulnerability.id)}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-mono text-xs font-medium text-teal-700 hover:underline"
                          >
                            {f.vulnerability.id}
                            <ExternalLink className="h-3 w-3 opacity-70" />
                          </a>
                          {f.vulnerability.aliases && f.vulnerability.aliases.length > 0 ? (
                            <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                              {f.vulnerability.aliases.join(', ')}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-zinc-900">{f.component.name}</div>
                          <div className="text-[11px] text-zinc-400">{f.component.ecosystem}</div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-zinc-700">
                          {f.component.version}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs">
                          {f.vulnerability.fixed && f.vulnerability.fixed.length > 0 ? (
                            <span className="font-medium text-emerald-700">
                              {f.vulnerability.fixed.join(', ')}
                            </span>
                          ) : (
                            <span className="text-zinc-400">no fix known</span>
                          )}
                        </td>
                        <td className="max-w-xs truncate px-4 py-2.5 text-xs text-zinc-600">
                          {f.vulnerability.summary || '—'}
                        </td>
                      </tr>
                      {isOpen ? (
                        <tr className="bg-[#F7F7F5]">
                          <td colSpan={7} className="px-6 py-4 text-xs text-zinc-700">
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                              <div>
                                <div className="font-semibold text-zinc-900">Summary</div>
                                <p className="mt-1 leading-relaxed text-zinc-600">
                                  {f.vulnerability.summary || 'No summary provided by advisory.'}
                                </p>
                                {f.vulnerability.score ? (
                                  <p className="mt-2 text-zinc-500">
                                    CVSS Score:{' '}
                                    <strong className="tabular-nums text-zinc-900">
                                      {f.vulnerability.score}
                                    </strong>
                                    {f.vulnerability.vector ? (
                                      <code className="ml-2 rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-mono text-[10px]">
                                        {f.vulnerability.vector}
                                      </code>
                                    ) : null}
                                  </p>
                                ) : null}
                              </div>
                              <div>
                                <div className="font-semibold text-zinc-900">Where it was found</div>
                                {f.component.sources && f.component.sources.length > 0 ? (
                                  <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px] text-zinc-600">
                                    {f.component.sources.map((src, i) => (
                                      <li key={i} className="break-all">
                                        {src}
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className="mt-1 text-zinc-400">Source path not recorded.</p>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
