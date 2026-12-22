"""Saved scan preset CRUD routes."""

from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response

from ..logging_config import audit_log
from ..models import ApiErrorResponse, SavedScanCreateRequest, SavedScanResponse
from ..serializers import deserialize_saved_scan
from .deps import AuthUser, Ctx, get_current_user

router = APIRouter(tags=["saved-scans"])


@router.get(
    "/api/saved-scans",
    response_model=list[SavedScanResponse],
    operation_id="listSavedScans",
    dependencies=[Depends(get_current_user)],
)
def list_saved_scans(ctx: Ctx) -> list[SavedScanResponse]:
    return [deserialize_saved_scan(row) for row in ctx.db.list_saved_scans()]


@router.post(
    "/api/saved-scans",
    response_model=SavedScanResponse,
    status_code=201,
    operation_id="upsertSavedScan",
)
def upsert_saved_scan(payload: SavedScanCreateRequest, ctx: Ctx, user: AuthUser) -> SavedScanResponse:
    entry_id = payload.id or f"saved-{secrets.token_hex(6)}"
    name = payload.name.strip()
    row = ctx.db.upsert_saved_scan(
        entry_id=entry_id,
        name=name,
        kind=payload.request.kind,
        request_json=payload.request.model_dump_json(),
        created_by=user.username,
        shared=payload.shared,
    )
    audit_log("saved_scan.upsert", actor=user.username, saved_scan_id=entry_id, name=name)
    return deserialize_saved_scan(row)


@router.delete(
    "/api/saved-scans/{entry_id}",
    status_code=204,
    responses={404: {"model": ApiErrorResponse}},
    operation_id="deleteSavedScan",
)
def delete_saved_scan(entry_id: str, ctx: Ctx, user: AuthUser) -> Response:
    if not ctx.db.delete_saved_scan(entry_id):
        raise HTTPException(status_code=404, detail=f"Saved scan '{entry_id}' not found.")
    audit_log("saved_scan.delete", actor=user.username, saved_scan_id=entry_id)
    return Response(status_code=204)
