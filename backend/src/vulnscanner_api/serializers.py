"""Serializes vulnscanner public dataclasses and Job state into Pydantic API schemas."""

from __future__ import annotations

import json
from typing import Any, Literal, cast

from pydantic import BaseModel
from vulnscanner import (
    Deployment,
    Finding,
    HelmChartRef,
    Ignored,
    Inspection,
    MissingTags,
    MissingValues,
    Result,
    ScanError,
    Severity,
    Vulnerability,
    plan,
    renovate,
    reports,
)

from .credentials import CredentialRecord
from .jobs import Entry, Fix, Job
from .models import (
    ChartInfoSchema,
    ComponentSchema,
    CredentialSummaryResponse,
    EventKind,
    FindingSchema,
    FixNotPlannedSchema,
    FixPlanDataSchema,
    FixPlanResponse,
    FixPlanStatus,
    FixPlanSummarySchema,
    FixStepSchema,
    GitOpsDeploymentSchema,
    GitOpsStageSchema,
    IgnoredSchema,
    ImageResultSchema,
    InspectionResponse,
    MissingTagSchema,
    PlaceholderSchema,
    ProgressEventSchema,
    SavedScanResponse,
    ScanCreateRequest,
    ScanDetailResponse,
    ScanKind,
    ScanResultSchema,
    ScanStatus,
    ScanSummaryItem,
    ScanSummarySchema,
    SeverityCountsSchema,
    SeverityName,
    StackSchema,
    UncheckedSchema,
    VulnerabilitySchema,
)

_EVENT_KINDS: frozenset[str] = frozenset({"phase", "step", "warning"})
_SEVERITY_NAMES: frozenset[str] = frozenset({"CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"})


def _from_obj[T: BaseModel](schema: type[T], obj: Any, **overrides: Any) -> T:
    if not overrides:
        return schema.model_validate(obj, from_attributes=True)
    data = {name: getattr(obj, name) for name in schema.model_fields if name not in overrides}
    data.update(overrides)
    return schema.model_validate(data, from_attributes=True)


def _event_kind(kind: str) -> EventKind:
    return cast(EventKind, kind if kind in _EVENT_KINDS else "step")


def _severity_name(severity: Severity) -> SeverityName:
    name = severity.name
    return cast(SeverityName, name if name in _SEVERITY_NAMES else "UNKNOWN")


def _error_detail(exc: Exception) -> tuple[str, str | None]:
    detail = str(exc) or type(exc).__name__
    hint = exc.hint if isinstance(exc, ScanError) and exc.hint else None
    return detail, hint


def _serialize_vulnerability(v: Vulnerability) -> VulnerabilitySchema:
    return _from_obj(VulnerabilitySchema, v, severity=_severity_name(v.severity))


def _serialize_finding(f: Finding) -> FindingSchema:
    return _from_obj(FindingSchema, f, vulnerability=_serialize_vulnerability(f.vulnerability))


def _serialize_ignored(i: Ignored) -> IgnoredSchema:
    return _from_obj(IgnoredSchema, i, vulnerability=_serialize_vulnerability(i.vulnerability))


def job_status(job: Job) -> ScanStatus:
    out = job.outcome
    if out is None:
        return "running"
    if out.cancelled:
        return "cancelled"
    if isinstance(out.error, MissingValues):
        return "needs_values"
    if isinstance(out.error, MissingTags):
        return "needs_tags"
    if out.error is not None or out.result is None:
        return "failed"
    return "done"


def serialize_event(entry: Entry) -> ProgressEventSchema:
    ev = entry.event
    return ProgressEventSchema(
        seq=entry.seq,
        kind=_event_kind(ev.kind),
        message=ev.message,
        current=ev.current,
        total=ev.total,
    )


