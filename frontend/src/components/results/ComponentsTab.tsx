import { Search } from 'lucide-react';
import { useMemo } from 'react';
import type { ComponentSchema } from '../../api/generated/model';

interface ComponentsTabProps {
  components: ComponentSchema[];
  query: string;
  onQueryChange: (q: string) => void;
  ecosystem: string;
  onEcosystemChange: (eco: string) => void;
}

export function ComponentsTab({
  components,
  query,
  onQueryChange,
  ecosystem,
  onEcosystemChange,
}: ComponentsTabProps) {
  const ecosystems = useMemo(
    () => Array.from(new Set(components.map((c) => c.ecosystem))).sort(),
    [components],
  );

  const filteredComponents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return components.filter((c) => {
      if (ecosystem !== 'ALL' && c.ecosystem !== ecosystem) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.version.toLowerCase().includes(q) ||
        c.ecosystem.toLowerCase().includes(q) ||
        (c.sources ?? []).some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [components, query, ecosystem]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search components, versions, sources..."
            className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
          />
        </div>
        {ecosystems.length > 1 ? (
          <select
            value={ecosystem}
            onChange={(e) => onEcosystemChange(e.target.value)}
            aria-label="Filter components by ecosystem"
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
        <span className="text-xs tabular-nums text-zinc-500">
          Showing {filteredComponents.length} of {components.length} packages
        </span>
      </div>

      <div className="overflow-hidden rounded-md border border-zinc-200 bg-white">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
            <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Package</th>
                <th className="px-4 py-2.5">Version</th>
                <th className="px-4 py-2.5">Ecosystem</th>
                <th className="px-4 py-2.5">Sources</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredComponents.slice(0, 500).map((c, idx) => (
                <tr key={`${c.purl}-${idx}`} className="hover:bg-zinc-50">
                  <td className="px-4 py-2 font-mono font-medium text-zinc-900">{c.name}</td>
                  <td className="px-4 py-2 font-mono text-zinc-700">{c.version}</td>
                  <td className="px-4 py-2 text-zinc-600">{c.ecosystem}</td>
                  <td className="px-4 py-2 font-mono text-[11px] text-zinc-500">
                    {(c.sources ?? []).join(', ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredComponents.length > 500 ? (
          <div className="border-t border-zinc-200 bg-[#F7F7F5] px-4 py-2 text-xs text-zinc-500">
            Showing first 500 of {filteredComponents.length} components. Refine your search or export
            CycloneDX/JSON for the full SBOM.
          </div>
        ) : null}
      </div>
    </section>
  );
}
