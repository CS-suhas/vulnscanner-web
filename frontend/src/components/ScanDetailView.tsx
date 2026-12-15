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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">{meta.label}</span>
              <span className="font-mono text-xs text-slate-400">#{scan.id}</span>
            </div>
            <h1 className="break-all font-mono text-lg font-bold text-slate-900">{scan.target || scan.id}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRequestSaveScan}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-1.5 text-xs font-semibold text-indigo-700 shadow-xs hover:bg-indigo-100"
          >
            <Bookmark className="h-3.5 w-3.5" />
            Save Scan
          </button>
          <button
            type="button"
            onClick={() => setShowCmdModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
          >
            <Terminal className="h-3.5 w-3.5 text-slate-500" />
            CLI / Config
          </button>
          {scan.status !== 'running' ? (
            <button
              type="button"
              onClick={onRescanNow}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Play className="h-3.5 w-3.5" />
              Rescan Now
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
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
          <div className="flex items-start gap-3">
            <Ban className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <h2 className="text-sm font-semibold">Scan Cancelled</h2>
              <p className="mt-0.5 text-xs text-amber-900">This scan was stopped before completion. Nothing was reported.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRerunWithEdits}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100/50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Edit &amp; Re-run
          </button>
        </div>
      ) : null}

      {scan.status === 'failed' ? (
        <div className="space-y-4 rounded-xl border border-red-200 bg-red-50 p-5 text-red-950">
          <div className="flex items-start gap-3">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="flex-1">
              <h2 className="text-sm font-bold">Scan Failed</h2>
              <p className="mt-1 whitespace-pre-wrap font-mono text-xs text-red-900">
                {scan.error || 'An unexpected error occurred during scanning.'}
              </p>
              {scan.error_hint ? (
                <div className="mt-3 flex items-start gap-2 rounded-lg bg-white/80 p-3 text-xs text-slate-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <span className="font-semibold">Suggested next step: </span>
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Layers className="h-3.5 w-3.5" />
                Scan as Helm Stack
              </button>
            ) : null}
            <button
              type="button"
              onClick={onRerunWithEdits}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-800 hover:bg-red-100/50"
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
