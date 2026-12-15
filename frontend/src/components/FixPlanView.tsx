import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  FindingSchema,
  FixNotPlannedSchema,
  FixPlanResponse,
  FixStepSchema,
  VulnerabilitySchema,
} from '../api/generated/model';
import {
  getGetScanPlanQueryKey,
  useCancelScanPlan,
  useCreateScanPlan,
  useGetScanPlan,
} from '../api/generated/plans/plans';
import { ApiError, planDownloadUrl } from '../api/mutator';
import { readSearchParams, updateSearchParams } from '../utils/urlState';
import { HelpTrigger } from './HelpTrigger';

interface FixPlanViewProps {
  scanId: string;
  findings?: FindingSchema[];
  onBack: () => void;
  onOpenHelp: (topicId: string) => void;
}

const SEVERITY_BADGE: Record<FixStepSchema['severity'], string> = {
  CRITICAL: 'bg-red-100 text-red-800 border-red-200',
  HIGH: 'bg-orange-100 text-orange-800 border-orange-200',
  MEDIUM: 'bg-amber-100 text-amber-800 border-amber-200',
  LOW: 'bg-sky-100 text-sky-800 border-sky-200',
  UNKNOWN: 'bg-slate-100 text-slate-700 border-slate-200',
};

type PlanTab = 'steps' | 'manual' | 'analysis';

function advisoryUrl(id: string): string {
  return `https://osv.dev/vulnerability/${encodeURIComponent(id)}`;
}

function shortSourceLabel(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host.includes('nvd.nist.gov')) return 'NVD';
    if (host.includes('security-tracker.debian.org')) return 'Debian Tracker';
    if (host.includes('github.com') && u.pathname.includes('/advisories/')) return 'GitHub Advisory';
    if (host.includes('github.com')) return 'GitHub';
    if (host.includes('msrc.microsoft.com')) return 'Microsoft MSRC';
    if (host.includes('access.redhat.com') || host.includes('bugzilla.redhat.com')) return 'Red Hat';
    if (host.includes('ubuntu.com')) return 'Ubuntu Security';
    if (host.includes('alpinelinux.org')) return 'Alpine SecDB';
    if (host.includes('cve.org') || host.includes('cve.mitre.org')) return 'CVE.org';
    return host;
  } catch {
    return 'Source';
  }
}

function relevantSourcesFor(advisories: string[], advisoryMap: Map<string, VulnerabilitySchema>): { url: string; label: string }[] {
  const seen = new Set<string>();
  const out: { url: string; label: string }[] = [];
  for (const id of advisories) {
    const v = advisoryMap.get(id);
    if (!v?.references) continue;
    for (const ref of v.references) {
      if (!ref.startsWith('http://') && !ref.startsWith('https://')) continue;
      if (seen.has(ref)) continue;
      seen.add(ref);
      out.push({ url: ref, label: shortSourceLabel(ref) });
      if (out.length >= 4) return out;
    }
  }
  return out;
}

function formatImageSource(src: string): string {
  if (src.startsWith('image:')) {
    const rest = src.slice('image:'.length);
    const [img, path] = rest.split('!', 2);
    return path ? `${img} (${path})` : img;
  }
  return src;
}

