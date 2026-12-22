import {
  AlertTriangle,
  Download,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ScanDetailResponse } from '../api/generated/model';
import { downloadAuthenticatedFile, reportDownloadUrl } from '../api/mutator';
import { SEVERITIES } from '../utils/severity';
import { readSearchParams, updateSearchParams } from '../utils/urlState';
import { HelpTrigger } from './HelpTrigger';
import { ComponentsTab } from './results/ComponentsTab';
import { FindingsTab, type FindingsSort } from './results/FindingsTab';
import { IgnoredTab, ImagesTab } from './results/ImagesAndIgnoredTabs';
import { StackMembersTab } from './results/StackMembersTab';
import { UncheckedTab } from './results/UncheckedTab';

interface ResultsDashboardProps {
  scan: ScanDetailResponse;
  onRerunWithEdits: () => void;
  onOpenFixPlan: () => void;
  onScanSingleImage?: (ref: string) => void;
  onOpenHelp: (topicId: string) => void;
}

type DetailTab = 'findings' | 'components' | 'unchecked' | 'stack' | 'images' | 'ignored';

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
    return t === 'findings' ||
      t === 'components' ||
      t === 'unchecked' ||
      t === 'stack' ||
      t === 'images' ||
      t === 'ignored'
      ? t
      : 'findings';
  });
  const [severityFilter, setSeverityFilter] = useState<string>(
    () => readSearchParams().get('severity') || 'ALL',
  );
  const [ecosystemFilter, setEcosystemFilter] = useState<string>(
    () => readSearchParams().get('eco') || 'ALL',
  );
  const [fixableOnly, setFixableOnly] = useState<boolean>(
    () => readSearchParams().get('fixable') === '1',
  );
  const [sortBy, setSortBy] = useState<FindingsSort>(() => {
    const s = readSearchParams().get('sort');
    return s === 'severity' || s === 'package' || s === 'score' || s === 'id' || s === 'fixable'
      ? s
      : 'severity';
  });
  const [searchQuery, setSearchQuery] = useState<string>(() => readSearchParams().get('q') || '');
  const [componentQuery, setComponentQuery] = useState<string>(
    () => readSearchParams().get('cq') || '',
  );
  const [componentEco, setComponentEco] = useState<string>(
    () => readSearchParams().get('ceco') || 'ALL',
  );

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
  }, [
    activeTab,
    severityFilter,
    ecosystemFilter,
    fixableOnly,
    sortBy,
    searchQuery,
    componentQuery,
    componentEco,
  ]);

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
  const durationSec = ((result.duration_ms ?? 0) / 1000).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Meta + Actions Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-zinc-500 tabular-nums">
          {result.started_at ? `Started ${result.started_at}` : 'Completed'} ·{' '}
          <span className="font-medium text-zinc-800">{durationSec}s</span> ·{' '}
          <span className="font-medium text-zinc-800">{summary.packages}</span> package
          {summary.packages === 1 ? '' : 's'}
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
                <span className="text-xs font-semibold uppercase tracking-wide text-red-800">
                  Quality Gate Failed
                </span>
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
                Zero findings on an unchecked target means{' '}
                <strong className="text-zinc-800">not checked</strong>, not safe.{' '}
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
              <span className="font-semibold text-zinc-900">Nothing checked:</span> no packages were
              discovered, so no advisories could match.
            </div>
          </div>
        ) : summary.findings === 0 && unchecked.length === 0 ? (
          <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-emerald-600 bg-white p-4 text-xs text-zinc-700">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <span className="font-semibold text-zinc-900">No known vulnerabilities found</span>{' '}
              across <span className="font-medium tabular-nums">{summary.packages}</span> package(s).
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
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {sev.label}
              </div>
              <div
                className={`mt-1 text-2xl font-semibold tabular-nums ${
                  count > 0 ? sev.countText : 'text-zinc-300'
                }`}
              >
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
              onClick={() =>
                void downloadAuthenticatedFile(
                  reportDownloadUrl(scan.id, fmt),
                  `vulnscanner-${scan.id}.${fmt}`,
                )
              }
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

      {activeTab === 'findings' ? (
        <FindingsTab
          findings={findings}
          severityFilter={severityFilter}
          onClearSeverity={() => setSeverityFilter('ALL')}
          ecosystemFilter={ecosystemFilter}
          onEcosystemChange={setEcosystemFilter}
          fixableOnly={fixableOnly}
          onFixableOnlyChange={setFixableOnly}
          sortBy={sortBy}
          onSortChange={setSortBy}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />
      ) : null}

      {activeTab === 'unchecked' ? <UncheckedTab unchecked={unchecked} warnings={warnings} /> : null}

      {activeTab === 'stack' && stack ? <StackMembersTab stack={stack} /> : null}

      {activeTab === 'components' ? (
        <ComponentsTab
          components={components}
          query={componentQuery}
          onQueryChange={setComponentQuery}
          ecosystem={componentEco}
          onEcosystemChange={setComponentEco}
        />
      ) : null}

      {activeTab === 'images' ? (
        <ImagesTab images={images} onScanSingleImage={onScanSingleImage} />
      ) : null}

      {activeTab === 'ignored' ? <IgnoredTab ignored={ignored} /> : null}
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