def serialize_result(res: Result, fail_on: Severity | None, fail_on_unchecked: bool) -> ScanResultSchema:
    raw = res.summary(fail_on, fail_on_unchecked)
    summary = ScanSummarySchema(
        packages=raw["packages"],
        findings=raw["findings"],
        affected_packages=raw["affectedPackages"],
        counts=SeverityCountsSchema.model_validate(raw["counts"]),
        ignored=raw["ignored"],
        unchecked=[UncheckedSchema.model_validate(u) for u in raw["unchecked"]],
        fail_on=raw["failOn"],
        fail_on_unchecked=raw["failOnUnchecked"],
        at_or_above_fail_on=raw["atOrAboveFailOn"],
        failed=raw["failed"],
    )
    ordered_findings = sorted(
        res.findings,
        key=lambda f: (-int(f.vulnerability.severity), f.component.name, f.vulnerability.id),
    )
    return ScanResultSchema(
        root=res.root,
        started_at=res.started_at,
        duration_ms=res.duration_ms,
        components=[_from_obj(ComponentSchema, c) for c in res.components],
        findings=[_serialize_finding(f) for f in ordered_findings],
        ignored=[_serialize_ignored(i) for i in res.ignored],
        images=[_from_obj(ImageResultSchema, i) for i in res.images],
        stack=_from_obj(StackSchema, res.stack) if res.stack else None,
        charts=[_from_obj(ChartInfoSchema, c) for c in res.charts],
        warnings=list(res.warnings),
        summary=summary,
    )


def serialize_job_summary(job: Job) -> ScanSummaryItem:
    out = job.outcome
    findings_count: int | None = None
    unchecked_count: int | None = None
    gate_failed: bool | None = None
    if out is not None and out.result is not None:
        raw = out.result.summary(out.fail_on, out.fail_on_unchecked)
        findings_count = raw["findings"]
        unchecked_count = len(raw["unchecked"])
        gate_failed = raw["failed"]
    return ScanSummaryItem(
        id=job.id,
        kind=job.request.kind,
        target=job.request.target,
        status=job_status(job),
        findings_count=findings_count,
        unchecked_count=unchecked_count,
        gate_failed=gate_failed,
    )


def serialize_job_detail(job: Job) -> ScanDetailResponse:
    out = job.outcome
    result: ScanResultSchema | None = None
    missing_tags: list[MissingTagSchema] = []
    missing_placeholders: list[PlaceholderSchema] = []
    helm_chart_ref = False
    error: str | None = None
    error_hint: str | None = None

    if out is not None:
        if out.result is not None:
            result = serialize_result(out.result, out.fail_on, out.fail_on_unchecked)
        elif isinstance(out.error, MissingValues):
            missing_placeholders = [_from_obj(PlaceholderSchema, p) for p in out.error.placeholders]
            missing_tags = [_from_obj(MissingTagSchema, m) for m in out.error.tags]
            error, error_hint = _error_detail(out.error)
        elif isinstance(out.error, MissingTags):
            missing_tags = [_from_obj(MissingTagSchema, m) for m in out.error.members]
            error, error_hint = _error_detail(out.error)
        elif out.error is not None and not out.cancelled:
            helm_chart_ref = isinstance(out.error, HelmChartRef)
            error, error_hint = _error_detail(out.error)

    return ScanDetailResponse(
        id=job.id,
        status=job_status(job),
        target=job.request.target,
        request=job.request.to_schema(),
        events=[serialize_event(e) for e in job.snapshot_events()],
        result=result,
        missing_tags=missing_tags,
        missing_placeholders=missing_placeholders,
        helm_chart_ref=helm_chart_ref,
        error=error,
        error_hint=error_hint,
    )


def serialize_deployment(dep: Deployment) -> GitOpsDeploymentSchema:
    stages = [
        _from_obj(
            GitOpsStageSchema,
            stage,
            dir=str(stage.dir),
            is_current=dep.current is not None and stage.dir == dep.current,
        )
        for stage in dep.stages
    ]
    return _from_obj(GitOpsDeploymentSchema, dep, dir=str(dep.dir), stages=stages)


def serialize_inspection(ins: Inspection) -> InspectionResponse:
    return _from_obj(InspectionResponse, ins)


def fix_plan_status(fix: Fix) -> FixPlanStatus:
    if fix.running:
        return "running"
    if fix.cancelled:
        return "cancelled"
    if fix.error is not None or fix.plan is None:
        return "failed"
    return "done"


