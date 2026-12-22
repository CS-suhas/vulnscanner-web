import { Bookmark, Play, SearchCheck, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import type { ScanCreateRequest } from '../api/generated/model';
import { ApiError } from '../api/mutator';
import { CommandGeneratorModal } from './CommandGeneratorModal';
import { type BrowserMode, FileBrowserModal } from './FileBrowserModal';
import { HelpTrigger } from './HelpTrigger';
import { ImageSubform } from './scan-form/ImageSubform';
import { QualityGatesSection } from './scan-form/QualityGatesSection';
import { RepositorySubform } from './scan-form/RepositorySubform';
import {
  formValuesToRequest,
  KIND_CARDS,
  type OpenBrowserFn,
  requestToFormValues,
  type ScanFormValues,
} from './scan-form/scanFormMapper';
import { StackSubform } from './scan-form/StackSubform';

export { formValuesToRequest, requestToFormValues, type ScanFormValues };

interface ScanFormProps {
  initialRequest?: ScanCreateRequest | null;
  workspaceRoot?: string | null;
  disableLocalFs?: boolean;
  isSubmitting: boolean;
  isInspecting: boolean;
  serverError: ApiError | null;
  onStartScan: (req: ScanCreateRequest) => void;
  onInspectStack: (req: ScanCreateRequest) => void;
  onRequestSaveScan: (req: ScanCreateRequest) => void;
  onOpenHelp: (topicId: string) => void;
}

export function ScanForm({
  initialRequest,
  workspaceRoot,
  disableLocalFs = false,
  isSubmitting,
  isInspecting,
  serverError,
  onStartScan,
  onInspectStack,
  onRequestSaveScan,
  onOpenHelp,
}: ScanFormProps) {
  const [showGates, setShowGates] = useState(false);
  const [showCmdModal, setShowCmdModal] = useState(false);
  const [browserState, setBrowserState] = useState<{
    open: boolean;
    mode: BrowserMode;
    initialPath: string;
    onSelect: (p: string) => void;
  }>({
    open: false,
    mode: 'directory',
    initialPath: '',
    onSelect: () => {},
  });

  const methods = useForm<ScanFormValues>({
    defaultValues: requestToFormValues(initialRequest),
  });
  const { handleSubmit, watch, getValues, setValue, setError, clearErrors, reset } = methods;

  useEffect(() => {
    if (initialRequest) {
      reset(requestToFormValues(initialRequest));
    }
  }, [initialRequest, reset]);

  useEffect(() => {
    if (!disableLocalFs) return;
    if (getValues('repoSource') === 'local') setValue('repoSource', 'git');
    if (getValues('stackSource') === 'local') setValue('stackSource', 'git');
  }, [disableLocalFs, getValues, setValue]);

  useEffect(() => {
    if (!serverError) return;
    for (const fe of serverError.fieldErrors) {
      if (fe.field === 'path') setError('path', { message: fe.message });
      else if (fe.field === 'git_url') setError('gitUrl', { message: fe.message });
      else if (fe.field === 'git_ref') setError('gitRef', { message: fe.message });
      else if (fe.field === 'ref') setError('ref', { message: fe.message });
      else if (fe.field === 'config_file') {
        setShowGates(true);
        setError('configFile', { message: fe.message });
      } else if (fe.field === 'values' || fe.field === 'inline_values' || fe.field === 'git_values') {
        setError('values', { message: fe.message });
      }
    }
  }, [serverError, setError]);

  const kind = watch('kind');

  const openBrowser: OpenBrowserFn = (mode, initialPath, onSelect) => {
    setBrowserState({
      open: true,
      mode,
      initialPath: initialPath || workspaceRoot || '',
      onSelect,
    });
  };

  const submitScan = handleSubmit((values) => {
    clearErrors();
    onStartScan(formValuesToRequest(values));
  });

  const submitInspect = handleSubmit((values) => {
    clearErrors();
    onInspectStack(formValuesToRequest(values));
  });

  return (
    <FormProvider {...methods}>
      <form onSubmit={submitScan} className="space-y-6">
        {serverError && serverError.fieldErrors.length === 0 ? (
          <div className="rounded-md border border-zinc-200 border-l-4 border-l-red-600 bg-white p-4 text-sm text-zinc-900">
            <div className="font-semibold text-red-800">{serverError.message}</div>
            {serverError.hint ? <p className="mt-1 text-xs text-zinc-600">{serverError.hint}</p> : null}
          </div>
        ) : null}

        {/* Target Kind Selector */}
        <section className="space-y-2.5">
          <div className="flex items-center gap-1.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Target Type</h2>
            <HelpTrigger topicId="scan-kinds" onOpenHelp={onOpenHelp} />
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {KIND_CARDS.map((card) => {
              const Icon = card.icon;
              const selected = kind === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    setValue('kind', card.id);
                    clearErrors();
                  }}
                  className={`flex flex-col items-start rounded-md border p-3.5 text-left transition ${
                    selected
                      ? 'border-zinc-900 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.05)] ring-1 ring-zinc-900'
                      : 'border-zinc-200 bg-white/70 hover:border-zinc-300 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon className={`h-4 w-4 ${selected ? 'text-teal-700' : 'text-zinc-500'}`} />
                    <span className="text-sm font-semibold text-zinc-900">{card.title}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">{card.subtitle}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Target Details */}
        <section className="space-y-4 rounded-md border border-zinc-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            {kind === 'repository'
              ? 'Repository Details'
              : kind === 'image'
                ? 'Container Image'
                : 'Helm Stack'}
          </h2>

          {kind === 'repository' ? (
            <RepositorySubform
              workspaceRoot={workspaceRoot}
              disableLocalFs={disableLocalFs}
              onOpenBrowser={openBrowser}
              onOpenHelp={onOpenHelp}
            />
          ) : null}

          {kind === 'image' ? <ImageSubform /> : null}

          {kind === 'stack' ? (
            <StackSubform
              workspaceRoot={workspaceRoot}
              disableLocalFs={disableLocalFs}
              onOpenBrowser={openBrowser}
              onOpenHelp={onOpenHelp}
            />
          ) : null}
        </section>

        <QualityGatesSection
          open={showGates}
          onToggle={() => setShowGates((s) => !s)}
          onOpenBrowser={openBrowser}
          onOpenHelp={onOpenHelp}
        />

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="submit"
            disabled={isSubmitting || isInspecting}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {isSubmitting ? 'Starting scan...' : 'Start Scan'}
          </button>

          {kind === 'stack' ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={submitInspect}
                disabled={isSubmitting || isInspecting}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <SearchCheck className="h-3.5 w-3.5 text-teal-700" />
                {isInspecting ? 'Inspecting...' : 'Inspect Stack First'}
              </button>
              <HelpTrigger topicId="inspect-stack" onOpenHelp={onOpenHelp} />
            </div>
          ) : null}

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => onRequestSaveScan(formValuesToRequest(getValues()))}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
            >
              <Bookmark className="h-3.5 w-3.5 text-zinc-500" />
              Save
            </button>
            <button
              type="button"
              onClick={() => setShowCmdModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50"
            >
              <Terminal className="h-3.5 w-3.5 text-zinc-500" />
              CLI / Config
            </button>
          </div>
        </div>

        <FileBrowserModal
          open={browserState.open}
          mode={browserState.mode}
          initialPath={browserState.initialPath}
          onSelect={browserState.onSelect}
          onClose={() => setBrowserState((s) => ({ ...s, open: false }))}
        />

        <CommandGeneratorModal
          open={showCmdModal}
          request={formValuesToRequest(getValues())}
          onClose={() => setShowCmdModal(false)}
        />
      </form>
    </FormProvider>
  );
}
