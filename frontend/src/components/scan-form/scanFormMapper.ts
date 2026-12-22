import { Box, FolderGit2, Layers } from 'lucide-react';
import type {
  GitValuesFile,
  InlineValuesFile,
  ScanCreateRequest,
  ScanCreateRequestFailOn,
  ScanCreateRequestKind,
} from '../../api/generated/model';
import type { BrowserMode } from '../FileBrowserModal';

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

export type OpenBrowserFn = (
  mode: BrowserMode,
  initialPath: string,
  onSelect: (path: string) => void,
) => void;

export const KIND_CARDS: {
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

export const MONO_INPUT_CLASS =
  'w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900';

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

function pairsToRecord(rows: { key: string; value: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    if (row.key.trim()) out[row.key.trim()] = row.value.trim();
  }
  return out;
}

export function formValuesToRequest(v: ScanFormValues): ScanCreateRequest {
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
    sets: v.kind === 'stack' ? pairsToRecord(v.sets) : {},
    subst: v.kind === 'stack' ? pairsToRecord(v.subst) : {},
    config_file: v.configFile.trim(),
    fail_on: v.failOn,
    fail_on_unchecked: v.failOnUnchecked,
  };
}
