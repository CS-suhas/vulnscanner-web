import { AlertTriangle, CheckCircle2, Loader2, OctagonX, Terminal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ProgressEventSchema, ScanDetailResponse } from '../api/generated/model';
import { scanEventsUrl } from '../api/mutator';

interface LiveProgressProps {
  scan: ScanDetailResponse;
  onScanFinished: () => void;
  onCancel: () => void;
  isCancelling: boolean;
}

export function LiveProgress({ scan, onScanFinished, onCancel, isCancelling }: LiveProgressProps) {
  const [events, setEvents] = useState<ProgressEventSchema[]>(scan.events ?? []);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setEvents(scan.events ?? []);
  }, [scan.id]);

  useEffect(() => {
    const source = new EventSource(scanEventsUrl(scan.id));

    source.addEventListener('progress', (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as ProgressEventSchema;
        setEvents((prev) => {
          if (prev.some((e) => e.seq === parsed.seq)) return prev;
          return [...prev, parsed];
        });
      } catch {
        // Ignore malformed chunks
      }
    });

    source.addEventListener('done', () => {
      source.close();
      onScanFinished();
    });

    source.onerror = () => {
      // EventSource automatically reconnects; if backend closed after completion, refresh state
      if (source.readyState === EventSource.CLOSED) {
        onScanFinished();
      }
    };

    return () => {
      source.close();
    };
  }, [scan.id, onScanFinished]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [events.length]);

  const latestWithTotal = [...events].reverse().find((e) => (e.total ?? 0) > 0);
  const progressPct =
    latestWithTotal && (latestWithTotal.total ?? 0) > 0
      ? Math.min(100, Math.round(((latestWithTotal.current ?? 0) / (latestWithTotal.total ?? 1)) * 100))
      : null;

  const latestPhase = [...events].reverse().find((e) => e.kind === 'phase');

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-zinc-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-700" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">Scanning in progress</h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                {latestPhase ? latestPhase.message : 'Initializing scanner and inspecting target...'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isCancelling}
            className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50"
          >
            <OctagonX className="h-3.5 w-3.5" />
            {isCancelling ? 'Cancelling...' : 'Cancel Scan'}
          </button>
        </div>

        {progressPct !== null && latestWithTotal ? (
          <div className="mt-4">
            <div className="mb-1.5 flex justify-between text-xs text-zinc-500">
              <span>{latestWithTotal.message}</span>
              <span className="font-mono tabular-nums">
                {latestWithTotal.current}/{latestWithTotal.total} ({progressPct}%)
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
              <div
                className="h-full rounded-full bg-teal-700 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      <section className="overflow-hidden rounded-md border border-zinc-200 bg-zinc-950 text-zinc-100">
        <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-2 text-[11px] font-medium text-zinc-400">
          <Terminal className="h-3.5 w-3.5" />
          <span>Progress Log</span>
          <span className="font-mono text-zinc-500 tabular-nums">({events.length})</span>
        </div>
        <div className="max-h-96 space-y-1.5 overflow-y-auto p-4 font-mono text-xs">
          {events.length === 0 ? (
            <div className="text-zinc-500">Waiting for scanner events...</div>
          ) : (
            events.map((ev) => (
              <div key={ev.seq} className="flex items-start gap-2.5">
                {ev.kind === 'warning' ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : ev.kind === 'phase' ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-400" />
                ) : (
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-600" />
                )}
                <span
                  className={
                    ev.kind === 'warning'
                      ? 'text-amber-300'
                      : ev.kind === 'phase'
                        ? 'font-medium text-white'
                        : 'text-zinc-300'
                  }
                >
                  {ev.message}
                  {ev.total ? (
                    <span className="ml-1.5 tabular-nums text-zinc-500">
                      ({ev.current}/{ev.total})
                    </span>
                  ) : null}
                </span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </section>
    </div>
  );
}
