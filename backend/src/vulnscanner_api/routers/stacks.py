"""Helm stack inspection and GitOps deployment stage discovery routes."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends
from vulnscanner import is_valid_git_url

from ..models import (
    ApiErrorResponse,
    DeploymentsRequest,
    DeploymentsResponse,
    InspectionResponse,
    ScanCreateRequest,
)
from ..serializers import serialize_deployment, serialize_inspection
from ..validation import ValidationError, parse_scan_request
from .deps import Ctx, get_current_user, scan_error_response

router = APIRouter(tags=["stacks"], dependencies=[Depends(get_current_user)])


@router.post(
    "/api/inspect",
    response_model=InspectionResponse,
    responses={400: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse}},
    operation_id="inspectStack",
)
def inspect_stack(payload: ScanCreateRequest, ctx: Ctx) -> InspectionResponse:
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
        return scan_error_response(exc)  # type: ignore[return-value]
    return serialize_inspection(ins)


@router.post(
    "/api/stack/deployments",
    response_model=DeploymentsResponse,
    responses={400: {"model": ApiErrorResponse}, 422: {"model": ApiErrorResponse}},
    operation_id="discoverDeployments",
)
def discover_deployments(payload: DeploymentsRequest, ctx: Ctx) -> DeploymentsResponse:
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
        return scan_error_response(exc)  # type: ignore[return-value]
    msg = "" if deps else "No GitOps deployment stages were detected for this target."
    return DeploymentsResponse(deployments=[serialize_deployment(d) for d in deps], message=msg)
