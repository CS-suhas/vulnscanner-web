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
            className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to scan form
          </button>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-zinc-900">
              Stack Inspection: {inspection.stack.name}
            </h1>
            <HelpTrigger topicId="inspect-stack" onOpenHelp={onOpenHelp} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onRequestSaveScan(buildUpdatedRequest())}
            disabled={isReinspecting || isStartingScan}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 disabled:opacity-50"
          >
            <Bookmark className="h-3.5 w-3.5 text-zinc-500" />
            Save
          </button>
          <button
            type="button"
            onClick={() => onReinspect(buildUpdatedRequest())}
            disabled={isReinspecting || isStartingScan}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-zinc-500 ${isReinspecting ? 'animate-spin' : ''}`} />
            {isReinspecting ? 'Re-checking…' : 'Re-check Readiness'}
          </button>
          <button
            type="button"
            onClick={() => onRunScanNow(buildUpdatedRequest())}
            disabled={isStartingScan || isReinspecting}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {isStartingScan ? 'Starting scan…' : hasEditableMissing ? 'Apply & Run Scan' : 'Run Vulnerability Scan'}
          </button>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-teal-700 bg-white p-4 text-xs text-zinc-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
        <div>
          <p className="font-semibold text-zinc-900">Dry-run readiness check — nothing was scanned yet.</p>
          <p className="mt-0.5 text-zinc-600">
            An image marked <strong className="text-zinc-800">ready</strong> can be pulled from its registry. Fill in any auto-detected missing
            Helm values below, then re-check readiness or run the full vulnerability scan.
          </p>
        </div>
      </div>

      {!inspection.stack.rendered ? (
        <div className="flex items-start gap-3 rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4 text-xs text-zinc-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold text-zinc-900">Chart could not be fully rendered</p>
            <p className="mt-0.5 text-zinc-600">
              Images from dependency charts or conditional templates may be missing from this list.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="rounded-md border border-zinc-200 border-t-2 border-t-zinc-400 bg-white p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Images Found</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-zinc-900">{images.length}</div>
        </div>
        <div className="rounded-md border border-zinc-200 border-t-2 border-t-emerald-600 bg-white p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Ready to Pull</div>
          <div className={`mt-1 text-2xl font-semibold tabular-nums ${readyCount > 0 ? 'text-emerald-700' : 'text-zinc-300'}`}>
            {readyCount}
          </div>
        </div>
        <div
          className={`rounded-md border border-zinc-200 border-t-2 bg-white p-3.5 ${
            attentionCount > 0 ? 'border-t-amber-500' : 'border-t-zinc-300'
          }`}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Needs Attention</div>
          <div
            className={`mt-1 text-2xl font-semibold tabular-nums ${
              attentionCount > 0 ? 'text-amber-700' : 'text-zinc-300'
            }`}
          >
            {attentionCount}
          </div>
        </div>
      </div>

      {/* Interactive Auto-Detected Missing Helm Values */}
      {(placeholders.length > 0 || missingTagImages.length > 0) ? (
        <section className="space-y-4 rounded-md border border-zinc-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">
                Auto-Detected Helm Values ({placeholders.length} placeholder(s), {missingTagImages.length} missing tag(s))
              </h2>
              <p className="text-xs text-zinc-500">
                Values filled here are applied on re-check or scan and remembered for this target.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onReinspect(buildUpdatedRequest())}
              disabled={isReinspecting}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isReinspecting ? 'animate-spin' : ''}`} />
              Apply &amp; Re-check
            </button>
          </div>

          {placeholders.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                <Braces className="h-3.5 w-3.5 text-teal-700" />
                Deploy-Time Placeholders
                <HelpTrigger topicId="helm-subst" onOpenHelp={onOpenHelp} />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {placeholders.map((p) => (
                  <div key={p.token} className="rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-zinc-900">{p.name}</span>
                      <span className="truncate font-mono text-[10px] text-zinc-400">{p.token}</span>
                    </div>
                    <input
                      type="text"
                      value={substValues[p.name] ?? ''}
                      onChange={(e) => setSubstValues((prev) => ({ ...prev, [p.name]: e.target.value }))}
                      placeholder={`Value for ${p.name}...`}
                      className="mt-2 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                    />
                    {p.suggestions && p.suggestions.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {p.suggestions.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setSubstValues((prev) => ({ ...prev, [p.name]: s }))}
                            className="rounded border border-zinc-300 bg-white px-2 py-0.5 font-mono text-[11px] text-teal-800 hover:border-teal-600 hover:bg-teal-50"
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
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                <Tag className="h-3.5 w-3.5 text-amber-600" />
                Missing Image Tags
                <HelpTrigger topicId="helm-sets" onOpenHelp={onOpenHelp} />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {missingTagImages.map((img) => {
                  const key = img.tag_key ?? img.ref;
                  return (
                    <div key={key} className="rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs font-medium text-zinc-900">{img.ref}</span>
                        <span className="shrink-0 font-mono text-[10px] text-zinc-400">{img.tag_key}</span>
                      </div>
                      <input
                        type="text"
                        value={tagValues[key] ?? ''}
                        onChange={(e) => setTagValues((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder="Enter deployed tag..."
                        className="mt-2 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                      />
                      <div className="mt-2 flex flex-wrap gap-1">
                        {(img.tags ?? []).slice(0, 6).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTagValues((prev) => ({ ...prev, [key]: t }))}
                            className="rounded border border-zinc-300 bg-white px-2 py-0.5 font-mono text-[11px] text-teal-800 hover:border-teal-600 hover:bg-teal-50"
                          >
                            {t}
                          </button>
                        ))}
                        {img.app_version ? (
                          <button
                            type="button"
                            onClick={() => setTagValues((prev) => ({ ...prev, [key]: img.app_version ?? '' }))}
                            className="rounded border border-zinc-200 bg-white px-2 py-0.5 font-mono text-[11px] text-zinc-600 hover:border-zinc-400"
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

      <section className="overflow-hidden rounded-md border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 bg-[#F7F7F5] px-4 py-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-700">Images ({images.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
            <thead className="bg-[#F7F7F5] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Image</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Workloads</th>
                <th className="px-4 py-2.5">Details / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {images.map((img) => {
                const isReady = img.status === 'ready';
                const tagKey = img.tag_key ?? '';
                const needsTag = Boolean(tagKey) && !isReady;
                return (
                  <tr key={img.ref} className="hover:bg-zinc-50">
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-800">
                      <div>{img.ref}</div>
                      {img.digest ? <div className="mt-0.5 text-[11px] text-zinc-400">{img.digest}</div> : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                          isReady
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {isReady ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                        {img.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-600">
                      {(img.members ?? []).join(', ') || '—'}
                      {img.test ? (
                        <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
                          helm test
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-zinc-600">
                      {needsTag ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={tagValues[tagKey] ?? ''}
                              onChange={(e) => setTagValues((prev) => ({ ...prev, [tagKey]: e.target.value }))}
                              placeholder={`Tag for ${tagKey}...`}
                              className="w-44 rounded-md border border-zinc-300 bg-white px-2.5 py-1 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                            />
                            <span className="font-mono text-[10px] text-zinc-400">{tagKey}</span>
                          </div>
                          {(img.tags && img.tags.length > 0) || img.app_version ? (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px] text-zinc-400">Pick tag:</span>
                              {(img.tags ?? []).slice(0, 6).map((t) => {
                                const selected = (tagValues[tagKey] ?? '') === t;
                                return (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => setTagValues((prev) => ({ ...prev, [tagKey]: t }))}
                                    className={`rounded border px-2 py-0.5 font-mono text-[11px] transition ${
                                      selected
                                        ? 'border-zinc-900 bg-zinc-900 text-white'
                                        : 'border-zinc-300 bg-white text-teal-800 hover:border-teal-600 hover:bg-teal-50'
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
                                  className={`rounded border px-2 py-0.5 font-mono text-[11px] transition ${
                                    (tagValues[tagKey] ?? '') === img.app_version
                                      ? 'border-zinc-900 bg-zinc-900 text-white'
                                      : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400'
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
                          <div>{img.hint ? <p>{img.hint}</p> : <span className="text-zinc-400">—</span>}</div>
                          {isReady ? (
                            <button
                              type="button"
                              onClick={() => onScanSingleImage(img.ref)}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-zinc-400 hover:text-zinc-900"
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
        <section className="rounded-md border border-zinc-200 border-l-4 border-l-amber-500 bg-white p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-900">Warnings ({warnings.length})</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-zinc-700">
            {warnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
