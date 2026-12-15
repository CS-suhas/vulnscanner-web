import type { ScanCreateRequest } from '../api/generated/model';

const REMEMBERED_VALUES_KEY = 'vulnscanner.rememberedValues.v1';
const RECENT_SCANS_KEY = 'vulnscanner.recentScans.v1';
const SAVED_SCANS_KEY = 'vulnscanner.savedScans.v1';

export interface RememberedHelmValues {
  subst: Record<string, string>;
  sets: Record<string, string>;
}

export interface RecentScanEntry {
  id: string;
  label: string;
  kind: NonNullable<ScanCreateRequest['kind']>;
  savedAt: string;
  request: ScanCreateRequest;
}

export interface SavedScanEntry {
  id: string;
  name: string;
  kind: NonNullable<ScanCreateRequest['kind']>;
  savedAt: string;
  updatedAt: string;
  request: ScanCreateRequest;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or private-mode storage errors
  }
}

export function targetKeyFromRequest(req?: ScanCreateRequest | null): string {
  if (!req) return '';
  if (req.kind === 'image') return `image:${req.ref ?? ''}`;
  if (req.git_url) return `${req.kind}:${req.git_url}@${req.git_ref ?? ''}:${req.path ?? ''}`;
  return `${req.kind}:${req.path || req.chart || ''}`;
}

export function loadRememberedValues(targetKey: string): RememberedHelmValues {
  if (!targetKey) return { subst: {}, sets: {} };
  const all = readJson<Record<string, RememberedHelmValues>>(REMEMBERED_VALUES_KEY, {});
  return all[targetKey] ?? { subst: {}, sets: {} };
}

export function saveRememberedValues(
  targetKey: string,
  subst: Record<string, string>,
  sets: Record<string, string>,
): void {
  if (!targetKey) return;
  const all = readJson<Record<string, RememberedHelmValues>>(REMEMBERED_VALUES_KEY, {});
  const prev = all[targetKey] ?? { subst: {}, sets: {} };
  const mergedSubst = { ...prev.subst };
  for (const [k, v] of Object.entries(subst)) {
    if (k.trim() && v.trim()) mergedSubst[k.trim()] = v.trim();
  }
  const mergedSets = { ...prev.sets };
  for (const [k, v] of Object.entries(sets)) {
    if (k.trim() && v.trim()) mergedSets[k.trim()] = v.trim();
  }
  all[targetKey] = { subst: mergedSubst, sets: mergedSets };
  const keys = Object.keys(all);
  if (keys.length > 40) {
    for (const old of keys.slice(0, keys.length - 40)) {
      delete all[old];
    }
  }
  writeJson(REMEMBERED_VALUES_KEY, all);
}

export function loadRecentScans(): RecentScanEntry[] {
  return readJson<RecentScanEntry[]>(RECENT_SCANS_KEY, []);
}

export function saveRecentScan(req: ScanCreateRequest): RecentScanEntry[] {
  const kind = req.kind ?? 'repository';
  const label =
    kind === 'image'
      ? req.ref || 'image'
      : req.git_url
        ? `${req.git_url}${req.path ? ` (${req.path})` : ''}`
        : req.path || req.chart || kind;
  const key = targetKeyFromRequest(req);
  const existing = loadRecentScans().filter((e) => targetKeyFromRequest(e.request) !== key);
  const compactReq: ScanCreateRequest = {
    ...req,
    inline_values: (req.inline_values ?? []).filter((iv) => iv.content.length < 32_000),
  };
  const next: RecentScanEntry[] = [
    {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      kind,
      savedAt: new Date().toISOString(),
      request: compactReq,
    },
    ...existing,
  ].slice(0, 12);
  writeJson(RECENT_SCANS_KEY, next);
  return next;
}

export function removeRecentScan(id: string): RecentScanEntry[] {
  const next = loadRecentScans().filter((e) => e.id !== id);
  writeJson(RECENT_SCANS_KEY, next);
  return next;
}

export function defaultScanName(req: ScanCreateRequest): string {
  const kind = req.kind ?? 'repository';
  let base =
    kind === 'image'
      ? req.ref || 'Container Image'
      : req.git_url
        ? req.git_url.replace(/\.git$/, '').split('/').filter(Boolean).pop() || req.git_url
        : req.path
          ? req.path.split(/[\\/]/).filter(Boolean).pop() || req.path
          : req.chart || kind;
  if (req.path && req.git_url) {
    const sub = req.path.split(/[\\/]/).filter(Boolean).pop();
    if (sub && sub !== base) base = `${base}/${sub}`;
  }
  if (req.stage) {
    base = `${base} (${req.stage})`;
  }
  return base;
}

export function loadSavedScans(): SavedScanEntry[] {
  return readJson<SavedScanEntry[]>(SAVED_SCANS_KEY, []);
}

