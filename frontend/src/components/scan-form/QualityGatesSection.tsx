import { ChevronDown, ChevronRight, FolderOpen, ShieldAlert } from 'lucide-react';
import { useFormContext } from 'react-hook-form';
import { HelpTrigger } from '../HelpTrigger';
import type { OpenBrowserFn, ScanFormValues } from './scanFormMapper';

interface QualityGatesSectionProps {
  open: boolean;
  onToggle: () => void;
  onOpenBrowser: OpenBrowserFn;
  onOpenHelp: (topicId: string) => void;
}

export function QualityGatesSection({
  open,
  onToggle,
  onOpenBrowser,
  onOpenHelp,
}: QualityGatesSectionProps) {
  const {
    register,
    watch,
    getValues,
    setValue,
    formState: { errors },
  } = useFormContext<ScanFormValues>();

  const hasCustomGates = Boolean(watch('failOn') || watch('failOnUnchecked') || watch('configFile'));

  return (
    <section className="rounded-md border border-zinc-200 bg-white">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between px-5 py-3 text-left"
      >
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-3.5 w-3.5 text-zinc-500" />
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-700">
            Quality Gates &amp; Config
          </span>
          <span className="text-xs text-zinc-400">
            {hasCustomGates ? '· Customized' : '· Defaults'}
          </span>
        </div>
        {open ? (
          <ChevronDown className="h-4 w-4 text-zinc-400" />
        ) : (
          <ChevronRight className="h-4 w-4 text-zinc-400" />
        )}
      </button>

      {open ? (
        <div className="space-y-4 border-t border-zinc-200 px-5 py-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center gap-1.5">
                <label htmlFor="fail-on" className="text-xs font-medium text-zinc-700">
                  Fail gate on severity
                </label>
                <HelpTrigger topicId="quality-gates" onOpenHelp={onOpenHelp} />
              </div>
              <select
                id="fail-on"
                {...register('failOn')}
                className="mt-1.5 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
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
                <label htmlFor="config-file" className="text-xs font-medium text-zinc-700">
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
                  className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
                />
                <button
                  type="button"
                  onClick={() =>
                    onOpenBrowser('config', getValues('configFile') || getValues('path'), (p) =>
                      setValue('configFile', p),
                    )
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-300 bg-white px-2.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-zinc-500" />
                </button>
              </div>
              {errors.configFile ? (
                <p className="mt-1 text-xs font-medium text-red-700">{errors.configFile.message}</p>
              ) : null}
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
            <input
              type="checkbox"
              {...register('failOnUnchecked')}
              className="mt-0.5 h-4 w-4 rounded border-zinc-300 accent-zinc-900"
            />
            <div>
              <div className="text-xs font-medium text-zinc-900">
                Fail gate if any target could not be checked
              </div>
              <p className="mt-0.5 text-xs text-zinc-500">
                Recommended for CI/release verification so private or unreachable images don&apos;t pass
                silently.
              </p>
            </div>
          </label>
        </div>
      ) : null}
    </section>
  );
}
