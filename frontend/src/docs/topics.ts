export interface DocTopic {
  id: string;
  title: string;
  category: 'Basics' | 'Helm Stacks' | 'Results & Gates' | 'Configuration';
  summary: string;
  body: string[];
  examples?: { label: string; value: string }[];
  tip?: string;
}

export const DOC_TOPICS: DocTopic[] = [
  {
    id: 'overview',
    title: 'Getting Started',
    category: 'Basics',
    summary: 'How VulnScanner checks repositories, container images, and Helm stacks.',
    body: [
      'VulnScanner analyzes dependencies against OSV (Open Source Vulnerabilities) and reports known advisories along with fixed versions.',
      'Pick a scan type on the left, provide a target path or image reference, and click Start Scan. Progress streams live and you can export results in JSON, Markdown, SARIF, or CycloneDX.',
    ],
    tip: 'Click any "?" icon next to a field or section to jump straight to its guide here.',
  },
  {
    id: 'scan-kinds',
    title: 'Choosing a Scan Type',
    category: 'Basics',
    summary: 'Repository vs. Container Image vs. Helm Stack.',
    body: [
      'Repository: Scans lockfiles and dependency manifests from a Git repository URL or a local folder (npm, Python, Go, NuGet, etc.), plus any container images referenced in its Dockerfiles.',
      'Container Image: Pulls metadata/layers for a single container image reference using skopeo or Docker and checks OS + language packages inside it.',
      'Helm Stack: Renders a local, Git-hosted, or OCI Helm chart, resolves every workload image, and scans the full deployed stack together.',
    ],
  },
  {
    id: 'git-repos',
    title: 'Scanning Git Repositories',
    category: 'Basics',
    summary: 'Clone and scan any accessible Git repository by URL.',
    body: [
      'Enter any HTTP, HTTPS, or SSH Git repository URL (such as GitHub, GitLab, or a self-hosted Git server). The backend runs a shallow single-branch clone (`git clone --depth 1`) into a temporary directory and deletes it when the scan finishes.',
      'Use Branch or tag to scan a specific ref instead of the default branch, and Subfolder to target a service or Helm chart nested inside a monorepo.',
      'When running via Docker Compose, URLs pointing to `http://127.0.0.1:...` or `http://localhost:...` are automatically routed to your host machine (`host.docker.internal`).',
    ],
    examples: [
      { label: 'Local Git repo', value: 'http://127.0.0.1:3000/org/sample-service' },
      { label: 'GitHub repo', value: 'https://github.com/org/service.git' },
    ],
    tip: 'For Helm stack scans from a Git repo, relative values file paths (like values/prod.yaml) are resolved from the cloned repository root.',
  },
  {
    id: 'paths-workspace',
    title: 'Folder Paths & Docker Workspace',
    category: 'Basics',
    summary: 'How local paths work when running via Docker Compose.',
    body: [
      'When running through Docker Compose, your host workspace directory is mounted inside the backend container at /workspace.',
      'Use paths starting with /workspace/... (for example /workspace/my-app) for repository folders, local Helm charts, values files, and config files.',
      'If running the backend directly on your machine without Docker, enter normal local paths (relative to the backend working directory or absolute).',
    ],
    examples: [
      { label: 'Docker Compose path', value: '/workspace/my-service' },
      { label: 'Local Windows path', value: 'C:\\Projects\\my-service' },
    ],
  },
  {
    id: 'helm-values',
    title: 'Helm Values Files (#key)',
    category: 'Helm Stacks',
    summary: 'Pass environment-specific values YAML files to render a Helm stack accurately.',
    body: [
      'Add one or more values files just like `helm template -f`. Relative paths are resolved from the backend working directory (or /workspace/... in Docker).',
      'If your values are nested under a sub-key inside a larger YAML file (common in GitOps repos), append `#key` to extract just that subtree.',
    ],
    examples: [
      { label: 'Standard values file', value: '/workspace/deploy/prod-values.yaml' },
      { label: 'Nested key in a YAML file', value: '/workspace/gitops/release.yaml#spec.values' },
    ],
  },
  {
    id: 'helm-sets',
    title: 'Helm --set & Missing Image Tags',
    category: 'Helm Stacks',
    summary: 'Override chart values or supply deployed image tags.',
    body: [
      'VulnScanner intentionally never assumes a chart’s `appVersion` is the deployed image tag — doing so often scans the wrong image.',
      'If an image has no tag in the rendered chart, the scan pauses and asks you for the deployed tag (with recent registry tags suggested). You can also supply tags up front using `--set` overrides.',
    ],
    examples: [
      { label: 'Set API image tag', value: 'api.image.tag = 2.4.1' },
      { label: 'Enable a subchart', value: 'redis.enabled = true' },
    ],
  },
  {
    id: 'helm-subst',
    title: 'Placeholder Substitutions (--subst)',
    category: 'Helm Stacks',
    summary: 'Replace template tokens like registry hostnames before pulling images.',
    body: [
      'Some charts or values files contain deployment-time placeholders (e.g. `${myRegistry}` or `$(acrName)`) that are normally filled by a CD pipeline.',
      'Use Substitutions to map each placeholder name to its real value so VulnScanner can resolve and pull the actual images.',
    ],
    examples: [{ label: 'Registry placeholder', value: 'myRegistry = registry.example.com' }],
    tip: 'Run "Inspect Stack First" to automatically discover placeholders and see suggested values.',
  },
  {
    id: 'inspect-stack',
    title: 'Inspect Stack (No Scan)',
    category: 'Helm Stacks',
    summary: 'Fast dry-run that checks whether every image in a Helm stack is ready to pull.',
    body: [
      'Stack inspection renders your Helm chart, lists every workload and container image, detects unresolved placeholders or missing tags, and checks registry accessibility.',
      'No vulnerabilities are scanned during inspection — an image marked "ready" means it can be pulled, not that it is vulnerability-free.',
    ],
  },
  {
    id: 'quality-gates',
    title: 'Quality Gates (Fail On)',
    category: 'Results & Gates',
    summary: 'Control when a scan is marked as Failed for CI/release decisions.',
    body: [
      'Fail on severity: Marks the scan gate as FAILED if any non-ignored finding is at or above the chosen severity (Low, Medium, High, or Critical). Leave as "(Use config default)" to inherit from `.vulnscanner.yaml`.',
      'Fail on unchecked: Marks the scan gate as FAILED if any image, workload, or plugin target could not be checked (e.g. missing registry login or missing tool).',
    ],
  },
  {
    id: 'unchecked-targets',
    title: 'Not Checked & Warnings',
    category: 'Results & Gates',
    summary: 'Why zero findings with unchecked targets is never treated as clean.',
    body: [
      'If an image could not be pulled (for example due to missing `docker login` credentials or an unreachable registry), VulnScanner lists it under "Not Checked" with a concrete next step.',
      'Zero findings on an unchecked target means "not checked", not "safe". Always review the Not Checked banner before trusting a clean result.',
    ],
    tip: 'For private registries in Docker Compose, ensure your host ~/.docker/config.json is mounted and logged in.',
  },
  {
    id: 'config-file',
    title: 'Config File (.vulnscanner.yaml)',
    category: 'Configuration',
    summary: 'Share ignore rules, registry mirrors, and default gates across scans.',
    body: [
      'When scanning a repository or local chart folder, VulnScanner automatically loads `.vulnscanner.yaml` from that folder if present.',
      'Provide a Config File path only if you want to use a different `.vulnscanner.yaml` file.',
    ],
  },
  {
    id: 'fix-plan',
    title: 'Fix Plan & Renovate Export',
    category: 'Results & Gates',
    summary: 'Compute safe patch and minor dependency upgrades verified against OSV.',
    body: [
      'A Fix Plan inspects every vulnerable dependency from a completed scan and finds the smallest patch or minor version bump that closes the reported advisories.',
      'Each candidate version is re-checked against OSV so upgrades do not silently introduce new vulnerabilities.',
      'Major-version bumps and OS/image-only findings are listed under "Not Planned" with a reason and suggested next step.',
      'Export the finished plan as renovate.json (ready for Renovate PRs), Markdown, or JSON.',
    ],
  },
  {
    id: 'reports',
    title: 'Downloadable Reports',
    category: 'Results & Gates',
    summary: 'Export scan results for humans, CI pipelines, or security tools.',
    body: [
      'JSON: Full structured scan output including summary, findings, and gate state.',
      'Markdown: Human-readable summary suitable for PR comments or release notes.',
      'SARIF: Standard static analysis format supported by GitHub Code Scanning and Azure DevOps.',
      'CycloneDX: Software Bill of Materials (SBOM) with vulnerability data for Dependency-Track and compliance.',
    ],
  },
];

export function findTopic(id: string): DocTopic | undefined {
  return DOC_TOPICS.find((t) => t.id === id);
}
