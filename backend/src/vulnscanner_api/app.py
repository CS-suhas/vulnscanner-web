"""FastAPI application factory, REST + SSE routes, and Uvicorn entrypoint."""

from __future__ import annotations

import json
import os
import tempfile
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, suppress
from pathlib import Path

import uvicorn
import vulnscanner
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse
from vulnscanner import (
    Cache,
    Cancel,
    Config,
    MissingTags,
    MissingValues,
    OnEvent,
    ScanError,
    Scanner,
    default_dir,
    reports,
)

from . import __version__
from .git_clone import is_valid_git_url
from .jobs import Job, Registry, ScannerFactory, ScannerLike
from .models import (
    ApiErrorResponse,
    BrowseResponse,
    DeploymentsRequest,
    DeploymentsResponse,
    FieldValidationError,
    FixPlanDownloadFormat,
    FixPlanResponse,
    FsEntrySchema,
    HealthResponse,
    InspectionResponse,
    ReportFormat,
    ScanCreateRequest,
    ScanDetailResponse,
    ScanSummaryItem,
    SubmitTagsRequest,
    SubmitValuesRequest,
)
from .serializers import (
    job_status,
    render_fix_plan_download,
    serialize_deployment,
    serialize_event,
    serialize_fix_plan,
    serialize_inspection,
    serialize_job_detail,
    serialize_job_summary,
)
from .validation import ValidationError, parse_scan_request

HEARTBEAT = 15.0
CONTENT_TYPES: dict[str, tuple[str, str]] = {
    "json": ("application/json", "json"),
    "markdown": ("text/markdown; charset=utf-8", "md"),
    "sarif": ("application/sarif+json", "sarif"),
    "cyclonedx": ("application/vnd.cyclonedx+json", "cdx.json"),
}
PLAN_CONTENT_TYPES: dict[FixPlanDownloadFormat, tuple[str, str]] = {
    "markdown": ("text/markdown; charset=utf-8", "vulnscanner-plan-{id}.md"),
    "json": ("application/json", "vulnscanner-plan-{id}.json"),
    "renovate": ("application/json", "renovate.json"),
}


def default_scanner_factory() -> ScannerFactory:
    cache = Cache(default_dir())

    def make(config: Config, on_event: OnEvent, cancel: Cancel) -> ScannerLike:
        return Scanner(config, on_event, cancel, cache=cache)

    return make


def sse_chunk(event: str, data: str, event_id: str = "") -> bytes:
    lines = [f"id: {event_id}"] if event_id else []
    lines.append(f"event: {event}")
    lines.extend(f"data: {line}" for line in (data.splitlines() or [""]))
    return ("\n".join(lines) + "\n\n").encode("utf-8")


def configure_registry_auth() -> None:
    """Writes DOCKER_AUTH_CONFIG JSON to a private temp file for skopeo and helm when provided via env."""
    raw = os.environ.get("DOCKER_AUTH_CONFIG", "").strip()
    if not raw:
        return
    auth_dir = Path(tempfile.gettempdir()) / "vulnscanner-registry-auth"
    auth_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    auth_file = auth_dir / "config.json"
    auth_file.write_text(raw, encoding="utf-8")
    with suppress(OSError):
        auth_file.chmod(0o600)
    os.environ["REGISTRY_AUTH_FILE"] = str(auth_file)
    os.environ["HELM_REGISTRY_CONFIG"] = str(auth_file)
    os.environ["DOCKER_CONFIG"] = str(auth_dir)


