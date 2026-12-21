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
  Wrench,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  FindingSchema,
  FixNotPlannedSchema,
  FixPlanResponse,
  FixStepSchema,
  ScanDetailResponse,
  VulnerabilitySchema,
} from '../api/generated/model';
import {
  getGetScanPlanQueryKey,
  useCancelScanPlan,
  useCreateScanPlan,
  useGetScanPlan,
} from '../api/generated/plans/plans';
import { ApiError, downloadAuthenticatedFile, planDownloadUrl } from '../api/mutator';
import { useAuth } from '../auth/AuthProvider';
import { readSearchParams, updateSearchParams } from '../utils/urlState';
import { HelpTrigger } from './HelpTrigger';

interface FixPlanViewProps {
  scanId: string;
  scan?: ScanDetailResponse;
  findings?: FindingSchema[];
  onBack: () => void;
  onOpenHelp: (topicId: string) => void;
}

const FALLBACK_VULNFIXER_URL: string =
  (import.meta.env.VITE_VULNFIXER_URL as string | undefined) || 'http://127.0.0.1:5174';

function encodeHandoffBase64(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const SEVERITY_BADGE: Record<FixStepSchema['severity'], string> = {
  CRITICAL: 'bg-red-50 text-red-800 border-red-200',
  HIGH: 'bg-orange-50 text-orange-800 border-orange-200',
  MEDIUM: 'bg-amber-50 text-amber-800 border-amber-200',
  LOW: 'bg-sky-50 text-sky-800 border-sky-200',
  UNKNOWN: 'bg-zinc-100 text-zinc-700 border-zinc-200',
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

export function FixPlanView({ scanId, scan, findings = [], onBack, onOpenHelp }: FixPlanViewProps) {
  const { vulnfixerUrl } = useAuth();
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

  const handleOpenInFixer = () => {
    if (!planResp?.plan) return;
    const basePayload = {
      name: scan?.target || `scan-${scanId}`,
      repo_url: scan?.request.git_url || '',
      git_ref: scan?.request.git_ref || '',
      local_path: scan?.request.path || '',
      scan_result: scan?.result
        ? {
            root: scan.result.root,
            summary: scan.result.summary,
            findings: scan.result.findings,
          }
        : undefined,
      fix_plan: planResp.plan,
    };
    let encoded = encodeHandoffBase64(basePayload);
    if (encoded.length > 30_000 && basePayload.scan_result) {
      encoded = encodeHandoffBase64({
        ...basePayload,
        scan_result: {
          root: basePayload.scan_result.root,
          summary: basePayload.scan_result.summary,
          findings: [],
        },
      });
    }
    const baseUrl = (vulnfixerUrl || FALLBACK_VULNFIXER_URL).replace(/\/+$/, '');
    window.open(`${baseUrl}/#handoff=${encoded}`, '_blank', 'noopener,noreferrer');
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
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-zinc-500" />
            Back to results
          </button>
          <div className="flex items-center gap-1.5">
            <Wrench className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-zinc-900">Fix Plan</h2>
            <HelpTrigger topicId="fix-plan" onOpenHelp={onOpenHelp} />
          </div>
        </div>

        {planResp?.status === 'done' && planResp.plan ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenInFixer}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-teal-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Fix in VulnerabilityFixer
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadAuthenticatedFile(
                  `/api/scans/${encodeURIComponent(scanId)}/plan/download/fixer`,
                  `vulnscanner-fixer-${scanId}.json`,
                )
              }
              title="Download unified Fixer Artifact JSON (deterministic upgrades, transitive deps, Docker images, and last-resort major upgrades)"
              className="inline-flex items-center gap-1.5 rounded-md border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800 transition hover:bg-teal-100"
            >
              <Download className="h-3.5 w-3.5 text-teal-700" />
              Fixer Artifact
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadAuthenticatedFile(planDownloadUrl(scanId, 'renovate'), `renovate-${scanId}.json`)
              }
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              renovate.json
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadAuthenticatedFile(planDownloadUrl(scanId, 'markdown'), `fix-plan-${scanId}.md`)
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
            >
              <Download className="h-3.5 w-3.5 text-zinc-500" />
              Markdown
            </button>
            <button
              type="button"
              onClick={() =>
                void downloadAuthenticatedFile(planDownloadUrl(scanId, 'json'), `fix-plan-${scanId}.json`)
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
            >
              <Download className="h-3.5 w-3.5 text-zinc-500" />
              JSON
            </button>
          </div>
        ) : null}
      </div>

      {/* Loading / Running */}
      {isInitialLoading || planResp?.status === 'running' ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-zinc-200 border-l-4 border-l-teal-700 bg-white p-5">
          <div className="flex items-start gap-3">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-teal-700" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">Computing safe upgrades…</h3>
              <p className="mt-0.5 text-xs text-zinc-600">
                Checking candidate patch and minor versions against OSV to verify each upgrade closes advisories without introducing new ones.
              </p>
            </div>
          </div>
          {planResp?.status === 'running' ? (
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelPlanMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              <Ban className="h-3.5 w-3.5" />
              {cancelPlanMutation.isPending ? 'Cancelling…' : 'Cancel'}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Cancelled */}
      {planResp?.status === 'cancelled' ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-5">
          <div className="flex items-start gap-3">
            <Ban className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">Fix Plan Cancelled</h3>
              <p className="mt-0.5 text-xs text-zinc-600">Planning was stopped before completion.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            disabled={createPlanMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Try again
          </button>
        </div>
      ) : null}

      {/* Failed */}
      {planResp?.status === 'failed' || (createPlanMutation.isError && !planResp) ? (
        <div className="space-y-4 rounded-md border border-zinc-200 border-l-4 border-l-red-600 bg-white p-5">
          <div className="flex items-start gap-3">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-zinc-900">Could not build Fix Plan</h3>
              <p className="mt-1 whitespace-pre-wrap font-mono text-xs text-red-700">
                {planResp?.error ||
                  (createPlanMutation.error instanceof Error
                    ? createPlanMutation.error.message
                    : 'An unexpected error occurred while building the fix plan.')}
              </p>
              {planResp?.error_hint ? (
                <div className="mt-3 flex items-start gap-2 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3 text-xs text-zinc-800">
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
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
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
      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-zinc-200 border-t-2 border-t-emerald-600 bg-white p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Automated (Renovate)
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={`text-2xl font-semibold tabular-nums ${(summary.steps ?? 0) > 0 ? 'text-emerald-700' : 'text-zinc-300'}`}>
              {summary.steps ?? 0}
            </span>
            <span className="text-xs tabular-nums text-zinc-500">
              {summary.patch ?? 0} patch · {summary.minor ?? 0} minor
            </span>
          </div>
        </div>

        <div className="rounded-md border border-zinc-200 border-t-2 border-t-amber-500 bg-white p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Manual Fix Available
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={`text-2xl font-semibold tabular-nums ${manualFixes.length > 0 ? 'text-amber-700' : 'text-zinc-300'}`}>
              {manualFixes.length}
            </span>
            <span className="text-xs text-zinc-500">image / major / transitive</span>
          </div>
        </div>

        <div
          className={`rounded-md border border-zinc-200 border-t-2 bg-white p-3.5 ${
            needsAnalysis.length > 0 ? 'border-t-red-600' : 'border-t-zinc-300'
          }`}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Needs Analysis
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                needsAnalysis.length > 0 ? 'text-red-700' : 'text-zinc-300'
              }`}
            >
              {needsAnalysis.length}
            </span>
            <span className="text-xs text-zinc-500">no published safe fix</span>
          </div>
        </div>

        <div className="rounded-md border border-zinc-200 border-t-2 border-t-teal-700 bg-white p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Auto-Closed Advisories
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={`text-2xl font-semibold tabular-nums ${(summary.fixes ?? 0) > 0 ? 'text-teal-800' : 'text-zinc-300'}`}>
              {summary.fixes ?? 0}
            </span>
            <span className="text-xs text-zinc-500">verified via OSV</span>
          </div>
        </div>
      </div>

      {/* Warnings */}
      {warnings.length > 0 ? (
        <div className="rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4 text-xs text-zinc-700">
          <div className="flex items-center gap-2 font-semibold text-zinc-900">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Plan Warnings ({warnings.length})
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-600">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Contextual Banner when no Renovate steps exist */}
      {trulyClean ? (
        <div className="flex items-center gap-3 rounded-md border border-zinc-200 border-l-4 border-l-emerald-600 bg-white p-5 text-sm text-zinc-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <div>
            <div className="text-xs font-semibold">No vulnerabilities to fix</div>
            <p className="mt-0.5 text-xs text-zinc-600">
              No vulnerable dependencies were found in this scan.
            </p>
          </div>
        </div>
      ) : steps.length === 0 ? (
        <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4 text-sm text-zinc-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <div className="text-xs font-semibold">
              No automated Renovate upgrades available — manual remediation required
            </div>
            <p className="mt-0.5 text-xs text-zinc-600">
              {notPlanned.length > 0 ? (
                <>
                  <strong className="text-zinc-900">{manualFixes.length}</strong> package(s) have a known fix that must be applied manually
                  (e.g., base image / runtime rebuild, major upgrade, or transitive override), and{' '}
                  <strong className="text-zinc-900">{needsAnalysis.length}</strong> package(s) have no published safe fix and require manual
                  analysis or mitigation.
                </>
              ) : (
                <>
                  This scan reported <strong className="text-zinc-900">{findingsCount}</strong> finding(s) that could not be mapped to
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
          <div className="flex flex-wrap items-center gap-5 border-b border-zinc-200">
            <button
              type="button"
              onClick={() => onTabChange('steps')}
              className={`border-b-2 pb-2.5 text-xs font-medium transition ${
                effectiveTab === 'steps'
                  ? 'border-zinc-900 text-zinc-900'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              }`}
            >
              Automated Upgrades ({steps.length})
            </button>
            <button
              type="button"
              onClick={() => onTabChange('manual')}
              className={`border-b-2 pb-2.5 text-xs font-medium transition ${
                effectiveTab === 'manual'
                  ? 'border-zinc-900 text-zinc-900'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              }`}
            >
              Manual Fix Available ({manualFixes.length})
            </button>
            <button
              type="button"
              onClick={() => onTabChange('analysis')}
              className={`border-b-2 pb-2.5 text-xs font-medium transition ${
                effectiveTab === 'analysis'
                  ? 'border-zinc-900 text-zinc-900'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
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
      <div className="rounded-md border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500">
        No automatic patch or minor upgrades available. Check the other tabs for manual upgrades.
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
            <span
              className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${SEVERITY_BADGE[s.severity]}`}
            >
              {s.severity}
            </span>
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
            onClick={selectAll}
            className="rounded border border-zinc-300 bg-white px-2 py-1 font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Select All
          </button>
          <button
            type="button"
            onClick={selectPatchOnly}
            className="rounded border border-zinc-300 bg-white px-2 py-1 font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Patch Only
          </button>
          <button
            type="button"
            onClick={clearSelection}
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
          {copied
            ? 'Copied'
            : `Copy Commands (${selectedSteps.length})`}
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
                        <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] uppercase">major</span>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${SEVERITY_BADGE[n.severity]}`}
                    >
                      {n.severity}
                    </span>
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
