import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProgressEventSchema } from '../api/generated/model';
import { createScanEventTicket } from '../api/generated/scans/scans';
import { getAuthToken, scanEventsUrl } from '../api/mutator';

export interface UseScanEventsResult {
  events: ProgressEventSchema[];
  latestPhase: ProgressEventSchema | undefined;
  latestWithTotal: ProgressEventSchema | undefined;
  progressPct: number | null;
}

export function useScanEvents(
  scanId: string,
  initialEvents: ProgressEventSchema[] | undefined,
  onScanFinished: () => void,
): UseScanEventsResult {
  const [events, setEvents] = useState<ProgressEventSchema[]>(initialEvents ?? []);
  const onFinishedRef = useRef(onScanFinished);
  onFinishedRef.current = onScanFinished;

  useEffect(() => {
    setEvents(initialEvents ?? []);
    // Reset only when switching to a different scanId; incoming SSE events drive updates afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId]);

  useEffect(() => {
    if (!scanId) return;

    let cancelled = false;
    let source: EventSource | null = null;
    const controller = new AbortController();

    const handleProgress = (event: Event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as ProgressEventSchema;
        setEvents((prev) => {
          if (prev.some((e) => e.seq === parsed.seq)) return prev;
          return [...prev, parsed];
        });
      } catch {
        // Ignore malformed chunks
      }
    };

    const handleDone = () => {
      source?.close();
      onFinishedRef.current();
    };

    async function connect() {
      let ticket: string | undefined;
      if (getAuthToken()) {
        try {
          const resp = await createScanEventTicket(scanId, { signal: controller.signal });
          if (cancelled) return;
          if (resp.status === 200) {
            ticket = resp.data.ticket;
          }
        } catch {
          if (!cancelled) {
            onFinishedRef.current();
          }
          return;
        }
      }

      if (cancelled) return;

      source = new EventSource(scanEventsUrl(scanId, ticket));
      source.addEventListener('progress', handleProgress);
      source.addEventListener('done', handleDone);

      source.onerror = () => {
        // EventSource automatically reconnects; if backend closed after completion, refresh state
        if (source?.readyState === EventSource.CLOSED) {
          onFinishedRef.current();
        }
      };
    }

    void connect();

    return () => {
      cancelled = true;
      controller.abort();
      if (source) {
        source.removeEventListener('progress', handleProgress);
        source.removeEventListener('done', handleDone);
        source.close();
      }
    };
  }, [scanId]);

  const { latestPhase, latestWithTotal, progressPct } = useMemo(() => {
    let phase: ProgressEventSchema | undefined;
    let withTotal: ProgressEventSchema | undefined;

    for (let i = events.length - 1; i >= 0; i -= 1) {
      const ev = events[i];
      if (!phase && ev.kind === 'phase') phase = ev;
      if (!withTotal && (ev.total ?? 0) > 0) withTotal = ev;
      if (phase && withTotal) break;
    }

    const pct =
      withTotal && (withTotal.total ?? 0) > 0
        ? Math.min(100, Math.round(((withTotal.current ?? 0) / (withTotal.total ?? 1)) * 100))
        : null;

    return { latestPhase: phase, latestWithTotal: withTotal, progressPct: pct };
  }, [events]);

  return { events, latestPhase, latestWithTotal, progressPct };
}
