"""FastAPI application factory, REST + SSE routes, and Uvicorn entrypoint."""

from __future__ import annotations

import json
import os
import secrets
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass
from pathlib import Path

import jwt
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
from .auth import OidcVerifier
from .credentials import CredentialManager
from .db import Database
from .git_clone import is_valid_git_url
from .jobs import Job, Registry, ScannerFactory, ScannerLike
from .logging_config import audit_log, configure_logging
from .models import (
    ApiErrorResponse,
    AuthConfigResponse,
    BrowseResponse,
    CredentialCreateRequest,
    CredentialSummaryResponse,
    DeploymentsRequest,
    DeploymentsResponse,
    FieldValidationError,
    FixPlanDownloadFormat,
    FixPlanResponse,
    FsEntrySchema,
    HealthResponse,
    InspectionResponse,
    ReadinessResponse,
    ReportFormat,
    SavedScanCreateRequest,
    SavedScanResponse,
    ScanCreateRequest,
    ScanDetailResponse,
    ScanSummaryItem,
    SubmitTagsRequest,
    SubmitValuesRequest,
    UserInfoResponse,
)
from .serializers import (
    deserialize_fix_plan,
    deserialize_saved_scan,
    deserialize_scan_detail,
    deserialize_scan_summary,
    job_status,
    render_fix_plan_download,
    serialize_credential,
    serialize_deployment,
    serialize_event,
    serialize_fix_plan,
    serialize_inspection,
    serialize_job_detail,
    serialize_job_summary,
)
from .settings import Settings
from .validation import ScanRequest, ValidationError, parse_scan_request

HEARTBEAT = 15.0
CONTENT_TYPES: dict[str, tuple[str, str]] = {
    "json": ("application/json", "json"),
    "markdown": ("text/markdown; charset=utf-8", "md"),
    "sarif": ("application/sarif+json", "sarif"),
    "cyclonedx": ("application/vnd.cyclonedx+json", "cdx.json"),
    "fixer": ("application/json", "fixer.json"),
}
PLAN_CONTENT_TYPES: dict[FixPlanDownloadFormat, tuple[str, str]] = {
    "markdown": ("text/markdown; charset=utf-8", "vulnscanner-plan-{id}.md"),
    "json": ("application/json", "vulnscanner-plan-{id}.json"),
    "renovate": ("application/json", "renovate.json"),
    "fixer": ("application/json", "vulnscanner-fixer-{id}.json"),
}


@dataclass(frozen=True)
class AppContext:
    settings: Settings
    db: Database
    registry: Registry
    creds: CredentialManager
    verifier: OidcVerifier
    heartbeat: float


def default_scanner_factory(cache_dir: Path | None = None) -> ScannerFactory:
    cache = Cache(cache_dir if cache_dir is not None else default_dir())

    def make(config: Config, on_event: OnEvent, cancel: Cancel) -> ScannerLike:
        return Scanner(config, on_event, cancel, cache=cache)

    return make


def sse_chunk(event: str, data: str, event_id: str = "") -> bytes:
    lines = [f"id: {event_id}"] if event_id else []
    lines.append(f"event: {event}")
    lines.extend(f"data: {line}" for line in (data.splitlines() or [""]))
    return ("\n".join(lines) + "\n\n").encode("utf-8")


