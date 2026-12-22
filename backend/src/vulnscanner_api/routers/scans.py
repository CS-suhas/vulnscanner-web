"""Scan lifecycle, tag/value reruns, report downloads, and SSE progress routes."""

from __future__ import annotations

import json
from collections.abc import Iterator

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import Response, StreamingResponse
from vulnscanner import MissingTags, MissingValues, reports

from ..logging_config import audit_log
from ..models import (
    ApiErrorResponse,
    ReportFormat,
    ScanCreateRequest,
    ScanDetailResponse,
    ScanSummaryItem,
    SseTicketResponse,
    SubmitTagsRequest,
    SubmitValuesRequest,
)
from ..serializers import (
    deserialize_scan_detail,
    deserialize_scan_summary,
    job_status,
    serialize_event,
    serialize_job_detail,
    serialize_job_summary,
)
from ..validation import ScanRequest, ValidationError, parse_scan_request
from .deps import AppContext, AuthUser, Ctx, get_current_user, get_job_or_404, get_stream_user

CONTENT_TYPES: dict[str, tuple[str, str]] = {
    "json": ("application/json", "json"),
    "markdown": ("text/markdown; charset=utf-8", "md"),
    "sarif": ("application/sarif+json", "sarif"),
    "cyclonedx": ("application/vnd.cyclonedx+json", "cdx.json"),
    "fixer": ("application/json", "fixer.json"),
}
SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}

router = APIRouter(tags=["scans"])


def sse_chunk(event: str, data: str, event_id: str = "") -> bytes:
    lines = [f"id: {event_id}"] if event_id else []
    lines.append(f"event: {event}")
    lines.extend(f"data: {line}" for line in (data.splitlines() or [""]))
    return ("\n".join(lines) + "\n\n").encode("utf-8")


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


@router.get(
    "/api/scans",
    response_model=list[ScanSummaryItem],
    operation_id="listScans",
    dependencies=[Depends(get_current_user)],
)
def list_scans(ctx: Ctx) -> list[ScanSummaryItem]:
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


@router.post(
    "/api/scans",
    response_model=ScanDetailResponse,
    status_code=201,
    responses={422: {"model": ApiErrorResponse}},
    operation_id="createScan",
)
def create_scan(payload: ScanCreateRequest, ctx: Ctx, user: AuthUser) -> ScanDetailResponse:
    req = parse_scan_request(
        payload,
        disable_local_fs=ctx.settings.disable_local_fs,
        workspace_root=ctx.settings.workspace_root,
    )
    job = ctx.registry.start(req, created_by=user.username)
    audit_log("scan.create", actor=user.username, scan_id=job.id, kind=req.kind, target=req.target)
    return serialize_job_detail(job)


@router.get(
    "/api/scans/{scan_id}",
    response_model=ScanDetailResponse,
    responses={404: {"model": ApiErrorResponse}},
    operation_id="getScan",
    dependencies=[Depends(get_current_user)],
)
def get_scan(scan_id: str, ctx: Ctx) -> ScanDetailResponse:
    job = ctx.registry.get(scan_id)
    if job is not None:
        return serialize_job_detail(job)
    row = ctx.db.get_scan(scan_id)
    if row is None:
        raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
    return deserialize_scan_detail(row, ctx.db.get_scan_events(scan_id))


@router.post(
    "/api/scans/{scan_id}/cancel",
    response_model=ScanDetailResponse,
    responses={404: {"model": ApiErrorResponse}},
    operation_id="cancelScan",
)
def cancel_scan(scan_id: str, ctx: Ctx, user: AuthUser) -> ScanDetailResponse:
    job = get_job_or_404(ctx, scan_id)
    job.cancel.cancel()
    audit_log("scan.cancel", actor=user.username, scan_id=scan_id)
    return serialize_job_detail(job)


@router.delete(
    "/api/scans/{scan_id}",
    status_code=204,
    responses={404: {"model": ApiErrorResponse}},
    operation_id="deleteScan",
)
def delete_scan(scan_id: str, ctx: Ctx, user: AuthUser) -> Response:
    if not ctx.registry.delete(scan_id):
        raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
    audit_log("scan.delete", actor=user.username, scan_id=scan_id)
    return Response(status_code=204)


