import { FolderOpen, GitBranch, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useFormContext } from 'react-hook-form';
import type { GitOpsDeploymentSchema } from '../../api/generated/model';
import { useDiscoverDeployments } from '../../api/generated/stacks/stacks';
import { HelpTrigger } from '../HelpTrigger';
import { KeyValueListField, SourceSegmentedToggle } from './FormFieldControls';
import { MONO_INPUT_CLASS, type OpenBrowserFn, type ScanFormValues } from './scanFormMapper';
import { StackValuesSection } from './StackValuesSection';

interface StackSubformProps {
  workspaceRoot?: string | null;
  disableLocalFs: boolean;
  onOpenBrowser: OpenBrowserFn;
  onOpenHelp: (topicId: string) => void;
}

export function StackSubform({
  workspaceRoot,
  disableLocalFs,
  onOpenBrowser,
  onOpenHelp,
}: StackSubformProps) {
  const [deployments, setDeployments] = useState<GitOpsDeploymentSchema[]>([]);
  const [deploymentsMsg, setDeploymentsMsg] = useState<string | null>(null);
  const discoverMutation = useDiscoverDeployments();

  const {
    register,
    watch,
    getValues,
    setValue,
    clearErrors,
    formState: { errors },
  } = useFormContext<ScanFormValues>();

  const kind = watch('kind');
  const stackSource = watch('stackSource');
  const currentStage = watch('stage');

  const sourceOptions: { value: 'local' | 'git' | 'remote'; label: string }[] = disableLocalFs
    ? [
        { value: 'git', label: 'Git Repository' },
        { value: 'remote', label: 'Remote OCI Chart' },
      ]
    : [
        { value: 'local', label: 'Local Chart Folder' },
        { value: 'git', label: 'Git Repository' },
        { value: 'remote', label: 'Remote OCI Chart' },
      ];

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

  return (
    <div className="space-y-5">
      <SourceSegmentedToggle
        value={stackSource}
        options={sourceOptions}
        onChange={(next) => {
          setValue('stackSource', next);
          clearErrors();
        }}
      />

      {stackSource === 'local' ? (
        <div>
          <div className="flex items-center gap-1.5">
            <label htmlFor="stack-path" className="text-xs font-medium text-zinc-700">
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
              className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
            />
            <button
              type="button"
              onClick={() =>
                onOpenBrowser('directory', getValues('path'), (p) =>
                  setValue('path', p, { shouldValidate: true }),
                )
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <FolderOpen className="h-3.5 w-3.5 text-zinc-500" />
              Browse…
            </button>
          </div>
          {errors.path ? (
            <p className="mt-1 text-xs font-medium text-red-700">{errors.path.message}</p>
          ) : null}
        </div>
      ) : stackSource === 'git' ? (
        <div className="space-y-3">
          <div>
            <div className="flex items-center gap-1.5">
              <label htmlFor="stack-git-url" className="text-xs font-medium text-zinc-700">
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
              className={`mt-1.5 ${MONO_INPUT_CLASS}`}
            />
            {errors.gitUrl ? (
              <p className="mt-1 text-xs font-medium text-red-700">{errors.gitUrl.message}</p>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="stack-git-ref" className="text-xs font-medium text-zinc-700">
                Branch or tag <span className="font-normal text-zinc-400">(optional)</span>
              </label>
              <input
                id="stack-git-ref"
                type="text"
                placeholder="main"
                {...register('gitRef')}
                className={`mt-1.5 ${MONO_INPUT_CLASS}`}
              />
              {errors.gitRef ? (
                <p className="mt-1 text-xs font-medium text-red-700">{errors.gitRef.message}</p>
              ) : null}
            </div>
            <div>
              <label htmlFor="stack-git-subpath" className="text-xs font-medium text-zinc-700">
                Chart subfolder <span className="font-normal text-zinc-400">(optional)</span>
              </label>
              <input
                id="stack-git-subpath"
                type="text"
                placeholder="e.g. charts/my-app"
                {...register('path')}
                className={`mt-1.5 ${MONO_INPUT_CLASS}`}
              />
              {errors.path ? (
                <p className="mt-1 text-xs font-medium text-red-700">{errors.path.message}</p>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="stack-chart" className="text-xs font-medium text-zinc-700">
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
              className={`mt-1.5 ${MONO_INPUT_CLASS}`}
            />
            {errors.chart ? (
              <p className="mt-1 text-xs font-medium text-red-700">{errors.chart.message}</p>
            ) : null}
          </div>
          <div>
            <label htmlFor="stack-version" className="text-xs font-medium text-zinc-700">
              Chart version <span className="font-normal text-zinc-400">(optional)</span>
            </label>
            <input
              id="stack-version"
              type="text"
              placeholder="1.2.3"
              {...register('version')}
              className={`mt-1.5 ${MONO_INPUT_CLASS}`}
            />
          </div>
        </div>
      )}

      {/* GitOps Stage Discovery */}
      {stackSource !== 'remote' ? (
        <div className="space-y-2.5 border-t border-zinc-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <GitBranch className="h-3.5 w-3.5 text-zinc-500" />
              <span className="text-xs font-medium text-zinc-700">GitOps Stage</span>
              <span className="text-xs text-zinc-400">(optional)</span>
            </div>
            <button
              type="button"
              onClick={handleDiscoverDeployments}
              disabled={discoverMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 disabled:opacity-50"
            >
              {discoverMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitBranch className="h-3.5 w-3.5 text-zinc-500" />
              )}
              {discoverMutation.isPending ? 'Detecting stages...' : 'Detect GitOps Stages'}
            </button>
          </div>

          <input
            type="text"
            placeholder="e.g. dev, staging, prod (auto-loads stage values from GitOps)"
            {...register('stage')}
            className="w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
          />

          {deploymentsMsg ? <p className="text-xs text-zinc-500">{deploymentsMsg}</p> : null}

          {deployments.length > 0 ? (
            <div className="space-y-2 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
              {deployments.map((dep) => (
                <div key={`${dep.product}-${dep.dir}`} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-800">{dep.product}</span>
                    <span className="font-mono text-[11px] text-zinc-500">{dep.chart}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(dep.stages ?? []).map((st) => {
                      const selected = currentStage === st.name;
                      return (
                        <button
                          key={`${dep.product}-${st.name}`}
                          type="button"
                          onClick={() => setValue('stage', selected ? '' : st.name)}
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-xs font-medium transition ${
                            selected
                              ? 'border-zinc-900 bg-zinc-900 text-white'
                              : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                          }`}
                        >
                          <span>{st.name}</span>
                          {st.version ? (
                            <span className={selected ? 'text-zinc-300' : 'text-zinc-400'}>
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

      <StackValuesSection onOpenBrowser={onOpenBrowser} onOpenHelp={onOpenHelp} />

      <KeyValueListField
        name="sets"
        title="Helm --set overrides"
        helpTopicId="helm-sets"
        addLabel="Add override"
        emptyHint={
          <>
            Optional. Override chart values such as deployed image tags (
            <code className="font-mono">api.image.tag</code>).
          </>
        }
        keyPlaceholder="api.image.tag"
        valuePlaceholder="2.4.1"
        separator="="
        removeAriaLabel="Remove override"
        onOpenHelp={onOpenHelp}
      />

      <KeyValueListField
        name="subst"
        title="Placeholder substitutions"
        helpTopicId="helm-subst"
        addLabel="Add substitution"
        emptyHint={
          <>
            Optional. Replace pipeline tokens like <code className="font-mono">myRegistry</code> with a
            real registry host.
          </>
        }
        keyPlaceholder="myRegistry"
        valuePlaceholder="registry.example.com"
        separator="→"
        removeAriaLabel="Remove substitution"
        onOpenHelp={onOpenHelp}
      />

      {/* Stack Scan Options */}
      <div className="grid grid-cols-1 gap-2.5 border-t border-zinc-100 pt-4 sm:grid-cols-2">
        <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
          <input
            type="checkbox"
            {...register('noRepo')}
            className="mt-0.5 h-4 w-4 rounded border-zinc-300 accent-zinc-900"
          />
          <div>
            <div className="text-xs font-medium text-zinc-900">Images only (--no-repo)</div>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Skip scanning source lockfiles in the chart repository.
            </p>
          </div>
        </label>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
          <input
            type="checkbox"
            {...register('allowMissingValues')}
            className="mt-0.5 h-4 w-4 rounded border-zinc-300 accent-zinc-900"
          />
          <div>
            <div className="text-xs font-medium text-zinc-900">
              Don&apos;t pause on unresolved placeholders
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Unchecked (recommended): pauses to let you fill missing Helm values.
            </p>
          </div>
        </label>
      </div>
    </div>
  );
}
