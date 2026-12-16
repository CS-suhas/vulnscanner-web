import { Check, Copy, Download, Terminal, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ScanCreateRequest } from '../api/generated/model';
import { generateCliCommand, generateConfigYaml } from '../utils/storage';

interface CommandGeneratorModalProps {
  open: boolean;
  request: ScanCreateRequest;
  onClose: () => void;
}

type FormatTab = 'bash' | 'powershell' | 'yaml';

export function CommandGeneratorModal({ open, request, onClose }: CommandGeneratorModalProps) {
  const [tab, setTab] = useState<FormatTab>('bash');
  const [copied, setCopied] = useState(false);

  const content = useMemo(() => {
    if (tab === 'yaml') return generateConfigYaml(request);
    return generateCliCommand(request, tab);
  }, [request, tab]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadYaml = () => {
    const blob = new Blob([content], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '.vulnscanner.yaml';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-[1px]">
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-zinc-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-zinc-600" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">CLI Command &amp; Config</h2>
              <p className="text-xs text-zinc-500">
                Run this scan from your terminal or CI pipeline, or save as <code className="font-mono">.vulnscanner.yaml</code>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-4 border-b border-zinc-200 bg-[#F7F7F5] px-5 pt-2">
          {(
            [
              { id: 'bash', label: 'Bash / Linux / macOS' },
              { id: 'powershell', label: 'PowerShell' },
              { id: 'yaml', label: '.vulnscanner.yaml' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setCopied(false);
              }}
              className={`border-b-2 pb-2 text-xs font-medium transition ${
                tab === t.id
                  ? 'border-zinc-900 text-zinc-900'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-5">
          <pre className="max-h-72 overflow-auto rounded-md bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-100">
            {content}
          </pre>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-200 bg-[#F7F7F5] px-5 py-3">
          {tab === 'yaml' ? (
            <button
              type="button"
              onClick={handleDownloadYaml}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download .vulnscanner.yaml
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
    </div>
  );
}
