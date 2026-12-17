import { AlertTriangle, Ban, Bookmark, Box, FolderGit2, Layers, Play, RotateCcw, Terminal, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { ScanDetailResponse } from '../api/generated/model';
import { CommandGeneratorModal } from './CommandGeneratorModal';
import { FixPlanView } from './FixPlanView';
import { LiveProgress } from './LiveProgress';
import { MissingTagsForm, type SubmittedHelmValues } from './MissingTagsForm';
import { ResultsDashboard } from './ResultsDashboard';

interface ScanDetailViewProps {
  scan: ScanDetailResponse;
  showFixPlan: boolean;
  onToggleFixPlan: (open: boolean) => void;
  onScanFinished: () => void;
  onCancel: () => void;
  isCancelling: boolean;
  onSubmitValues: (values: SubmittedHelmValues) => void;
  isSubmittingValues: boolean;
  valuesErrorMessage?: string | null;
  onRerunWithEdits: () => void;
  onRescanNow: () => void;
  onRequestSaveScan: () => void;
  onScanSingleImage: (ref: string) => void;
  onScanAsHelmStack: (ref: string) => void;
  onOpenHelp: (topicId: string) => void;
}

const KIND_META = {
  repository: { label: 'Repository', icon: FolderGit2 },
  image: { label: 'Container Image', icon: Box },
  stack: { label: 'Helm Stack', icon: Layers },
} as const;

export function ScanDetailView({
  scan,
  showFixPlan,
  onToggleFixPlan,
  onScanFinished,
  onCancel,
  isCancelling,
  onSubmitValues,
  isSubmittingValues,
  valuesErrorMessage,
  onRerunWithEdits,
  onRescanNow,
  onRequestSaveScan,
  onScanSingleImage,
  onScanAsHelmStack,
  onOpenHelp,
}: ScanDetailViewProps) {
  const kind = scan.request.kind ?? 'repository';
  const meta = KIND_META[kind];
  const Icon = meta.icon;
  const [showCmdModal, setShowCmdModal] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
            <Icon className="h-3.5 w-3.5 text-zinc-500" />
            <span className="font-medium uppercase tracking-wider">{meta.label}</span>
            <span className="text-zinc-300">/</span>
            <span className="font-mono text-zinc-400">#{scan.id}</span>
          </div>
          <h1 className="mt-1 break-all font-mono text-base font-semibold text-zinc-900">{scan.target || scan.id}</h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRequestSaveScan}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
          >
            <Bookmark className="h-3.5 w-3.5 text-zinc-500" />
            Save
          </button>
          <button
            type="button"
            onClick={() => setShowCmdModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
          >
            <Terminal className="h-3.5 w-3.5 text-zinc-500" />
            CLI / Config
          </button>
          {scan.status !== 'running' ? (
            <button
              type="button"
              onClick={onRescanNow}
              className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800"
            >
              <Play className="h-3.5 w-3.5" />
              Rescan
            </button>
          ) : null}
        </div>
      </div>

      {scan.status === 'running' ? (
        <LiveProgress
          scan={scan}
          onScanFinished={onScanFinished}
          onCancel={onCancel}
          isCancelling={isCancelling}
        />
      ) : null}

      {scan.status === 'needs_tags' || scan.status === 'needs_values' ? (
        <MissingTagsForm
          request={scan.request}
          missingTags={scan.missing_tags ?? []}
          missingPlaceholders={scan.missing_placeholders ?? []}
          isSubmitting={isSubmittingValues}
          errorMessage={valuesErrorMessage}
          onSubmitValues={onSubmitValues}
          onOpenHelp={onOpenHelp}
        />
      ) : null}

      {scan.status === 'cancelled' ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4">
          <div className="flex items-start gap-3">
            <Ban className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">Scan Cancelled</h2>
              <p className="mt-0.5 text-xs text-zinc-600">This scan was stopped before completion.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRerunWithEdits}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Edit &amp; Re-run
          </button>
        </div>
      ) : null}

      {scan.status === 'failed' ? (
        <div className="space-y-4 rounded-md border border-zinc-200 border-l-4 border-l-red-600 bg-white p-5">
          <div className="flex items-start gap-3">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-zinc-900">Scan Failed</h2>
              <p className="mt-1.5 whitespace-pre-wrap rounded bg-zinc-50 p-2.5 font-mono text-xs text-red-800">
                {scan.error || 'An unexpected error occurred during scanning.'}
              </p>
              {scan.error_hint ? (
                <div className="mt-3 flex items-start gap-2 border-l-2 border-amber-500 bg-amber-50/50 py-2 pl-3 pr-2 text-xs text-zinc-700">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-semibold text-zinc-900">Next step: </span>
                    {scan.error_hint}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {scan.helm_chart_ref && scan.request.ref ? (
              <button
                type="button"
                onClick={() => onScanAsHelmStack(scan.request.ref ?? '')}
                className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
              >
                <Layers className="h-3.5 w-3.5" />
                Scan as Helm Stack
              </button>
            ) : null}
            <button
              type="button"
              onClick={onRerunWithEdits}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Edit &amp; Re-run
            </button>
          </div>
        </div>
      ) : null}

      {scan.status === 'done' ? (
        showFixPlan ? (
          <FixPlanView
            scanId={scan.id}
            scan={scan}
            findings={scan.result?.findings ?? []}
            onBack={() => onToggleFixPlan(false)}
            onOpenHelp={onOpenHelp}
          />
        ) : (
          <ResultsDashboard
            scan={scan}
            onRerunWithEdits={onRerunWithEdits}
            onOpenFixPlan={() => onToggleFixPlan(true)}
            onScanSingleImage={onScanSingleImage}
            onOpenHelp={onOpenHelp}
          />
        )
      ) : null}

      <CommandGeneratorModal
        open={showCmdModal}
        request={scan.request}
        onClose={() => setShowCmdModal(false)}
      />
    </div>
  );
}
