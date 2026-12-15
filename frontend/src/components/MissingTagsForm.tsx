import { AlertTriangle, Braces, Play, SkipForward, Tag } from 'lucide-react';
import { useState } from 'react';
import type { MissingTagSchema, PlaceholderSchema, ScanCreateRequest } from '../api/generated/model';
import { loadRememberedValues, saveRememberedValues, targetKeyFromRequest } from '../utils/storage';
import { HelpTrigger } from './HelpTrigger';

export interface SubmittedHelmValues {
  tags: Record<string, string>;
  subst: Record<string, string>;
  allow_missing_values?: boolean;
}

interface MissingTagsFormProps {
  request?: ScanCreateRequest;
  missingTags: MissingTagSchema[];
  missingPlaceholders?: PlaceholderSchema[];
  isSubmitting: boolean;
  errorMessage?: string | null;
  onSubmitValues: (values: SubmittedHelmValues) => void;
  onOpenHelp: (topicId: string) => void;
}

export function MissingTagsForm({
  request,
  missingTags,
  missingPlaceholders = [],
  isSubmitting,
  errorMessage,
  onSubmitValues,
  onOpenHelp,
}: MissingTagsFormProps) {
  const targetKey = targetKeyFromRequest(request);
  const remembered = loadRememberedValues(targetKey);

  const [tags, setTags] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const m of missingTags) {
      init[m.tag_key] = request?.sets?.[m.tag_key] ?? remembered.sets[m.tag_key] ?? '';
    }
    return init;
  });

  const [subst, setSubst] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of missingPlaceholders) {
      init[p.name] = p.value || request?.subst?.[p.name] || remembered.subst[p.name] || '';
    }
    return init;
  });

  const [validationError, setValidationError] = useState<string | null>(null);

  const hasPlaceholders = missingPlaceholders.length > 0;
  const hasTags = missingTags.length > 0;

  const handleSubmit = (allowMissing = false) => {
    setValidationError(null);
    const cleanedTags: Record<string, string> = {};
    for (const [k, v] of Object.entries(tags)) {
      if (v.trim()) cleanedTags[k] = v.trim();
    }
    const cleanedSubst: Record<string, string> = {};
    for (const [k, v] of Object.entries(subst)) {
      if (v.trim()) cleanedSubst[k] = v.trim();
    }

    if (!allowMissing) {
      const emptyPh = missingPlaceholders.filter((p) => !cleanedSubst[p.name]);
      const emptyTag = missingTags.filter((m) => !cleanedTags[m.tag_key]);
      if (emptyPh.length > 0 || emptyTag.length > 0) {
        setValidationError(
          `Fill in all missing values (${emptyPh.length} placeholder(s), ${emptyTag.length} tag(s)), or click "Scan Anyway".`,
        );
        return;
      }
    }

    saveRememberedValues(targetKey, cleanedSubst, cleanedTags);
    onSubmitValues({
      tags: cleanedTags,
      subst: cleanedSubst,
      allow_missing_values: allowMissing,
    });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit(false);
      }}
      className="space-y-5"
    >
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="flex-1">
          <div className="flex items-center gap-1.5">
            <h2 className="font-semibold">
              {hasPlaceholders && hasTags
                ? 'Missing Helm placeholders and image tags detected'
                : hasPlaceholders
                  ? 'Missing deploy-time Helm placeholders detected'
                  : 'Deployed image tags are required to continue'}
            </h2>
            <HelpTrigger topicId={hasPlaceholders ? 'helm-subst' : 'helm-sets'} onOpenHelp={onOpenHelp} />
          </div>
          <p className="mt-1 text-xs leading-relaxed text-amber-900">
            VulnScanner detected missing Helm values needed to resolve all container images in this stack. Fill them in
            below — your values will be remembered for this target on future scans.
          </p>
        </div>
      </div>

      {errorMessage || validationError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-medium text-red-800">
          {errorMessage || validationError}
        </div>
      ) : null}

      {hasPlaceholders ? (
        <div className="space-y-3">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <Braces className="h-3.5 w-3.5 text-indigo-500" />
            Deploy-Time Placeholders ({missingPlaceholders.length})
          </h3>
          {missingPlaceholders.map((p) => (
            <div key={p.token} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-sm font-semibold text-slate-900">{p.name}</div>
                  <div className="mt-0.5 font-mono text-xs text-slate-500">{p.token}</div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-600">
                  --subst {p.name}=&lt;value&gt;
                </span>
              </div>

              {p.images && p.images.length > 0 ? (
                <div className="mt-2 text-[11px] text-slate-500">
                  Used in: <span className="font-mono text-slate-700">{p.images.join(', ')}</span>
                </div>
              ) : null}

              <div className="mt-3">
                <input
                  type="text"
                  value={subst[p.name] ?? ''}
                  onChange={(e) => setSubst((prev) => ({ ...prev, [p.name]: e.target.value }))}
                  placeholder={`Enter value for ${p.name} (e.g. registry.example.com)`}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              {p.suggestions && p.suggestions.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-500">Suggestions (click to fill):</span>
                  {p.suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSubst((prev) => ({ ...prev, [p.name]: s }))}
                      className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-medium text-indigo-700 transition hover:bg-indigo-100"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {hasTags ? (
        <div className="space-y-3">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <Tag className="h-3.5 w-3.5 text-amber-600" />
            Missing Image Tags ({missingTags.length})
          </h3>
          {missingTags.map((item) => (
            <div key={item.tag_key} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{item.name}</div>
                  <div className="mt-0.5 font-mono text-xs text-slate-500">{item.image}</div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-600">
                  <Tag className="h-3 w-3" />
                  --set {item.tag_key}=&lt;tag&gt;
                </span>
              </div>

              <div className="mt-3">
                <input
                  type="text"
                  value={tags[item.tag_key] ?? ''}
                  onChange={(e) => setTags((prev) => ({ ...prev, [item.tag_key]: e.target.value }))}
                  placeholder="Enter deployed image tag (e.g. 2.4.1)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              {item.tags && item.tags.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-500">Suggested tags from registry (click to fill):</span>
                  {item.tags.slice(0, 8).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setTags((prev) => ({ ...prev, [item.tag_key]: tag }))}
                      className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-medium text-indigo-700 transition hover:bg-indigo-100"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              ) : null}

              {item.app_version ? (
                <p className="mt-2 text-[11px] text-slate-500">
                  Chart <code className="font-mono">appVersion</code> is{' '}
                  <button
                    type="button"
                    onClick={() => setTags((prev) => ({ ...prev, [item.tag_key]: item.app_version ?? '' }))}
                    className="font-mono font-semibold text-slate-700 underline decoration-dotted hover:text-indigo-600"
                  >
                    {item.app_version}
                  </button>{' '}
                  (not used automatically — click if that is the deployed tag).
                </p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
        >
          <Play className="h-4 w-4" />
          {isSubmitting ? 'Starting scan...' : 'Apply Values & Re-run Scan'}
        </button>

        {hasPlaceholders && !hasTags ? (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleSubmit(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Scan Anyway (skip unresolved placeholders)
          </button>
        ) : null}
      </div>
    </form>
  );
}
