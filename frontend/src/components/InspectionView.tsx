import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Box,
  Braces,
  CheckCircle2,
  Info,
  Play,
  RefreshCw,
  Tag,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { InspectionResponse, ScanCreateRequest } from '../api/generated/model';
import { loadRememberedValues, saveRememberedValues, targetKeyFromRequest } from '../utils/storage';
import { HelpTrigger } from './HelpTrigger';

interface InspectionViewProps {
  inspection: InspectionResponse;
  request: ScanCreateRequest;
  onBackToForm: () => void;
  onRunScanNow: (updatedRequest: ScanCreateRequest) => void;
  onReinspect: (updatedRequest: ScanCreateRequest) => void;
  onRequestSaveScan: (updatedRequest: ScanCreateRequest) => void;
  onScanSingleImage: (ref: string) => void;
  isStartingScan: boolean;
  isReinspecting: boolean;
  onOpenHelp: (topicId: string) => void;
}

export function InspectionView({
  inspection,
  request,
  onBackToForm,
  onRunScanNow,
  onReinspect,
  onRequestSaveScan,
  onScanSingleImage,
  isStartingScan,
  isReinspecting,
  onOpenHelp,
}: InspectionViewProps) {
  const images = inspection.images ?? [];
  const readyCount = images.filter((i) => i.status === 'ready').length;
  const attentionCount = images.length - readyCount;
  const placeholders = inspection.stack.placeholders ?? [];
  const warnings = inspection.warnings ?? [];

  const targetKey = targetKeyFromRequest(request);
  const remembered = useMemo(() => loadRememberedValues(targetKey), [targetKey]);

  const missingTagImages = useMemo(
    () => images.filter((i) => i.tag_key && i.status !== 'ready'),
    [images],
  );

  const [substValues, setSubstValues] = useState<Record<string, string>>({});
  const [tagValues, setTagValues] = useState<Record<string, string>>({});

  useEffect(() => {
    const nextSubst: Record<string, string> = {};
    for (const p of placeholders) {
      nextSubst[p.name] = p.value || request.subst?.[p.name] || remembered.subst[p.name] || '';
    }
    setSubstValues(nextSubst);

    const nextTags: Record<string, string> = {};
    for (const img of missingTagImages) {
      if (img.tag_key) {
        nextTags[img.tag_key] = request.sets?.[img.tag_key] || remembered.sets[img.tag_key] || '';
      }
    }
    setTagValues(nextTags);
  }, [inspection, request, remembered, placeholders, missingTagImages]);

  const buildUpdatedRequest = (): ScanCreateRequest => {
    const mergedSubst = { ...(request.subst ?? {}) };
    for (const [k, v] of Object.entries(substValues)) {
      if (v.trim()) mergedSubst[k] = v.trim();
    }
    const mergedSets = { ...(request.sets ?? {}) };
    for (const [k, v] of Object.entries(tagValues)) {
      if (v.trim()) mergedSets[k] = v.trim();
    }
    saveRememberedValues(targetKey, mergedSubst, mergedSets);
    return {
      ...request,
      subst: mergedSubst,
      sets: mergedSets,
    };
  };

  const hasEditableMissing = placeholders.some((p) => !p.value) || missingTagImages.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBackToForm}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to scan form
          </button>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">Stack Inspection: {inspection.stack.name}</h1>
            <HelpTrigger topicId="inspect-stack" onOpenHelp={onOpenHelp} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onRequestSaveScan(buildUpdatedRequest())}
            disabled={isReinspecting || isStartingScan}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/60 px-3.5 py-2 text-xs font-semibold text-indigo-700 shadow-xs transition hover:bg-indigo-100 disabled:opacity-50"
          >
            <Bookmark className="h-3.5 w-3.5" />
            Save Scan
          </button>
          <button
            type="button"
            onClick={() => onReinspect(buildUpdatedRequest())}
            disabled={isReinspecting || isStartingScan}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isReinspecting ? 'animate-spin' : ''}`} />
            {isReinspecting ? 'Re-checking...' : 'Re-check Readiness'}
          </button>
          <button
            type="button"
            onClick={() => onRunScanNow(buildUpdatedRequest())}
            disabled={isStartingScan || isReinspecting}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            {isStartingScan ? 'Starting scan...' : hasEditableMissing ? 'Apply Values & Run Scan' : 'Run Full Vulnerability Scan'}
          </button>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-sky-600" />
        <div>
          <p className="font-semibold">Dry-run readiness check — nothing was scanned yet.</p>
          <p className="mt-0.5 text-xs text-sky-800">
            An image marked <strong>ready</strong> can be pulled from its registry. Fill in any auto-detected missing
            Helm values below, then re-check readiness or run the full vulnerability scan.
          </p>
        </div>
      </div>

      {!inspection.stack.rendered ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Chart could not be fully rendered</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Images from dependency charts or conditional templates may be missing from this list.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Images Found</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{images.length}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <div className="text-xs font-medium text-emerald-700">Ready to Pull</div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">{readyCount}</div>
        </div>
        <div
          className={`rounded-xl border p-4 ${
            attentionCount > 0 ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200 bg-white'
          }`}
        >
          <div className={`text-xs font-medium ${attentionCount > 0 ? 'text-amber-700' : 'text-slate-500'}`}>
            Needs Attention
          </div>
          <div className={`mt-1 text-2xl font-bold ${attentionCount > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
            {attentionCount}
          </div>
        </div>
      </div>

      {/* Interactive Auto-Detected Missing Helm Values */}
      {(placeholders.length > 0 || missingTagImages.length > 0) ? (
        <section className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Auto-Detected Helm Values ({placeholders.length} placeholder(s), {missingTagImages.length} missing tag(s))
              </h2>
              <p className="text-xs text-slate-600">
                Fill in values directly here — they are applied when you re-check readiness or run the scan and saved for next time.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onReinspect(buildUpdatedRequest())}
              disabled={isReinspecting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isReinspecting ? 'animate-spin' : ''}`} />
              Apply &amp; Re-check
            </button>
          </div>

          {placeholders.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Braces className="h-3.5 w-3.5 text-indigo-600" />
                Deploy-Time Placeholders
                <HelpTrigger topicId="helm-subst" onOpenHelp={onOpenHelp} />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {placeholders.map((p) => (
                  <div key={p.token} className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-800">{p.name}</span>
                      <span className="truncate font-mono text-[10px] text-slate-400">{p.token}</span>
                    </div>
                    <input
                      type="text"
                      value={substValues[p.name] ?? ''}
                      onChange={(e) => setSubstValues((prev) => ({ ...prev, [p.name]: e.target.value }))}
                      placeholder={`Value for ${p.name}...`}
                      className="mt-2 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                    />
                    {p.suggestions && p.suggestions.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {p.suggestions.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setSubstValues((prev) => ({ ...prev, [p.name]: s }))}
                            className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-700 hover:bg-indigo-100"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {missingTagImages.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Tag className="h-3.5 w-3.5 text-amber-600" />
                Missing Image Tags
                <HelpTrigger topicId="helm-sets" onOpenHelp={onOpenHelp} />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {missingTagImages.map((img) => {
                  const key = img.tag_key ?? img.ref;
                  return (
                    <div key={key} className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs font-semibold text-slate-800">{img.ref}</span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">{img.tag_key}</span>
                      </div>
                      <input
                        type="text"
                        value={tagValues[key] ?? ''}
                        onChange={(e) => setTagValues((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder="Enter deployed tag..."
                        className="mt-2 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                      />
                      <div className="mt-2 flex flex-wrap gap-1">
                        {(img.tags ?? []).slice(0, 6).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTagValues((prev) => ({ ...prev, [key]: t }))}
                            className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-700 hover:bg-indigo-100"
                          >
                            {t}
                          </button>
                        ))}
                        {img.app_version ? (
                          <button
                            type="button"
                            onClick={() => setTagValues((prev) => ({ ...prev, [key]: img.app_version ?? '' }))}
                            className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600 hover:bg-slate-100"
                            title="Chart appVersion"
                          >
                            appVersion: {img.app_version}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Images ({images.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Image</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Workloads</th>
                <th className="px-4 py-3">Details / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {images.map((img) => {
                const isReady = img.status === 'ready';
                const tagKey = img.tag_key ?? '';
                const needsTag = Boolean(tagKey) && !isReady;
                return (
                  <tr key={img.ref} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-mono text-xs text-slate-800">
                      <div>{img.ref}</div>
                      {img.digest ? <div className="mt-0.5 text-[11px] text-slate-400">{img.digest}</div> : null}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isReady ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isReady ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                        {img.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {(img.members ?? []).join(', ') || '—'}
                      {img.test ? (
                        <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          helm test
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {needsTag ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={tagValues[tagKey] ?? ''}
                              onChange={(e) => setTagValues((prev) => ({ ...prev, [tagKey]: e.target.value }))}
                              placeholder={`Tag for ${tagKey}...`}
                              className="w-44 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                            />
                            <span className="font-mono text-[10px] text-slate-400">{tagKey}</span>
                          </div>
                          {(img.tags && img.tags.length > 0) || img.app_version ? (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px] text-slate-400">Pick tag:</span>
                              {(img.tags ?? []).slice(0, 6).map((t) => {
                                const selected = (tagValues[tagKey] ?? '') === t;
                                return (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => setTagValues((prev) => ({ ...prev, [tagKey]: t }))}
                                    className={`rounded-full border px-2 py-0.5 font-mono text-[11px] transition ${
                                      selected
                                        ? 'border-indigo-600 bg-indigo-600 text-white'
                                        : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                                    }`}
                                  >
                                    {t}
                                  </button>
                                );
                              })}
                              {img.app_version ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTagValues((prev) => ({ ...prev, [tagKey]: img.app_version ?? '' }))
                                  }
                                  className={`rounded-full border px-2 py-0.5 font-mono text-[11px] transition ${
                                    (tagValues[tagKey] ?? '') === img.app_version
                                      ? 'border-indigo-600 bg-indigo-600 text-white'
                                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  appVersion: {img.app_version}
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>{img.hint ? <p>{img.hint}</p> : <span className="text-slate-400">—</span>}</div>
                          {isReady ? (
                            <button
                              type="button"
                              onClick={() => onScanSingleImage(img.ref)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                            >
                              <Box className="h-3 w-3" />
                              Scan Image
                            </button>
                          ) : null}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {warnings.length > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="text-sm font-semibold text-amber-900">Warnings ({warnings.length})</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900">
            {warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
