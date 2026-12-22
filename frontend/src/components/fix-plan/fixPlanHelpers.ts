import type {
  FixPlanResponse,
  FixStepSchema,
  ScanDetailResponse,
  VulnerabilitySchema,
} from '../../api/generated/model';

const FALLBACK_VULNFIXER_URL: string =
  (import.meta.env.VITE_VULNFIXER_URL as string | undefined) || 'http://127.0.0.1:5174';

function encodeHandoffBase64(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildFixerHandoffUrl(
  scanId: string,
  plan: NonNullable<FixPlanResponse['plan']>,
  scan?: ScanDetailResponse,
  vulnfixerUrl?: string | null,
): string {
  const basePayload = {
    name: scan?.target || `scan-${scanId}`,
    repo_url: scan?.request.git_url || '',
    git_ref: scan?.request.git_ref || '',
    local_path: scan?.request.path || '',
    scan_result: scan?.result
      ? {
          root: scan.result.root,
          summary: scan.result.summary,
          findings: scan.result.findings,
        }
      : undefined,
    fix_plan: plan,
  };
  let encoded = encodeHandoffBase64(basePayload);
  if (encoded.length > 30_000 && basePayload.scan_result) {
    encoded = encodeHandoffBase64({
      ...basePayload,
      scan_result: {
        root: basePayload.scan_result.root,
        summary: basePayload.scan_result.summary,
        findings: [],
      },
    });
  }
  const baseUrl = (vulnfixerUrl || FALLBACK_VULNFIXER_URL).replace(/\/+$/, '');
  return `${baseUrl}/#handoff=${encoded}`;
}

export function shortSourceLabel(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host.includes('nvd.nist.gov')) return 'NVD';
    if (host.includes('security-tracker.debian.org')) return 'Debian Tracker';
    if (host.includes('github.com') && u.pathname.includes('/advisories/')) return 'GitHub Advisory';
    if (host.includes('github.com')) return 'GitHub';
    if (host.includes('msrc.microsoft.com')) return 'Microsoft MSRC';
    if (host.includes('access.redhat.com') || host.includes('bugzilla.redhat.com')) return 'Red Hat';
    if (host.includes('ubuntu.com')) return 'Ubuntu Security';
    if (host.includes('alpinelinux.org')) return 'Alpine SecDB';
    if (host.includes('cve.org') || host.includes('cve.mitre.org')) return 'CVE.org';
    return host;
  } catch {
    return 'Source';
  }
}

export function relevantSourcesFor(
  advisories: string[],
  advisoryMap: Map<string, VulnerabilitySchema>,
): { url: string; label: string }[] {
  const seen = new Set<string>();
  const out: { url: string; label: string }[] = [];
  for (const id of advisories) {
    const v = advisoryMap.get(id);
    if (!v?.references) continue;
    for (const ref of v.references) {
      if (!ref.startsWith('http://') && !ref.startsWith('https://')) continue;
      if (seen.has(ref)) continue;
      seen.add(ref);
      out.push({ url: ref, label: shortSourceLabel(ref) });
      if (out.length >= 4) return out;
    }
  }
  return out;
}

export function formatImageSource(src: string): string {
  if (src.startsWith('image:')) {
    const rest = src.slice('image:'.length);
    const [img, path] = rest.split('!', 2);
    return path ? `${img} (${path})` : img;
  }
  return src;
}

export function stepKey(s: FixStepSchema): string {
  return `${s.ecosystem}/${s.name}@${s.current}`;
}

export function upgradeCommandFor(s: FixStepSchema): string {
  const eco = s.ecosystem.toLowerCase();
  if (eco === 'npm') return `npm install ${s.name}@${s.target}`;
  if (eco === 'pypi') return `pip install "${s.name}==${s.target}"`;
  if (eco === 'nuget') return `dotnet add package ${s.name} --version ${s.target}`;
  if (eco === 'go') return `go get ${s.name}@v${s.target.replace(/^v/, '')}`;
  if (eco === 'crates.io' || eco === 'cargo') return `cargo update -p ${s.name} --precise ${s.target}`;
  if (eco === 'rubygems') return `bundle update ${s.name}`;
  return `# Upgrade ${s.ecosystem} ${s.name}: ${s.current} -> ${s.target}`;
}
