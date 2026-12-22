import { ArrowRight, Check, Copy, ExternalLink, Layers } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FixStepSchema, VulnerabilitySchema } from '../../api/generated/model';
import { advisoryUrl } from '../../utils/severity';
import { SeverityBadge } from '../SeverityBadge';
import { stepKey, upgradeCommandFor } from './fixPlanHelpers';

interface StepsTableProps {
  steps: FixStepSchema[];
  advisoryMap: Map<string, VulnerabilitySchema>;
}

export function StepsTable({ steps, advisoryMap }: StepsTableProps) {
  const [selected, setSelected] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const s of steps) init[stepKey(s)] = true;
    return init;
  });
  const [ecoFilter, setEcoFilter] = useState<string>('ALL');
  const [kindFilter, setKindFilter] = useState<string>('ALL');
  const [groupByEco, setGroupByEco] = useState(false);
  const [copied, setCopied] = useState(false);

  const ecosystems = useMemo(
    () => Array.from(new Set(steps.map((s) => s.ecosystem))).sort(),
    [steps],
  );

  const filtered = useMemo(
    () =>
      steps.filter((s) => {
        if (ecoFilter !== 'ALL' && s.ecosystem !== ecoFilter) return false;
        if (kindFilter !== 'ALL' && s.kind !== kindFilter) return false;
        return true;
      }),
    [steps, ecoFilter, kindFilter],
  );

  const selectedSteps = useMemo(
    () => filtered.filter((s) => selected[stepKey(s)]),
    [filtered, selected],
  );

  const grouped = useMemo(() => {
    const map = new Map<string, FixStepSchema[]>();
    for (const s of filtered) {
      const list = map.get(s.ecosystem) ?? [];
      list.push(s);
      map.set(s.ecosystem, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  if (steps.length === 0) {
    return (
      <div className="rounded-md border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500">
        No automatic patch or minor upgrades available. Check the other tabs for manual upgrades.
      </div>
    );
  }

  const updateFilteredSelection = (predicate: (s: FixStepSchema) => boolean) => {
    const next: Record<string, boolean> = { ...selected };
    for (const s of filtered) next[stepKey(s)] = predicate(s);
    setSelected(next);
  };

  const handleCopyCommands = async () => {
    const text = selectedSteps.map(upgradeCommandFor).join('\n');
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const renderRows = (rows: FixStepSchema[]) =>
    rows.map((s) => {
      const key = stepKey(s);
      const checked = !!selected[key];
      const locations = (s.files ?? []).length > 0 ? s.files : s.sources;

      return (
        <tr
          key={key}
          className={`align-top transition hover:bg-zinc-50 ${checked ? '' : 'opacity-50'}`}
        >
          <td className="px-3 py-2.5">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setSelected((prev) => ({ ...prev, [key]: e.target.checked }))}
              aria-label={`Select ${s.name}`}
              className="mt-0.5 rounded border-zinc-300 accent-zinc-900"
            />
          </td>
          <td className="px-4 py-2.5">
            <div className="font-mono font-medium text-zinc-900">{s.name}</div>
            <div className="text-[11px] text-zinc-500">{s.ecosystem}</div>
          </td>
          <td className="px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5 font-mono">
              <span className="text-zinc-600">{s.current}</span>
              <ArrowRight className="h-3 w-3 text-zinc-400" />
              <span className="font-medium text-emerald-700">{s.target}</span>
              <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium uppercase text-emerald-800">
                {s.kind}
              </span>
            </div>
            {s.next_major ? (
              <div className="mt-1 text-[11px] text-zinc-500">
                Next major available: <span className="font-mono">{s.next_major}</span>
              </div>
            ) : null}
          </td>
          <td className="px-4 py-2.5">
            <SeverityBadge severity={s.severity} />
          </td>
          <td className="space-y-1 px-4 py-2.5">
            <div className="flex flex-wrap gap-1">
              {(s.fixes ?? []).map((id) => {
                const v = advisoryMap.get(id);
                return (
                  <a
                    key={id}
                    href={advisoryUrl(id)}
                    target="_blank"
                    rel="noreferrer"
                    title={v?.summary || `View ${id} on OSV`}
                    className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] text-emerald-800 hover:underline"
                  >
                    {id}
                    <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                  </a>
                );
              })}
            </div>
            {(s.remaining ?? []).length > 0 ? (
              <div className="text-[11px] text-amber-800">
                Remaining: <span className="font-mono">{s.remaining?.join(', ')}</span>
              </div>
            ) : null}
            {(s.added ?? []).length > 0 ? (
              <div className="text-[11px] text-red-700">
                Introduced: <span className="font-mono">{s.added?.join(', ')}</span>
              </div>
            ) : null}
          </td>
          <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-600">
            {locations && locations.length > 0 ? (
              <div className="space-y-0.5">
                {locations.map((loc) => (
                  <div key={loc} className="break-all">
                    {loc}
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-zinc-400">—</span>
            )}
          </td>
        </tr>
      );
    });

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => updateFilteredSelection(() => true)}
            className="rounded border border-zinc-300 bg-white px-2 py-1 font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Select All
          </button>
          <button
            type="button"
            onClick={() => updateFilteredSelection((s) => s.kind === 'patch')}
            className="rounded border border-zinc-300 bg-white px-2 py-1 font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Patch Only
          </button>
          <button
            type="button"
            onClick={() => updateFilteredSelection(() => false)}
            className="rounded border border-zinc-300 bg-white px-2 py-1 font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Clear
          </button>

          {ecosystems.length > 1 ? (
            <select
              value={ecoFilter}
              onChange={(e) => setEcoFilter(e.target.value)}
              aria-label="Filter by ecosystem"
              className="rounded border border-zinc-300 bg-white px-2 py-1 font-medium text-zinc-700"
            >
              <option value="ALL">All ecosystems</option>
              {ecosystems.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          ) : null}

          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            aria-label="Filter by upgrade kind"
            className="rounded border border-zinc-300 bg-white px-2 py-1 font-medium text-zinc-700"
          >
            <option value="ALL">Patch &amp; Minor</option>
            <option value="patch">Patch only</option>
            <option value="minor">Minor only</option>
          </select>

          {ecosystems.length > 1 ? (
            <button
              type="button"
              onClick={() => setGroupByEco((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium ${
                groupByEco
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <Layers className="h-3 w-3" />
              Group by Ecosystem
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={handleCopyCommands}
          disabled={selectedSteps.length === 0}
          className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : `Copy Commands (${selectedSteps.length})`}
        </button>
      </div>

      {groupByEco ? (
        <div className="space-y-4">
          {grouped.map(([eco, ecoSteps]) => (
            <div key={eco} className="overflow-x-auto rounded-md border border-zinc-200 bg-white">
              <div className="border-b border-zinc-200 bg-[#F7F7F5] px-4 py-2 text-xs font-semibold text-zinc-700">
                {eco} ({ecoSteps.length})
              </div>
              <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
                <tbody className="divide-y divide-zinc-100">{renderRows(ecoSteps)}</tbody>
              </table>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-zinc-200 bg-white">
          <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
            <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="w-8 px-3 py-2.5" />
                <th className="px-4 py-2.5">Package</th>
                <th className="px-4 py-2.5">Upgrade</th>
                <th className="px-4 py-2.5">Severity</th>
                <th className="px-4 py-2.5">Advisories</th>
                <th className="px-4 py-2.5">Files</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">{renderRows(filtered)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
