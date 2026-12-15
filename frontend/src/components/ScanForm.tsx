import {
  Bookmark,
  Box,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  FileCode2,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Layers,
  Loader2,
  Play,
  Plus,
  SearchCheck,
  ShieldAlert,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { type DragEvent, useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import type {
  GitOpsDeploymentSchema,
  GitValuesFile,
  InlineValuesFile,
  ScanCreateRequest,
  ScanCreateRequestFailOn,
  ScanCreateRequestKind,
} from '../api/generated/model';
import { useDiscoverDeployments } from '../api/generated/stacks/stacks';
import { ApiError } from '../api/mutator';
import { CommandGeneratorModal } from './CommandGeneratorModal';
import { type BrowserMode, FileBrowserModal } from './FileBrowserModal';
import { HelpTrigger } from './HelpTrigger';

export interface ScanFormValues {
  kind: ScanCreateRequestKind;
  repoSource: 'local' | 'git';
  stackSource: 'local' | 'git' | 'remote';
  path: string;
  gitUrl: string;
  gitRef: string;
  scanDockerfileImages: boolean;
  extraImages: { value: string }[];
  ref: string;
  chart: string;
  version: string;
  stage: string;
  noRepo: boolean;
  allowMissingValues: boolean;
  values: { value: string }[];
  inlineValues: { filename: string; content: string; key: string }[];
  gitValues: { git_url: string; git_ref: string; path: string; key: string }[];
  sets: { key: string; value: string }[];
  subst: { key: string; value: string }[];
  configFile: string;
  failOn: ScanCreateRequestFailOn;
  failOnUnchecked: boolean;
}

export function requestToFormValues(req?: ScanCreateRequest | null): ScanFormValues {
  if (!req) {
    return {
      kind: 'repository',
      repoSource: 'git',
      stackSource: 'local',
      path: '',
      gitUrl: '',
      gitRef: '',
      scanDockerfileImages: true,
      extraImages: [],
      ref: '',
      chart: '',
      version: '',
      stage: '',
      noRepo: false,
      allowMissingValues: false,
      values: [],
      inlineValues: [],
      gitValues: [],
      sets: [],
      subst: [],
      configFile: '',
      failOn: '',
      failOnUnchecked: false,
    };
  }
  const hasGit = Boolean(req.git_url);
  return {
    kind: req.kind ?? 'repository',
    repoSource: hasGit || !req.path ? 'git' : 'local',
    stackSource: hasGit ? 'git' : req.chart && !req.path ? 'remote' : 'local',
    path: req.path ?? '',
    gitUrl: req.git_url ?? '',
    gitRef: req.git_ref ?? '',
    scanDockerfileImages: !(req.no_images ?? false),
    extraImages: (req.extra_images ?? []).map((value) => ({ value })),
    ref: req.ref ?? '',
    chart: req.chart ?? '',
    version: req.version ?? '',
    stage: req.stage ?? '',
    noRepo: req.no_repo ?? false,
    allowMissingValues: req.allow_missing_values ?? false,
    values: (req.values ?? []).map((value) => ({ value })),
    inlineValues: (req.inline_values ?? []).map((iv) => ({
      filename: iv.filename ?? 'values.yaml',
      content: iv.content,
      key: iv.key ?? '',
    })),
    gitValues: (req.git_values ?? []).map((gv) => ({
      git_url: gv.git_url,
      git_ref: gv.git_ref ?? '',
      path: gv.path,
      key: gv.key ?? '',
    })),
    sets: Object.entries(req.sets ?? {}).map(([key, value]) => ({ key, value })),
    subst: Object.entries(req.subst ?? {}).map(([key, value]) => ({ key, value })),
    configFile: req.config_file ?? '',
    failOn: req.fail_on ?? '',
    failOnUnchecked: req.fail_on_unchecked ?? false,
  };
}

export function formValuesToRequest(v: ScanFormValues): ScanCreateRequest {
  const sets: Record<string, string> = {};
  for (const row of v.sets) {
    if (row.key.trim()) sets[row.key.trim()] = row.value.trim();
  }
  const subst: Record<string, string> = {};
  for (const row of v.subst) {
    if (row.key.trim()) subst[row.key.trim()] = row.value.trim();
  }

  const useGit =
    (v.kind === 'repository' && v.repoSource === 'git') ||
    (v.kind === 'stack' && v.stackSource === 'git');
  const includePath =
    v.kind === 'repository' ||
    (v.kind === 'stack' && (v.stackSource === 'local' || v.stackSource === 'git'));

  const inlineValues: InlineValuesFile[] =
    v.kind === 'stack'
      ? v.inlineValues
          .filter((iv) => iv.content.trim().length > 0)
          .map((iv) => ({
            filename: iv.filename.trim() || 'values.yaml',
            content: iv.content,
            key: iv.key.trim(),
          }))
      : [];

  const gitValues: GitValuesFile[] =
    v.kind === 'stack'
      ? v.gitValues
          .filter((gv) => gv.git_url.trim().length > 0 || gv.path.trim().length > 0)
          .map((gv) => ({
            git_url: gv.git_url.trim(),
            git_ref: gv.git_ref.trim(),
            path: gv.path.trim(),
            key: gv.key.trim(),
          }))
      : [];

  return {
    kind: v.kind,
    path: includePath ? v.path.trim() : '',
    git_url: useGit ? v.gitUrl.trim() : '',
    git_ref: useGit ? v.gitRef.trim() : '',
    no_images: v.kind === 'repository' ? !v.scanDockerfileImages : false,
    extra_images:
      v.kind !== 'image' ? v.extraImages.map((x) => x.value.trim()).filter(Boolean) : [],
    ref: v.kind === 'image' ? v.ref.trim() : '',
    chart: v.kind === 'stack' && v.stackSource === 'remote' ? v.chart.trim() : '',
    version: v.kind === 'stack' && v.stackSource === 'remote' ? v.version.trim() : '',
    stage: v.kind === 'stack' ? v.stage.trim() : '',
    no_repo: v.kind === 'stack' ? v.noRepo : false,
    allow_missing_values: v.kind === 'stack' ? v.allowMissingValues : false,
    values: v.kind === 'stack' ? v.values.map((x) => x.value.trim()).filter(Boolean) : [],
    inline_values: inlineValues,
    git_values: gitValues,
    sets: v.kind === 'stack' ? sets : {},
    subst: v.kind === 'stack' ? subst : {},
    config_file: v.configFile.trim(),
    fail_on: v.failOn,
    fail_on_unchecked: v.failOnUnchecked,
  };
}

interface ScanFormProps {
  initialRequest?: ScanCreateRequest | null;
  workspaceRoot?: string | null;
  isSubmitting: boolean;
  isInspecting: boolean;
  serverError: ApiError | null;
  onStartScan: (req: ScanCreateRequest) => void;
  onInspectStack: (req: ScanCreateRequest) => void;
  onRequestSaveScan: (req: ScanCreateRequest) => void;
  onOpenHelp: (topicId: string) => void;
}

const KIND_CARDS: {
  id: ScanCreateRequestKind;
  title: string;
  subtitle: string;
  example: string;
  icon: typeof FolderGit2;
}[] = [
  {
    id: 'repository',
    title: 'Repository',
    subtitle: 'Scan lockfiles, manifests, and Dockerfiles from a Git URL or local folder.',
    example: 'https://git.example/org/app.git',
    icon: FolderGit2,
  },
  {
    id: 'image',
    title: 'Container Image',
    subtitle: 'Scan OS and language packages inside a single container image.',
    example: 'nginx:1.27 or ghcr.io/org/app@sha256:...',
    icon: Box,
  },
  {
    id: 'stack',
    title: 'Helm Stack',
    subtitle: 'Render a local, Git-hosted, or OCI Helm chart and scan every workload image.',
    example: 'git URL, /workspace/charts/app, or oci://...',
    icon: Layers,
  },
];

export function ScanForm({
  initialRequest,
  workspaceRoot,
  isSubmitting,
  isInspecting,
  serverError,
  onStartScan,
  onInspectStack,
  onRequestSaveScan,
  onOpenHelp,
}: ScanFormProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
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
  const [dragActive, setDragActive] = useState(false);
  const [showPasteYaml, setShowPasteYaml] = useState(false);
  const [pasteName, setPasteName] = useState('values-override.yaml');
  const [pasteKey, setPasteKey] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const [deployments, setDeployments] = useState<GitOpsDeploymentSchema[]>([]);
  const [deploymentsMsg, setDeploymentsMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const discoverMutation = useDiscoverDeployments();

  const {
    register,
    control,
    handleSubmit,
    watch,
    getValues,
    setValue,
    setError,
    clearErrors,
    reset,
    formState: { errors },
  } = useForm<ScanFormValues>({
    defaultValues: requestToFormValues(initialRequest),
  });

  useEffect(() => {
    if (initialRequest) {
      reset(requestToFormValues(initialRequest));
    }
  }, [initialRequest, reset]);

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
  const repoSource = watch('repoSource');
  const stackSource = watch('stackSource');
  const failOn = watch('failOn');
  const failOnUnchecked = watch('failOnUnchecked');
  const configFile = watch('configFile');
  const currentStage = watch('stage');

  const extraImagesArray = useFieldArray({ control, name: 'extraImages' });
  const valuesArray = useFieldArray({ control, name: 'values' });
  const inlineValuesArray = useFieldArray({ control, name: 'inlineValues' });
  const gitValuesArray = useFieldArray({ control, name: 'gitValues' });
  const setsArray = useFieldArray({ control, name: 'sets' });
  const substArray = useFieldArray({ control, name: 'subst' });

  const openBrowser = (mode: BrowserMode, initialPath: string, onSelect: (p: string) => void) => {
    setBrowserState({
      open: true,
      mode,
      initialPath: initialPath || workspaceRoot || '',
      onSelect,
    });
  };

  const importFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      const text = await file.text();
      inlineValuesArray.append({ filename: file.name, content: text, key: '' });
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    void importFiles(e.dataTransfer.files);
  };

  const handleAddPastedYaml = () => {
    if (!pasteContent.trim()) return;
    inlineValuesArray.append({
      filename: pasteName.trim() || 'values-override.yaml',
      content: pasteContent,
      key: pasteKey.trim(),
    });
    setPasteContent('');
    setPasteKey('');
    setShowPasteYaml(false);
  };

  const handleDiscoverDeployments = () => {
    setDeploymentsMsg(null);
    const v = getValues();
    const isGit = v.stackSource === 'git';
    discoverMutation.mutate(
      {
        data: {
          path: v.path.trim(),
          git_url: isGit ? v.gitUrl.trim() : '',
          git_ref: isGit ? v.gitRef.trim() : '',
          config_file: v.configFile.trim(),
        },
      },
      {
        onSuccess: (resp) => {
          if (resp.status === 200) {
            setDeployments(resp.data.deployments ?? []);
            setDeploymentsMsg(resp.data.message || null);
          }
        },
        onError: (err) => {
          setDeployments([]);
          setDeploymentsMsg(err instanceof Error ? err.message : 'Failed to detect GitOps stages.');
        },
      },
    );
  };

  const submitScan = handleSubmit((values) => {
    clearErrors();
    onStartScan(formValuesToRequest(values));
  });

  const submitInspect = handleSubmit((values) => {
    clearErrors();
    onInspectStack(formValuesToRequest(values));
  });

  const pathPlaceholder = workspaceRoot ? `${workspaceRoot}/my-service` : '/workspace/my-service';
  const hasCustomGates = Boolean(failOn || failOnUnchecked || configFile);

  return (
    <form onSubmit={submitScan} className="space-y-6">
      {serverError && serverError.fieldErrors.length === 0 ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <div className="font-semibold">{serverError.message}</div>
          {serverError.hint ? <p className="mt-1 text-xs text-red-700">{serverError.hint}</p> : null}
        </div>
      ) : null}

      {/* Step 1: Choose Scan Type */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
            1
          </span>
          <h2 className="text-sm font-semibold text-slate-900">What do you want to scan?</h2>
          <HelpTrigger topicId="scan-kinds" onOpenHelp={onOpenHelp} />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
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
                className={`flex flex-col items-start rounded-xl border p-4 text-left transition ${
                  selected
                    ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                }`}
              >
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                    selected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="mt-3 text-sm font-semibold text-slate-900">{card.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{card.subtitle}</p>
                <code className="mt-2.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                  {card.example}
                </code>
              </button>
            );
          })}
        </div>
      </section>

      {/* Step 2: Target Details */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
            2
          </span>
          <h2 className="text-sm font-semibold text-slate-900">
            {kind === 'repository'
              ? 'Repository details'
              : kind === 'image'
                ? 'Container image reference'
                : 'Helm stack details'}
          </h2>
        </div>

        {/* REPOSITORY FIELDS */}
        {kind === 'repository' ? (
          <div className="space-y-4">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setValue('repoSource', 'git');
                  clearErrors();
                }}
                className={`rounded-md px-3 py-1.5 transition ${
                  repoSource === 'git' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Git Repository
              </button>
              <button
                type="button"
                onClick={() => {
                  setValue('repoSource', 'local');
                  clearErrors();
                }}
                className={`rounded-md px-3 py-1.5 transition ${
                  repoSource === 'local' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Local Folder
              </button>
            </div>

            {repoSource === 'git' ? (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center gap-1.5">
                    <label htmlFor="repo-git-url" className="text-sm font-medium text-slate-700">
                      Git repository URL
                    </label>
                    <HelpTrigger topicId="git-repos" onOpenHelp={onOpenHelp} />
                  </div>
                  <input
                    id="repo-git-url"
                    type="text"
                    placeholder="https://github.com/org/repo.git"
                    {...register('gitUrl', {
                      validate: (val) =>
                        kind !== 'repository' || repoSource !== 'git' || val.trim().length > 0
                          ? true
                          : 'Enter a Git repository URL',
                    })}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Shallow-cloned into a temporary folder and cleaned up automatically after the scan.
                  </p>
                  {errors.gitUrl ? (
                    <p className="mt-1 text-xs font-medium text-red-600">{errors.gitUrl.message}</p>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="repo-git-ref" className="text-sm font-medium text-slate-700">
                      Branch or tag <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="repo-git-ref"
                      type="text"
                      placeholder="main"
                      {...register('gitRef')}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                    {errors.gitRef ? (
                      <p className="mt-1 text-xs font-medium text-red-600">{errors.gitRef.message}</p>
                    ) : null}
                  </div>
                  <div>
                    <label htmlFor="repo-git-subpath" className="text-sm font-medium text-slate-700">
                      Subfolder <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="repo-git-subpath"
                      type="text"
                      placeholder="e.g. services/api"
                      {...register('path')}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                    {errors.path ? (
                      <p className="mt-1 text-xs font-medium text-red-600">{errors.path.message}</p>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-1.5">
                  <label htmlFor="repo-path" className="text-sm font-medium text-slate-700">
                    Repository folder path
                  </label>
                  <HelpTrigger topicId="paths-workspace" onOpenHelp={onOpenHelp} />
                </div>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="repo-path"
                    type="text"
                    placeholder={pathPlaceholder}
                    {...register('path', {
                      validate: (val) =>
                        kind !== 'repository' || repoSource !== 'local' || val.trim().length > 0
                          ? true
                          : 'Enter a repository folder path',
                    })}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => openBrowser('directory', getValues('path'), (p) => setValue('path', p, { shouldValidate: true }))}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FolderOpen className="h-4 w-4 text-slate-500" />
                    Browse…
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {workspaceRoot
                    ? `Host projects are mounted at ${workspaceRoot} inside Docker.`
                    : 'Path to the local repository folder on the backend host.'}
                </p>
                {errors.path ? <p className="mt-1 text-xs font-medium text-red-600">{errors.path.message}</p> : null}
              </div>
            )}

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <input
                type="checkbox"
                {...register('scanDockerfileImages')}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <div>
                <div className="text-sm font-medium text-slate-800">
                  Also scan container images referenced in Dockerfiles
                </div>
                <p className="text-xs text-slate-500">
                  Uncheck for a faster dependency-only scan of repository lockfiles and manifests.
                </p>
              </div>
            </label>

            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((s) => !s)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
              >
                {showAdvanced ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                Additional images ({extraImagesArray.fields.length})
              </button>
              {showAdvanced ? (
                <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                  <p className="text-xs text-slate-500">
                    Include extra container images to scan alongside this repository.
                  </p>
                  {extraImagesArray.fields.map((field, index) => (
                    <div key={field.id} className="flex gap-2">
                      <input
                        type="text"
                        placeholder="registry.example/app:1.2.3"
                        {...register(`extraImages.${index}.value`)}
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => extraImagesArray.remove(index)}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:text-red-600"
                        aria-label="Remove image"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => extraImagesArray.append({ value: '' })}
                    className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-600"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add image
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* IMAGE FIELDS */}
        {kind === 'image' ? (
          <div>
            <label htmlFor="image-ref" className="text-sm font-medium text-slate-700">
              Image reference
            </label>
            <input
              id="image-ref"
              type="text"
              placeholder="e.g. nginx:1.27 or registry.example.com/api@sha256:..."
              {...register('ref', {
                validate: (val) => (kind !== 'image' || val.trim().length > 0 ? true : 'Enter a container image reference'),
              })}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <p className="mt-1 text-xs text-slate-500">
              Uses your configured registry credentials (e.g. <code className="font-mono">~/.docker/config.json</code>).
            </p>
            {errors.ref ? <p className="mt-1 text-xs font-medium text-red-600">{errors.ref.message}</p> : null}
          </div>
        ) : null}

        {/* HELM STACK FIELDS */}
        {kind === 'stack' ? (
          <div className="space-y-5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setValue('stackSource', 'local');
                  clearErrors();
                }}
                className={`rounded-md px-3 py-1.5 transition ${
                  stackSource === 'local' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Local Chart Folder
              </button>
              <button
                type="button"
                onClick={() => {
                  setValue('stackSource', 'git');
                  clearErrors();
                }}
                className={`rounded-md px-3 py-1.5 transition ${
                  stackSource === 'git' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Git Repository
              </button>
              <button
                type="button"
                onClick={() => {
                  setValue('stackSource', 'remote');
                  clearErrors();
                }}
                className={`rounded-md px-3 py-1.5 transition ${
                  stackSource === 'remote' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Remote OCI Chart
              </button>
            </div>

            {stackSource === 'local' ? (
              <div>
                <div className="flex items-center gap-1.5">
                  <label htmlFor="stack-path" className="text-sm font-medium text-slate-700">
                    Chart folder path
                  </label>
                  <HelpTrigger topicId="paths-workspace" onOpenHelp={onOpenHelp} />
                </div>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="stack-path"
                    type="text"
                    placeholder={workspaceRoot ? `${workspaceRoot}/charts/my-app` : '/workspace/charts/my-app'}
                    {...register('path', {
                      validate: (val) =>
                        kind !== 'stack' || stackSource !== 'local' || val.trim().length > 0
                          ? true
                          : 'Enter the local Helm chart folder',
                    })}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => openBrowser('directory', getValues('path'), (p) => setValue('path', p, { shouldValidate: true }))}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FolderOpen className="h-4 w-4 text-slate-500" />
                    Browse…
                  </button>
                </div>
                {errors.path ? <p className="mt-1 text-xs font-medium text-red-600">{errors.path.message}</p> : null}
              </div>
            ) : stackSource === 'git' ? (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center gap-1.5">
                    <label htmlFor="stack-git-url" className="text-sm font-medium text-slate-700">
                      Git repository URL
                    </label>
                    <HelpTrigger topicId="git-repos" onOpenHelp={onOpenHelp} />
                  </div>
                  <input
                    id="stack-git-url"
                    type="text"
                    placeholder="https://github.com/org/gitops-repo.git"
                    {...register('gitUrl', {
                      validate: (val) =>
                        kind !== 'stack' || stackSource !== 'git' || val.trim().length > 0
                          ? true
                          : 'Enter a Git repository URL',
                    })}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  {errors.gitUrl ? (
                    <p className="mt-1 text-xs font-medium text-red-600">{errors.gitUrl.message}</p>
                  ) : null}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="stack-git-ref" className="text-sm font-medium text-slate-700">
                      Branch or tag <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="stack-git-ref"
                      type="text"
                      placeholder="main"
                      {...register('gitRef')}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                    {errors.gitRef ? (
                      <p className="mt-1 text-xs font-medium text-red-600">{errors.gitRef.message}</p>
                    ) : null}
                  </div>
                  <div>
                    <label htmlFor="stack-git-subpath" className="text-sm font-medium text-slate-700">
                      Chart subfolder <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="stack-git-subpath"
                      type="text"
                      placeholder="e.g. charts/my-app"
                      {...register('path')}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                    {errors.path ? (
                      <p className="mt-1 text-xs font-medium text-red-600">{errors.path.message}</p>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="stack-chart" className="text-sm font-medium text-slate-700">
                    Remote chart URL
                  </label>
                  <input
                    id="stack-chart"
                    type="text"
                    placeholder="oci://registry.example/charts/my-app"
                    {...register('chart', {
                      validate: (val) =>
                        kind !== 'stack' || stackSource !== 'remote' || val.trim().length > 0
                          ? true
                          : 'Enter a remote OCI chart URL',
                    })}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  {errors.chart ? (
                    <p className="mt-1 text-xs font-medium text-red-600">{errors.chart.message}</p>
                  ) : null}
                </div>
                <div>
                  <label htmlFor="stack-version" className="text-sm font-medium text-slate-700">
                    Chart version <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    id="stack-version"
                    type="text"
                    placeholder="1.2.3"
                    {...register('version')}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>
            )}

            {/* GitOps Stage Discovery */}
            {stackSource !== 'remote' ? (
              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <GitBranch className="h-4 w-4 text-slate-500" />
                    <span className="text-sm font-medium text-slate-700">GitOps Stage</span>
                    <span className="text-xs text-slate-400">(optional)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDiscoverDeployments}
                    disabled={discoverMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    {discoverMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <GitBranch className="h-3.5 w-3.5" />
                    )}
                    {discoverMutation.isPending ? 'Detecting stages...' : 'Detect GitOps Stages'}
                  </button>
                </div>

                <input
                  type="text"
                  placeholder="e.g. dev, staging, prod (auto-loads stage values from GitOps)"
                  {...register('stage')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                />

                {deploymentsMsg ? (
                  <p className="text-xs text-slate-500">{deploymentsMsg}</p>
                ) : null}

                {deployments.length > 0 ? (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                    {deployments.map((dep) => (
                      <div key={`${dep.product}-${dep.dir}`} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">{dep.product}</span>
                          <span className="font-mono text-[11px] text-slate-500">{dep.chart}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(dep.stages ?? []).map((st) => {
                            const selected = currentStage === st.name;
                            return (
                              <button
                                key={`${dep.product}-${st.name}`}
                                type="button"
                                onClick={() => setValue('stage', selected ? '' : st.name)}
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs font-medium transition ${
                                  selected
                                    ? 'border-indigo-500 bg-indigo-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50'
                                }`}
                              >
                                <span>{st.name}</span>
                                {st.version ? (
                                  <span className={selected ? 'text-indigo-100' : 'text-slate-400'}>
                                    v{st.version}
                                  </span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Values Files (Upload / Drag-and-Drop / Paste / Server Path) */}
            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-slate-700">Values files</span>
                  <HelpTrigger topicId="helm-values" onOpenHelp={onOpenHelp} />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".yaml,.yml,text/yaml,application/x-yaml"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void importFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import values.yaml
                  </button>
                  <button
                    type="button"
                    onClick={() => gitValuesArray.append({ git_url: '', git_ref: '', path: '', key: '' })}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    From Git Repo
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPasteYaml((s) => !s)}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    Paste YAML
                  </button>
                  <button
                    type="button"
                    onClick={() => valuesArray.append({ value: '' })}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add path
                  </button>
                </div>
              </div>

              {/* Drag-and-drop zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-3 text-xs transition ${
                  dragActive
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-slate-50/50 text-slate-500 hover:border-indigo-300 hover:bg-indigo-50/30'
                }`}
              >
                <Upload className="h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  Drop <code className="font-mono">values.yaml</code> / <code className="font-mono">values.yml</code>{' '}
                  files here, or click to import from your computer
                </span>
              </div>

              {/* Paste YAML inline editor */}
              {showPasteYaml ? (
                <div className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/30 p-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={pasteName}
                      onChange={(e) => setPasteName(e.target.value)}
                      placeholder="Filename (e.g. prod-values.yaml)"
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={pasteKey}
                      onChange={(e) => setPasteKey(e.target.value)}
                      placeholder="Optional #key (e.g. valuesFile)"
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <textarea
                    rows={5}
                    value={pasteContent}
                    onChange={(e) => setPasteContent(e.target.value)}
                    placeholder={'image:\n  repository: registry.example.com/api\n  tag: "2.4.1"'}
                    className="w-full rounded-md border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowPasteYaml(false)}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleAddPastedYaml}
                      disabled={!pasteContent.trim()}
                      className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                    >
                      Add YAML
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Imported inline YAML files list */}
              {inlineValuesArray.fields.length > 0 ? (
                <div className="space-y-2">
                  {inlineValuesArray.fields.map((field, index) => (
                    <div
                      key={field.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/50 px-3 py-2"
                    >
                      <FileCode2 className="h-4 w-4 shrink-0 text-sky-600" />
                      <span className="font-mono text-xs font-semibold text-slate-800">{field.filename}</span>
                      <span className="text-[11px] text-slate-500">
                        ({field.content.split('\n').length} lines)
                      </span>
                      <input
                        type="text"
                        placeholder="Optional #key"
                        {...register(`inlineValues.${index}.key`)}
                        className="ml-auto w-36 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => inlineValuesArray.remove(index)}
                        className="rounded-md border border-slate-200 bg-white p-1 text-slate-400 hover:text-red-600"
                        aria-label="Remove imported values file"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Values pulled from external Git repositories */}
              {gitValuesArray.fields.length > 0 ? (
                <div className="space-y-2">
                  {gitValuesArray.fields.map((field, idx) => (
                    <div
                      key={field.id}
                      className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/30 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-800">
                          <GitBranch className="h-3.5 w-3.5" />
                          External Git Values Repo #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => gitValuesArray.remove(idx)}
                          aria-label="Remove Git values file"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          type="text"
                          placeholder="https://github.com/org/gitops-repo.git"
                          {...register(`gitValues.${idx}.git_url`)}
                          className="sm:col-span-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          placeholder="Branch / tag (optional)"
                          {...register(`gitValues.${idx}.git_ref`)}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          type="text"
                          placeholder="File path in repo (e.g. envs/prod/values.yaml)"
                          {...register(`gitValues.${idx}.path`)}
                          className="sm:col-span-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          placeholder="#key (optional, e.g. valuesFile)"
                          {...register(`gitValues.${idx}.key`)}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Server-path values files */}
              {valuesArray.fields.length > 0 ? (
                <div className="space-y-2">
                  {valuesArray.fields.map((field, index) => (
                    <div key={field.id} className="flex gap-2">
                      <input
                        type="text"
                        placeholder="/workspace/deploy/prod.yaml or release.yaml#values"
                        {...register(`values.${index}.value`)}
                        className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          openBrowser('values', getValues(`values.${index}.value`) || getValues('path'), (p) =>
                            setValue(`values.${index}.value`, p),
                          )
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        title="Browse server files"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => valuesArray.remove(index)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:text-red-600"
                        aria-label="Remove values file"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              {errors.values ? (
                <p className="text-xs font-medium text-red-600">{errors.values.message}</p>
              ) : null}
            </div>

            {/* Helm --set key/value pairs */}
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-slate-700">Helm --set overrides</span>
                  <HelpTrigger topicId="helm-sets" onOpenHelp={onOpenHelp} />
                </div>
                <button
                  type="button"
                  onClick={() => setsArray.append({ key: '', value: '' })}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add override
                </button>
              </div>
              {setsArray.fields.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Optional. Override chart values such as deployed image tags (<code className="font-mono">api.image.tag</code>).
                </p>
              ) : (
                <div className="space-y-2">
                  {setsArray.fields.map((field, index) => (
                    <div key={field.id} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="api.image.tag"
                        {...register(`sets.${index}.key`)}
                        className="w-1/2 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                      <span className="text-xs font-bold text-slate-400">=</span>
                      <input
                        type="text"
                        placeholder="2.4.1"
                        {...register(`sets.${index}.value`)}
                        className="w-1/2 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setsArray.remove(index)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:text-red-600"
                        aria-label="Remove override"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Placeholder substitutions */}
            <div className="space-y-2 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-slate-700">Placeholder substitutions</span>
                  <HelpTrigger topicId="helm-subst" onOpenHelp={onOpenHelp} />
                </div>
                <button
                  type="button"
                  onClick={() => substArray.append({ key: '', value: '' })}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add substitution
                </button>
              </div>
              {substArray.fields.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Optional. Replace pipeline tokens like <code className="font-mono">myRegistry</code> with a real registry host.
                </p>
              ) : (
                <div className="space-y-2">
                  {substArray.fields.map((field, index) => (
                    <div key={field.id} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="myRegistry"
                        {...register(`subst.${index}.key`)}
                        className="w-1/2 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                      <span className="text-xs font-bold text-slate-400">→</span>
                      <input
                        type="text"
                        placeholder="registry.example.com"
                        {...register(`subst.${index}.value`)}
                        className="w-1/2 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => substArray.remove(index)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:text-red-600"
                        aria-label="Remove substitution"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Stack Scan Options */}
            <div className="grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <input
                  type="checkbox"
                  {...register('noRepo')}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div>
                  <div className="text-xs font-semibold text-slate-800">Images only (--no-repo)</div>
                  <p className="text-[11px] text-slate-500">Skip scanning source lockfiles in the chart repository.</p>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <input
                  type="checkbox"
                  {...register('allowMissingValues')}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div>
                  <div className="text-xs font-semibold text-slate-800">Don&apos;t pause on unresolved placeholders</div>
                  <p className="text-[11px] text-slate-500">
                    Unchecked (recommended): automatically pauses and asks you to fill missing Helm values.
                  </p>
                </div>
              </label>
            </div>
          </div>
        ) : null}
      </section>

      {/* Step 3: Quality Gates & Config (Collapsible) */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <button
          type="button"
          onClick={() => setShowGates((s) => !s)}
          className="flex w-full items-center justify-between px-5 py-3.5 text-left"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-slate-500" />
            <span className="text-sm font-semibold text-slate-900">Quality Gates &amp; Config</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {hasCustomGates ? 'Customized' : 'Optional · Using defaults'}
            </span>
          </div>
          {showGates ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {showGates ? (
          <div className="space-y-4 border-t border-slate-100 px-5 py-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <label htmlFor="fail-on" className="text-sm font-medium text-slate-700">
                    Fail gate on severity
                  </label>
                  <HelpTrigger topicId="quality-gates" onOpenHelp={onOpenHelp} />
                </div>
                <select
                  id="fail-on"
                  {...register('failOn')}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  <option value="">Use config default</option>
                  <option value="critical">Critical only</option>
                  <option value="high">High and above</option>
                  <option value="medium">Medium and above</option>
                  <option value="low">Low and above (any known)</option>
                </select>
              </div>

              <div>
                <div className="flex items-center gap-1.5">
                  <label htmlFor="config-file" className="text-sm font-medium text-slate-700">
                    Config file override
                  </label>
                  <HelpTrigger topicId="config-file" onOpenHelp={onOpenHelp} />
                </div>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="config-file"
                    type="text"
                    placeholder="Default: folder's .vulnscanner.yaml"
                    {...register('configFile')}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      openBrowser('config', getValues('configFile') || getValues('path'), (p) =>
                        setValue('configFile', p),
                      )
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FolderOpen className="h-4 w-4 text-slate-500" />
                  </button>
                </div>
                {errors.configFile ? (
                  <p className="mt-1 text-xs font-medium text-red-600">{errors.configFile.message}</p>
                ) : null}
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <input
                type="checkbox"
                {...register('failOnUnchecked')}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <div>
                <div className="text-sm font-medium text-slate-800">Fail gate if any target could not be checked</div>
                <p className="text-xs text-slate-500">
                  Recommended for CI/release verification so private or unreachable images don&apos;t pass silently.
                </p>
              </div>
            </label>
          </div>
        ) : null}
      </section>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={isSubmitting || isInspecting}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Play className="h-4 w-4" />
          {isSubmitting ? 'Starting scan...' : 'Start Scan'}
        </button>

        {kind === 'stack' ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={submitInspect}
              disabled={isSubmitting || isInspecting}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <SearchCheck className="h-4 w-4 text-indigo-600" />
              {isInspecting ? 'Inspecting stack...' : 'Inspect Stack First (No Scan)'}
            </button>
            <HelpTrigger topicId="inspect-stack" onOpenHelp={onOpenHelp} />
          </div>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => onRequestSaveScan(formValuesToRequest(getValues()))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/60 px-3.5 py-2.5 text-xs font-semibold text-indigo-700 shadow-xs transition hover:bg-indigo-100"
          >
            <Bookmark className="h-4 w-4" />
            Save Scan
          </button>
          <button
            type="button"
            onClick={() => setShowCmdModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <Terminal className="h-4 w-4 text-slate-500" />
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
  );
}
