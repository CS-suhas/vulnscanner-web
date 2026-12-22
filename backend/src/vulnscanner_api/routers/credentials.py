"""Credential management routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response

from ..logging_config import audit_log
from ..models import ApiErrorResponse, CredentialCreateRequest, CredentialSummaryResponse
from ..serializers import serialize_credential
from ..validation import ValidationError
from .deps import AdminUser, Ctx, get_current_user

router = APIRouter(tags=["credentials"])


@router.get(
    "/api/credentials",
    response_model=list[CredentialSummaryResponse],
    operation_id="listCredentials",
    dependencies=[Depends(get_current_user)],
)
def list_credentials(ctx: Ctx) -> list[CredentialSummaryResponse]:
    return [serialize_credential(rec) for rec in ctx.creds.list_all()]


@router.post(
    "/api/credentials",
    response_model=CredentialSummaryResponse,
    status_code=201,
    responses={422: {"model": ApiErrorResponse}, 503: {"model": ApiErrorResponse}},
    operation_id="createCredential",
)
def create_credential(payload: CredentialCreateRequest, ctx: Ctx, user: AdminUser) -> CredentialSummaryResponse:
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


@router.delete(
    "/api/credentials/{cred_id}",
    status_code=204,
    responses={404: {"model": ApiErrorResponse}},
    operation_id="deleteCredential",
)
def delete_credential(cred_id: str, ctx: Ctx, user: AdminUser) -> Response:
    if not ctx.creds.delete(cred_id):
        raise HTTPException(status_code=404, detail=f"Credential '{cred_id}' not found.")
    audit_log("credential.delete", actor=user.username, cred_id=cred_id)
    return Response(status_code=204)