def create_app(
    factory: ScannerFactory | None = None,
    heartbeat: float = HEARTBEAT,
    *,
    settings: Settings | None = None,
    jwk_client: jwt.PyJWKClient | None = None,
) -> FastAPI:
    cfg = settings or Settings.from_env()
    configure_logging(cfg.log_format, cfg.log_level)

    db = Database(cfg.db_path)
    db.mark_interrupted_jobs()
    creds = CredentialManager(db, cfg)
    creds.sync_runtime()
    verifier = OidcVerifier(cfg, jwk_client=jwk_client)
    registry = Registry(
        factory or default_scanner_factory(cfg.cache_dir),
        db=db,
        max_concurrent_scans=cfg.max_concurrent_scans,
        max_done=cfg.max_saved_jobs,
    )
    ctx = AppContext(settings=cfg, db=db, registry=registry, creds=creds, verifier=verifier, heartbeat=heartbeat)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            registry.shutdown()
            creds.cleanup_runtime()
            db.close()

    app = FastAPI(
        title="vulnscanner API",
        version=__version__,
        description="Backend API for scanning repositories, container images, and Helm stacks with vulnscanner.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.exception_handler(ValidationError)
    async def validation_error_handler(_req: Request, exc: ValidationError) -> JSONResponse:
        body = ApiErrorResponse(
            detail=str(exc),
            field_errors=[FieldValidationError(field=exc.field, message=str(exc))],
        )
        return JSONResponse(status_code=422, content=body.model_dump())

    _register_routes(app, ctx)
    return app


def _resolve_rerun_request(ctx: AppContext, scan_id: str, conflict_detail: str) -> ScanRequest:
    job = ctx.registry.get(scan_id)
    if job is not None:
        out = job.outcome
        if out is None or not isinstance(out.error, (MissingTags, MissingValues)):
            raise HTTPException(status_code=409, detail=conflict_detail)
        return job.request
    row = ctx.db.get_scan(scan_id)
    if row is None:
        raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
    if row["status"] not in ("needs_tags", "needs_values"):
        raise HTTPException(status_code=409, detail=conflict_detail)
    return parse_scan_request(
        ScanCreateRequest.model_validate_json(str(row["request_json"])),
        disable_local_fs=ctx.settings.disable_local_fs,
        workspace_root=ctx.settings.workspace_root,
    )


def _register_routes(app: FastAPI, ctx: AppContext) -> None:
    @app.get("/api/health", response_model=HealthResponse, operation_id="getHealth", tags=["system"])
    def get_health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            version=__version__,
            vulnscanner_version=vulnscanner.__version__,
            workspace_root=str(ctx.settings.workspace_root) if ctx.settings.workspace_root else None,
            disable_local_fs=ctx.settings.disable_local_fs,
            oidc_enabled=ctx.settings.oidc_enabled,
        )

    @app.get("/api/ready", response_model=ReadinessResponse, operation_id="getReadiness", tags=["system"])
    def get_readiness() -> Response:
        db_ok = False
        with suppress(Exception):
            db_ok = ctx.db.ping()
        body = ReadinessResponse(
            status="ready" if db_ok else "not_ready",
            database="ok" if db_ok else "error",
            encryption_configured=ctx.creds.encryption_configured,
        )
        return JSONResponse(status_code=200 if db_ok else 503, content=body.model_dump())

    @app.get("/api/auth/config", response_model=AuthConfigResponse, operation_id="getAuthConfig", tags=["auth"])
    def get_auth_config() -> AuthConfigResponse:
        return AuthConfigResponse(
            enabled=ctx.settings.oidc_enabled,
            issuer_url=ctx.settings.oidc_issuer_url,
            client_id=ctx.settings.oidc_client_id,
            disable_local_fs=ctx.settings.disable_local_fs,
            admin_role=ctx.settings.oidc_admin_role,
            vulnfixer_url=ctx.settings.vulnfixer_url,
        )

    @app.get("/api/auth/me", response_model=UserInfoResponse, operation_id="getCurrentUser", tags=["auth"])
    def get_current_user(request: Request) -> UserInfoResponse:
        user = ctx.verifier.authenticate_request(request)
        return UserInfoResponse(
            sub=user.sub,
            username=user.username,
            email=user.email,
            roles=sorted(user.roles),
            is_admin=user.is_admin,
        )

    _register_scan_routes(app, ctx)
    _register_scan_rerun_routes(app, ctx)
    _register_scan_artifact_routes(app, ctx)
    _register_stack_routes(app, ctx)
    _register_fs_routes(app, ctx)
    _register_plan_routes(app, ctx)
    _register_saved_scan_routes(app, ctx)
    _register_credential_routes(app, ctx)


