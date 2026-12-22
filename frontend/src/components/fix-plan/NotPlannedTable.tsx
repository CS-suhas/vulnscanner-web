import { ArrowRight, ExternalLink, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { FixNotPlannedSchema, VulnerabilitySchema } from '../../api/generated/model';
import { advisoryUrl } from '../../utils/severity';
import { readSearchParams, updateSearchParams } from '../../utils/urlState';
import { SeverityBadge } from '../SeverityBadge';
import { formatImageSource, relevantSourcesFor } from './fixPlanHelpers';

interface NotPlannedTableProps {
  items: FixNotPlannedSchema[];
  mode: 'manual' | 'analysis';
  advisoryMap: Map<string, VulnerabilitySchema>;
}

export function NotPlannedTable({ items, mode, advisoryMap }: NotPlannedTableProps) {
  const [query, setQuery] = useState(() => readSearchParams().get('q') || '');
  const [ecoFilter, setEcoFilter] = useState(() => readSearchParams().get('eco') || 'ALL');

  useEffect(() => {
    updateSearchParams({
      q: query || null,
      eco: ecoFilter === 'ALL' ? null : ecoFilter,
    });
  }, [query, ecoFilter]);

  const ecosystems = useMemo(
    () => Array.from(new Set(items.map((n) => n.ecosystem))).sort(),
    [items],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((n) => {
      if (ecoFilter !== 'ALL' && n.ecosystem !== ecoFilter) return false;
      if (!q) return true;
      return (
        n.name.toLowerCase().includes(q) ||
        n.ecosystem.toLowerCase().includes(q) ||
        n.reason.toLowerCase().includes(q) ||
        (n.hint ?? '').toLowerCase().includes(q) ||
        (n.advisories ?? []).some((a) => a.toLowerCase().includes(q)) ||
        (n.sources ?? []).some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [items, ecoFilter, query]);

  if (items.length === 0) {
    return (
      <div className="rounded-md border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500">
        {mode === 'manual'
          ? 'No packages require manual version upgrades.'
          : 'No packages are missing a published fix.'}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by package, CVE/GHSA, image, or reason..."
            className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
          />
        </div>
        {ecosystems.length > 1 ? (
          <select
            value={ecoFilter}
            onChange={(e) => setEcoFilter(e.target.value)}
            aria-label="Filter by ecosystem"
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-medium text-zinc-700"
          >
            <option value="ALL">All ecosystems ({ecosystems.length})</option>
            {ecosystems.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        ) : null}
        <span className="text-[11px] tabular-nums text-zinc-500">
          Showing {filtered.length} of {items.length}
        </span>
      </div>

      <div className="overflow-x-auto rounded-md border border-zinc-200 bg-white">
        <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
          <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Package</th>
              <th className="px-4 py-2.5">{mode === 'manual' ? 'Version → Target' : 'Installed'}</th>
              <th className="px-4 py-2.5">Severity</th>
              <th className="px-4 py-2.5">
                {mode === 'manual' ? 'How to Fix Manually' : 'Analysis & Manual Patching'}
              </th>
              <th className="px-4 py-2.5">Advisories &amp; Sources</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {filtered.map((n) => {
              const sources = relevantSourcesFor(n.advisories ?? [], advisoryMap);
              return (
                <tr key={`${n.ecosystem}/${n.name}@${n.version}`} className="align-top hover:bg-zinc-50">
                  <td className="px-4 py-2.5">
                    <div className="font-mono font-medium text-zinc-900">{n.name}</div>
                    <div className="text-[11px] text-zinc-500">{n.ecosystem}</div>
                    {(n.sources ?? []).length > 0 ? (
                      <div className="mt-1 space-y-0.5 font-mono text-[10px] text-zinc-400">
                        {n.sources?.slice(0, 2).map((src) => (
                          <div key={src} className="max-w-[240px] truncate" title={src}>
                            {formatImageSource(src)}
                          </div>
                        ))}
                        {(n.sources?.length ?? 0) > 2 ? (
                          <div>+{(n.sources?.length ?? 0) - 2} more source(s)</div>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-zinc-700">
                    <div>{n.version}</div>
                    {n.target ? (
                      <div className="mt-1 inline-flex items-center gap-1 font-medium text-emerald-700">
                        <ArrowRight className="h-3 w-3 text-zinc-400" />
                        {n.target}
                      </div>
                    ) : null}
                    {n.next_major ? (
                      <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                        <ArrowRight className="h-3 w-3 text-zinc-400" />
                        {n.next_major}
                        <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] uppercase">
                          major
                        </span>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-2.5">
                    <SeverityBadge severity={n.severity} />
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-zinc-800">{n.reason}</div>
                    {n.hint ? <div className="mt-1 text-[11px] text-zinc-600">{n.hint}</div> : null}
                  </td>
                  <td className="space-y-1.5 px-4 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {(n.advisories ?? []).map((id) => {
                        const v = advisoryMap.get(id);
                        const cve = v?.aliases?.find((a) => a.startsWith('CVE-'));
                        return (
                          <a
                            key={id}
                            href={advisoryUrl(id)}
                            target="_blank"
                            rel="noreferrer"
                            title={v?.summary || `View ${id} on OSV`}
                            className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-[#F7F7F5] px-1.5 py-0.5 font-mono text-[11px] text-teal-700 hover:border-teal-300 hover:underline"
                          >
                            {id}
                            {cve && cve !== id ? (
                              <span className="text-[10px] text-zinc-500">({cve})</span>
                            ) : null}
                            <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                          </a>
                        );
                      })}
                    </div>
                    {sources.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] font-medium text-zinc-400">Sources:</span>
                        {sources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            title={src.url}
                            className="inline-flex items-center gap-0.5 rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 hover:border-zinc-400 hover:text-zinc-900"
                          >
                            {src.label}
                            <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                          </a>
                        ))}
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
