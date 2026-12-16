import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Wrench,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { FindingSchema, ScanDetailResponse, VulnerabilitySchemaSeverity } from '../api/generated/model';
import { downloadAuthenticatedFile, reportDownloadUrl } from '../api/mutator';
import { readSearchParams, updateSearchParams } from '../utils/urlState';
import { HelpTrigger } from './HelpTrigger';

interface ResultsDashboardProps {
  scan: ScanDetailResponse;
  onRerunWithEdits: () => void;
  onOpenFixPlan: () => void;
  onScanSingleImage?: (ref: string) => void;
  onOpenHelp: (topicId: string) => void;
}

type DetailTab = 'findings' | 'components' | 'unchecked' | 'stack' | 'images' | 'ignored';
type FindingsSort = 'severity' | 'package' | 'score' | 'id' | 'fixable';

const SEVERITY_ORDER: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  UNKNOWN: 0,
};

const SEVERITIES: {
  key: keyof NonNullable<ScanDetailResponse['result']>['summary']['counts'];
  label: string;
  badge: string;
  accentBar: string;
  countText: string;
}[] = [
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

function severityBadgeClass(sev?: VulnerabilitySchemaSeverity): string {
  const match = SEVERITIES.find((s) => s.label === sev);
  return match ? match.badge : 'bg-zinc-100 text-zinc-700 border-zinc-200';
}

export function ResultsDashboard({
  scan,
  onRerunWithEdits,
  onOpenFixPlan,
  onScanSingleImage,
  onOpenHelp,
}: ResultsDashboardProps) {
  const result = scan.result;
  const [activeTab, setActiveTab] = useState<DetailTab>(() => {
    const t = readSearchParams().get('tab');
    return t === 'findings' || t === 'components' || t === 'unchecked' || t === 'stack' || t === 'images' || t === 'ignored'
      ? t
      : 'findings';
  });
  const [severityFilter, setSeverityFilter] = useState<string>(() => readSearchParams().get('severity') || 'ALL');
  const [ecosystemFilter, setEcosystemFilter] = useState<string>(() => readSearchParams().get('eco') || 'ALL');
  const [fixableOnly, setFixableOnly] = useState<boolean>(() => readSearchParams().get('fixable') === '1');
  const [sortBy, setSortBy] = useState<FindingsSort>(() => {
    const s = readSearchParams().get('sort');
    return s === 'severity' || s === 'package' || s === 'score' || s === 'id' || s === 'fixable' ? s : 'severity';
  });
  const [searchQuery, setSearchQuery] = useState<string>(() => readSearchParams().get('q') || '');
  const [componentQuery, setComponentQuery] = useState<string>(() => readSearchParams().get('cq') || '');
  const [componentEco, setComponentEco] = useState<string>(() => readSearchParams().get('ceco') || 'ALL');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    updateSearchParams({
      tab: activeTab === 'findings' ? null : activeTab,
      severity: severityFilter === 'ALL' ? null : severityFilter,
      eco: ecosystemFilter === 'ALL' ? null : ecosystemFilter,
      fixable: fixableOnly ? '1' : null,
      sort: sortBy === 'severity' ? null : sortBy,
      q: searchQuery || null,
      cq: componentQuery || null,
      ceco: componentEco === 'ALL' ? null : componentEco,
    });
  }, [activeTab, severityFilter, ecosystemFilter, fixableOnly, sortBy, searchQuery, componentQuery, componentEco]);

  if (!result) return null;

  const summary = result.summary;
  const unchecked = summary.unchecked ?? [];
  const warnings = result.warnings ?? [];
  const findings = result.findings ?? [];
  const components = result.components ?? [];
  const images = result.images ?? [];
  const ignored = result.ignored ?? [];
  const stack = result.stack;
  const reportFormats = scan.report_formats ?? ['json', 'markdown', 'sarif', 'cyclonedx'];

  const findingEcosystems = useMemo(
    () => Array.from(new Set(findings.map((f) => f.component.ecosystem))).sort(),
    [findings],
  );

  const componentEcosystems = useMemo(
    () => Array.from(new Set(components.map((c) => c.ecosystem))).sort(),
    [components],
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

  const filteredComponents = useMemo(() => {
    const q = componentQuery.trim().toLowerCase();
    return components.filter((c) => {
      if (componentEco !== 'ALL' && c.ecosystem !== componentEco) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.version.toLowerCase().includes(q) ||
        c.ecosystem.toLowerCase().includes(q) ||
        (c.sources ?? []).some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [components, componentQuery, componentEco]);

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const durationSec = ((result.duration_ms ?? 0) / 1000).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Meta + Actions Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-zinc-500 tabular-nums">
          {result.started_at ? `Started ${result.started_at}` : 'Completed'} ·{' '}
          <span className="font-medium text-zinc-800">{durationSec}s</span> ·{' '}
          <span className="font-medium text-zinc-800">{summary.packages}</span> package{summary.packages === 1 ? '' : 's'}
          {summary.ignored > 0 ? ` · ${summary.ignored} ignored` : ''}
        </div>

        <div className="flex items-center gap-2">
          {findings.length > 0 ? (
            <button
              type="button"
              onClick={onOpenFixPlan}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-teal-800"
            >
              <Wrench className="h-3.5 w-3.5" />
              Fix Plan
            </button>
          ) : null}
          <button
            type="button"
            onClick={onRerunWithEdits}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
          >
            <RotateCcw className="h-3.5 w-3.5 text-zinc-500" />
            Edit &amp; Re-run
          </button>
        </div>
      </div>

      {/* Verdict Banners (never hides unchecked or warnings) */}
      <div className="space-y-2.5">
        {summary.failed ? (
          <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-red-600 bg-white p-4 text-sm text-zinc-900">
            <ShieldX className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div className="flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-red-800">Quality Gate Failed</span>
                <HelpTrigger topicId="quality-gates" onOpenHelp={onOpenHelp} />
              </div>
              <p className="mt-0.5 text-xs text-zinc-600">
                {[
                  (summary.at_or_above_fail_on ?? 0) > 0
                    ? `${summary.at_or_above_fail_on} finding(s) at or above ${summary.fail_on}`
                    : null,
                  summary.fail_on_unchecked && unchecked.length > 0
                    ? `${unchecked.length} target(s) could not be checked`
                    : null,
                ]
                  .filter(Boolean)
                  .join('; ')}
                .
              </p>
            </div>
          </div>
        ) : null}

        {unchecked.length > 0 ? (
          <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4 text-sm text-zinc-900">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-zinc-900">
                  Incomplete Scan — {unchecked.length} target(s) could not be checked
                </span>
                <HelpTrigger topicId="unchecked-targets" onOpenHelp={onOpenHelp} />
              </div>
              <p className="mt-0.5 text-xs text-zinc-600">
                Zero findings on an unchecked target means <strong className="text-zinc-800">not checked</strong>, not safe.{' '}
                <button
                  type="button"
                  onClick={() => setActiveTab('unchecked')}
                  className="font-medium text-teal-700 underline hover:text-teal-900"
                >
                  Review details →
                </button>
              </p>
            </div>
          </div>
        ) : null}

        {summary.packages === 0 ? (
          <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4 text-xs text-zinc-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <span className="font-semibold text-zinc-900">Nothing checked:</span> no packages were discovered, so no advisories
              could match.
            </div>
          </div>
        ) : summary.findings === 0 && unchecked.length === 0 ? (
          <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-emerald-600 bg-white p-4 text-xs text-zinc-700">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <span className="font-semibold text-zinc-900">No known vulnerabilities found</span> across{' '}
              <span className="tabular-nums font-medium">{summary.packages}</span> package(s).
            </div>
          </div>
        ) : null}
      </div>

      {/* Clickable Severity Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {SEVERITIES.map((sev) => {
          const count = summary.counts[sev.key] ?? 0;
          const isSelected = severityFilter === sev.label;
          return (
            <button
              key={sev.key}
              type="button"
              onClick={() => {
                setActiveTab('findings');
                setSeverityFilter((prev) => (prev === sev.label ? 'ALL' : sev.label));
              }}
              className={`rounded-md border border-t-2 bg-white px-3.5 py-3 text-left transition ${sev.accentBar} ${
                isSelected
                  ? 'border-zinc-900 ring-1 ring-zinc-900'
                  : 'border-zinc-200 hover:border-zinc-300'
              }`}
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{sev.label}</div>
              <div className={`mt-1 text-2xl font-semibold tabular-nums ${count > 0 ? sev.countText : 'text-zinc-300'}`}>
                {count}
              </div>
            </button>
          );
        })}
      </div>

      {/* Download Reports Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-700">
          <Download className="h-3.5 w-3.5 text-zinc-500" />
          <span>Export Report</span>
          <HelpTrigger topicId="reports" onOpenHelp={onOpenHelp} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {reportFormats.map((fmt) => (
            <button
              type="button"
              key={fmt}
              onClick={() => void downloadAuthenticatedFile(reportDownloadUrl(scan.id, fmt), `vulnscanner-${scan.id}.${fmt}`)}
              className="inline-flex items-center rounded border border-zinc-200 bg-[#F7F7F5] px-2.5 py-1 font-mono text-[11px] font-medium uppercase text-zinc-700 transition hover:border-zinc-400 hover:bg-white hover:text-zinc-900"
            >
              {fmt}
            </button>
          ))}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-zinc-200">
        <nav className="-mb-px flex flex-wrap gap-5" aria-label="Result sections">
          <TabButton
            active={activeTab === 'findings'}
            onClick={() => setActiveTab('findings')}
            label="Findings"
            count={findings.length}
          />
          {components.length > 0 ? (
            <TabButton
              active={activeTab === 'components'}
              onClick={() => setActiveTab('components')}
              label="Components"
              count={components.length}
            />
          ) : null}
          {unchecked.length > 0 || warnings.length > 0 ? (
            <TabButton
              active={activeTab === 'unchecked'}
              onClick={() => setActiveTab('unchecked')}
              label="Not Checked & Warnings"
              count={unchecked.length + warnings.length}
              tone="warn"
            />
          ) : null}
          {stack ? (
            <TabButton
              active={activeTab === 'stack'}
              onClick={() => setActiveTab('stack')}
              label={`Stack (${stack.name})`}
              count={(stack.members ?? []).length}
            />
          ) : null}
          {images.length > 0 ? (
            <TabButton
              active={activeTab === 'images'}
              onClick={() => setActiveTab('images')}
              label="Images"
              count={images.length}
            />
          ) : null}
          {ignored.length > 0 ? (
            <TabButton
              active={activeTab === 'ignored'}
              onClick={() => setActiveTab('ignored')}
              label="Ignored"
              count={ignored.length}
            />
          ) : null}
        </nav>
      </div>

      {/* TAB: FINDINGS */}
      {activeTab === 'findings' ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by package, CVE/GHSA, ecosystem..."
                className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
              />
            </div>

            {findingEcosystems.length > 1 ? (
              <select
                value={ecosystemFilter}
                onChange={(e) => setEcosystemFilter(e.target.value)}
                aria-label="Filter by ecosystem"
                className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 focus:border-zinc-900 focus:outline-none"
              >
                <option value="ALL">All ecosystems ({findingEcosystems.length})</option>
                {findingEcosystems.map((eco) => (
                  <option key={eco} value={eco}>
                    {eco}
                  </option>
                ))}
              </select>
            ) : null}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as FindingsSort)}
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
                onChange={(e) => setFixableOnly(e.target.checked)}
                className="rounded border-zinc-300 accent-zinc-900"
              />
              Fixable only
            </label>

            {severityFilter !== 'ALL' ? (
              <button
                type="button"
                onClick={() => setSeverityFilter('ALL')}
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
                    {filteredFindings.map((f: FindingSchema, idx: number) => {
                      const rowKey = `${f.vulnerability.id}-${f.component.purl}-${idx}`;
                      const isOpen = !!expandedKeys[rowKey];
                      return (
                        <Fragment key={rowKey}>
                          <tr
                            onClick={() => toggleExpand(rowKey)}
                            className="cursor-pointer transition hover:bg-zinc-50"
                          >
                            <td className="px-3 py-2.5 text-zinc-400">
                              {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${severityBadgeClass(
                                  f.vulnerability.severity,
                                )}`}
                              >
                                {f.vulnerability.severity ?? 'UNKNOWN'}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <a
                                href={`https://osv.dev/vulnerability/${encodeURIComponent(f.vulnerability.id)}`}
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
                            <td className="px-4 py-2.5 font-mono text-xs text-zinc-700">{f.component.version}</td>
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
                                        <strong className="tabular-nums text-zinc-900">{f.vulnerability.score}</strong>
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
      ) : null}

      {/* TAB: NOT CHECKED & WARNINGS */}
      {activeTab === 'unchecked' ? (
        <div className="space-y-4">
          {unchecked.length > 0 ? (
            <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
              <div className="border-b border-zinc-200 bg-[#F7F7F5] px-4 py-2.5 text-xs font-semibold text-zinc-900">
                Not Checked ({unchecked.length})
              </div>
              <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
                <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-4 py-2.5">Target</th>
                    <th className="px-4 py-2.5">Reason &amp; Next Step</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {unchecked.map((u, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-2.5 font-mono text-zinc-800">{u.target}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-red-700">{u.error}</div>
                        {u.hint ? <div className="mt-0.5 text-zinc-600">Next step: {u.hint}</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          {warnings.length > 0 ? (
            <section className="rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-900">
                Warnings ({warnings.length})
              </h3>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-zinc-700">
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* TAB: STACK MEMBERS */}
      {activeTab === 'stack' && stack ? (
        <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
          {!stack.rendered ? (
            <div className="border-b border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
              Chart was not fully rendered; containers from dependency charts may be missing.
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
              <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">Workload</th>
                  <th className="px-4 py-2.5">Kind</th>
                  <th className="px-4 py-2.5">Image</th>
                  <th className="px-4 py-2.5">Packages</th>
                  <th className="px-4 py-2.5">Findings / Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {(stack.members ?? []).map((m, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-2.5 font-medium text-zinc-900">
                      {m.name}
                      {m.test ? (
                        <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                          helm test
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-600">{m.kind}</td>
                    <td className="px-4 py-2.5 font-mono text-zinc-700">
                      <div>{m.image}</div>
                      {m.tag_from ? <div className="text-[10px] text-zinc-400">{m.tag_from}</div> : null}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-zinc-700">{m.packages ?? 0}</td>
                    <td className="px-4 py-2.5">
                      {m.error ? (
                        <div>
                          <div className="font-medium text-red-700">{m.error}</div>
                          {m.hint ? <div className="text-zinc-500">{m.hint}</div> : null}
                        </div>
                      ) : (
                        <div className="flex gap-1 font-mono text-[11px] tabular-nums">
                          <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-red-800" title="Critical">
                            C:{m.counts?.critical ?? 0}
                          </span>
                          <span className="rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-orange-800" title="High">
                            H:{m.counts?.high ?? 0}
                          </span>
                          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-800" title="Medium">
                            M:{m.counts?.medium ?? 0}
                          </span>
                          <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-sky-800" title="Low">
                            L:{m.counts?.low ?? 0}
                          </span>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* TAB: COMPONENTS */}
      {activeTab === 'components' ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={componentQuery}
                onChange={(e) => setComponentQuery(e.target.value)}
                placeholder="Search components, versions, sources..."
                className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
              />
            </div>
            {componentEcosystems.length > 1 ? (
              <select
                value={componentEco}
                onChange={(e) => setComponentEco(e.target.value)}
                aria-label="Filter components by ecosystem"
                className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 focus:border-zinc-900 focus:outline-none"
              >
                <option value="ALL">All ecosystems ({componentEcosystems.length})</option>
                {componentEcosystems.map((eco) => (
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
                Showing first 500 of {filteredComponents.length} components. Refine your search or export CycloneDX/JSON for the full SBOM.
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* TAB: IMAGES */}
      {activeTab === 'images' ? (
        <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
              <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">Image</th>
                  <th className="px-4 py-2.5">Digest</th>
                  <th className="px-4 py-2.5">Packages</th>
                  <th className="px-4 py-2.5">Origin</th>
                  <th className="px-4 py-2.5">State</th>
                  {onScanSingleImage ? <th className="px-4 py-2.5 text-right">Action</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {images.map((img, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-2.5 font-mono text-zinc-800">
                      <div>{img.ref}</div>
                      {img.requested ? (
                        <div className="text-[10px] text-zinc-400">requested {img.requested}</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">{img.digest || '—'}</td>
                    <td className="px-4 py-2.5 tabular-nums text-zinc-700">{img.packages ?? 0}</td>
                    <td className="px-4 py-2.5 text-zinc-600">{(img.origins ?? []).join(', ') || '—'}</td>
                    <td className="px-4 py-2.5">
                      {img.error ? (
                        <div>
                          <div className="font-medium text-red-700">{img.error}</div>
                          {img.hint ? <div className="text-zinc-500">{img.hint}</div> : null}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" />
                          scanned
                        </span>
                      )}
                    </td>
                    {onScanSingleImage ? (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onScanSingleImage(img.ref)}
                          className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-zinc-400 hover:text-zinc-900"
                        >
                          <Box className="h-3 w-3" />
                          Scan Image
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* TAB: IGNORED */}
      {activeTab === 'ignored' ? (
        <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
              <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">Advisory</th>
                  <th className="px-4 py-2.5">Package</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">Until</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {ignored.map((item, idx) => (
                  <tr key={idx}>
                    <td className="px-4 py-2.5 font-mono text-zinc-800">{item.vulnerability.id}</td>
                    <td className="px-4 py-2.5 text-zinc-700">
                      {item.component.name}@{item.component.version}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-600">{item.reason || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-zinc-500">{item.until || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  label,
  count,
  tone = 'default',
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  tone?: 'default' | 'warn';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-medium transition ${
        active
          ? 'border-zinc-900 text-zinc-900'
          : 'border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-800'
      }`}
    >
      <span>{label}</span>
      <span
        className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
          tone === 'warn'
            ? 'bg-amber-100 text-amber-800'
            : active
              ? 'bg-zinc-900 text-white'
              : 'bg-zinc-100 text-zinc-600'
        }`}
      >
        {count}
      </span>
    </button>
  );
}