def _register_scan_routes(app: FastAPI, ctx: AppContext) -> None:
    def get_job_or_404(scan_id: str) -> Job:
        job = ctx.registry.get(scan_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        return job

    @app.get("/api/scans", response_model=list[ScanSummaryItem], operation_id="listScans", tags=["scans"])
    def list_scans(request: Request) -> list[ScanSummaryItem]:
        ctx.verifier.authenticate_request(request)
        live = {j.id: serialize_job_summary(j) for j in ctx.registry.jobs()}
        items: list[ScanSummaryItem] = []
        seen: set[str] = set()
        for row in ctx.db.list_scans(limit=ctx.settings.max_saved_jobs):
            sid = str(row["id"])
            seen.add(sid)
            items.append(live[sid] if sid in live else deserialize_scan_summary(row))
        for sid, summary in live.items():
            if sid not in seen:
                items.insert(0, summary)
        return items

    @app.post(
        "/api/scans",
        response_model=ScanDetailResponse,
        status_code=201,
        responses={422: {"model": ApiErrorResponse}},
        operation_id="createScan",
        tags=["scans"],
    )
    def create_scan(payload: ScanCreateRequest, request: Request) -> ScanDetailResponse:
        user = ctx.verifier.authenticate_request(request)
        req = parse_scan_request(
            payload,
            disable_local_fs=ctx.settings.disable_local_fs,
            workspace_root=ctx.settings.workspace_root,
        )
        job = ctx.registry.start(req, created_by=user.username)
        audit_log("scan.create", actor=user.username, scan_id=job.id, kind=req.kind, target=req.target)
        return serialize_job_detail(job)

    @app.get(
        "/api/scans/{scan_id}",
        response_model=ScanDetailResponse,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="getScan",
        tags=["scans"],
    )
    def get_scan(scan_id: str, request: Request) -> ScanDetailResponse:
        ctx.verifier.authenticate_request(request)
        job = ctx.registry.get(scan_id)
        if job is not None:
            return serialize_job_detail(job)
        row = ctx.db.get_scan(scan_id)
        if row is None:
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        return deserialize_scan_detail(row, ctx.db.get_scan_events(scan_id))

    @app.post(
        "/api/scans/{scan_id}/cancel",
        response_model=ScanDetailResponse,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="cancelScan",
        tags=["scans"],
    )
    def cancel_scan(scan_id: str, request: Request) -> ScanDetailResponse:
        user = ctx.verifier.authenticate_request(request)
        job = get_job_or_404(scan_id)
        job.cancel.cancel()
        audit_log("scan.cancel", actor=user.username, scan_id=scan_id)
        return serialize_job_detail(job)

    @app.delete(
        "/api/scans/{scan_id}",
        status_code=204,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="deleteScan",
        tags=["scans"],
    )
    def delete_scan(scan_id: str, request: Request) -> Response:
        user = ctx.verifier.authenticate_request(request)
        if not ctx.registry.delete(scan_id):
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        audit_log("scan.delete", actor=user.username, scan_id=scan_id)
        return Response(status_code=204)

def _register_scan_rerun_routes(app: FastAPI, ctx: AppContext) -> None:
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
    def submit_scan_tags(scan_id: str, payload: SubmitTagsRequest, request: Request) -> ScanDetailResponse:
        user = ctx.verifier.authenticate_request(request)
        base_req = _resolve_rerun_request(ctx, scan_id, "This scan is not waiting for image tags.")
        cleaned = {k.strip(): v.strip() for k, v in payload.tags.items() if k.strip() and v.strip()}
        if not cleaned:
            raise ValidationError("tags", "Enter at least one image tag to re-run the stack scan.")
        new_job = ctx.registry.start(base_req.with_sets(cleaned), created_by=user.username)
        audit_log("scan.rerun_tags", actor=user.username, parent_scan_id=scan_id, scan_id=new_job.id)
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
    def submit_scan_values(scan_id: str, payload: SubmitValuesRequest, request: Request) -> ScanDetailResponse:
        user = ctx.verifier.authenticate_request(request)
        base_req = _resolve_rerun_request(ctx, scan_id, "This scan is not waiting for Helm values.")
        cleaned_tags = {k.strip(): v.strip() for k, v in payload.tags.items() if k.strip() and v.strip()}
        cleaned_subst = {k.strip(): v.strip() for k, v in payload.subst.items() if k.strip() and v.strip()}
        if not cleaned_tags and not cleaned_subst and not payload.allow_missing_values:
            raise ValidationError("values", "Provide at least one value or allow missing values to re-run.")
        new_job = ctx.registry.start(
            base_req.with_values(cleaned_tags, cleaned_subst, allow_missing_values=payload.allow_missing_values),
            created_by=user.username,
        )
        audit_log("scan.rerun_values", actor=user.username, parent_scan_id=scan_id, scan_id=new_job.id)
        return serialize_job_detail(new_job)


def _register_scan_artifact_routes(app: FastAPI, ctx: AppContext) -> None:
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
    def download_scan_report(scan_id: str, fmt: ReportFormat, request: Request) -> Response:
        ctx.verifier.authenticate_request(request)
        ctype, ext = CONTENT_TYPES[fmt]
        job = ctx.registry.get(scan_id)
        if job is not None:
            out = job.outcome
            if out is None or out.result is None:
                raise HTTPException(status_code=409, detail="This scan has no completed result yet.")
            body = reports.render(out.result, fmt, out.fail_on, out.fail_on_unchecked)
            return Response(
                content=body.encode("utf-8"),
                media_type=ctype,
                headers={"Content-Disposition": f'attachment; filename="vulnscanner-{job.id}.{ext}"'},
            )
        row = ctx.db.get_scan(scan_id)
        if row is None:
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        cached = ctx.db.get_scan_report(scan_id, fmt)
        if cached is None:
            raise HTTPException(status_code=409, detail="This scan has no completed result yet.")
        return Response(
            content=cached.encode("utf-8"),
            media_type=ctype,
            headers={"Content-Disposition": f'attachment; filename="vulnscanner-{scan_id}.{ext}"'},
        )

    @app.get(
        "/api/scans/{scan_id}/events",
        responses={200: {"content": {"text/event-stream": {}}}, 404: {"model": ApiErrorResponse}},
        operation_id="streamScanEvents",
        tags=["scans"],
    )
    def stream_scan_events(
        scan_id: str,
        request: Request,
        last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    ) -> StreamingResponse:
        ctx.verifier.authenticate_request(request, allow_query_token=True)
        cursor = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0
        job = ctx.registry.get(scan_id)
        if job is not None:
            def generate_live() -> Iterator[bytes]:
                for entry in job.follow(cursor, ctx.registry.closing, ctx.heartbeat):
                    if entry is None:
                        yield b": keep-alive\n\n"
                        continue
                    payload = serialize_event(entry).model_dump_json()
                    yield sse_chunk("progress", payload, str(entry.seq))
                if job.done:
                    yield sse_chunk("done", json.dumps({"status": job_status(job)}))

            return StreamingResponse(
                generate_live(),
                media_type="text/event-stream",
                headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
            )

        row = ctx.db.get_scan(scan_id)
        if row is None:
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        persisted_events = ctx.db.get_scan_events(scan_id)

        def generate_persisted() -> Iterator[bytes]:
            for ev in persisted_events:
                if int(ev["seq"]) <= cursor:
                    continue
                yield sse_chunk("progress", json.dumps(ev), str(ev["seq"]))
            yield sse_chunk("done", json.dumps({"status": str(row["status"])}))

        return StreamingResponse(
            generate_persisted(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )


def _register_stack_routes(app: FastAPI, ctx: AppContext) -> None:
    @app.post(
        "/api/inspect",
        response_model=InspectionResponse,
        responses={400: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse}},
        operation_id="inspectStack",
        tags=["stacks"],
    )
    def inspect_stack(payload: ScanCreateRequest, request: Request) -> InspectionResponse:
        ctx.verifier.authenticate_request(request)
        req = parse_scan_request(
            payload,
            disable_local_fs=ctx.settings.disable_local_fs,
            workspace_root=ctx.settings.workspace_root,
        )
        if req.kind != "stack":
            raise ValidationError("kind", "Stack inspection is only available for Helm stacks.")
        try:
            ins = ctx.registry.inspect(req)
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
    def discover_deployments(payload: DeploymentsRequest, request: Request) -> DeploymentsResponse:
        ctx.verifier.authenticate_request(request)
        path = payload.path.strip()
        git_url = payload.git_url.strip()
        git_ref = payload.git_ref.strip()
        config_file = payload.config_file.strip()
        if not path and not git_url:
            raise ValidationError("path", "Enter a local folder path or a Git repository URL.")
        if git_url and not is_valid_git_url(git_url):
            raise ValidationError("git_url", "Enter a valid Git repository URL.")
        if path and not git_url:
            if ctx.settings.disable_local_fs:
                raise ValidationError("path", "Local filesystem scanning is disabled on this server.")
            if ctx.settings.workspace_root is not None:
                try:
                    Path(path).expanduser().resolve().relative_to(ctx.settings.workspace_root)
                except ValueError as exc:
                    raise ValidationError(
                        "path", f"Path must be inside WORKSPACE_ROOT ({ctx.settings.workspace_root})."
                    ) from exc
            if not Path(path).is_dir():
                raise ValidationError("path", f"Folder not found: {path}")
        if config_file:
            if ctx.settings.disable_local_fs:
                raise ValidationError("config_file", "Local config_file paths are disabled on this server.")
            if not Path(config_file).is_file():
                raise ValidationError("config_file", f"Config file not found: {config_file}")
        try:
            deps = ctx.registry.discover_deployments(path, git_url=git_url, git_ref=git_ref, config_file=config_file)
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


def _register_fs_routes(app: FastAPI, ctx: AppContext) -> None:
    @app.get(
        "/api/fs/browse",
        response_model=BrowseResponse,
        responses={400: {"model": ApiErrorResponse}, 403: {"model": ApiErrorResponse}},
        operation_id="browseFilesystem",
        tags=["system"],
    )
    def browse_filesystem(
        request: Request,
        path: str = Query(default="", description="Directory to list; defaults to WORKSPACE_ROOT or server cwd"),
        include_files: bool = Query(default=True, description="Include files in addition to directories"),
    ) -> BrowseResponse:
        ctx.verifier.authenticate_request(request)
        if ctx.settings.disable_local_fs:
            raise HTTPException(status_code=403, detail="Local filesystem browsing is disabled on this server.")
        ws_root_raw = os.environ.get("WORKSPACE_ROOT", "").strip()
        ws_root = Path(ws_root_raw).resolve() if ws_root_raw else ctx.settings.workspace_root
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


def _render_plan_from_job(job: Job, scan_id: str, fmt: FixPlanDownloadFormat) -> str:
    fix = job.fix
    if fix is None or fix.plan is None:
        raise HTTPException(status_code=409, detail="This scan has no completed fix plan yet.")
    if fmt == "fixer":
        from vulnscanner import reports  # noqa: PLC0415

        out = job.outcome
        if out is None or out.result is None:
            raise HTTPException(status_code=409, detail="This scan has no completed result yet.")
        req = job.request.to_schema()
        return reports.fixer.render(
            out.result,
            fix.plan,
            target={
                "scan_id": scan_id,
                "kind": req.kind,
                "repo_url": req.git_url,
                "git_ref": req.git_ref,
                "local_path": req.path,
                "image_ref": req.ref,
            },
            fail_on=out.fail_on,
            fail_on_unchecked=out.fail_on_unchecked,
        )
    return render_fix_plan_download(fix.plan, fmt)


def _render_plan_from_db(ctx: AppContext, scan_id: str, fmt: FixPlanDownloadFormat) -> str | None:
    return ctx.db.get_fix_plan_download(scan_id, fmt)


def _register_plan_routes(app: FastAPI, ctx: AppContext) -> None:
    def get_job_or_404(scan_id: str) -> Job:
        job = ctx.registry.get(scan_id)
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
    def create_scan_plan(scan_id: str, request: Request) -> FixPlanResponse:
        ctx.verifier.authenticate_request(request)
        job = ctx.registry.get(scan_id)
        if job is None:
            scan_row = ctx.db.get_scan(scan_id)
            plan_row = ctx.db.get_fix_plan(scan_id) if scan_row is not None else None
            if scan_row is not None and plan_row is not None:
                return deserialize_fix_plan(scan_row, plan_row)
            raise HTTPException(status_code=404, detail="Scan not found or expired.")
        fix = ctx.registry.plan(job)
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
    def get_scan_plan(scan_id: str, request: Request) -> FixPlanResponse:
        ctx.verifier.authenticate_request(request)
        job = ctx.registry.get(scan_id)
        if job is not None:
            fix = job.fix
            if fix is None:
                raise HTTPException(status_code=404, detail="No fix plan has been started for this scan.")
            return serialize_fix_plan(job, fix)
        scan_row = ctx.db.get_scan(scan_id)
        if scan_row is None:
            raise HTTPException(status_code=404, detail="Scan not found or expired.")
        plan_row = ctx.db.get_fix_plan(scan_id)
        if plan_row is None:
            raise HTTPException(status_code=404, detail="No fix plan has been started for this scan.")
        return deserialize_fix_plan(scan_row, plan_row)

    @app.post(
        "/api/scans/{scan_id}/plan/cancel",
        response_model=FixPlanResponse,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="cancelScanPlan",
        tags=["plans"],
    )
    def cancel_scan_plan(scan_id: str, request: Request) -> FixPlanResponse:
        ctx.verifier.authenticate_request(request)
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
    def download_scan_plan(scan_id: str, fmt: FixPlanDownloadFormat, request: Request) -> Response:
        ctx.verifier.authenticate_request(request)
        ctype, filename_tpl = PLAN_CONTENT_TYPES[fmt]
        filename = filename_tpl.format(id=scan_id)
        job = ctx.registry.get(scan_id)
        if job is not None:
            body = _render_plan_from_job(job, scan_id, fmt)
            return Response(
                content=body.encode("utf-8"),
                media_type=ctype,
                headers={"Content-Disposition": f'attachment; filename="{filename}"'},
            )
        if ctx.db.get_scan(scan_id) is None:
            raise HTTPException(status_code=404, detail="Scan not found or expired.")
        cached = _render_plan_from_db(ctx, scan_id, fmt)
        if cached is None:
            raise HTTPException(status_code=409, detail="This scan has no completed fix plan yet.")
        return Response(
            content=cached.encode("utf-8"),
            media_type=ctype,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )


def _register_saved_scan_routes(app: FastAPI, ctx: AppContext) -> None:
    @app.get(
        "/api/saved-scans",
        response_model=list[SavedScanResponse],
        operation_id="listSavedScans",
        tags=["saved-scans"],
    )
    def list_saved_scans(request: Request) -> list[SavedScanResponse]:
        ctx.verifier.authenticate_request(request)
        return [deserialize_saved_scan(row) for row in ctx.db.list_saved_scans()]

    @app.post(
        "/api/saved-scans",
        response_model=SavedScanResponse,
        status_code=201,
        operation_id="upsertSavedScan",
        tags=["saved-scans"],
    )
    def upsert_saved_scan(payload: SavedScanCreateRequest, request: Request) -> SavedScanResponse:
        user = ctx.verifier.authenticate_request(request)
        entry_id = payload.id or f"saved-{secrets.token_hex(6)}"
        row = ctx.db.upsert_saved_scan(
            entry_id=entry_id,
            name=payload.name.strip(),
            kind=payload.request.kind,
            request_json=payload.request.model_dump_json(),
            created_by=user.username,
            shared=payload.shared,
        )
        audit_log("saved_scan.upsert", actor=user.username, saved_scan_id=entry_id, name=payload.name.strip())
        return deserialize_saved_scan(row)

    @app.delete(
        "/api/saved-scans/{entry_id}",
        status_code=204,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="deleteSavedScan",
        tags=["saved-scans"],
    )
    def delete_saved_scan(entry_id: str, request: Request) -> Response:
        user = ctx.verifier.authenticate_request(request)
        if not ctx.db.delete_saved_scan(entry_id):
            raise HTTPException(status_code=404, detail=f"Saved scan '{entry_id}' not found.")
        audit_log("saved_scan.delete", actor=user.username, saved_scan_id=entry_id)
        return Response(status_code=204)


def _register_credential_routes(app: FastAPI, ctx: AppContext) -> None:
    @app.get(
        "/api/credentials",
        response_model=list[CredentialSummaryResponse],
        operation_id="listCredentials",
        tags=["credentials"],
    )
    def list_credentials(request: Request) -> list[CredentialSummaryResponse]:
        ctx.verifier.authenticate_request(request)
        return [serialize_credential(rec) for rec in ctx.creds.list_all()]

    @app.post(
        "/api/credentials",
        response_model=CredentialSummaryResponse,
        status_code=201,
        responses={422: {"model": ApiErrorResponse}, 503: {"model": ApiErrorResponse}},
        operation_id="createCredential",
        tags=["credentials"],
    )
    def create_credential(payload: CredentialCreateRequest, request: Request) -> CredentialSummaryResponse:
        user = ctx.verifier.require_admin(request)
        if not ctx.creds.encryption_configured:
            raise HTTPException(
                status_code=503,
                detail="Credential encryption key (VULNSCANNER_MASTER_KEY) is not configured on this server.",
            )
        try:
            rec = ctx.creds.create_or_update(
                name=payload.name,
                kind=payload.kind,
                host=payload.host,
                username=payload.username,
                secret=payload.secret,
                extra=payload.extra,
                created_by=user.username,
            )
        except ValueError as exc:
            raise ValidationError("host", str(exc)) from exc
        audit_log("credential.create", actor=user.username, cred_id=rec.id, kind=rec.kind, host=rec.host)
        return serialize_credential(rec)

    @app.delete(
        "/api/credentials/{cred_id}",
        status_code=204,
        responses={404: {"model": ApiErrorResponse}},
        operation_id="deleteCredential",
        tags=["credentials"],
    )
    def delete_credential(cred_id: str, request: Request) -> Response:
        user = ctx.verifier.require_admin(request)
        if not ctx.creds.delete(cred_id):
            raise HTTPException(status_code=404, detail=f"Credential '{cred_id}' not found.")
        audit_log("credential.delete", actor=user.username, cred_id=cred_id)
        return Response(status_code=204)


app = create_app()


def main() -> None:
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run("vulnscanner_api.app:app", host=host, port=port, reload=False)


if __name__ == "__main__":
    main()