export function saveNamedScan(
  name: string,
  req: ScanCreateRequest,
  existingId?: string,
): SavedScanEntry[] {
  const trimmed = name.trim() || defaultScanName(req);
  const kind = req.kind ?? 'repository';
  const now = new Date().toISOString();
  const compactReq: ScanCreateRequest = {
    ...req,
    inline_values: (req.inline_values ?? []).filter((iv) => iv.content.length < 64_000),
  };
  const current = loadSavedScans();
  const matchIdx = existingId
    ? current.findIndex((e) => e.id === existingId)
    : current.findIndex((e) => e.name.toLowerCase() === trimmed.toLowerCase());

  let next: SavedScanEntry[];
  if (matchIdx >= 0) {
    const prev = current[matchIdx];
    const updated: SavedScanEntry = {
      ...prev,
      name: trimmed,
      kind,
      updatedAt: now,
      request: compactReq,
    };
    next = [updated, ...current.filter((_, i) => i !== matchIdx)];
  } else {
    const created: SavedScanEntry = {
      id: `saved-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmed,
      kind,
      savedAt: now,
      updatedAt: now,
      request: compactReq,
    };
    next = [created, ...current].slice(0, 50);
  }
  writeJson(SAVED_SCANS_KEY, next);
  return next;
}

export function deleteSavedScan(id: string): SavedScanEntry[] {
  const next = loadSavedScans().filter((e) => e.id !== id);
  writeJson(SAVED_SCANS_KEY, next);
  return next;
}

function quoteShell(arg: string, shell: 'bash' | 'powershell'): string {
  if (/^[a-zA-Z0-9._/:=@#,-]+$/.test(arg)) return arg;
  if (shell === 'powershell') {
    return `'${arg.replace(/'/g, "''")}'`;
  }
  return `'${arg.replace(/'/g, "'\\''")}'`;
}

export function generateCliCommand(req: ScanCreateRequest, shell: 'bash' | 'powershell'): string {
  const parts: string[] = ['vulnscanner'];
  const kind = req.kind ?? 'repository';

  if (kind === 'image') {
    parts.push('image', quoteShell(req.ref || '<image:tag>', shell));
  } else if (kind === 'stack') {
    parts.push('stack');
    if (req.path && !req.git_url) {
      parts.push(quoteShell(req.path, shell));
    } else if (req.git_url) {
      parts.push(quoteShell(req.path || '.', shell));
    }
    if (req.chart) parts.push('--chart', quoteShell(req.chart, shell));
    if (req.version) parts.push('--version', quoteShell(req.version, shell));
    if (req.stage) parts.push('--stage', quoteShell(req.stage, shell));
    for (const v of req.values ?? []) {
      parts.push('-f', quoteShell(v, shell));
    }
    for (const gv of req.git_values ?? []) {
      const refPart = gv.git_ref ? `@${gv.git_ref}` : '';
      const keyPart = gv.key ? `#${gv.key}` : '';
      parts.push('-f', quoteShell(`${gv.git_url}${refPart}:${gv.path}${keyPart}`, shell));
    }
    for (const iv of req.inline_values ?? []) {
      const fname = iv.filename || 'values.yaml';
      const spec = iv.key ? `${fname}#${iv.key}` : fname;
      parts.push('-f', quoteShell(spec, shell));
    }
    for (const [k, v] of Object.entries(req.sets ?? {})) {
      parts.push('--set', quoteShell(`${k}=${v}`, shell));
    }
    for (const [k, v] of Object.entries(req.subst ?? {})) {
      parts.push('--subst', quoteShell(`${k}=${v}`, shell));
    }
    if (req.no_repo) parts.push('--no-repo');
    for (const img of req.extra_images ?? []) {
      parts.push('--image', quoteShell(img, shell));
    }
  } else {
    parts.push('scan', quoteShell(req.path || '.', shell));
    if (req.no_images) parts.push('--no-images');
    for (const img of req.extra_images ?? []) {
      parts.push('--image', quoteShell(img, shell));
    }
  }

  if (req.config_file) parts.push('--config', quoteShell(req.config_file, shell));
  if (req.fail_on) parts.push('--fail-on', req.fail_on);
  if (req.fail_on_unchecked) parts.push('--fail-on-unchecked');

  const cont = shell === 'powershell' ? ' `\n  ' : ' \\\n  ';
  if (parts.length <= 4) return parts.join(' ');
  const [cmd, sub, ...rest] = parts;
  const lines: string[] = [`${cmd} ${sub}`];
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token.startsWith('-') && i + 1 < rest.length && !rest[i + 1].startsWith('-')) {
      lines.push(`${token} ${rest[i + 1]}`);
      i++;
    } else {
      lines.push(token);
    }
  }
  return lines.join(cont);
}

export function generateConfigYaml(req: ScanCreateRequest): string {
  const lines: string[] = ['# .vulnscanner.yaml — place in your repository root'];
  if (req.fail_on) {
    lines.push(`failOn: ${req.fail_on}`);
  }
  if (req.fail_on_unchecked) {
    lines.push('failOnUnchecked: true');
  }
  if (req.kind === 'stack') {
    const hasValues = (req.values ?? []).length > 0 || (req.inline_values ?? []).length > 0;
    const hasSets = Object.keys(req.sets ?? {}).length > 0;
    const hasSubst = Object.keys(req.subst ?? {}).length > 0;
    if (hasValues || hasSets || hasSubst) {
      lines.push('stack:');
      if (hasValues) {
        lines.push('  values:');
        for (const v of req.values ?? []) {
          lines.push(`    - ${JSON.stringify(v)}`);
        }
        for (const iv of req.inline_values ?? []) {
          const spec = iv.key ? `${iv.filename}#${iv.key}` : iv.filename;
          lines.push(`    - ${JSON.stringify(spec)}`);
        }
      }
      if (hasSets) {
        lines.push('  set:');
        for (const [k, v] of Object.entries(req.sets ?? {})) {
          lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
        }
      }
      if (hasSubst) {
        lines.push('  subst:');
        for (const [k, v] of Object.entries(req.subst ?? {})) {
          lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
        }
      }
    }
  }
  if (lines.length === 1) {
    lines.push('# failOn: high');
    lines.push('# failOnUnchecked: false');
    lines.push('# ignore: []');
  }
  return `${lines.join('\n')}\n`;
}
