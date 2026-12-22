import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Download,
  ExternalLink,
  Loader2,
  RotateCcw,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  FindingSchema,
  FixPlanResponse,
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
import { DonePlanContent, type PlanTab } from './fix-plan/DonePlanContent';
import { buildFixerHandoffUrl } from './fix-plan/fixPlanHelpers';
import { HelpTrigger } from './HelpTrigger';

interface FixPlanViewProps {
  scanId: string;
  scan?: ScanDetailResponse;
  findings?: FindingSchema[];
  onBack: () => void;
  onOpenHelp: (topicId: string) => void;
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

  const handleRetry = () => createPlanMutation.mutate({ scanId });
  const handleCancel = () => cancelPlanMutation.mutate({ scanId });

  const handleOpenInFixer = () => {
    if (!planResp?.plan) return;
    const url = buildFixerHandoffUrl(scanId, planResp.plan, scan, vulnfixerUrl);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const isInitialLoading = (planQuery.isLoading || createPlanMutation.isPending) && !planResp;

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
                Checking candidate patch and minor versions against OSV to verify each upgrade closes
                advisories without introducing new ones.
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
