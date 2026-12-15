import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Loader2,
  Pencil,
  Play,
  Plus,
  Shield,
  ShieldAlert,
  Tag,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { InspectionResponse, ScanCreateRequest, ScanSummaryItem } from './api/generated/model';
import {
  getGetScanQueryKey,
  getListScansQueryKey,
  useCancelScan,
  useCreateScan,
  useDeleteScan,
  useGetScan,
  useListScans,
  useSubmitScanValues,
} from './api/generated/scans/scans';
import { useInspectStack } from './api/generated/stacks/stacks';
import { useGetHealth } from './api/generated/system/system';
import { ApiError } from './api/mutator';
import { DocsSidebar } from './components/DocsSidebar';
import { InspectionView } from './components/InspectionView';
import type { SubmittedHelmValues } from './components/MissingTagsForm';
import { SaveScanModal } from './components/SaveScanModal';
import { ScanDetailView } from './components/ScanDetailView';
import { ScanForm } from './components/ScanForm';
import {
  deleteSavedScan,
  loadRecentScans,
  loadSavedScans,
  removeRecentScan,
  saveNamedScan,
  saveRecentScan,
  type RecentScanEntry,
  type SavedScanEntry,
} from './utils/storage';
import {
  loadLastInspection,
  navigatePath,
  parseRoute,
  routeToPath,
  saveLastInspection,
} from './utils/urlState';

type ActiveView =
  | { kind: 'new' }
  | { kind: 'scan'; scanId: string; plan: boolean }
  | { kind: 'inspection'; data: InspectionResponse; request: ScanCreateRequest };

