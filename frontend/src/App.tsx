import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, KeyRound, Loader2, LogOut, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { InspectionResponse, ScanCreateRequest } from './api/generated/model';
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
import { Sidebar } from './components/Sidebar';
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

  const healthQuery = useGetHealth({ query: { staleTime: 30_000, retry: 1 } });
  const scansQuery = useListScans({ query: { refetchInterval: 3000 } });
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

  const loadRequestInForm = (req: ScanCreateRequest) => {
    setDraftRequest(req);
    setFormError(null);
    goToView({ kind: 'new' });
  };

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
    cancelScanMutation.mutate({ scanId: activeScanId }, { onSuccess: () => refreshScans() });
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
      <Sidebar
        health={health}
        healthError={healthQuery.isError}
        scans={scans}
        savedScans={savedScans}
        recentScans={recentScans}
        selectedScanId={view.kind === 'scan' ? view.scanId : null}
        isStartingScan={createScanMutation.isPending}
        onNewScan={() => {
          setFormError(null);
          goToView({ kind: 'new' });
        }}
        onSelectScan={(scanId) => {
          setValuesError(null);
          goToView({ kind: 'scan', scanId, plan: false });
        }}
        onDeleteScan={handleDeleteScan}
        onLoadRequest={loadRequestInForm}
        onRunRequest={handleStartScan}
        onDeleteSavedScan={handleDeleteSavedScan}
        onRemoveRecentScan={(id) => setRecentScans(removeRecentScan(id))}
      />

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
                onRunScanNow={handleStartScan}
                onReinspect={handleInspectStack}
                onRequestSaveScan={(updatedReq) => openSaveScanModal(updatedReq)}
                onScanSingleImage={(ref) => handleStartScan({ kind: 'image', ref })}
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
                  onRerunWithEdits={() => loadRequestInForm(activeScan.request)}
                  onRescanNow={() => handleStartScan(activeScan.request)}
                  onRequestSaveScan={() => openSaveScanModal(activeScan.request)}
                  onScanSingleImage={(ref) => handleStartScan({ kind: 'image', ref })}
                  onScanAsHelmStack={(ref) => loadRequestInForm({ kind: 'stack', ref })}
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
