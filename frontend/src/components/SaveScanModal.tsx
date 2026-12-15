import { Bookmark, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ScanCreateRequest } from '../api/generated/model';
import { defaultScanName } from '../utils/storage';

interface SaveScanModalProps {
  open: boolean;
  request: ScanCreateRequest | null;
  initialName?: string;
  onSave: (name: string, request: ScanCreateRequest) => void;
  onClose: () => void;
}

export function SaveScanModal({ open, request, initialName, onSave, onClose }: SaveScanModalProps) {
  const [name, setName] = useState('');

  useEffect(() => {
    if (open && request) {
      setName(initialName?.trim() || defaultScanName(request));
    }
  }, [open, request, initialName]);

  if (!open || !request) return null;

  const kind = request.kind ?? 'repository';
  const target =
    kind === 'image'
      ? request.ref || '—'
      : request.git_url
        ? `${request.git_url}${request.path ? ` (${request.path})` : ''}`
        : request.path || request.chart || '—';

  const valuesCount =
    (request.values?.length ?? 0) +
    (request.inline_values?.length ?? 0) +
    (request.git_values?.length ?? 0);
  const setsCount = Object.keys(request.sets ?? {}).length + Object.keys(request.subst ?? {}).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = name.trim() || defaultScanName(request);
    onSave(finalName, request);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">Save Scan Preset</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label htmlFor="saved-scan-name" className="block text-xs font-semibold text-slate-700">
              Preset Name
            </label>
            <input
              id="saved-scan-name"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. audit-reporting-admin (prod)"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Using an existing preset name updates it in place. Saved locally in your browser so you can re-run anytime.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700">
                {kind}
              </span>
              {request.stage ? (
                <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700">
                  stage: {request.stage}
                </span>
              ) : null}
            </div>
            <div className="mt-1.5 truncate font-mono text-[11px] text-slate-800" title={target}>
              {target}
            </div>
            {valuesCount > 0 || setsCount > 0 ? (
              <div className="mt-1 text-[11px] text-slate-500">
                {valuesCount > 0 ? `${valuesCount} values source${valuesCount === 1 ? '' : 's'}` : ''}
                {valuesCount > 0 && setsCount > 0 ? ' · ' : ''}
                {setsCount > 0 ? `${setsCount} override${setsCount === 1 ? '' : 's'}` : ''}
              </div>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Bookmark className="h-3.5 w-3.5" />
              Save Scan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