function initialViewFromLocation(): ActiveView {
  const route = parseRoute();
  if (route.kind === 'scan') {
    return { kind: 'scan', scanId: route.scanId, plan: route.plan };
  }
  if (route.kind === 'inspect') {
    const cached = loadLastInspection();
    if (cached) {
      return { kind: 'inspection', data: cached.data, request: cached.request };
    }
  }
  return { kind: 'new' };
}

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<ActiveView>(() => initialViewFromLocation());
  const [draftRequest, setDraftRequest] = useState<ScanCreateRequest | null>(null);
  const [recentScans, setRecentScans] = useState<RecentScanEntry[]>(() => loadRecentScans());
  const [savedScans, setSavedScans] = useState<SavedScanEntry[]>(() => loadSavedScans());
  const [saveModalState, setSaveModalState] = useState<{
    open: boolean;
    request: ScanCreateRequest | null;
    initialName?: string;
    existingId?: string;
  }>({ open: false, request: null });
  const [docsOpen, setDocsOpen] = useState(true);
  const [activeDocTopic, setActiveDocTopic] = useState<string | null>('overview');
  const [formError, setFormError] = useState<ApiError | null>(null);
  const [valuesError, setValuesError] = useState<string | null>(null);

  const healthQuery = useGetHealth({
    query: { staleTime: 30_000, retry: 1 },
  });

  const scansQuery = useListScans({
    query: { refetchInterval: 3000 },
  });

  const activeScanId = view.kind === 'scan' ? view.scanId : '';
  const scanDetailQuery = useGetScan(activeScanId, {
    query: {
      enabled: view.kind === 'scan' && Boolean(activeScanId),
      refetchInterval: (query) => {
        const resp = query.state.data;
        const status = resp && resp.status === 200 ? resp.data.status : undefined;
        return status === 'running' ? 4000 : false;
      },
    },
  });

  const createScanMutation = useCreateScan();
  const cancelScanMutation = useCancelScan();
  const deleteScanMutation = useDeleteScan();
  const submitValuesMutation = useSubmitScanValues();
  const inspectStackMutation = useInspectStack();

  const goToView = useCallback((next: ActiveView, options?: { replace?: boolean }) => {
    setView(next);
    if (next.kind === 'new') {
      navigatePath('/', { replace: options?.replace });
    } else if (next.kind === 'scan') {
      navigatePath(routeToPath({ kind: 'scan', scanId: next.scanId, plan: next.plan }), {
        replace: options?.replace,
      });
    } else {
      saveLastInspection(next.data, next.request);
      navigatePath('/inspect', { replace: options?.replace });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setValuesError(null);
      setFormError(null);
      setView(initialViewFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openHelp = useCallback((topicId: string) => {
    setActiveDocTopic(topicId);
    setDocsOpen(true);
  }, []);

  const refreshScans = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: getListScansQueryKey() });
    if (activeScanId) {
      void queryClient.invalidateQueries({ queryKey: getGetScanQueryKey(activeScanId) });
    }
  }, [queryClient, activeScanId]);

  const handleStartScan = (req: ScanCreateRequest) => {
    setFormError(null);
    setRecentScans(saveRecentScan(req));
    createScanMutation.mutate(
      { data: req },
      {
        onSuccess: (resp) => {
          if (resp.status === 201) {
            void queryClient.invalidateQueries({ queryKey: getListScansQueryKey() });
            goToView({ kind: 'scan', scanId: resp.data.id, plan: false });
          }
        },
        onError: (err) => {
          setFormError(err instanceof ApiError ? err : new ApiError(500, 'Failed to start scan.'));
        },
      },
    );
  };

  const handleInspectStack = (req: ScanCreateRequest) => {
    setFormError(null);
    inspectStackMutation.mutate(
      { data: req },
      {
        onSuccess: (resp) => {
          if (resp.status === 200) {
            setDraftRequest(req);
            goToView({ kind: 'inspection', data: resp.data, request: req });
          }
        },
        onError: (err) => {
          setFormError(err instanceof ApiError ? err : new ApiError(500, 'Failed to inspect stack.'));
        },
      },
    );
  };

  const handleCancelScan = () => {
    if (!activeScanId) return;
    cancelScanMutation.mutate(
      { scanId: activeScanId },
      {
        onSuccess: () => refreshScans(),
      },
    );
  };

  const handleDeleteScan = (scanId: string) => {
    deleteScanMutation.mutate(
      { scanId },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getListScansQueryKey() });
          if (view.kind === 'scan' && view.scanId === scanId) {
            goToView({ kind: 'new' });
          }
        },
      },
    );
  };

  const handleSubmitValues = (values: SubmittedHelmValues) => {
    if (!activeScanId) return;
    setValuesError(null);
    submitValuesMutation.mutate(
      {
        scanId: activeScanId,
        data: {
          tags: values.tags,
          subst: values.subst,
          allow_missing_values: values.allow_missing_values,
        },
      },
      {
        onSuccess: (resp) => {
          if (resp.status === 201) {
            void queryClient.invalidateQueries({ queryKey: getListScansQueryKey() });
            goToView({ kind: 'scan', scanId: resp.data.id, plan: false });
          }
        },
        onError: (err) => {
          setValuesError(err instanceof Error ? err.message : 'Failed to submit Helm values.');
        },
      },
    );
  };

  const handleScanSingleImage = (ref: string) => {
    const req: ScanCreateRequest = {
      kind: 'image',
      ref,
    };
    handleStartScan(req);
  };

  const handleScanAsHelmStack = (ref: string) => {
    const req: ScanCreateRequest = {
      kind: 'stack',
      ref,
    };
    setDraftRequest(req);
    setFormError(null);
    goToView({ kind: 'new' });
  };

  const openSaveScanModal = (req: ScanCreateRequest, initialName?: string, existingId?: string) => {
    setSaveModalState({ open: true, request: req, initialName, existingId });
  };

  const handleSaveNamedScan = (name: string, req: ScanCreateRequest) => {
    setSavedScans(saveNamedScan(name, req, saveModalState.existingId));
  };

  const scans = scansQuery.data?.data ?? [];
  const health = healthQuery.data?.data;
  const activeScan = scanDetailQuery.data?.status === 200 ? scanDetailQuery.data.data : null;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Left Sidebar: Branding + New Scan + Scan History + Recent Configs */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
            <Shield className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900">VulnScanner</div>
            <div className="text-[11px] text-slate-400">
              {health ? `Engine v${health.vulnscanner_version}` : 'Connecting...'}
            </div>
          </div>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              goToView({ kind: 'new' });
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Scan
          </button>
        </div>

        <div className="px-4 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Session Scans ({scans.length})
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2 pb-4">
          {scans.length === 0 ? (
            <div className="px-2 py-5 text-center text-xs text-slate-400">
              No scans yet. Start a scan to see history here.
            </div>
          ) : (
            scans.map((item) => (
              <ScanHistoryItem
                key={item.id}
                item={item}
                selected={view.kind === 'scan' && view.scanId === item.id}
                onSelect={() => {
                  setValuesError(null);
                  goToView({ kind: 'scan', scanId: item.id, plan: false });
                }}
                onDelete={() => handleDeleteScan(item.id)}
              />
            ))
          )}

          {savedScans.length > 0 ? (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                <Bookmark className="h-3 w-3" />
                Saved Scans ({savedScans.length})
              </div>
              <div className="space-y-1">
                {savedScans.map((entry) => (
                  <div
                    key={entry.id}
                    className="group flex items-center gap-1 rounded-lg border border-transparent px-2 py-1.5 text-xs text-slate-600 hover:border-indigo-100 hover:bg-indigo-50/50"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setDraftRequest(entry.request);
                        setFormError(null);
                        goToView({ kind: 'new' });
                      }}
                      title={`Load "${entry.name}" in form`}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-semibold text-slate-800">{entry.name}</div>
                      <div className="text-[10px] capitalize text-slate-400">
                        {entry.kind}
                        {entry.request.stage ? ` · ${entry.request.stage}` : ''}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartScan(entry.request)}
                      disabled={createScanMutation.isPending}
                      title={`Run "${entry.name}" now`}
                      className="inline-flex rounded p-1 text-indigo-600 hover:bg-indigo-100 disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftRequest(entry.request);
                        setFormError(null);
                        goToView({ kind: 'new' });
                      }}
                      title="Edit in form"
                      className="hidden rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 group-hover:inline-flex"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavedScans(deleteSavedScan(entry.id))}
                      title="Delete saved scan"
                      className="hidden rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-red-600 group-hover:inline-flex"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {recentScans.length > 0 ? (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                <Clock className="h-3 w-3" />
                Recent Targets
              </div>
              <div className="space-y-0.5">
                {recentScans.map((entry) => (
                  <div
                    key={entry.id}
                    className="group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setDraftRequest(entry.request);
                        setFormError(null);
                        goToView({ kind: 'new' });
                      }}
                      title={entry.label}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate font-mono text-[11px] font-medium text-slate-800">
                        {entry.label}
                      </div>
                      <div className="text-[10px] capitalize text-slate-400">
                        {entry.request.kind}
                        {entry.request.stage ? ` · ${entry.request.stage}` : ''}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecentScans(removeRecentScan(entry.id))}
                      title="Remove from recent"
                      className="hidden rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-red-600 group-hover:inline-flex"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </nav>

        <div className="border-t border-slate-200 px-4 py-2.5 text-[11px] text-slate-500">
          <div className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${
                healthQuery.isError ? 'bg-red-500' : health ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
            />
            <span>{healthQuery.isError ? 'API unreachable' : health ? 'Backend connected' : 'Connecting...'}</span>
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-3">
          <div>
            <h1 className="text-sm font-semibold text-slate-900">
              {view.kind === 'new'
                ? 'Start a New Vulnerability Scan'
                : view.kind === 'inspection'
                  ? 'Helm Stack Readiness Inspection'
                  : 'Scan Details'}
            </h1>
            <p className="text-xs text-slate-500">
              {view.kind === 'new'
                ? 'Pick a target type, enter its path or reference, and run a scan.'
                : view.kind === 'inspection'
                  ? 'Preview image pull readiness, fill detected Helm placeholders, and start scanning.'
                  : 'Live progress, quality gate verdict, findings, components, and exportable reports.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setDocsOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              docsOpen
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            {docsOpen ? 'Hide Guide' : 'Show Guide'}
          </button>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-5xl">
            {view.kind === 'new' ? (
              <ScanForm
                initialRequest={draftRequest}
                workspaceRoot={health?.workspace_root}
                isSubmitting={createScanMutation.isPending}
                isInspecting={inspectStackMutation.isPending}
                serverError={formError}
                onStartScan={handleStartScan}
                onInspectStack={handleInspectStack}
                onRequestSaveScan={(req) => openSaveScanModal(req)}
                onOpenHelp={openHelp}
              />
            ) : null}

            {view.kind === 'inspection' ? (
              <InspectionView
                inspection={view.data}
                request={view.request}
                onBackToForm={() => goToView({ kind: 'new' })}
                onRunScanNow={(updatedReq) => handleStartScan(updatedReq)}
                onReinspect={(updatedReq) => handleInspectStack(updatedReq)}
                onRequestSaveScan={(updatedReq) => openSaveScanModal(updatedReq)}
                onScanSingleImage={handleScanSingleImage}
                isStartingScan={createScanMutation.isPending}
                isReinspecting={inspectStackMutation.isPending}
                onOpenHelp={openHelp}
              />
            ) : null}

            {view.kind === 'scan' ? (
              scanDetailQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                  Loading scan...
                </div>
              ) : activeScan ? (
                <ScanDetailView
                  scan={activeScan}
                  showFixPlan={view.plan}
                  onToggleFixPlan={(open) =>
                    goToView({ kind: 'scan', scanId: activeScan.id, plan: open })
                  }
                  onScanFinished={refreshScans}
                  onCancel={handleCancelScan}
                  isCancelling={cancelScanMutation.isPending}
                  onSubmitValues={handleSubmitValues}
                  isSubmittingValues={submitValuesMutation.isPending}
                  valuesErrorMessage={valuesError}
                  onRerunWithEdits={() => {
                    setDraftRequest(activeScan.request);
                    setFormError(null);
                    goToView({ kind: 'new' });
                  }}
                  onRescanNow={() => handleStartScan(activeScan.request)}
                  onRequestSaveScan={() => openSaveScanModal(activeScan.request)}
                  onScanSingleImage={handleScanSingleImage}
                  onScanAsHelmStack={handleScanAsHelmStack}
                  onOpenHelp={openHelp}
                />
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  Scan not found.
                </div>
              )
            ) : null}
          </div>
        </main>
      </div>

      {/* Contextual Right Sidebar Documentation */}
      <DocsSidebar
        open={docsOpen}
        activeTopicId={activeDocTopic}
        onSelectTopic={(id) => setActiveDocTopic(id)}
        onClose={() => setDocsOpen(false)}
      />

      <SaveScanModal
        open={saveModalState.open}
        request={saveModalState.request}
        initialName={saveModalState.initialName}
        onSave={handleSaveNamedScan}
        onClose={() => setSaveModalState({ open: false, request: null })}
      />
    </div>
  );
}

function ScanHistoryItem({
  item,
  selected,
  onSelect,
  onDelete,
}: {
  item: ScanSummaryItem;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={`group flex w-full items-start gap-1 rounded-lg px-2.5 py-2 transition ${
        selected ? 'bg-indigo-50 text-indigo-950' : 'text-slate-700 hover:bg-slate-100'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
      >
        <div className="mt-0.5 shrink-0">
          {item.status === 'running' ? (
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          ) : item.status === 'needs_tags' || item.status === 'needs_values' ? (
            <Tag className="h-4 w-4 text-amber-600" />
          ) : item.status === 'failed' ? (
            <XCircle className="h-4 w-4 text-red-600" />
          ) : item.status === 'cancelled' ? (
            <AlertTriangle className="h-4 w-4 text-slate-400" />
          ) : item.gate_failed ? (
            <ShieldAlert className="h-4 w-4 text-red-600" />
          ) : (item.unchecked_count ?? 0) > 0 ? (
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-xs font-semibold">{item.target || item.id}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
            <span className="capitalize">{item.kind}</span>
            {item.status === 'done' && item.findings_count !== null && item.findings_count !== undefined ? (
              <>
                <span>·</span>
                <span>{item.findings_count} finding(s)</span>
              </>
            ) : (
              <>
                <span>·</span>
                <span className="capitalize">{item.status.replace('_', ' ')}</span>
              </>
            )}
          </div>
        </div>
      </button>

      {item.status !== 'running' ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          title="Delete scan"
          className="mt-0.5 hidden shrink-0 rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-red-600 group-hover:inline-flex"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}
