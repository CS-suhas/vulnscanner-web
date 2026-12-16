import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  LogOut,
  Pencil,
  Play,
  Plus,
  Shield,
  ShieldAlert,
  Tag,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { InspectionResponse, ScanCreateRequest, ScanSummaryItem } from './api/generated/model';
import {
  getListSavedScansQueryKey,
  useDeleteSavedScan,
  useListSavedScans,
  useUpsertSavedScan,
} from './api/generated/saved-scans/saved-scans';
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
import { useAuth } from './auth/AuthProvider';
import { CredentialsModal } from './components/CredentialsModal';
import { GuidePage } from './components/GuidePage';
import { InspectionView } from './components/InspectionView';
import type { SubmittedHelmValues } from './components/MissingTagsForm';
import { SaveScanModal } from './components/SaveScanModal';
import { ScanDetailView } from './components/ScanDetailView';
import { ScanForm } from './components/ScanForm';
import { resolveTopicId } from './docs/topics';
import {
  loadRecentScans,
  removeRecentScan,
  saveRecentScan,
  type RecentScanEntry,
} from './utils/storage';
import {
  loadLastInspection,
  navigatePath,
  parseRoute,
  readGuideParam,
  routeToPath,
  saveLastInspection,
  setGuideParam,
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
  const { oidcEnabled, user, logout } = useAuth();
  const [view, setView] = useState<ActiveView>(() => initialViewFromLocation());
  const [draftRequest, setDraftRequest] = useState<ScanCreateRequest | null>(null);
  const [recentScans, setRecentScans] = useState<RecentScanEntry[]>(() => loadRecentScans());
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const [saveModalState, setSaveModalState] = useState<{
    open: boolean;
    request: ScanCreateRequest | null;
    initialName?: string;
    existingId?: string;
  }>({ open: false, request: null });
  const [guideOpen, setGuideOpen] = useState<boolean>(() => readGuideParam().open);
  const [activeDocTopic, setActiveDocTopic] = useState<string | null>(() =>
    resolveTopicId(readGuideParam().topicId),
  );
  const [formError, setFormError] = useState<ApiError | null>(null);
  const [valuesError, setValuesError] = useState<string | null>(null);

  const healthQuery = useGetHealth({
    query: { staleTime: 30_000, retry: 1 },
  });

  const scansQuery = useListScans({
    query: { refetchInterval: 3000 },
  });

  const savedScansQuery = useListSavedScans();
  const createSavedScanMutation = useUpsertSavedScan();
  const deleteSavedScanMutation = useDeleteSavedScan();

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
    setGuideOpen(false);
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
      const nextGuide = readGuideParam();
      setGuideOpen(nextGuide.open);
      setActiveDocTopic(resolveTopicId(nextGuide.topicId));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openHelp = useCallback(
    (topicId: string) => {
      const resolved = resolveTopicId(topicId) ?? 'overview';
      setActiveDocTopic(resolved);
      setGuideOpen(true);
      setGuideParam(resolved, { replace: guideOpen });
    },
    [guideOpen],
  );

  const selectGuideTopic = useCallback((topicId: string) => {
    const resolved = resolveTopicId(topicId) ?? 'overview';
    setActiveDocTopic(resolved);
    setGuideParam(resolved, { replace: true });
  }, []);

  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    setGuideParam(null);
  }, []);

  const toggleGuide = useCallback(() => {
    if (guideOpen) {
      closeGuide();
    } else {
      setGuideOpen(true);
      setGuideParam(activeDocTopic ?? '1');
    }
  }, [guideOpen, closeGuide, activeDocTopic]);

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
    createSavedScanMutation.mutate(
      { data: { name, request: req } },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getListSavedScansQueryKey() });
        },
      },
    );
  };

  const handleDeleteSavedScan = (savedId: string) => {
    deleteSavedScanMutation.mutate(
      { entryId: savedId },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getListSavedScansQueryKey() });
        },
      },
    );
  };

  const scans = scansQuery.data?.data ?? [];
  const savedScans = savedScansQuery.data?.data ?? [];
  const health = healthQuery.data?.data;
  const activeScan = scanDetailQuery.data?.status === 200 ? scanDetailQuery.data.data : null;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F7F7F5] text-zinc-900">
      {/* Left Sidebar: Branding + New Scan + Scan History + Recent Configs */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-zinc-200 bg-[#F2F2EE]">
        <div className="flex h-12 items-center justify-between border-b border-zinc-200 px-4">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-zinc-900" strokeWidth={2.25} />
            <span className="text-sm font-semibold tracking-tight text-zinc-900">VulnScanner</span>
          </div>
          <span className="font-mono text-[10px] text-zinc-500">
            {health ? `v${health.vulnscanner_version}` : '...'}
          </span>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              goToView({ kind: 'new' });
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" />
            New Scan
          </button>
        </div>

        <div className="px-4 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          Session Scans <span className="tabular-nums text-zinc-400">({scans.length})</span>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
          {scans.length === 0 ? (
            <div className="px-2 py-5 text-center text-xs text-zinc-400">
              No scans in this session yet.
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
            <div className="mt-4 border-t border-zinc-200/80 pt-3">
              <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <Bookmark className="h-3 w-3 text-teal-700" />
                Saved <span className="tabular-nums text-zinc-400">({savedScans.length})</span>
              </div>
              <div className="space-y-0.5">
                {savedScans.map((entry) => (
                  <div
                    key={entry.id}
                    className="group flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-zinc-700 hover:bg-zinc-200/60"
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
                      <div className="truncate text-xs font-medium text-zinc-900">{entry.name}</div>
                      <div className="text-[10px] capitalize text-zinc-500">
                        {entry.kind}
                        {entry.request.stage ? ` · ${entry.request.stage}` : ''}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartScan(entry.request)}
                      disabled={createScanMutation.isPending}
                      title={`Run "${entry.name}" now`}
                      className="inline-flex rounded p-1 text-zinc-600 hover:bg-zinc-300/70 hover:text-zinc-900 disabled:opacity-40"
                    >
                      <Play className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftRequest(entry.request);
                        setFormError(null);
                        goToView({ kind: 'new' });
                      }}
                      title="Edit in form"
                      className="hidden rounded p-1 text-zinc-400 hover:bg-zinc-300/70 hover:text-zinc-800 group-hover:inline-flex"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedScan(entry.id)}
                      title="Delete saved scan"
                      className="hidden rounded p-1 text-zinc-400 hover:bg-zinc-300/70 hover:text-red-700 group-hover:inline-flex"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {recentScans.length > 0 ? (
            <div className="mt-4 border-t border-zinc-200/80 pt-3">
              <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <Clock className="h-3 w-3 text-zinc-400" />
                Recent Targets
              </div>
              <div className="space-y-0.5">
                {recentScans.map((entry) => (
                  <div
                    key={entry.id}
                    className="group flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-zinc-600 hover:bg-zinc-200/60"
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
                      <div className="truncate font-mono text-[11px] font-medium text-zinc-800">
                        {entry.label}
                      </div>
                      <div className="text-[10px] capitalize text-zinc-500">
                        {entry.request.kind}
                        {entry.request.stage ? ` · ${entry.request.stage}` : ''}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecentScans(removeRecentScan(entry.id))}
                      title="Remove from recent"
                      className="hidden rounded p-1 text-zinc-400 hover:bg-zinc-300/70 hover:text-red-700 group-hover:inline-flex"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </nav>

        <div className="border-t border-zinc-200 px-4 py-2.5 text-[11px] text-zinc-500">
          <div className="flex items-center gap-2">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                healthQuery.isError ? 'bg-red-600' : health ? 'bg-emerald-600' : 'bg-amber-500'
              }`}
            />
            <span>{healthQuery.isError ? 'API unreachable' : health ? 'Connected' : 'Connecting...'}</span>
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-6">
          <h1 className="text-xs font-semibold tracking-tight text-zinc-900">
            {guideOpen
              ? 'Guide'
              : view.kind === 'new'
                ? 'New Scan'
                : view.kind === 'inspection'
                  ? 'Stack Readiness Inspection'
                  : 'Scan Report'}
          </h1>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCredentialsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Credentials
            </button>

            <button
              type="button"
              onClick={toggleGuide}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                guideOpen
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              Guide
            </button>

            {oidcEnabled && user ? (
              <div className="flex items-center gap-1.5 border-l border-zinc-200 pl-2">
                <span className="inline-flex items-center gap-1 text-xs text-zinc-600">
                  <User className="h-3.5 w-3.5 text-zinc-400" />
                  {user.username}
                </span>
                <button
                  type="button"
                  onClick={() => void logout()}
                  title="Sign out"
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-6 py-7">
          <div className="mx-auto max-w-5xl">
            {guideOpen ? (
              <GuidePage
                activeTopicId={activeDocTopic}
                backLabel={
                  view.kind === 'scan'
                    ? view.plan
                      ? 'Back to Fix Plan'
                      : 'Back to Scan Report'
                    : view.kind === 'inspection'
                      ? 'Back to Inspection'
                      : 'Back to New Scan'
                }
                onSelectTopic={selectGuideTopic}
                onBack={closeGuide}
              />
            ) : null}

            {!guideOpen && view.kind === 'new' ? (
              <ScanForm
                initialRequest={draftRequest}
                workspaceRoot={health?.workspace_root}
                disableLocalFs={Boolean(health?.disable_local_fs)}
                isSubmitting={createScanMutation.isPending}
                isInspecting={inspectStackMutation.isPending}
                serverError={formError}
                onStartScan={handleStartScan}
                onInspectStack={handleInspectStack}
                onRequestSaveScan={(req) => openSaveScanModal(req)}
                onOpenHelp={openHelp}
              />
            ) : null}

            {!guideOpen && view.kind === 'inspection' ? (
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

            {!guideOpen && view.kind === 'scan' ? (
              scanDetailQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-20 text-xs text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin text-zinc-900" />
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
                <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
                  Scan not found.
                </div>
              )
            ) : null}
          </div>
        </main>
      </div>

      <SaveScanModal
        open={saveModalState.open}
        request={saveModalState.request}
        initialName={saveModalState.initialName}
        onSave={handleSaveNamedScan}
        onClose={() => setSaveModalState({ open: false, request: null })}
      />

      <CredentialsModal
        open={credentialsOpen}
        isAdmin={Boolean(user?.is_admin ?? !oidcEnabled)}
        onClose={() => setCredentialsOpen(false)}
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
      className={`group flex w-full items-start gap-1 rounded-md border px-2 py-1.5 transition ${
        selected
          ? 'border-zinc-300 bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
          : 'border-transparent text-zinc-700 hover:bg-zinc-200/60'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-start gap-2 text-left"
      >
        <div className="mt-0.5 shrink-0">
          {item.status === 'running' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700" />
          ) : item.status === 'needs_tags' || item.status === 'needs_values' ? (
            <Tag className="h-3.5 w-3.5 text-amber-600" />
          ) : item.status === 'failed' ? (
            <XCircle className="h-3.5 w-3.5 text-red-700" />
          ) : item.status === 'cancelled' ? (
            <AlertTriangle className="h-3.5 w-3.5 text-zinc-400" />
          ) : item.gate_failed ? (
            <ShieldAlert className="h-3.5 w-3.5 text-red-700" />
          ) : (item.unchecked_count ?? 0) > 0 ? (
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-[11px] font-medium">{item.target || item.id}</div>
          <div className="mt-0.5 flex items-center gap-1 text-[10px] text-zinc-500 tabular-nums">
            <span className="capitalize">{item.kind}</span>
            {item.status === 'done' && item.findings_count !== null && item.findings_count !== undefined ? (
              <>
                <span>·</span>
                <span>{item.findings_count} finding{item.findings_count === 1 ? '' : 's'}</span>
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
          className="mt-0.5 hidden shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-200 hover:text-red-700 group-hover:inline-flex"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  );
}
