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
    <div className="space-y-5">
      <div className="rounded-xl border border-indigo-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Scanning in progress...</h2>
              <p className="text-xs text-slate-500">
                {latestPhase ? latestPhase.message : 'Initializing scanner and inspecting target...'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isCancelling}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
          >
            <OctagonX className="h-4 w-4" />
            {isCancelling ? 'Cancelling...' : 'Cancel Scan'}
          </button>
        </div>

        {progressPct !== null && latestWithTotal ? (
          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs text-slate-500">
              <span>{latestWithTotal.message}</span>
              <span className="font-mono">
                {latestWithTotal.current}/{latestWithTotal.total} ({progressPct}%)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-slate-100 shadow-xs">
        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-400">
          <Terminal className="h-3.5 w-3.5" />
          <span>Live Progress Log ({events.length} events)</span>
        </div>
        <div className="max-h-96 space-y-1.5 overflow-y-auto p-4 font-mono text-xs">
          {events.length === 0 ? (
            <div className="text-slate-500">Waiting for scanner events...</div>
          ) : (
            events.map((ev) => (
              <div key={ev.seq} className="flex items-start gap-2.5">
                {ev.kind === 'warning' ? (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : ev.kind === 'phase' ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" />
                ) : (
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-600" />
                )}
                <span
                  className={
                    ev.kind === 'warning'
                      ? 'text-amber-300'
                      : ev.kind === 'phase'
                        ? 'font-semibold text-white'
                        : 'text-slate-300'
                  }
                >
                  {ev.message}
                  {ev.total ? <span className="ml-1.5 text-slate-500">({ev.current}/{ev.total})</span> : null}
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
