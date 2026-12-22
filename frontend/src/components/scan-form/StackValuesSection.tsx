import { ClipboardPaste, FileCode2, FolderOpen, GitBranch, Plus, Trash2, Upload } from 'lucide-react';
import { type DragEvent, useRef, useState } from 'react';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { HelpTrigger } from '../HelpTrigger';
import type { OpenBrowserFn, ScanFormValues } from './scanFormMapper';

interface StackValuesSectionProps {
  onOpenBrowser: OpenBrowserFn;
  onOpenHelp: (topicId: string) => void;
}

export function StackValuesSection({ onOpenBrowser, onOpenHelp }: StackValuesSectionProps) {
  const {
    control,
    register,
    getValues,
    setValue,
    formState: { errors },
  } = useFormContext<ScanFormValues>();

  const valuesArray = useFieldArray({ control, name: 'values' });
  const inlineValuesArray = useFieldArray({ control, name: 'inlineValues' });
  const gitValuesArray = useFieldArray({ control, name: 'gitValues' });

  const [dragActive, setDragActive] = useState(false);
  const [showPasteYaml, setShowPasteYaml] = useState(false);
  const [pasteName, setPasteName] = useState('values-override.yaml');
  const [pasteKey, setPasteKey] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  return (
    <div className="space-y-3 border-t border-zinc-100 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-zinc-700">Values files</span>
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
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
          >
            <Upload className="h-3 w-3 text-zinc-500" />
            Import YAML
          </button>
          <button
            type="button"
            onClick={() => gitValuesArray.append({ git_url: '', git_ref: '', path: '', key: '' })}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
          >
            <GitBranch className="h-3 w-3 text-zinc-500" />
            From Git
          </button>
          <button
            type="button"
            onClick={() => setShowPasteYaml((s) => !s)}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
          >
            <ClipboardPaste className="h-3 w-3 text-zinc-500" />
            Paste YAML
          </button>
          <button
            type="button"
            onClick={() => valuesArray.append({ value: '' })}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
          >
            <Plus className="h-3 w-3 text-zinc-500" />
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
        className={`flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed px-4 py-3 text-xs transition ${
          dragActive
            ? 'border-teal-700 bg-teal-50/40 text-teal-800'
            : 'border-zinc-300 bg-[#F7F7F5] text-zinc-500 hover:border-zinc-400'
        }`}
      >
        <Upload className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        <span>
          Drop <code className="font-mono">values.yaml</code> files here, or click to import
        </span>
      </div>

      {/* Paste YAML inline editor */}
      {showPasteYaml ? (
        <div className="space-y-2 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={pasteName}
              onChange={(e) => setPasteName(e.target.value)}
              placeholder="Filename (e.g. prod-values.yaml)"
              className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
            <input
              type="text"
              value={pasteKey}
              onChange={(e) => setPasteKey(e.target.value)}
              placeholder="Optional #key (e.g. valuesFile)"
              className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
            />
          </div>
          <textarea
            rows={5}
            value={pasteContent}
            onChange={(e) => setPasteContent(e.target.value)}
            placeholder={'image:\n  repository: registry.example.com/api\n  tag: "2.4.1"'}
            className="w-full rounded-md border border-zinc-300 bg-white p-2.5 font-mono text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteYaml(false)}
              className="rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleAddPastedYaml}
              disabled={!pasteContent.trim()}
              className="rounded-md bg-zinc-900 px-3 py-1 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-40"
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
              className="flex flex-wrap items-center gap-2 rounded-md border border-zinc-200 bg-[#F7F7F5] px-3 py-2"
            >
              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-teal-700" />
              <span className="font-mono text-xs font-medium text-zinc-900">{field.filename}</span>
              <span className="text-[11px] tabular-nums text-zinc-500">
                ({field.content.split('\n').length} lines)
              </span>
              <input
                type="text"
                placeholder="Optional #key"
                {...register(`inlineValues.${index}.key`)}
                className="ml-auto w-36 rounded-md border border-zinc-300 bg-white px-2 py-1 font-mono text-[11px] text-zinc-800 focus:border-zinc-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => inlineValuesArray.remove(index)}
                className="rounded border border-zinc-200 bg-white p-1 text-zinc-400 hover:text-red-700"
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
              className="space-y-2 rounded-md border border-zinc-200 bg-[#F7F7F5] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-800">
                  <GitBranch className="h-3.5 w-3.5 text-teal-700" />
                  External Git Values Repo #{idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => gitValuesArray.remove(idx)}
                  aria-label="Remove Git values file"
                  className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  placeholder="https://github.com/org/gitops-repo.git"
                  {...register(`gitValues.${idx}.git_url`)}
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none sm:col-span-2"
                />
                <input
                  type="text"
                  placeholder="Branch / tag (optional)"
                  {...register(`gitValues.${idx}.git_ref`)}
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  placeholder="File path in repo (e.g. envs/prod/values.yaml)"
                  {...register(`gitValues.${idx}.path`)}
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none sm:col-span-2"
                />
                <input
                  type="text"
                  placeholder="#key (optional, e.g. valuesFile)"
                  {...register(`gitValues.${idx}.key`)}
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none"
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
                className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onOpenBrowser(
                    'values',
                    getValues(`values.${index}.value`) || getValues('path'),
                    (p) => setValue(`values.${index}.value`, p),
                  )
                }
                className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                title="Browse server files"
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => valuesArray.remove(index)}
                className="rounded-md border border-zinc-200 p-1.5 text-zinc-400 hover:text-red-700"
                aria-label="Remove values file"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {errors.values ? (
        <p className="text-xs font-medium text-red-700">{errors.values.message}</p>
      ) : null}
    </div>
  );
}
