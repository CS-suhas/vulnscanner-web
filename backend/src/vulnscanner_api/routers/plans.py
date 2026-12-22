"""Fix plan lifecycle and artifact download routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from vulnscanner import reports

from ..jobs import Job
from ..models import ApiErrorResponse, FixPlanDownloadFormat, FixPlanResponse
from ..serializers import deserialize_fix_plan, render_fix_plan_download, serialize_fix_plan
from .deps import Ctx, get_current_user, get_job_or_404

PLAN_CONTENT_TYPES: dict[FixPlanDownloadFormat, tuple[str, str]] = {
    "markdown": ("text/markdown; charset=utf-8", "vulnscanner-plan-{id}.md"),
    "json": ("application/json", "vulnscanner-plan-{id}.json"),
    "renovate": ("application/json", "renovate.json"),
    "fixer": ("application/json", "vulnscanner-fixer-{id}.json"),
}
_SCAN_NOT_FOUND = "Scan not found or expired."
_PLAN_NOT_STARTED = "No fix plan has been started for this scan."

router = APIRouter(tags=["plans"], dependencies=[Depends(get_current_user)])


def _render_plan_from_job(job: Job, scan_id: str, fmt: FixPlanDownloadFormat) -> str:
    fix = job.fix
    if fix is None or fix.plan is None:
        raise HTTPException(status_code=409, detail="This scan has no completed fix plan yet.")
    if fmt == "fixer":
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


@router.post(
    "/api/scans/{scan_id}/plan",
    response_model=FixPlanResponse,
    status_code=201,
    responses={404: {"model": ApiErrorResponse}, 409: {"model": ApiErrorResponse}},
    operation_id="createScanPlan",
)
def create_scan_plan(scan_id: str, ctx: Ctx) -> FixPlanResponse:
    job = ctx.registry.get(scan_id)
    if job is None:
        scan_row = ctx.db.get_scan(scan_id)
        plan_row = ctx.db.get_fix_plan(scan_id) if scan_row is not None else None
        if scan_row is not None and plan_row is not None:
            return deserialize_fix_plan(scan_row, plan_row)
        raise HTTPException(status_code=404, detail=_SCAN_NOT_FOUND)
    fix = ctx.registry.plan(job)
    if fix is None:
        raise HTTPException(status_code=409, detail="The scan has no completed result to plan.")
    return serialize_fix_plan(job, fix)


@router.get(
    "/api/scans/{scan_id}/plan",
    response_model=FixPlanResponse,
    responses={404: {"model": ApiErrorResponse}},
    operation_id="getScanPlan",
)
def get_scan_plan(scan_id: str, ctx: Ctx) -> FixPlanResponse:
    job = ctx.registry.get(scan_id)
    if job is not None:
        if job.fix is None:
            raise HTTPException(status_code=404, detail=_PLAN_NOT_STARTED)
        return serialize_fix_plan(job, job.fix)
    scan_row = ctx.db.get_scan(scan_id)
    if scan_row is None:
        raise HTTPException(status_code=404, detail=_SCAN_NOT_FOUND)
    plan_row = ctx.db.get_fix_plan(scan_id)
    if plan_row is None:
        raise HTTPException(status_code=404, detail=_PLAN_NOT_STARTED)
    return deserialize_fix_plan(scan_row, plan_row)


@router.post(
    "/api/scans/{scan_id}/plan/cancel",
    response_model=FixPlanResponse,
    responses={404: {"model": ApiErrorResponse}},
    operation_id="cancelScanPlan",
)
def cancel_scan_plan(scan_id: str, ctx: Ctx) -> FixPlanResponse:
    job = get_job_or_404(ctx, scan_id, detail=_SCAN_NOT_FOUND)
    if job.fix is None:
        raise HTTPException(status_code=404, detail=_PLAN_NOT_STARTED)
    job.fix.cancel.cancel()
    return serialize_fix_plan(job, job.fix)


@router.get(
    "/api/scans/{scan_id}/plan/download/{fmt}",
    responses={
        200: {"content": {"application/octet-stream": {}}},
        404: {"model": ApiErrorResponse},
        409: {"model": ApiErrorResponse},
    },
    operation_id="downloadScanPlan",
)
def download_scan_plan(scan_id: str, fmt: FixPlanDownloadFormat, ctx: Ctx) -> Response:
    ctype, filename_tpl = PLAN_CONTENT_TYPES[fmt]
    filename = filename_tpl.format(id=scan_id)
    job = ctx.registry.get(scan_id)
    if job is not None:
        body = _render_plan_from_job(job, scan_id, fmt)
    else:
        if ctx.db.get_scan(scan_id) is None:
            raise HTTPException(status_code=404, detail=_SCAN_NOT_FOUND)
        cached = ctx.db.get_fix_plan_download(scan_id, fmt)
        if cached is None:
            raise HTTPException(status_code=409, detail="This scan has no completed fix plan yet.")
        body = cached
    return Response(
        content=body.encode("utf-8"),
        media_type=ctype,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