def serialize_fix_plan_data(p: plan.Plan) -> FixPlanDataSchema:
    raw = reports.plan.summary(p)
    return FixPlanDataSchema(
        root=p.root,
        steps=[_from_obj(FixStepSchema, s, severity=_severity_name(s.severity)) for s in p.steps],
        not_planned=[_from_obj(FixNotPlannedSchema, n, severity=_severity_name(n.severity)) for n in p.not_planned],
        warnings=list(p.warnings),
        summary=FixPlanSummarySchema(
            steps=raw["steps"],
            patch=raw["patch"],
            minor=raw["minor"],
            fixes=raw["fixes"],
            not_planned=raw["notPlanned"],
        ),
    )


def serialize_fix_plan(job: Job, fix: Fix) -> FixPlanResponse:
    error: str | None = None
    error_hint: str | None = None
    plan_data: FixPlanDataSchema | None = None
    if fix.plan is not None:
        plan_data = serialize_fix_plan_data(fix.plan)
    elif fix.error is not None and not fix.cancelled:
        error, error_hint = _error_detail(fix.error)
    return FixPlanResponse(
        scan_id=job.id,
        target=job.request.target,
        status=fix_plan_status(fix),
        plan=plan_data,
        error=error,
        error_hint=error_hint,
    )


def render_fix_plan_download(p: plan.Plan, kind: Literal["markdown", "json", "renovate"]) -> str:
    if kind == "renovate":
        return json.dumps(renovate.fix_config(p), indent=2) + "\n"
    return reports.plan.render(p, kind)


def deserialize_scan_summary(row: dict[str, Any]) -> ScanSummaryItem:
    gate_raw = row.get("gate_failed")
    return ScanSummaryItem(
        id=str(row["id"]),
        kind=cast(ScanKind, row["kind"]),
        target=str(row["target"]),
        status=cast(ScanStatus, row["status"]),
        findings_count=row.get("findings_count"),
        unchecked_count=row.get("unchecked_count"),
        gate_failed=None if gate_raw is None else bool(gate_raw),
    )


def deserialize_scan_detail(row: dict[str, Any], event_rows: list[dict[str, Any]]) -> ScanDetailResponse:
    result_raw = row.get("result_json")
    return ScanDetailResponse(
        id=str(row["id"]),
        status=cast(ScanStatus, row["status"]),
        target=str(row["target"]),
        request=ScanCreateRequest.model_validate_json(str(row["request_json"])),
        events=[
            ProgressEventSchema(
                seq=int(ev["seq"]),
                kind=_event_kind(str(ev["kind"])),
                message=str(ev["message"]),
                current=int(ev["current"] or 0),
                total=int(ev["total"] or 0),
            )
            for ev in event_rows
        ],
        result=ScanResultSchema.model_validate_json(str(result_raw)) if result_raw else None,
        missing_tags=[
            MissingTagSchema.model_validate(item) for item in json.loads(str(row.get("missing_tags_json") or "[]"))
        ],
        missing_placeholders=[
            PlaceholderSchema.model_validate(item)
            for item in json.loads(str(row.get("missing_placeholders_json") or "[]"))
        ],
        helm_chart_ref=bool(row.get("helm_chart_ref")),
        error=row.get("error"),
        error_hint=row.get("error_hint"),
    )


def deserialize_fix_plan(scan_row: dict[str, Any], plan_row: dict[str, Any]) -> FixPlanResponse:
    plan_raw = plan_row.get("plan_json")
    return FixPlanResponse(
        scan_id=str(plan_row["scan_id"]),
        target=str(scan_row["target"]),
        status=cast(FixPlanStatus, plan_row["status"]),
        plan=FixPlanDataSchema.model_validate_json(str(plan_raw)) if plan_raw else None,
        error=plan_row.get("error"),
        error_hint=plan_row.get("error_hint"),
    )


def deserialize_saved_scan(row: dict[str, Any]) -> SavedScanResponse:
    return SavedScanResponse(
        id=str(row["id"]),
        name=str(row["name"]),
        kind=cast(ScanKind, row["kind"]),
        request=ScanCreateRequest.model_validate_json(str(row["request_json"])),
        created_by=str(row.get("created_by") or "anonymous"),
        shared=bool(row.get("shared", 1)),
        created_at=str(row.get("created_at") or ""),
        updated_at=str(row.get("updated_at") or ""),
    )


def serialize_credential(rec: CredentialRecord) -> CredentialSummaryResponse:
    return _from_obj(CredentialSummaryResponse, rec)
