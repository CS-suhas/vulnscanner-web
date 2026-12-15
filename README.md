# vulnscanner-web

Web UI and REST API for [vulnscanner](../VulnerabilityScanner): scan repositories, container images, and Helm stacks from a browser, watch live SSE progress, resolve missing Helm image tags, inspect stacks before scanning, and export reports (JSON, Markdown, SARIF, CycloneDX).

## Architecture

- **`backend/`** — Python 3.12+ **FastAPI + Uvicorn** REST & SSE API wrapping `vulnscanner`'s public API, with Pydantic v2 schemas and OpenAPI export (`backend/openapi.json`).
- **`frontend/`** — **React + TypeScript + Vite + Tailwind CSS v4** single-page app using **Orval** (OpenAPI codegen), **TanStack Query v5**, and **React Hook Form**, with a contextual right-hand **Guide & Documentation** sidebar.
- **`docker-compose.yml`** — Builds and starts both services bound to `127.0.0.1` only, with `helm` and `skopeo` preinstalled in the backend container and host workspace + `~/.docker` mounted.

## Quick Start (Docker Compose)

Ensure the sibling `../VulnerabilityScanner` checkout exists (or set `VULNSCANNER_PATH` in `.env` — see `.env.example`):

```sh
docker compose up --build
```

Then open **http://127.0.0.1:3000** in your browser.

- Host projects from `WORKSPACE_DIR` (defaults to `..`) are mounted read-only at `/workspace` inside the backend container (e.g. scan `/workspace/my-service`).
- Private registry logins from `~/.docker` are mounted read-only for `skopeo` and `helm`.
- The backend API & Swagger docs are available at **http://127.0.0.1:8000/docs**.

## Documentation

- [Integrating with Renovate (API & CLI)](docs/renovate-integration.md) — Generate OSV-verified Fix Plans headlessly and let Renovate open pull requests automatically.

## Local Development (without Docker)

### 1. Backend

```sh
python -m venv backend/.venv
backend/.venv/Scripts/python -m pip install -e ../VulnerabilityScanner
backend/.venv/Scripts/python -m pip install -e "backend[dev]"
backend/.venv/Scripts/uvicorn vulnscanner_api.app:app --reload --host 127.0.0.1 --port 8000
```

Run backend checks and tests:

```sh
backend/.venv/Scripts/python -m pytest backend/tests -q
backend/.venv/Scripts/python -m ruff check backend/src backend/tests backend/scripts
backend/.venv/Scripts/python -m mypy --config-file backend/pyproject.toml backend/src
```

### 2. Frontend & Orval Code Generation

```sh
cd frontend
npm install
npm run dev
```

Open **http://127.0.0.1:5173** (Vite proxies `/api` to `http://127.0.0.1:8000`).

Whenever backend API schemas change, regenerate the OpenAPI spec and Orval TanStack Query hooks:

```sh
backend/.venv/Scripts/python backend/scripts/export_openapi.py
cd frontend && npm run api:generate
```