def create_app(factory: ScannerFactory | None = None, heartbeat: float = HEARTBEAT) -> FastAPI:
    configure_registry_auth()
    registry = Registry(factory or default_scanner_factory())

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            registry.shutdown()

    app = FastAPI(
        title="vulnscanner API",
        version=__version__,
        description="Backend API for scanning repositories, container images, and Helm stacks with vulnscanner.",
        lifespan=lifespan,
    )

    cors_origins = [
        origin.strip()
        for origin in os.environ.get(
            "CORS_ORIGINS",
            "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3000,http://localhost:3000",
        ).split(",")
        if origin.strip()
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.exception_handler(ValidationError)
    async def validation_error_handler(_req: Request, exc: ValidationError) -> JSONResponse:
        body = ApiErrorResponse(
            detail=str(exc),
            field_errors=[FieldValidationError(field=exc.field, message=str(exc))],
        )
        return JSONResponse(status_code=422, content=body.model_dump())

    _register_routes(app, registry, heartbeat)
    return app


def _register_routes(app: FastAPI, registry: Registry, heartbeat: float) -> None:
    def get_job_or_404(scan_id: str) -> Job:
        job = registry.get(scan_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        return job

    @app.get("/api/health", response_model=HealthResponse, operation_id="getHealth", tags=["system"])
    def get_health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            version=__version__,
            vulnscanner_version=vulnscanner.__version__,
            workspace_root=os.environ.get("WORKSPACE_ROOT") or None,
        )

    @app.get("/api/scans", response_model=list[ScanSummaryItem], operation_id="listScans", tags=["scans"])
    def list_scans() -> list[ScanSummaryItem]:
        return [serialize_job_summary(j) for j in registry.jobs()]

    @app.post(
        "/api/scans",
        response_model=ScanDetailResponse,
        status_code=201,
        responses={422: {"model": ApiErrorResponse}},
        operation_id="createScan",
        tags=["scans"],
    )
    def create_scan(payload: ScanCreateRequest) -> ScanDetailResponse:
        req = parse_scan_request(payload)
        job = registry.start(req)
        return serialize_job_detail(job)

    @app.get(
        "/api/scans/{scan_id}",
        response_model=ScanDetailResponse,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="getScan",
        tags=["scans"],
    )
    def get_scan(scan_id: str) -> ScanDetailResponse:
        return serialize_job_detail(get_job_or_404(scan_id))

    @app.post(
        "/api/scans/{scan_id}/cancel",
        response_model=ScanDetailResponse,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="cancelScan",
        tags=["scans"],
    )
    def cancel_scan(scan_id: str) -> ScanDetailResponse:
        job = get_job_or_404(scan_id)
        job.cancel.cancel()
        return serialize_job_detail(job)

    @app.delete(
        "/api/scans/{scan_id}",
        status_code=204,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="deleteScan",
        tags=["scans"],
    )
    def delete_scan(scan_id: str) -> Response:
        if not registry.delete(scan_id):
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        return Response(status_code=204)

    @app.post(
        "/api/scans/{scan_id}/tags",
        response_model=ScanDetailResponse,
        status_code=201,
        responses={
            404: {"model": ApiErrorResponse},
            409: {"model": ApiErrorResponse},
            422: {"model": ApiErrorResponse},
        },
        operation_id="submitScanTags",
        tags=["scans"],
    )
    def submit_scan_tags(scan_id: str, payload: SubmitTagsRequest) -> ScanDetailResponse:
        job = get_job_or_404(scan_id)
        out = job.outcome
        if out is None or not isinstance(out.error, (MissingTags, MissingValues)):
            raise HTTPException(status_code=409, detail="This scan is not waiting for image tags.")
        cleaned = {k.strip(): v.strip() for k, v in payload.tags.items() if k.strip() and v.strip()}
        if not cleaned:
            raise ValidationError("tags", "Enter at least one image tag to re-run the stack scan.")
        new_job = registry.start(job.request.with_sets(cleaned))
        return serialize_job_detail(new_job)

    @app.post(
        "/api/scans/{scan_id}/values",
        response_model=ScanDetailResponse,
        status_code=201,
        responses={
            404: {"model": ApiErrorResponse},
            409: {"model": ApiErrorResponse},
            422: {"model": ApiErrorResponse},
        },
        operation_id="submitScanValues",
        tags=["scans"],
    )
    def submit_scan_values(scan_id: str, payload: SubmitValuesRequest) -> ScanDetailResponse:
        job = get_job_or_404(scan_id)
        out = job.outcome
        if out is None or not isinstance(out.error, (MissingTags, MissingValues)):
            raise HTTPException(status_code=409, detail="This scan is not waiting for Helm values.")
        cleaned_tags = {k.strip(): v.strip() for k, v in payload.tags.items() if k.strip() and v.strip()}
        cleaned_subst = {k.strip(): v.strip() for k, v in payload.subst.items() if k.strip() and v.strip()}
        if not cleaned_tags and not cleaned_subst and not payload.allow_missing_values:
            raise ValidationError("values", "Provide at least one value or allow missing values to re-run.")
        new_job = registry.start(
            job.request.with_values(cleaned_tags, cleaned_subst, allow_missing_values=payload.allow_missing_values)
        )
        return serialize_job_detail(new_job)

    _register_scan_artifact_routes(app, registry, heartbeat)
    _register_stack_routes(app, registry)
    _register_fs_routes(app)
    _register_plan_routes(app, registry)


def _register_scan_artifact_routes(app: FastAPI, registry: Registry, heartbeat: float) -> None:
    def get_job_or_404(scan_id: str) -> Job:
        job = registry.get(scan_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        return job

    @app.get(
        "/api/scans/{scan_id}/report/{fmt}",
        responses={
            200: {"content": {"application/octet-stream": {}}},
            404: {"model": ApiErrorResponse},
            409: {"model": ApiErrorResponse},
        },
        operation_id="downloadScanReport",
        tags=["scans"],
    )
    def download_scan_report(scan_id: str, fmt: ReportFormat) -> Response:
        job = get_job_or_404(scan_id)
        out = job.outcome
        if out is None or out.result is None:
            raise HTTPException(status_code=409, detail="This scan has no completed result yet.")
        body = reports.render(out.result, fmt, out.fail_on, out.fail_on_unchecked)
        ctype, ext = CONTENT_TYPES[fmt]
        return Response(
            content=body.encode("utf-8"),
            media_type=ctype,
            headers={"Content-Disposition": f'attachment; filename="vulnscanner-{job.id}.{ext}"'},
        )

    @app.get(
        "/api/scans/{scan_id}/events",
        responses={200: {"content": {"text/event-stream": {}}}, 404: {"model": ApiErrorResponse}},
        operation_id="streamScanEvents",
        tags=["scans"],
    )
    def stream_scan_events(
        scan_id: str,
        last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    ) -> StreamingResponse:
        job = get_job_or_404(scan_id)
        cursor = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0

        def generate() -> Iterator[bytes]:
            for entry in job.follow(cursor, registry.closing, heartbeat):
                if entry is None:
                    yield b": keep-alive\n\n"
                    continue
                payload = serialize_event(entry).model_dump_json()
                yield sse_chunk("progress", payload, str(entry.seq))
            if job.done:
                yield sse_chunk("done", json.dumps({"status": job_status(job)}))

        return StreamingResponse(
            generate(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )


def _register_stack_routes(app: FastAPI, registry: Registry) -> None:
    @app.post(
        "/api/inspect",
        response_model=InspectionResponse,
        responses={400: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse}},
        operation_id="inspectStack",
        tags=["stacks"],
    )
    def inspect_stack(payload: ScanCreateRequest) -> InspectionResponse:
        req = parse_scan_request(payload)
        if req.kind != "stack":
            raise ValidationError("kind", "Stack inspection is only available for Helm stacks.")
        try:
            ins = registry.inspect(req)
        except Exception as exc:
            hint = exc.hint if isinstance(exc, ScanError) and exc.hint else None
            return JSONResponse(
                status_code=400,
                content=ApiErrorResponse(detail=str(exc) or type(exc).__name__, hint=hint).model_dump(),
            )  # type: ignore[return-value]
        return serialize_inspection(ins)

    @app.post(
        "/api/stack/deployments",
        response_model=DeploymentsResponse,
        responses={400: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse}},
        operation_id="discoverDeployments",
        tags=["stacks"],
    )
    def discover_deployments(payload: DeploymentsRequest) -> DeploymentsResponse:
        path = payload.path.strip()
        git_url = payload.git_url.strip()
        git_ref = payload.git_ref.strip()
        config_file = payload.config_file.strip()
        if not path and not git_url:
            raise ValidationError("path", "Enter a local folder path or a Git repository URL.")
        if git_url and not is_valid_git_url(git_url):
            raise ValidationError("git_url", "Enter a valid Git repository URL.")
        if path and not git_url and not Path(path).is_dir():
            raise ValidationError("path", f"Folder not found: {path}")
        if config_file and not Path(config_file).is_file():
            raise ValidationError("config_file", f"Config file not found: {config_file}")
        try:
            deps = registry.discover_deployments(path, git_url=git_url, git_ref=git_ref, config_file=config_file)
        except Exception as exc:
            hint = exc.hint if isinstance(exc, ScanError) and exc.hint else None
            return JSONResponse(
                status_code=400,
                content=ApiErrorResponse(detail=str(exc) or type(exc).__name__, hint=hint).model_dump(),
            )  # type: ignore[return-value]
        msg = "" if deps else "No GitOps deployment stages were detected for this target."
        return DeploymentsResponse(deployments=[serialize_deployment(d) for d in deps], message=msg)


def _list_directory(target: Path, ws_root: Path | None, include_files: bool) -> BrowseResponse:
    parent: str | None = None
    if target.parent != target:
        if ws_root is None:
            parent = str(target.parent)
        else:
            with suppress(ValueError):
                target.parent.relative_to(ws_root)
                parent = str(target.parent)

    entries: list[FsEntrySchema] = []
    try:
        children = sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    except OSError as exc:
        raise HTTPException(status_code=400, detail=f"Cannot read directory: {exc}") from exc

    for child in children:
        name = child.name
        if name.startswith(".") and name not in (".vulnscanner.yaml", ".vulnscanner.yml"):
            continue
        is_dir = child.is_dir()
        if not is_dir and not include_files:
            continue
        is_chart = is_dir and (child / "Chart.yaml").is_file()
        lower = name.lower()
        is_config = (not is_dir) and lower in (".vulnscanner.yaml", ".vulnscanner.yml")
        is_values = (not is_dir) and (lower.endswith(".yaml") or lower.endswith(".yml")) and not is_config
        entries.append(
            FsEntrySchema(
                name=name,
                path=str(child),
                is_dir=is_dir,
                is_chart=is_chart,
                is_values=is_values,
                is_config=is_config,
            )
        )
        if len(entries) >= 300:
            break

    return BrowseResponse(current_path=str(target), parent_path=parent, entries=entries)


def _register_fs_routes(app: FastAPI) -> None:
    @app.get(
        "/api/fs/browse",
        response_model=BrowseResponse,
        responses={400: {"model": ApiErrorResponse}},
        operation_id="browseFilesystem",
        tags=["system"],
    )
    def browse_filesystem(
        path: str = Query(default="", description="Directory to list; defaults to WORKSPACE_ROOT or server cwd"),
        include_files: bool = Query(default=True, description="Include files in addition to directories"),
    ) -> BrowseResponse:
        ws_root_raw = os.environ.get("WORKSPACE_ROOT", "").strip()
        ws_root = Path(ws_root_raw).resolve() if ws_root_raw else None
        raw = path.strip()
        if not raw:
            target = ws_root if ws_root is not None else Path.cwd().resolve()
        else:
            candidate = Path(raw).expanduser()
            base = ws_root or Path.cwd()
            target = candidate.resolve() if candidate.is_absolute() else base.joinpath(candidate).resolve()

        if ws_root is not None:
            try:
                target.relative_to(ws_root)
            except ValueError as exc:
                raise HTTPException(
                    status_code=400,
                    detail=f"Path must be inside WORKSPACE_ROOT ({ws_root}).",
                ) from exc

        if target.is_file():
            target = target.parent
        if not target.is_dir():
            raise HTTPException(status_code=400, detail=f"Directory not found: {target}")

        return _list_directory(target, ws_root, include_files)


def _register_plan_routes(app: FastAPI, registry: Registry) -> None:
    def get_job_or_404(scan_id: str) -> Job:
        job = registry.get(scan_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Scan not found or expired.")
        return job

    @app.post(
        "/api/scans/{scan_id}/plan",
        response_model=FixPlanResponse,
        status_code=201,
        responses={404: {"model": ApiErrorResponse}, 409: {"model": ApiErrorResponse}},
        operation_id="createScanPlan",
        tags=["plans"],
    )
    def create_scan_plan(scan_id: str) -> FixPlanResponse:
        job = get_job_or_404(scan_id)
        fix = registry.plan(job)
        if fix is None:
            raise HTTPException(status_code=409, detail="The scan has no completed result to plan.")
        return serialize_fix_plan(job, fix)

    @app.get(
        "/api/scans/{scan_id}/plan",
        response_model=FixPlanResponse,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="getScanPlan",
        tags=["plans"],
    )
    def get_scan_plan(scan_id: str) -> FixPlanResponse:
        job = get_job_or_404(scan_id)
        fix = job.fix
        if fix is None:
            raise HTTPException(status_code=404, detail="No fix plan has been started for this scan.")
        return serialize_fix_plan(job, fix)

    @app.post(
        "/api/scans/{scan_id}/plan/cancel",
        response_model=FixPlanResponse,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="cancelScanPlan",
        tags=["plans"],
    )
    def cancel_scan_plan(scan_id: str) -> FixPlanResponse:
        job = get_job_or_404(scan_id)
        fix = job.fix
        if fix is None:
            raise HTTPException(status_code=404, detail="No fix plan has been started for this scan.")
        fix.cancel.cancel()
        return serialize_fix_plan(job, fix)

    @app.get(
        "/api/scans/{scan_id}/plan/download/{fmt}",
        responses={
            200: {"content": {"application/octet-stream": {}}},
            404: {"model": ApiErrorResponse},
            409: {"model": ApiErrorResponse},
        },
        operation_id="downloadScanPlan",
        tags=["plans"],
    )
    def download_scan_plan(scan_id: str, fmt: FixPlanDownloadFormat) -> Response:
        job = get_job_or_404(scan_id)
        fix = job.fix
        if fix is None or fix.plan is None:
            raise HTTPException(status_code=409, detail="This scan has no completed fix plan yet.")
        body = render_fix_plan_download(fix.plan, fmt)
        ctype, filename_tpl = PLAN_CONTENT_TYPES[fmt]
        filename = filename_tpl.format(id=job.id)
        return Response(
            content=body.encode("utf-8"),
            media_type=ctype,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )


app = create_app()


def main() -> None:
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run("vulnscanner_api.app:app", host=host, port=port, reload=False)


if __name__ == "__main__":
    main()
