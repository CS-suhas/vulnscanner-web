"""System health, readiness, OIDC auth metadata, and filesystem browsing routes."""

from __future__ import annotations

import os
from contextlib import suppress
from pathlib import Path

import vulnscanner
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, Response

from .. import __version__
from ..models import (
    ApiErrorResponse,
    AuthConfigResponse,
    BrowseResponse,
    FsEntrySchema,
    HealthResponse,
    ReadinessResponse,
    UserInfoResponse,
)
from .deps import AuthUser, Ctx
from .deps import get_current_user as require_user

router = APIRouter()
fs_router = APIRouter()


@router.get("/api/health", response_model=HealthResponse, operation_id="getHealth", tags=["system"])
def get_health(ctx: Ctx) -> HealthResponse:
    return HealthResponse(
        status="ok",
        version=__version__,
        vulnscanner_version=vulnscanner.__version__,
        workspace_root=str(ctx.settings.workspace_root) if ctx.settings.workspace_root else None,
        disable_local_fs=ctx.settings.disable_local_fs,
        oidc_enabled=ctx.settings.oidc_enabled,
    )


@router.get("/api/ready", response_model=ReadinessResponse, operation_id="getReadiness", tags=["system"])
def get_readiness(ctx: Ctx) -> Response:
    db_ok = False
    with suppress(Exception):
        db_ok = ctx.db.ping()
    body = ReadinessResponse(
        status="ready" if db_ok else "not_ready",
        database="ok" if db_ok else "error",
        encryption_configured=ctx.creds.encryption_configured,
    )
    return JSONResponse(status_code=200 if db_ok else 503, content=body.model_dump())


@router.get("/api/auth/config", response_model=AuthConfigResponse, operation_id="getAuthConfig", tags=["auth"])
def get_auth_config(ctx: Ctx) -> AuthConfigResponse:
    return AuthConfigResponse(
        enabled=ctx.settings.oidc_enabled,
        issuer_url=ctx.settings.oidc_issuer_url,
        client_id=ctx.settings.oidc_client_id,
        disable_local_fs=ctx.settings.disable_local_fs,
        admin_role=ctx.settings.oidc_admin_role,
        vulnfixer_url=ctx.settings.vulnfixer_url,
    )


@router.get("/api/auth/me", response_model=UserInfoResponse, operation_id="getCurrentUser", tags=["auth"])
def get_current_user(user: AuthUser) -> UserInfoResponse:
    return UserInfoResponse(
        sub=user.sub,
        username=user.username,
        email=user.email,
        roles=sorted(user.roles),
        is_admin=user.is_admin,
    )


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
        lower = name.lower()
        is_config = (not is_dir) and lower in (".vulnscanner.yaml", ".vulnscanner.yml")
        entries.append(
            FsEntrySchema(
                name=name,
                path=str(child),
                is_dir=is_dir,
                is_chart=is_dir and (child / "Chart.yaml").is_file(),
                is_values=(not is_dir) and lower.endswith((".yaml", ".yml")) and not is_config,
                is_config=is_config,
            )
        )
        if len(entries) >= 300:
            break

    return BrowseResponse(current_path=str(target), parent_path=parent, entries=entries)


@fs_router.get(
    "/api/fs/browse",
    response_model=BrowseResponse,
    responses={400: {"model": ApiErrorResponse}, 403: {"model": ApiErrorResponse}},
    operation_id="browseFilesystem",
    tags=["system"],
    dependencies=[Depends(require_user)],
)
def browse_filesystem(
    ctx: Ctx,
    path: str = Query(default="", description="Directory to list; defaults to WORKSPACE_ROOT or server cwd"),
    include_files: bool = Query(default=True, description="Include files in addition to directories"),
) -> BrowseResponse:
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
            raise HTTPException(status_code=400, detail=f"Path must be inside WORKSPACE_ROOT ({ws_root}).") from exc

    if target.is_file():
        target = target.parent
    if not target.is_dir():
        raise HTTPException(status_code=400, detail=f"Directory not found: {target}")

    return _list_directory(target, ws_root, include_files)