export function FixPlanView({ scanId, findings = [], onBack, onOpenHelp }: FixPlanViewProps) {
  const queryClient = useQueryClient();
  const autoStartedRef = useRef<string | null>(null);
  const [activeTab, setActiveTab] = useState<PlanTab>(() => {
    const t = readSearchParams().get('tab');
    return t === 'steps' || t === 'manual' || t === 'analysis' ? t : 'steps';
  });

  useEffect(() => {
    updateSearchParams({ tab: activeTab === 'steps' ? null : activeTab });
  }, [activeTab]);

  const advisoryMap = useMemo(() => {
    const map = new Map<string, VulnerabilitySchema>();
    for (const f of findings) {
      if (!map.has(f.vulnerability.id)) {
        map.set(f.vulnerability.id, f.vulnerability);
      }
    }
    return map;
  }, [findings]);

  const planQuery = useGetScanPlan(scanId, {
    query: {
      retry: false,
      refetchInterval: (query) => {
        const resp = query.state.data;
        if (resp && resp.status === 200 && resp.data.status === 'running') {
          return 1000;
        }
        return false;
      },
    },
  });

  const createPlanMutation = useCreateScanPlan({
    mutation: {
      onSuccess: (resp) => {
        if (resp.status === 201) {
          queryClient.setQueryData(getGetScanPlanQueryKey(scanId), {
            ...resp,
            status: 200,
          });
        }
      },
    },
  });

  const cancelPlanMutation = useCancelScanPlan({
    mutation: {
      onSuccess: (resp) => {
        if (resp.status === 200) {
          queryClient.setQueryData(getGetScanPlanQueryKey(scanId), resp);
        }
      },
    },
  });

  // If GET /plan returns 404 (no plan started yet), automatically kick one off once.
  useEffect(() => {
    const err = planQuery.error;
    if (
      err instanceof ApiError &&
      err.status === 404 &&
      autoStartedRef.current !== scanId &&
      !createPlanMutation.isPending
    ) {
      autoStartedRef.current = scanId;
      createPlanMutation.mutate({ scanId });
    }
  }, [planQuery.error, scanId, createPlanMutation]);

  const planResp: FixPlanResponse | undefined =
    planQuery.data?.status === 200 ? planQuery.data.data : undefined;

  const handleRetry = () => {
    createPlanMutation.mutate({ scanId });
  };

  const handleCancel = () => {
    cancelPlanMutation.mutate({ scanId });
  };

  const isInitialLoading =
    (planQuery.isLoading || createPlanMutation.isPending) && !planResp;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to results
          </button>
          <div className="flex items-center gap-1.5">
            <Wrench className="h-4 w-4 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">Fix Plan</h2>
            <HelpTrigger topicId="fix-plan" onOpenHelp={onOpenHelp} />
          </div>
        </div>

        {planResp?.status === 'done' && planResp.plan ? (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={planDownloadUrl(scanId, 'renovate')}
              download
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-700"
            >
              <Download className="h-3.5 w-3.5" />
              renovate.json
            </a>
            <a
              href={planDownloadUrl(scanId, 'markdown')}
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Markdown
            </a>
            <a
              href={planDownloadUrl(scanId, 'json')}
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </a>
          </div>
        ) : null}
      </div>

      {/* Loading / Running */}
      {isInitialLoading || planResp?.status === 'running' ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-200 bg-sky-50/70 p-6">
          <div className="flex items-start gap-3">
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-sky-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Working out safe upgrades…</h3>
              <p className="mt-1 text-xs text-slate-600">
                Checking candidate patch and minor versions against OSV to verify each upgrade closes advisories without introducing new ones.
              </p>
            </div>
          </div>
          {planResp?.status === 'running' ? (
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelPlanMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Ban className="h-3.5 w-3.5" />
              {cancelPlanMutation.isPending ? 'Cancelling…' : 'Cancel'}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Cancelled */}
      {planResp?.status === 'cancelled' ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
          <div className="flex items-start gap-3">
            <Ban className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <h3 className="text-sm font-semibold">Fix Plan Cancelled</h3>
              <p className="mt-0.5 text-xs text-amber-900">Planning was stopped before completion.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            disabled={createPlanMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100/50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Try again
          </button>
        </div>
      ) : null}

      {/* Failed */}
      {planResp?.status === 'failed' || (createPlanMutation.isError && !planResp) ? (
        <div className="space-y-4 rounded-xl border border-red-200 bg-red-50 p-5 text-red-950">
          <div className="flex items-start gap-3">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">
              <h3 className="text-sm font-bold">Could not build Fix Plan</h3>
              <p className="mt-1 whitespace-pre-wrap font-mono text-xs text-red-900">
                {planResp?.error ||
                  (createPlanMutation.error instanceof Error
                    ? createPlanMutation.error.message
                    : 'An unexpected error occurred while building the fix plan.')}
              </p>
              {planResp?.error_hint ? (
                <div className="mt-3 flex items-start gap-2 rounded-lg bg-white/80 p-3 text-xs text-slate-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-semibold">Suggested next step: </span>
                    {planResp.error_hint}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            disabled={createPlanMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-800 hover:bg-red-100/50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Try again
          </button>
        </div>
      ) : null}

      {/* Done */}
      {planResp?.status === 'done' && planResp.plan ? (
        <DonePlanContent
          plan={planResp.plan}
          findingsCount={findings.length}
          advisoryMap={advisoryMap}
          activeTab={activeTab}
          onTabChange={setActiveTab}
        />
      ) : null}
    </div>
  );
}

interface DonePlanContentProps {
  plan: NonNullable<FixPlanResponse['plan']>;
  findingsCount: number;
  advisoryMap: Map<string, VulnerabilitySchema>;
  activeTab: PlanTab;
  onTabChange: (tab: PlanTab) => void;
}

function DonePlanContent({
  plan,
  findingsCount,
  advisoryMap,
  activeTab,
  onTabChange,
}: DonePlanContentProps) {
  const steps = plan.steps ?? [];
  const notPlanned = plan.not_planned ?? [];
  const warnings = plan.warnings ?? [];
  const summary = plan.summary;

  const manualFixes = useMemo(
    () => notPlanned.filter((n) => Boolean(n.target || n.next_major)),
    [notPlanned],
  );
  const needsAnalysis = useMemo(
    () => notPlanned.filter((n) => !n.target && !n.next_major),
    [notPlanned],
  );

  const effectiveTab: PlanTab = useMemo(() => {
    if (activeTab === 'steps' && steps.length === 0) {
      if (manualFixes.length > 0) return 'manual';
      if (needsAnalysis.length > 0) return 'analysis';
    }
    if (activeTab === 'manual' && manualFixes.length === 0 && needsAnalysis.length > 0 && steps.length === 0) {
      return 'analysis';
    }
    return activeTab;
  }, [activeTab, steps.length, manualFixes.length, needsAnalysis.length]);

  const trulyClean = steps.length === 0 && notPlanned.length === 0 && findingsCount === 0;

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Automated (Renovate)
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-900">{summary.steps}</span>
            <span className="text-xs text-emerald-800">
              {summary.patch} patch · {summary.minor} minor
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-800">
            Manual Fix Available
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-amber-950">{manualFixes.length}</span>
            <span className="text-xs text-amber-800">image / major / transitive</span>
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 ${
            needsAnalysis.length > 0
              ? 'border-red-200 bg-red-50/50'
              : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <div
            className={`text-xs font-semibold uppercase tracking-wider ${
              needsAnalysis.length > 0 ? 'text-red-700' : 'text-slate-600'
            }`}
          >
            Needs Analysis
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold ${
                needsAnalysis.length > 0 ? 'text-red-900' : 'text-slate-900'
              }`}
            >
              {needsAnalysis.length}
            </span>
            <span
              className={`text-xs ${
                needsAnalysis.length > 0 ? 'text-red-800' : 'text-slate-600'
              }`}
            >
              no published safe fix
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-sky-700">
            Auto-Closed Advisories
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-sky-900">{summary.fixes}</span>
            <span className="text-xs text-sky-800">verified via OSV</span>
          </div>
        </div>
      </div>

      {/* Warnings */}
      {warnings.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Plan Warnings ({warnings.length})
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-900">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Contextual Banner when no Renovate steps exist */}
      {trulyClean ? (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-6 text-sm text-emerald-950">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <div className="font-semibold">No vulnerabilities to fix</div>
            <p className="mt-0.5 text-xs text-emerald-900">
              No vulnerable dependencies were found in this scan.
            </p>
          </div>
        </div>
      ) : steps.length === 0 ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <div className="font-semibold">
              No automated Renovate upgrades available — manual remediation required
            </div>
            <p className="mt-0.5 text-xs text-amber-900">
              {notPlanned.length > 0 ? (
                <>
                  <strong>{manualFixes.length}</strong> package(s) have a known fix that must be applied manually
                  (e.g., base image / runtime rebuild, major upgrade, or transitive override), and{' '}
                  <strong>{needsAnalysis.length}</strong> package(s) have no published safe fix and require manual
                  analysis or mitigation.
                </>
              ) : (
                <>
                  This scan reported <strong>{findingsCount}</strong> finding(s) that could not be mapped to
                  automated Renovate manifest edits. Review the Findings tab for full details.
                </>
              )}
            </p>
          </div>
        </div>
      ) : null}

      {/* Tabs & Tables */}
      {!trulyClean && (steps.length > 0 || notPlanned.length > 0) ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
            <button
              type="button"
              onClick={() => onTabChange('steps')}
              className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                effectiveTab === 'steps'
                  ? 'border-sky-600 text-sky-700'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              Automated Upgrades ({steps.length})
            </button>
            <button
              type="button"
              onClick={() => onTabChange('manual')}
              className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                effectiveTab === 'manual'
                  ? 'border-amber-600 text-amber-800'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              Manual Fix Available ({manualFixes.length})
            </button>
            <button
              type="button"
              onClick={() => onTabChange('analysis')}
              className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                effectiveTab === 'analysis'
                  ? 'border-red-600 text-red-700'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              Needs Analysis / Patching ({needsAnalysis.length})
            </button>
          </div>

          {effectiveTab === 'steps' ? (
            <StepsTable steps={steps} advisoryMap={advisoryMap} />
          ) : effectiveTab === 'manual' ? (
            <NotPlannedTable
              items={manualFixes}
              mode="manual"
              advisoryMap={advisoryMap}
            />
          ) : (
            <NotPlannedTable
              items={needsAnalysis}
              mode="analysis"
              advisoryMap={advisoryMap}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

function stepKey(s: FixStepSchema): string {
  return `${s.ecosystem}/${s.name}@${s.current}`;
}

function upgradeCommandFor(s: FixStepSchema): string {
  const eco = s.ecosystem.toLowerCase();
  if (eco === 'npm') return `npm install ${s.name}@${s.target}`;
  if (eco === 'pypi') return `pip install "${s.name}==${s.target}"`;
  if (eco === 'nuget') return `dotnet add package ${s.name} --version ${s.target}`;
  if (eco === 'go') return `go get ${s.name}@v${s.target.replace(/^v/, '')}`;
  if (eco === 'crates.io' || eco === 'cargo') return `cargo update -p ${s.name} --precise ${s.target}`;
  if (eco === 'rubygems') return `bundle update ${s.name}`;
  return `# Upgrade ${s.ecosystem} ${s.name}: ${s.current} -> ${s.target}`;
}

function StepsTable({
  steps,
  advisoryMap,
}: {
  steps: FixStepSchema[];
  advisoryMap: Map<string, VulnerabilitySchema>;
}) {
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
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
        No automatic patch or minor upgrades available. Check the &ldquo;Not Planned&rdquo; tab for manual upgrades.
      </div>
    );
  }

  const selectAll = () => {
    const next: Record<string, boolean> = { ...selected };
    for (const s of filtered) next[stepKey(s)] = true;
    setSelected(next);
  };

  const selectPatchOnly = () => {
    const next: Record<string, boolean> = { ...selected };
    for (const s of filtered) next[stepKey(s)] = s.kind === 'patch';
    setSelected(next);
  };

  const clearSelection = () => {
    const next: Record<string, boolean> = { ...selected };
    for (const s of filtered) next[stepKey(s)] = false;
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
      return (
        <tr
          key={key}
          className={`align-top transition hover:bg-slate-50/70 ${checked ? '' : 'opacity-55'}`}
        >
          <td className="px-3 py-3">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setSelected((prev) => ({ ...prev, [key]: e.target.checked }))}
              aria-label={`Select ${s.name}`}
              className="mt-0.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
          </td>
          <td className="px-4 py-3">
            <div className="font-mono font-semibold text-slate-900">{s.name}</div>
            <div className="text-[11px] text-slate-500">{s.ecosystem}</div>
          </td>
          <td className="px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5 font-mono">
              <span className="text-slate-600">{s.current}</span>
              <ArrowRight className="h-3 w-3 text-slate-400" />
              <span className="font-semibold text-emerald-700">{s.target}</span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-700">
                {s.kind}
              </span>
            </div>
            {s.next_major ? (
              <div className="mt-1 text-[11px] text-slate-500">
                Next major available: <span className="font-mono">{s.next_major}</span>
              </div>
            ) : null}
          </td>
          <td className="px-4 py-3">
            <span
              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${SEVERITY_BADGE[s.severity]}`}
            >
              {s.severity}
            </span>
          </td>
          <td className="space-y-1 px-4 py-3">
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
                    className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] text-emerald-800 hover:bg-emerald-100 hover:underline"
                  >
                    <Sparkles className="h-2.5 w-2.5" />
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
          <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
            {(s.files ?? []).length > 0 ? (
              <div className="space-y-0.5">
                {s.files?.map((f) => (
                  <div key={f} className="break-all">
                    {f}
                  </div>
                ))}
              </div>
            ) : (s.sources ?? []).length > 0 ? (
              <div className="space-y-0.5">
                {s.sources?.map((src) => (
                  <div key={src} className="break-all">
                    {src}
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-slate-400">—</span>
            )}
          </td>
        </tr>
      );
    });

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={selectAll}
            className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
          >
            Select All
          </button>
          <button
            type="button"
            onClick={selectPatchOnly}
            className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
          >
            Patch Only
          </button>
          <button
            type="button"
            onClick={clearSelection}
            className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700 hover:bg-slate-100"
          >
            Clear
          </button>

          {ecosystems.length > 1 ? (
            <select
              value={ecoFilter}
              onChange={(e) => setEcoFilter(e.target.value)}
              aria-label="Filter by ecosystem"
              className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700"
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
            className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700"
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
                  ? 'border-sky-300 bg-sky-50 text-sky-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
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
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied
            ? 'Copied!'
            : `Copy Upgrade Commands (${selectedSteps.length})`}
        </button>
      </div>

      {groupByEco ? (
        <div className="space-y-4">
          {grouped.map(([eco, ecoSteps]) => (
            <div key={eco} className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700">
                {eco} ({ecoSteps.length})
              </div>
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <tbody className="divide-y divide-slate-100">{renderRows(ecoSteps)}</tbody>
              </table>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="w-8 px-3 py-3" />
                <th className="px-4 py-3">Package</th>
                <th className="px-4 py-3">Upgrade</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3">Advisories</th>
                <th className="px-4 py-3">Files</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">{renderRows(filtered)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function NotPlannedTable({
  items,
  mode,
  advisoryMap,
}: {
  items: FixNotPlannedSchema[];
  mode: 'manual' | 'analysis';
  advisoryMap: Map<string, VulnerabilitySchema>;
}) {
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
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
        {mode === 'manual'
          ? 'No packages require manual version upgrades.'
          : 'No packages are missing a published fix.'}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by package, CVE/GHSA, image, or reason..."
            className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </div>
        {ecosystems.length > 1 ? (
          <select
            value={ecoFilter}
            onChange={(e) => setEcoFilter(e.target.value)}
            aria-label="Filter by ecosystem"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700"
          >
            <option value="ALL">All ecosystems ({ecosystems.length})</option>
            {ecosystems.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        ) : null}
        <span className="text-[11px] text-slate-500">
          Showing {filtered.length} of {items.length}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Package</th>
              <th className="px-4 py-3">{mode === 'manual' ? 'Version → Target' : 'Installed'}</th>
              <th className="px-4 py-3">Severity</th>
              <th className="px-4 py-3">
                {mode === 'manual' ? 'How to Fix Manually' : 'Analysis & Manual Patching'}
              </th>
              <th className="px-4 py-3">Advisories &amp; Sources</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((n) => {
              const sources = relevantSourcesFor(n.advisories ?? [], advisoryMap);
              return (
                <tr key={`${n.ecosystem}/${n.name}@${n.version}`} className="align-top hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold text-slate-900">{n.name}</div>
                    <div className="text-[11px] text-slate-500">{n.ecosystem}</div>
                    {(n.sources ?? []).length > 0 ? (
                      <div className="mt-1 space-y-0.5 font-mono text-[10px] text-slate-400">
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
                  <td className="px-4 py-3 font-mono text-slate-700">
                    <div>{n.version}</div>
                    {n.target ? (
                      <div className="mt-1 inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <ArrowRight className="h-3 w-3 text-slate-400" />
                        {n.target}
                      </div>
                    ) : null}
                    {n.next_major ? (
                      <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                        <ArrowRight className="h-3 w-3 text-slate-400" />
                        {n.next_major}
                        <span className="rounded bg-amber-100 px-1 py-0.25 text-[9px] uppercase">major</span>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${SEVERITY_BADGE[n.severity]}`}
                    >
                      {n.severity}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-800">{n.reason}</div>
                    {n.hint ? <div className="mt-1 text-[11px] text-slate-600">{n.hint}</div> : null}
                  </td>
                  <td className="space-y-1.5 px-4 py-3">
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
                            className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] text-indigo-700 hover:bg-indigo-100 hover:underline"
                          >
                            {id}
                            {cve && cve !== id ? (
                              <span className="text-[10px] text-slate-500">({cve})</span>
                            ) : null}
                            <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                          </a>
                        );
                      })}
                    </div>
                    {sources.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="text-[10px] font-medium text-slate-400">Sources:</span>
                        {sources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            title={src.url}
                            className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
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
