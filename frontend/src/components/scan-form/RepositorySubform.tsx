import { ChevronDown, ChevronRight, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { HelpTrigger } from '../HelpTrigger';
import { SourceSegmentedToggle, StringListField } from './FormFieldControls';
import { MONO_INPUT_CLASS, type OpenBrowserFn, type ScanFormValues } from './scanFormMapper';

interface RepositorySubformProps {
  workspaceRoot?: string | null;
  disableLocalFs: boolean;
  onOpenBrowser: OpenBrowserFn;
  onOpenHelp: (topicId: string) => void;
}

export function RepositorySubform({
  workspaceRoot,
  disableLocalFs,
  onOpenBrowser,
  onOpenHelp,
}: RepositorySubformProps) {
  const [showExtraImages, setShowExtraImages] = useState(false);
  const {
    register,
    watch,
    getValues,
    setValue,
    clearErrors,
    formState: { errors },
  } = useFormContext<ScanFormValues>();

  const kind = watch('kind');
  const repoSource = watch('repoSource');
  const extraImagesCount = watch('extraImages').length;
  const pathPlaceholder = workspaceRoot ? `${workspaceRoot}/my-service` : '/workspace/my-service';

  const sourceOptions: { value: 'git' | 'local'; label: string }[] = disableLocalFs
    ? [{ value: 'git', label: 'Git Repository' }]
    : [
        { value: 'git', label: 'Git Repository' },
        { value: 'local', label: 'Local Folder' },
      ];

  return (
    <div className="space-y-4">
      <SourceSegmentedToggle
        value={repoSource}
        options={sourceOptions}
        onChange={(next) => {
          setValue('repoSource', next);
          clearErrors();
        }}
      />

      {repoSource === 'git' ? (
        <div className="space-y-3">
          <div>
            <div className="flex items-center gap-1.5">
              <label htmlFor="repo-git-url" className="text-xs font-medium text-zinc-700">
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
              className={`mt-1.5 ${MONO_INPUT_CLASS}`}
            />
            <p className="mt-1 text-xs text-zinc-500">
              Shallow-cloned into a temporary folder and cleaned up automatically after the scan.
            </p>
            {errors.gitUrl ? (
              <p className="mt-1 text-xs font-medium text-red-700">{errors.gitUrl.message}</p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="repo-git-ref" className="text-xs font-medium text-zinc-700">
                Branch or tag <span className="font-normal text-zinc-400">(optional)</span>
              </label>
              <input
                id="repo-git-ref"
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
              <label htmlFor="repo-git-subpath" className="text-xs font-medium text-zinc-700">
                Subfolder <span className="font-normal text-zinc-400">(optional)</span>
              </label>
              <input
                id="repo-git-subpath"
                type="text"
                placeholder="e.g. services/api"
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
        <div>
          <div className="flex items-center gap-1.5">
            <label htmlFor="repo-path" className="text-xs font-medium text-zinc-700">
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
          <p className="mt-1 text-xs text-zinc-500">
            {workspaceRoot
              ? `Host projects are mounted at ${workspaceRoot} inside Docker.`
              : 'Path to the local repository folder on the backend host.'}
          </p>
          {errors.path ? (
            <p className="mt-1 text-xs font-medium text-red-700">{errors.path.message}</p>
          ) : null}
        </div>
      )}

      <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
        <input
          type="checkbox"
          {...register('scanDockerfileImages')}
          className="mt-0.5 h-4 w-4 rounded border-zinc-300 accent-zinc-900"
        />
        <div>
          <div className="text-xs font-medium text-zinc-900">
            Also scan container images referenced in Dockerfiles
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            Uncheck for a faster dependency-only scan of repository lockfiles and manifests.
          </p>
        </div>
      </label>

      <div>
        <button
          type="button"
          onClick={() => setShowExtraImages((s) => !s)}
          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
        >
          {showExtraImages ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          Additional images ({extraImagesCount})
        </button>
        {showExtraImages ? (
          <div className="mt-2.5">
            <StringListField
              name="extraImages"
              description="Include extra container images to scan alongside this repository."
              placeholder="registry.example/app:1.2.3"
              addLabel="Add image"
              removeAriaLabel="Remove image"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
