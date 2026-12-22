import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Clock,
  Loader2,
  Pencil,
  Play,
  Plus,
  Shield,
  ShieldAlert,
  Tag,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  HealthResponse,
  SavedScanResponse,
  ScanCreateRequest,
  ScanSummaryItem,
} from '../api/generated/model';
import type { RecentScanEntry } from '../utils/storage';

interface SidebarProps {
  health?: HealthResponse;
  healthError: boolean;
  scans: ScanSummaryItem[];
  savedScans: SavedScanResponse[];
  recentScans: RecentScanEntry[];
  selectedScanId: string | null;
  isStartingScan: boolean;
  onNewScan: () => void;
  onSelectScan: (scanId: string) => void;
  onDeleteScan: (scanId: string) => void;
  onLoadRequest: (req: ScanCreateRequest) => void;
  onRunRequest: (req: ScanCreateRequest) => void;
  onDeleteSavedScan: (savedId: string) => void;
  onRemoveRecentScan: (recentId: string) => void;
}

export function Sidebar({
  health,
  healthError,
  scans,
  savedScans,
  recentScans,
  selectedScanId,
  isStartingScan,
  onNewScan,
  onSelectScan,
  onDeleteScan,
  onLoadRequest,
  onRunRequest,
  onDeleteSavedScan,
  onRemoveRecentScan,
}: SidebarProps) {
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-zinc-200 bg-[#F2F2EE]">
      <div className="flex h-12 items-center justify-between border-b border-zinc-200 px-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-zinc-900" strokeWidth={2.25} />
          <span className="text-sm font-semibold tracking-tight text-zinc-900">VulnScanner</span>
        </div>
        <span className="font-mono text-[10px] text-zinc-500">
          {health ? `v${health.vulnscanner_version}` : '...'}
        </span>
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={onNewScan}
          className="flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800"
        >
          <Plus className="h-3.5 w-3.5" />
          New Scan
        </button>
      </div>

      <div className="px-4 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
        Session Scans <span className="tabular-nums text-zinc-400">({scans.length})</span>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">
        {scans.length === 0 ? (
          <div className="px-2 py-5 text-center text-xs text-zinc-400">
            No scans in this session yet.
          </div>
        ) : (
          scans.map((item) => (
            <ScanHistoryItem
              key={item.id}
              item={item}
              selected={selectedScanId === item.id}
              onSelect={() => onSelectScan(item.id)}
              onDelete={() => onDeleteScan(item.id)}
            />
          ))
        )}

        {savedScans.length > 0 ? (
          <div className="mt-4 border-t border-zinc-200/80 pt-3">
            <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              <Bookmark className="h-3 w-3 text-teal-700" />
              Saved <span className="tabular-nums text-zinc-400">({savedScans.length})</span>
            </div>
            <div className="space-y-0.5">
              {savedScans.map((entry) => (
                <div
                  key={entry.id}
                  className="group flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-zinc-700 hover:bg-zinc-200/60"
                >
                  <button
                    type="button"
                    onClick={() => onLoadRequest(entry.request)}
                    title={`Load "${entry.name}" in form`}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-medium text-zinc-900">{entry.name}</div>
                    <div className="text-[10px] capitalize text-zinc-500">
                      {entry.kind}
                      {entry.request.stage ? ` · ${entry.request.stage}` : ''}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunRequest(entry.request)}
                    disabled={isStartingScan}
                    title={`Run "${entry.name}" now`}
                    className="inline-flex rounded p-1 text-zinc-600 hover:bg-zinc-300/70 hover:text-zinc-900 disabled:opacity-40"
                  >
                    <Play className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onLoadRequest(entry.request)}
                    title="Edit in form"
                    className="hidden rounded p-1 text-zinc-400 hover:bg-zinc-300/70 hover:text-zinc-800 group-hover:inline-flex"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSavedScan(entry.id)}
                    title="Delete saved scan"
                    className="hidden rounded p-1 text-zinc-400 hover:bg-zinc-300/70 hover:text-red-700 group-hover:inline-flex"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {recentScans.length > 0 ? (
          <div className="mt-4 border-t border-zinc-200/80 pt-3">
            <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              <Clock className="h-3 w-3 text-zinc-400" />
              Recent Targets
            </div>
            <div className="space-y-0.5">
              {recentScans.map((entry) => (
                <div
                  key={entry.id}
                  className="group flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-zinc-600 hover:bg-zinc-200/60"
                >
                  <button
                    type="button"
                    onClick={() => onLoadRequest(entry.request)}
                    title={entry.label}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-mono text-[11px] font-medium text-zinc-800">
                      {entry.label}
                    </div>
                    <div className="text-[10px] capitalize text-zinc-500">
                      {entry.request.kind}
                      {entry.request.stage ? ` · ${entry.request.stage}` : ''}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRecentScan(entry.id)}
                    title="Remove from recent"
                    className="hidden rounded p-1 text-zinc-400 hover:bg-zinc-300/70 hover:text-red-700 group-hover:inline-flex"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </nav>

      <div className="border-t border-zinc-200 px-4 py-2.5 text-[11px] text-zinc-500">
        <div className="flex items-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              healthError ? 'bg-red-600' : health ? 'bg-emerald-600' : 'bg-amber-500'
            }`}
          />
          <span>{healthError ? 'API unreachable' : health ? 'Connected' : 'Connecting...'}</span>
        </div>
      </div>
    </aside>
  );
}

function ScanHistoryItem({
  item,
  selected,
  onSelect,
  onDelete,
}: {
  item: ScanSummaryItem;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={`group flex w-full items-start gap-1 rounded-md border px-2 py-1.5 transition ${
        selected
          ? 'border-zinc-300 bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
          : 'border-transparent text-zinc-700 hover:bg-zinc-200/60'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-start gap-2 text-left"
      >
        <div className="mt-0.5 shrink-0">
          {item.status === 'running' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700" />
          ) : item.status === 'needs_tags' || item.status === 'needs_values' ? (
            <Tag className="h-3.5 w-3.5 text-amber-600" />
          ) : item.status === 'failed' ? (
            <XCircle className="h-3.5 w-3.5 text-red-700" />
          ) : item.status === 'cancelled' ? (
            <AlertTriangle className="h-3.5 w-3.5 text-zinc-400" />
          ) : item.gate_failed ? (
            <ShieldAlert className="h-3.5 w-3.5 text-red-700" />
          ) : (item.unchecked_count ?? 0) > 0 ? (
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-[11px] font-medium">{item.target || item.id}</div>
          <div className="mt-0.5 flex items-center gap-1 text-[10px] tabular-nums text-zinc-500">
            <span className="capitalize">{item.kind}</span>
            {item.status === 'done' &&
            item.findings_count !== null &&
            item.findings_count !== undefined ? (
              <>
                <span>·</span>
                <span>
                  {item.findings_count} finding{item.findings_count === 1 ? '' : 's'}
                </span>
              </>
            ) : (
              <>
                <span>·</span>
                <span className="capitalize">{item.status.replace('_', ' ')}</span>
              </>
            )}
          </div>
        </div>
      </button>

      {item.status !== 'running' ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          title="Delete scan"
          className="mt-0.5 hidden shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-200 hover:text-red-700 group-hover:inline-flex"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  );
}
