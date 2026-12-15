# Integrating vulnscanner with Renovate

This guide explains how to use `vulnscanner-web`'s REST API (or the underlying `vulnscanner` CLI) **without the web interface** to compute OSV-verified dependency upgrades and let **Renovate** edit manifests, refresh lockfiles, and open pull requests automatically.

---

## How the Integration Works

`vulnscanner` never modifies repository files directly. Instead, the workflow is split cleanly between planning and applying:

1. **Scan** a repository to discover vulnerable dependencies against [OSV](https://osv.dev).
2. **Generate a Fix Plan** (`POST /api/scans/{scan_id}/plan` or `vulnscanner plan`). For each vulnerable direct dependency, `vulnscanner` selects the **smallest patch or minor upgrade** in the same version line (same major version, or same minor for `0.x`) that closes advisories without introducing any new advisory of equal or higher severity.
3. **Export a Renovate config** (`GET /api/scans/{scan_id}/plan/download/renovate` or `--renovate-config renovate.json`).
4. **Run Renovate** with that config. Renovate edits the target manifests, updates lockfiles, and opens one PR per planned package—choosing no versions of its own.

### Supported Ecosystems & Manifest Mapping

| Ecosystem | Scanned Source | Manifest Renovate Edits |
| :--- | :--- | :--- |
| **npm** | `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml` | Sibling `package.json` |
| **NuGet** | `.csproj`, `.fsproj`, `.vbproj`, `packages.lock.json`, `obj/project.assets.json` | Project file directly, or `*.*proj` in the project directory |
| **PyPI** | `requirements*.txt` | The `requirements*.txt` file itself |

### What Is *Not* Planned

Packages are placed in `not_planned` (with a reason and suggested next step) and excluded from the generated Renovate rules when:

- The only available fix requires a **major version bump** (or minor bump for `0.x`).
- The package is a **transitive dependency** (Renovate updates declared dependencies only).
- The package comes from a **container image / OS package database** or a build artifact Renovate does not edit (e.g., `*.deps.json`).
- No fixed version exists yet.

---

## Step 1: Generate `renovate.json`

### Option A: Using the `vulnscanner-web` REST API (Headless / CI)

Start the backend (e.g., via `docker compose up -d backend` or `uvicorn vulnscanner_api.app:app --host 127.0.0.1 --port 8000`). The default API base URL is `http://127.0.0.1:8000`.

The script below runs a repository scan, generates the Fix Plan, and downloads `renovate.json` using `curl` and `jq`:

```bash
#!/usr/bin/env bash
set -euo pipefail

API_URL="${VULNSCANNER_API_URL:-http://127.0.0.1:8000}"
GIT_URL="${1:?Usage: $0 <git-url> [git-ref]}"
GIT_REF="${2:-main}"

# 1. Start a repository scan (skip Dockerfile image scanning; Fix Plans only plan repo manifests)
SCAN_ID=$(curl -fsS -X POST "${API_URL}/api/scans" \
  -H "Content-Type: application/json" \
  -d "$(jq -n --arg url "$GIT_URL" --arg ref "$GIT_REF" \
    '{kind: "repository", git_url: $url, git_ref: $ref, no_images: true}')" \
  | jq -r '.id')

echo "Started scan: ${SCAN_ID}"

# 2. Poll until the scan finishes
while true; do
  STATUS=$(curl -fsS "${API_URL}/api/scans/${SCAN_ID}" | jq -r '.status')
  case "$STATUS" in
    done) break ;;
    running) sleep 2 ;;
    *) echo "Scan ended with status: ${STATUS}" >&2; exit 1 ;;
  esac
done

# 3. Start the Fix Plan
curl -fsS -X POST "${API_URL}/api/scans/${SCAN_ID}/plan" > /dev/null

# 4. Poll until the Fix Plan finishes
while true; do
  PLAN_JSON=$(curl -fsS "${API_URL}/api/scans/${SCAN_ID}/plan")
  PLAN_STATUS=$(echo "$PLAN_JSON" | jq -r '.status')
  case "$PLAN_STATUS" in
    done) break ;;
    running) sleep 1 ;;
    *) echo "Fix plan ended with status: ${PLAN_STATUS}" >&2; exit 1 ;;
  esac
done

STEPS=$(echo "$PLAN_JSON" | jq -r '.plan.summary.steps')
echo "Fix plan ready: ${STEPS} planned upgrade(s)."

if [ "$STEPS" -eq 0 ]; then
  echo "No automated upgrades to apply."
  exit 0
fi

# 5. Download renovate.json (you can also download 'markdown' or 'json' for CI logs)
curl -fsS "${API_URL}/api/scans/${SCAN_ID}/plan/download/renovate" -o renovate.json
echo "Wrote renovate.json"
```

> **Scanning a local checkout instead of a Git URL:** Pass `{"kind": "repository", "path": "/workspace/my-repo", "no_images": true}` to `POST /api/scans` (when using Docker Compose, `WORKSPACE_DIR` is mounted read-only at `/workspace`).

#### Relevant REST Endpoints

| Method & Path | Purpose |
| :--- | :--- |
| `POST /api/scans` | Start a scan (`kind: "repository"` with `git_url` or `path`) |
| `GET /api/scans/{scan_id}` | Poll scan status (`running`, `done`, `failed`, `cancelled`) |
| `POST /api/scans/{scan_id}/plan` | Start Fix Plan calculation for a completed scan |
| `GET /api/scans/{scan_id}/plan` | Poll Fix Plan status and inspect `plan.steps` / `plan.not_planned` |
| `GET /api/scans/{scan_id}/plan/download/renovate` | Download the generated `renovate.json` |
| `GET /api/scans/{scan_id}/plan/download/markdown` | Download a human-readable Markdown summary |
| `GET /api/scans/{scan_id}/plan/download/json` | Download the structured Fix Plan JSON |

---

### Option B: Using the `vulnscanner` CLI Directly

If your CI runner already has `vulnscanner` installed, you can generate `renovate.json` in a single command without running the web backend:

```bash
vulnscanner plan . \
  -f json -o plan.json \
  --renovate-config renovate.json \
  --label security \
  --label vulnscanner
```

Useful flags:
- `--label NAME` (repeatable): Custom PR labels (defaults to `security`).
- `--offline`: Check candidates against local OSV databases (`vulnscanner db update`).
- `-e npm,nuget,pypi`: Restrict planning to specific ecosystems.

---

## What the Generated `renovate.json` Looks Like

The exported config disables all default Renovate updates, disables Renovate's own vulnerability alerts and lockfile maintenance, and re-enables **only** the planned packages at their exact target versions:

```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "description": "Generated by `vulnscanner plan`: applies the plan's upgrades only. Regenerate, don't edit.",
  "osvVulnerabilityAlerts": false,
  "vulnerabilityAlerts": {
    "enabled": false
  },
  "lockFileMaintenance": {
    "enabled": false
  },
  "prHourlyLimit": 0,
  "prConcurrentLimit": 0,
  "packageRules": [
    {
      "description": "vulnscanner plan: no update unless the plan asks for it",
      "matchPackageNames": ["*"],
      "enabled": false
    },
    {
      "description": "vulnscanner plan: lodash 4.17.20 -> 4.17.21 (patch), fixes GHSA-35jh-r3h4-6jhm",
      "matchDatasources": ["npm"],
      "matchPackageNames": ["lodash"],
      "matchFileNames": ["package.json"],
      "allowedVersions": "/^4\\.17\\.21$/",
      "enabled": true,
      "rangeStrategy": "bump",
      "prBodyNotes": [
        "**vulnscanner plan** (HIGH): lodash 4.17.20 → 4.17.21 is the smallest patch upgrade that removes these advisories without leaving the major version.\n\n- Fixes: [GHSA-35jh-r3h4-6jhm](https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm)\n- Versions checked: 4.17.21"
      ],
      "labels": ["security"]
    }
  ]
}
```

Key design choices in the generated config:
- **`allowedVersions: "/^<target>$/"`**: Forces Renovate to propose the exact OSV-verified version.
- **`rangeStrategy: "bump"`**: Ensures Renovate updates the manifest version constraint (not only the lockfile).
- **`versioning: "loose"` (NuGet only)**: Added automatically for plain NuGet versions (e.g., `Version="5.1.0"`) because NuGet treats them as minimums and skips deprecated vulnerable releases, which would otherwise cause Renovate to think the package is already on the target version and open no PR.
- **`prBodyNotes`**: Embeds clickable OSV advisory links, any remaining major-only advisories, and the list of candidate versions checked directly into each PR description.
- **`prHourlyLimit: 0` / `prConcurrentLimit: 0`**: Removes rate limits so Renovate opens PRs for every planned fix in one run.

---

## Step 2: Let Renovate Open Pull Requests

### Method 1: Self-Hosted Renovate Without Committing `renovate.json` (Recommended)

This is the cleanest approach for CI pipelines and for repositories that **already have their own `renovate.json`**. You inject the generated config into Renovate's `repositories` array and set `requireConfig: "ignored"` so Renovate runs strictly against the `vulnscanner` plan without modifying or conflicting with the repository's existing Renovate config.

1. Wrap the downloaded `renovate.json` into a Renovate global config (`renovate-run-config.json`):

```bash
REPO_SLUG="my-org/my-repo"

jq -n --arg repo "$REPO_SLUG" --slurpfile plan renovate.json '{
  platform: "github",
  onboarding: false,
  requireConfig: "ignored",
  repositories: [
    ($plan[0] + { repository: $repo })
  ]
}' > renovate-run-config.json
```

> For GitHub Enterprise, add `"endpoint": "https://your-ghe-host/api/v3/"`. For Azure DevOps, set `"platform": "azure"` and `"endpoint": "https://dev.azure.com/your-org/"`. For GitLab, set `"platform": "gitlab"`.

2. Run Renovate (via Docker or `npx`):

```bash
docker run --rm \
  -e RENOVATE_TOKEN="${GITHUB_TOKEN}" \
  -e LOG_LEVEL=info \
  -v "$(pwd)/renovate-run-config.json:/usr/src/app/config.json:ro" \
  renovate/renovate:latest
```

Renovate will clone `my-org/my-repo`, apply only the planned upgrades, regenerate lockfiles, and open one PR per package.

#### Example GitHub Actions Workflow (Scheduled / Manual)

```yaml
name: Security Fix PRs (vulnscanner + Renovate)

on:
  schedule:
    - cron: "0 6 * * 1" # Weekly on Monday at 06:00 UTC
  workflow_dispatch:

jobs:
  plan-and-open-prs:
    runs-on: ubuntu-latest
    steps:
      - name: Generate Fix Plan via vulnscanner-web API
        env:
          VULNSCANNER_API_URL: ${{ vars.VULNSCANNER_API_URL }}
        run: |
          set -euo pipefail
          REPO_URL="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}.git"

          SCAN_ID=$(curl -fsS -X POST "${VULNSCANNER_API_URL}/api/scans" \
            -H "Content-Type: application/json" \
            -d "$(jq -n --arg url "$REPO_URL" --arg ref "${GITHUB_REF_NAME}" \
              '{kind: "repository", git_url: $url, git_ref: $ref, no_images: true}')" \
            | jq -r '.id')

          until [ "$(curl -fsS "${VULNSCANNER_API_URL}/api/scans/${SCAN_ID}" | jq -r '.status')" = "done" ]; do
            sleep 3
          done

          curl -fsS -X POST "${VULNSCANNER_API_URL}/api/scans/${SCAN_ID}/plan" > /dev/null

          while true; do
            PLAN=$(curl -fsS "${VULNSCANNER_API_URL}/api/scans/${SCAN_ID}/plan")
            STATUS=$(echo "$PLAN" | jq -r '.status')
            [ "$STATUS" = "done" ] && break
            [ "$STATUS" = "running" ] && sleep 2 || exit 1
          done

          STEPS=$(echo "$PLAN" | jq -r '.plan.summary.steps')
          echo "steps=${STEPS}" >> "$GITHUB_OUTPUT"
          if [ "$STEPS" -gt 0 ]; then
            curl -fsS "${VULNSCANNER_API_URL}/api/scans/${SCAN_ID}/plan/download/renovate" -o renovate.json
          fi
        id: plan

      - name: Run Renovate to open PRs
        if: steps.plan.outputs.steps != '0'
        env:
          RENOVATE_TOKEN: ${{ secrets.RENOVATE_TOKEN }}
        run: |
          jq -n --arg repo "${GITHUB_REPOSITORY}" --slurpfile plan renovate.json '{
            platform: "github",
            endpoint: (env.GITHUB_API_URL + "/"),
            onboarding: false,
            requireConfig: "ignored",
            repositories: [
              ($plan[0] + { repository: $repo })
            ]
          }' > renovate-run-config.json

          docker run --rm \
            -e RENOVATE_TOKEN \
            -e LOG_LEVEL=info \
            -v "${PWD}/renovate-run-config.json:/usr/src/app/config.json:ro" \
            renovate/renovate:latest
```

> **Token permissions:** `RENOVATE_TOKEN` needs write access to repository contents and pull requests (e.g., a GitHub App installation token or PAT with `contents: write` and `pull-requests: write`). Using a PAT or GitHub App token (rather than the default `GITHUB_TOKEN`) ensures CI checks trigger on the PRs Renovate opens.

---

### Method 2: Committing `renovate.json` to the Repository (Hosted Renovate / GitHub App)

If you use the hosted Renovate GitHub App and the repository does **not** have an existing Renovate config:

1. Commit the generated `renovate.json` to the repository root.
2. Wait for the Renovate App's next run (or trigger it via the Dependency Dashboard).
3. Renovate opens PRs for each planned upgrade.
4. After merging the PRs, **regenerate** `renovate.json` (do not hand-edit it).

> **Warning for repositories that already use Renovate:** The generated `renovate.json` includes a catch-all `"enabled": false` rule for `matchPackageNames: ["*"]`. Do not overwrite an existing general-purpose `renovate.json` with it unless you intend to disable all other Renovate updates. Either use **Method 1** (`requireConfig: "ignored"`), or merge only the individual package rules (excluding the `matchPackageNames: ["*"]` rule) into your existing config.

---

## Complementary Mode: Prioritizing Vulnerable Helm / Container Images

Fix Plans (`vulnscanner plan` / `/api/scans/{id}/plan`) cover **repository package manifests** (npm, NuGet, PyPI). For **Helm stack container images**, the `vulnscanner` CLI also supports generating a Renovate snippet:

```bash
vulnscanner stack ./chart --values deploy/prod.yaml --renovate renovate.vulnscanner.json
```

Unlike a Fix Plan config, this snippet is meant to be **merged into an existing `renovate.json`**. It:
- Adds your deployment values files to `helm-values.managerFilePatterns` (since Renovate only reads `values*.yaml` by default).
- Adds `packageRules` matching vulnerable Docker image repositories with `"labels": ["security"]` and `"prPriority"` (`10` for `CRITICAL`, `5` for `HIGH`, `1` for others) so Renovate prioritizes image bump PRs.

---

## Verifying Opened PRs & Ongoing Lifecycle

- **Scan the PR branch in CI:** `vulnscanner` verifies each upgraded package against OSV, but it does not resolve the full transitive dependency tree that the new version may pull in. Run a `vulnscanner` scan on Renovate's PR branch (for example, `POST /api/scans` with `git_ref` set to the PR branch, or `vulnscanner scan . --fail-on high`) before merging.
- **Regenerate, don't edit:** Generated `renovate.json` files pin exact target versions. Once PRs are merged, re-run the scan and Fix Plan to pick up any remaining or newly disclosed advisories.
- **Private registries:** When Renovate refreshes lockfiles for private npm, NuGet, or PyPI feeds, supply credentials via Renovate `hostRules` in `renovate-run-config.json` (or environment variables such as `RENOVATE_HOST_RULES`).
- **Rate limiting PRs:** The generated config sets `prHourlyLimit: 0` and `prConcurrentLimit: 0`. If you want to cap how many PRs Renovate opens per run, override those fields when wrapping `renovate-run-config.json` (e.g., `$plan[0] + { repository: $repo, prConcurrentLimit: 5 }`).
