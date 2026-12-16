import type { InspectionResponse, ScanCreateRequest } from '../api/generated/model';

export type AppRoute =
  | { kind: 'new' }
  | { kind: 'scan'; scanId: string; plan: boolean }
  | { kind: 'inspect' };

const LAST_INSPECTION_KEY = 'vulnscanner.lastInspection.v1';

export function parseRoute(pathname: string = window.location.pathname): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/inspect') {
    return { kind: 'inspect' };
  }
  const planMatch = /^\/scans\/([^/]+)\/plan$/.exec(clean);
  if (planMatch) {
    return { kind: 'scan', scanId: decodeURIComponent(planMatch[1]), plan: true };
  }
  const scanMatch = /^\/scans\/([^/]+)$/.exec(clean);
  if (scanMatch) {
    return { kind: 'scan', scanId: decodeURIComponent(scanMatch[1]), plan: false };
  }
  return { kind: 'new' };
}

export function routeToPath(route: AppRoute): string {
  if (route.kind === 'inspect') return '/inspect';
  if (route.kind === 'scan') {
    const id = encodeURIComponent(route.scanId);
    return route.plan ? `/scans/${id}/plan` : `/scans/${id}`;
  }
  return '/';
}

export function navigatePath(
  path: string,
  options?: { replace?: boolean; preserveSearch?: boolean },
): void {
  const search = options?.preserveSearch ? window.location.search : '';
  const target = `${path}${search}`;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === target) return;
  if (options?.replace) {
    window.history.replaceState(null, '', target);
  } else {
    window.history.pushState(null, '', target);
  }
}

export function readSearchParams(): URLSearchParams {
  return new URLSearchParams(window.location.search);
}

export function readGuideParam(): { open: boolean; topicId: string | null } {
  const raw = new URLSearchParams(window.location.search).get('guide');
  if (raw === null) {
    return { open: false, topicId: null };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '1' || trimmed === 'true') {
    return { open: true, topicId: null };
  }
  return { open: true, topicId: trimmed };
}

export function setGuideParam(
  topicId: string | null,
  options?: { replace?: boolean },
): void {
  const params = new URLSearchParams(window.location.search);
  const prev = params.get('guide');
  const nextVal = topicId === null ? null : topicId.trim() || '1';

  if (nextVal === null) {
    if (prev === null) return;
    params.delete('guide');
  } else {
    if (prev === nextVal) return;
    params.set('guide', nextVal);
  }

  const qs = params.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  if (options?.replace) {
    window.history.replaceState(null, '', nextUrl);
  } else {
    window.history.pushState(null, '', nextUrl);
  }
}

export function updateSearchParams(updates: Record<string, string | null | undefined>): void {
  const params = new URLSearchParams(window.location.search);
  let changed = false;
  for (const [k, v] of Object.entries(updates)) {
    const trimmed = v?.trim() ?? '';
    const prev = params.get(k);
    if (!trimmed) {
      if (prev !== null) {
        params.delete(k);
        changed = true;
      }
    } else if (prev !== trimmed) {
      params.set(k, trimmed);
      changed = true;
    }
  }
  if (!changed) return;
  const qs = params.toString();
  const next = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, '', next);
}

export function saveLastInspection(data: InspectionResponse, request: ScanCreateRequest): void {
  try {
    window.sessionStorage.setItem(LAST_INSPECTION_KEY, JSON.stringify({ data, request }));
  } catch {
    // Ignore storage errors
  }
}

export function loadLastInspection(): { data: InspectionResponse; request: ScanCreateRequest } | null {
  try {
    const raw = window.sessionStorage.getItem(LAST_INSPECTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data?: InspectionResponse; request?: ScanCreateRequest };
    if (parsed?.data && parsed?.request) {
      return { data: parsed.data, request: parsed.request };
    }
    return null;
  } catch {
    return null;
  }
}
