export type DocCategory =
  | 'Getting Started'
  | 'Targets & Scanning'
  | 'Helm & GitOps'
  | 'Triage & Remediation'
  | 'Automation & CI'
  | 'Troubleshooting';

export const DOC_CATEGORIES: readonly DocCategory[] = [
  'Getting Started',
  'Targets & Scanning',
  'Helm & GitOps',
  'Triage & Remediation',
  'Automation & CI',
  'Troubleshooting',
] as const;

export interface DocExample {
  label: string;
  code: string;
  language?: 'bash' | 'yaml' | 'json' | 'text';
}

export interface DocTopic {
  id: string;
  title: string;
  category: DocCategory;
  summary: string;
  whenToUse?: string;
  points: string[];
  examples?: DocExample[];
  tip?: string;
}

export const DOC_TOPICS: DocTopic[] = [
  {
    id: 'overview',
    title: 'Quick Start',
    category: 'Getting Started',
    summary: 'Scan a repository, container image, or Helm stack against OSV in under a minute.',
    points: [
      'Choose a target type in New Scan: Repository, Container Image, or Helm Stack.',
      'For Helm stacks, run Inspect Stack first to verify image tags, placeholders, and registry access.',
      'Click Start Scan to stream progress live, then triage findings, generate a Fix Plan, or export reports.',
      'Every advisory is matched against OSV (Open Source Vulnerabilities) with fixed versions where available.',
    ],
    examples: [
      {
        label: 'Scan a local repo from CLI',
        language: 'bash',
        code: 'vulnscanner scan ./my-service --fail-on high',
      },
    ],
    tip: 'Click any "?" icon next to a field or panel anywhere in the app to jump directly to its guide section.',
  },
  {
    id: 'scan-kinds',
    title: 'Choosing a Scan Target',
    category: 'Getting Started',
    summary: 'Pick the scan mode that matches what you are shipping.',
    points: [
      'Repository: Scans lockfiles and dependency manifests (npm, Python, Go, NuGet, Maven, Cargo, etc.) plus any base/runtime images referenced in Dockerfiles.',
      'Container Image: Inspects a single image reference (tag or @sha256 digest) for both OS packages and language dependencies.',
      'Helm Stack: Renders a Helm chart with your environment values, resolves every workload image, and scans the entire deployed stack together.',
    ],
    examples: [
      {
        label: 'Repository vs. Image vs. Helm Stack',
        language: 'bash',
        code: [
          'vulnscanner scan ./service-repo',
          'vulnscanner image ghcr.io/org/api:2.4.1',
          'vulnscanner stack ./charts/app -f values/prod.yaml',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'paths-workspace',
    title: 'Local Paths & Docker Workspace',
    category: 'Getting Started',
    summary: 'How filesystem paths resolve when running in Docker Compose vs. directly on your host.',
    points: [
      'In Docker Compose, your host workspace folder is mounted inside the backend container at `/workspace`.',
      'Prefix local repo folders, Helm charts, values files, and config paths with `/workspace/...` when running via Docker.',
      'When running the backend natively without Docker, use standard relative or absolute host paths.',
    ],
    examples: [
      {
        label: 'Docker Compose container path',
        language: 'text',
        code: '/workspace/my-service',
      },
      {
        label: 'Native Windows / macOS / Linux paths',
        language: 'text',
        code: 'C:\\Projects\\my-service\n/Users/dev/projects/my-service',
      },
    ],
  },
  {
    id: 'git-repos',
    title: 'Repository & Lockfile Scanning',
    category: 'Targets & Scanning',
    summary: 'Scan local folders or clone remote Git repositories without manual setup.',
    whenToUse: 'Use for application source repositories, monorepo services, and PR checks.',
    points: [
      'Supports HTTP, HTTPS, and SSH Git URLs (GitHub, GitLab, Azure DevOps, or self-hosted Git).',
      'Runs a shallow single-branch clone (`git clone --depth 1`) into a temp directory and cleans up automatically.',
      'Use Branch / Tag to pin a ref, and Subfolder to scope a scan to one service inside a monorepo.',
      'Automatically discovers lockfiles (package-lock.json, pnpm-lock.yaml, yarn.lock, poetry.lock, requirements.txt, go.mod, packages.lock.json, Cargo.lock, pom.xml) and Dockerfile images.',
      'Pass `--no-images` to skip Dockerfile image scanning, or `--image <ref>` to include extra images.',
    ],
    examples: [
      {
        label: 'Git URL with branch and monorepo subfolder',
        language: 'text',
        code: [
          'Git URL:   https://github.com/org/platform.git',
          'Ref:       release/2.4',
          'Subfolder: services/billing',
        ].join('\n'),
      },
      {
        label: 'Skip Dockerfile images from CLI',
        language: 'bash',
        code: 'vulnscanner scan ./services/billing --no-images',
      },
    ],
    tip: 'In Docker Compose, Git URLs pointing to `http://127.0.0.1:...` or `http://localhost:...` are automatically routed to `host.docker.internal`.',
  },
  {
    id: 'container-images',
    title: 'Container Image Scanning',
    category: 'Targets & Scanning',
    summary: 'Scan published or private OCI images by tag or immutable digest.',
    whenToUse: 'Use to audit a built container before promotion or investigate a specific deployed image.',
    points: [
      'Accepts any standard OCI reference: `registry/repo:tag` or pinned `registry/repo@sha256:...`.',
      'Pulls image layers via skopeo or Docker and checks both OS packages (Alpine, Debian, Ubuntu, RHEL) and embedded language packages.',
      'Private registries use your Docker credentials (`~/.docker/config.json`).',
    ],
    examples: [
      {
        label: 'Scan by tag or immutable digest',
        language: 'bash',
        code: [
          'vulnscanner image ghcr.io/org/api:2.4.1',
          'vulnscanner image ghcr.io/org/api@sha256:9f86d081884c7d659a2feaa0c55ad015',
        ].join('\n'),
      },
      {
        label: 'Authenticate to a private registry first',
        language: 'bash',
        code: 'docker login registry.example.com',
      },
    ],
    tip: 'Prefer `@sha256:...` digests when auditing production workloads so mutable tags cannot drift between scan and deploy.',
  },
  {
    id: 'helm-values',
    title: 'Helm Stacks, GitOps & Values Files',
    category: 'Helm & GitOps',
    summary: 'Render local, Git-hosted, or OCI Helm charts with environment-specific values.',
    whenToUse: 'Use to scan every container image deployed by a Helm release or GitOps stage.',
    points: [
      'Supports local chart folders, Git repositories containing a chart, and OCI/Helm repo charts (`--chart` + `--version`).',
      'Pass one or more values files just like `helm template -f`; later files override earlier ones.',
      'Append `#key.path` to a values file path to extract a nested subtree from a GitOps manifest (e.g. Argo CD or Flux HelmRelease).',
      'For multi-stage GitOps repos, select a deployment stage (`--stage`) to auto-resolve that environment’s chart and values.',
    ],
    examples: [
      {
        label: 'Standard values file & nested GitOps key',
        language: 'text',
        code: [
          '/workspace/deploy/prod-values.yaml',
          '/workspace/gitops/release.yaml#spec.values',
        ].join('\n'),
      },
      {
        label: 'Scan a Helm stack from CLI',
        language: 'bash',
        code: [
          'vulnscanner stack ./charts/platform \\',
          '  -f values/base.yaml \\',
          '  -f gitops/prod-release.yaml#spec.values \\',
          '  --fail-on high',
        ].join('\n'),
      },
    ],
    tip: 'When scanning a Helm stack from a Git repo, relative values paths like `values/prod.yaml` resolve from the cloned repo root.',
  },
  {
    id: 'helm-sets',
    title: 'Image Tags & --set Overrides',
    category: 'Helm & GitOps',
    summary: 'Supply deployed image tags or override chart values explicitly.',
    points: [
      'VulnScanner never assumes a chart’s `appVersion` is the deployed image tag — guessing tags often scans the wrong build.',
      'If a rendered workload image has no tag, the scan pauses and prompts you for the deployed tag with recent registry tags suggested.',
      'Provide `--set key=value` overrides up front to avoid interactive prompts in repeatable scans or CI.',
    ],
    examples: [
      {
        label: 'Override image tags and feature flags',
        language: 'bash',
        code: [
          'vulnscanner stack ./charts/app \\',
          '  --set api.image.tag=2.4.1 \\',
          '  --set worker.image.tag=2.4.1 \\',
          '  --set redis.enabled=true',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'helm-subst',
    title: 'Deploy-Time Placeholders (--subst)',
    category: 'Helm & GitOps',
    summary: 'Resolve CI/CD template tokens like registry hostnames before pulling images.',
    whenToUse: 'Use when charts or values files contain pipeline tokens such as `${registry}` or `$(acrName)`.',
    points: [
      'Replaces unresolved placeholder tokens in rendered image references before registry pulls begin.',
      'Pass each token as `name=value` in the Substitutions list or with `--subst` on the CLI.',
      'Run Inspect Stack first to auto-detect every unresolved placeholder in your chart.',
    ],
    examples: [
      {
        label: 'Substitute registry and tag placeholders',
        language: 'bash',
        code: [
          'vulnscanner stack ./charts/app \\',
          '  -f values/prod.yaml \\',
          '  --subst myRegistry=registry.example.com \\',
          '  --subst imageTag=2.4.1',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'inspect-stack',
    title: 'Dry-Run Stack Inspection',
    category: 'Helm & GitOps',
    summary: 'Pre-flight check that verifies every Helm workload image is pullable before scanning.',
    whenToUse: 'Run before your first scan of a Helm chart or whenever values/registries change.',
    points: [
      'Renders the chart, lists every discovered workload and image, and flags missing tags or unresolved placeholders.',
      'Checks registry reachability and authentication without downloading full image layers.',
      'Fill in any missing tags or substitutions directly in the inspection view, then re-inspect or start the full scan.',
    ],
    tip: 'Inspection does not check vulnerabilities — an image marked "Ready" only means it can be pulled.',
  },
  {
    id: 'unchecked-targets',
    title: 'Unchecked Targets & Warnings',
    category: 'Triage & Remediation',
    summary: 'Why zero findings with unchecked targets is never a clean bill of health.',
    points: [
      'Any image, workload, or ecosystem that could not be analyzed (auth failure, unreachable registry, missing tool, or render error) is listed under Not Checked.',
      'Zero findings on an unchecked target means "not inspected", not "safe".',
      'Enable `--fail-on-unchecked` in CI so incomplete scans fail the pipeline instead of passing silently.',
    ],
    examples: [
      {
        label: 'Fail CI if any target is skipped',
        language: 'bash',
        code: 'vulnscanner stack ./charts/app --fail-on high --fail-on-unchecked',
      },
    ],
    tip: 'Each Not Checked item includes a concrete remediation hint (such as running `docker login` or supplying a missing tag).',
  },
  {
    id: 'fix-plan',
    title: 'Fix Plan & Automated Remediation',
    category: 'Triage & Remediation',
    summary: 'Compute minimal OSV-verified patch and minor upgrades and export Renovate rules.',
    whenToUse: 'Open Fix Plan on any completed scan to turn findings into actionable dependency updates.',
    points: [
      'Finds the smallest patch or minor version bump for each vulnerable package that resolves the reported advisories.',
      'Re-checks every candidate target version against OSV so upgrades do not introduce new known CVEs.',
      'Lists major-version bumps and OS/base-image advisories under Not Planned with manual next steps.',
      'Exports directly to `renovate.json` (ready for automated PRs), Markdown, or JSON.',
    ],
    examples: [
      {
        label: 'Example exported renovate.json rule',
        language: 'json',
        code: [
          '{',
          '  "$schema": "https://docs.renovatebot.com/renovate-schema.json",',
          '  "packageRules": [',
          '    {',
          '      "matchPackageNames": ["axios"],',
          '      "allowedVersions": ">=1.7.4 <2.0.0"',
          '    }',
          '  ]',
          '}',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'reports',
    title: 'Reports & SBOM Exports',
    category: 'Triage & Remediation',
    summary: 'Download scan outputs for humans, code scanning platforms, and compliance.',
    points: [
      'JSON: Complete machine-readable report including summary counts, findings, ignored advisories, and gate status.',
      'Markdown: Concise summary formatted for PR comments, release notes, or tickets.',
      'SARIF: Static analysis format accepted by GitHub Code Scanning and Azure DevOps Advanced Security.',
      'CycloneDX: Industry-standard SBOM with embedded vulnerability data for Dependency-Track and audits.',
    ],
  },
  {
    id: 'quality-gates',
    title: 'Quality Gates & CI/CD Integration',
    category: 'Automation & CI',
    summary: 'Enforce severity thresholds and fail builds automatically in CI pipelines.',
    points: [
      '`--fail-on <level>`: Fails the gate if any non-ignored finding is at or above `low`, `medium`, `high`, or `critical`.',
      '`--fail-on-unchecked`: Fails the gate if any image or target could not be scanned.',
      'Exit code `0` means the gate passed; non-zero fails the CI job.',
      'Leave Fail On unset in the UI to inherit the default from `.vulnscanner.yaml`.',
    ],
    examples: [
      {
        label: 'GitHub Actions workflow step',
        language: 'yaml',
        code: [
          '- name: Run VulnScanner',
          '  run: |',
          '    vulnscanner scan . \\',
          '      --fail-on high \\',
          '      --fail-on-unchecked',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'config-file',
    title: 'Configuration & Ignoring Advisories',
    category: 'Automation & CI',
    summary: 'Keep default gates, Helm overrides, and time-boxed ignores in `.vulnscanner.yaml`.',
    points: [
      'Place `.vulnscanner.yaml` in your repository or chart root — VulnScanner loads it automatically.',
      'Use `--config <path>` (or the Config File field) only when overriding the default location.',
      'Always document ignored advisories with a `reason` and an expiry date (`until`) so exceptions are reviewed.',
    ],
    examples: [
      {
        label: '.vulnscanner.yaml example',
        language: 'yaml',
        code: [
          'failOn: high',
          'failOnUnchecked: true',
          '',
          'stack:',
          '  values:',
          '    - values/prod.yaml',
          '  set:',
          '    api.image.tag: "2.4.1"',
          '  subst:',
          '    myRegistry: registry.example.com',
          '',
          'ignore:',
          '  - id: GHSA-xxxx-yyyy-zzzz',
          '    reason: "Dev-only test dependency, not shipped in container"',
          '    until: "2027-03-01"',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'presets-cli',
    title: 'Saved Presets & CLI Generator',
    category: 'Automation & CI',
    summary: 'Reuse frequent scan setups in one click or export them to terminal/CI.',
    points: [
      'Click Save in New Scan or on a completed report to pin a named preset in the left sidebar.',
      'Click the play icon on any saved preset to re-run it immediately, or click its name to edit before running.',
      'Use the CLI / Config modal to copy an exact Bash command, PowerShell command, or `.vulnscanner.yaml` file matching your current form inputs.',
    ],
  },
  {
    id: 'troubleshooting',
    title: 'Troubleshooting Common Issues',
    category: 'Troubleshooting',
    summary: 'Quick fixes for registry auth, Helm rendering, and empty scan results.',
    points: [
      'Private registry 401 / 403 errors: Run `docker login <registry>` on the host. In Docker Compose, verify `~/.docker/config.json` is mounted into the backend container.',
      'Helm chart fails to render: Run Inspect Stack to see the exact missing value or placeholder, then pass `-f` values, `--set`, or `--subst`.',
      'Zero packages discovered: Confirm you pointed at the folder containing lockfiles (use Subfolder for monorepos) and that lockfiles are committed, not gitignored.',
      'Local Git server unreachable from Docker: Use `http://127.0.0.1:<port>/...` or `http://localhost:<port>/...` — the backend rewrites localhost to `host.docker.internal`.',
    ],
    examples: [
      {
        label: 'Verify registry access from host',
        language: 'bash',
        code: 'docker login registry.example.com && docker manifest inspect registry.example.com/org/api:2.4.1',
      },
    ],
  },
];

const TOPIC_ALIASES: Record<string, string> = {
  'getting-started': 'overview',
  'quick-start': 'overview',
  images: 'container-images',
  'helm-stack': 'helm-values',
  'ci-cd': 'quality-gates',
  ignores: 'config-file',
  presets: 'presets-cli',
};

export function resolveTopicId(id: string | null | undefined): string | null {
  if (!id) return null;
  const trimmed = id.trim();
  if (!trimmed) return null;
  const aliased = TOPIC_ALIASES[trimmed] ?? trimmed;
  return DOC_TOPICS.some((t) => t.id === aliased) ? aliased : null;
}

export function findTopic(id: string): DocTopic | undefined {
  const resolved = resolveTopicId(id);
  if (!resolved) return undefined;
  return DOC_TOPICS.find((t) => t.id === resolved);
}