@router.post(
    "/api/scans/{scan_id}/tags",
    response_model=ScanDetailResponse,
    status_code=201,
    responses={
        404: {"model": ApiErrorResponse},
        409: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
    },
    operation_id="submitScanTags",
)
def submit_scan_tags(scan_id: str, payload: SubmitTagsRequest, ctx: Ctx, user: AuthUser) -> ScanDetailResponse:
    base_req = _resolve_rerun_request(ctx, scan_id, "This scan is not waiting for image tags.")
    cleaned = {k.strip(): v.strip() for k, v in payload.tags.items() if k.strip() and v.strip()}
    if not cleaned:
        raise ValidationError("tags", "Enter at least one image tag to re-run the stack scan.")
    new_job = ctx.registry.start(base_req.with_sets(cleaned), created_by=user.username)
    audit_log("scan.rerun_tags", actor=user.username, parent_scan_id=scan_id, scan_id=new_job.id)
    return serialize_job_detail(new_job)


@router.post(
    "/api/scans/{scan_id}/values",
    response_model=ScanDetailResponse,
    status_code=201,
    responses={
        404: {"model": ApiErrorResponse},
        409: {"model": ApiErrorResponse},
        422: {"model": ApiErrorResponse},
    },
    operation_id="submitScanValues",
)
def submit_scan_values(scan_id: str, payload: SubmitValuesRequest, ctx: Ctx, user: AuthUser) -> ScanDetailResponse:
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


@router.get(
    "/api/scans/{scan_id}/report/{fmt}",
    responses={
        200: {"content": {"application/octet-stream": {}}},
        404: {"model": ApiErrorResponse},
        409: {"model": ApiErrorResponse},
    },
    operation_id="downloadScanReport",
    dependencies=[Depends(get_current_user)],
)
def download_scan_report(scan_id: str, fmt: ReportFormat, ctx: Ctx) -> Response:
    ctype, ext = CONTENT_TYPES[fmt]
    job = ctx.registry.get(scan_id)
    if job is not None:
        out = job.outcome
        if out is None or out.result is None:
            raise HTTPException(status_code=409, detail="This scan has no completed result yet.")
        body = reports.render(out.result, fmt, out.fail_on, out.fail_on_unchecked)
    else:
        if ctx.db.get_scan(scan_id) is None:
            raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
        cached = ctx.db.get_scan_report(scan_id, fmt)
        if cached is None:
            raise HTTPException(status_code=409, detail="This scan has no completed result yet.")
        body = cached
    return Response(
        content=body.encode("utf-8"),
        media_type=ctype,
        headers={"Content-Disposition": f'attachment; filename="vulnscanner-{scan_id}.{ext}"'},
    )


@router.post(
    "/api/scans/{scan_id}/events/ticket",
    response_model=SseTicketResponse,
    responses={404: {"model": ApiErrorResponse}},
    operation_id="createScanEventTicket",
)
def create_scan_event_ticket(scan_id: str, ctx: Ctx, user: AuthUser) -> SseTicketResponse:
    if ctx.registry.get(scan_id) is None and ctx.db.get_scan(scan_id) is None:
        raise HTTPException(status_code=404, detail=f"Scan '{scan_id}' not found.")
    ticket, expires_in = ctx.verifier.sse_tickets.issue(user, scan_id=scan_id)
    return SseTicketResponse(ticket=ticket, expires_in=expires_in)


@router.get(
    "/api/scans/{scan_id}/events",
    responses={200: {"content": {"text/event-stream": {}}}, 404: {"model": ApiErrorResponse}},
    operation_id="streamScanEvents",
    dependencies=[Depends(get_stream_user)],
)
def stream_scan_events(
    scan_id: str,
    ctx: Ctx,
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
) -> StreamingResponse:
    cursor = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0
    job = ctx.registry.get(scan_id)
    if job is not None:

        def generate_live() -> Iterator[bytes]:
            for entry in job.follow(cursor, ctx.registry.closing, ctx.heartbeat):
                if entry is None:
                    yield b": keep-alive\n\n"
                    continue
                yield sse_chunk("progress", serialize_event(entry).model_dump_json(), str(entry.seq))
            if job.done:
                yield sse_chunk("done", json.dumps({"status": job_status(job)}))

        return StreamingResponse(generate_live(), media_type="text/event-stream", headers=SSE_HEADERS)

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

    return StreamingResponse(generate_persisted(), media_type="text/event-stream", headers=SSE_HEADERS)
