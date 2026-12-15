import {
  ArrowUp,
  Check,
  FileCode2,
  FileText,
  Folder,
  Layers,
  Loader2,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useBrowseFilesystem } from '../api/generated/system/system';

export type BrowserMode = 'directory' | 'values' | 'config';

interface FileBrowserModalProps {
  open: boolean;
  mode: BrowserMode;
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

const MODE_META: Record<BrowserMode, { title: string; subtitle: string; includeFiles: boolean }> = {
  directory: {
    title: 'Select Folder',
    subtitle: 'Navigate to a repository or Helm chart folder and click "Use This Folder".',
    includeFiles: false,
  },
  values: {
    title: 'Select Helm Values File',
    subtitle: 'Pick a values.yaml / values.yml file from the server workspace.',
    includeFiles: true,
  },
  config: {
    title: 'Select Config File',
    subtitle: 'Pick a .vulnscanner.yaml configuration file.',
    includeFiles: true,
  },
};

export function FileBrowserModal({
  open,
  mode,
  initialPath = '',
  onSelect,
  onClose,
}: FileBrowserModalProps) {
  const [currentPath, setCurrentPath] = useState(initialPath);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (open) {
      setCurrentPath(initialPath);
      setFilter('');
    }
  }, [open, initialPath]);

  const meta = MODE_META[mode];

  const browseQuery = useBrowseFilesystem(
    { path: currentPath, include_files: meta.includeFiles },
    { query: { enabled: open, retry: false } },
  );

  const data = browseQuery.data?.status === 200 ? browseQuery.data.data : null;

  const entries = useMemo(() => {
    const raw = data?.entries ?? [];
    const q = filter.trim().toLowerCase();
    return raw.filter((e) => {
      if (mode === 'values' && !e.is_dir && !e.is_values) return false;
      if (mode === 'config' && !e.is_dir && !e.is_config && !e.is_values) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, filter, mode]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">{meta.title}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{meta.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5">
          <button
            type="button"
            disabled={!data?.parent_path}
            onClick={() => data?.parent_path && setCurrentPath(data.parent_path)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            Up
          </button>
          <div className="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-700">
            {data?.current_path || currentPath || 'Loading...'}
          </div>
          <div className="relative w-44">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter..."
              className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-2.5 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {browseQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              Reading directory...
            </div>
          ) : browseQuery.isError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
              {browseQuery.error instanceof Error ? browseQuery.error.message : 'Unable to read directory.'}
            </div>
          ) : entries.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No matching {mode === 'directory' ? 'subfolders' : 'entries'} in this folder.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {entries.map((entry) => (
                <div
                  key={entry.path}
                  className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm hover:bg-slate-50"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (entry.is_dir) {
                        setCurrentPath(entry.path);
                        setFilter('');
                      } else {
                        onSelect(entry.path);
                        onClose();
                      }
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    {entry.is_dir ? (
                      entry.is_chart ? (
                        <Layers className="h-4 w-4 shrink-0 text-indigo-600" />
                      ) : (
                        <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                      )
                    ) : entry.is_config ? (
                      <Settings2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : entry.is_values ? (
                      <FileCode2 className="h-4 w-4 shrink-0 text-sky-600" />
                    ) : (
                      <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <span className="truncate font-mono text-xs text-slate-800">{entry.name}</span>
                    {entry.is_chart ? (
                      <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        Helm Chart
                      </span>
                    ) : null}
                    {entry.is_config ? (
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        Config
                      </span>
                    ) : null}
                  </button>

                  {mode === 'directory' && entry.is_dir ? (
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(entry.path);
                        onClose();
                      }}
                      className="shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      Select
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="text-[11px] text-slate-500">
            {mode === 'directory' ? 'Click a folder to open it, or Select to use it.' : 'Click a YAML file to select it.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            {mode === 'directory' && data?.current_path ? (
              <button
                type="button"
                onClick={() => {
                  onSelect(data.current_path);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Check className="h-3.5 w-3.5" />
                Use This Folder
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
