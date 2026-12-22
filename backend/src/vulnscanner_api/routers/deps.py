"""Shared FastAPI dependencies and application context for API routers."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Annotated, cast

from fastapi import Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from vulnscanner import ScanError

from ..auth import OidcVerifier, User
from ..credentials import CredentialManager
from ..db import Database
from ..jobs import Job, Registry
from ..models import ApiErrorResponse
from ..settings import Settings


@dataclass(frozen=True)
class AppContext:
    settings: Settings
    db: Database
    registry: Registry
    creds: CredentialManager
    verifier: OidcVerifier
    heartbeat: float


def get_ctx(request: Request) -> AppContext:
    return cast(AppContext, request.app.state.ctx)


def get_current_user(request: Request, ctx: Annotated[AppContext, Depends(get_ctx)]) -> User:
    return ctx.verifier.authenticate_request(request)


def get_stream_user(scan_id: str, request: Request, ctx: Annotated[AppContext, Depends(get_ctx)]) -> User:
    return ctx.verifier.authenticate_stream_request(request, scan_id=scan_id)


def require_admin(request: Request, ctx: Annotated[AppContext, Depends(get_ctx)]) -> User:
    return ctx.verifier.require_admin(request)


Ctx = Annotated[AppContext, Depends(get_ctx)]
AuthUser = Annotated[User, Depends(get_current_user)]
StreamUser = Annotated[User, Depends(get_stream_user)]
AdminUser = Annotated[User, Depends(require_admin)]


def get_job_or_404(ctx: AppContext, scan_id: str, detail: str | None = None) -> Job:
    job = ctx.registry.get(scan_id)
    if job is None:
        raise HTTPException(status_code=404, detail=detail or f"Scan '{scan_id}' not found.")
    return job


def scan_error_response(exc: Exception) -> JSONResponse:
    hint = exc.hint if isinstance(exc, ScanError) and exc.hint else None
    return JSONResponse(
        status_code=400,
        content=ApiErrorResponse(detail=str(exc) or type(exc).__name__, hint=hint).model_dump(),
    )
