"""Serializes vulnscanner public dataclasses and Job state into Pydantic API schemas."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast

from vulnscanner import (
    ChartInfo,
    Component,
    Counts,
    Deployment,
    Finding,
    HelmChartRef,
    Ignored,
    ImageResult,
    InspectImage,
    Inspection,
    InspectWorkload,
    MissingTags,
    MissingValues,
    Placeholder,
    Result,
    ScanError,
    Severity,
    Stack,
    StackMember,
    Stage,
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
    FixPlanDownloadFormat,
    FixPlanResponse,
    FixPlanStatus,
    FixPlanSummarySchema,
    FixStepSchema,
    GitOpsDeploymentSchema,
    GitOpsStageSchema,
    IgnoredSchema,
    ImageResultSchema,
    InspectImageSchema,
    InspectionResponse,
    InspectWorkloadSchema,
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
    StackMemberSchema,
    StackSchema,
    UncheckedSchema,
    VulnerabilitySchema,
)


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
    kind: EventKind = cast(EventKind, ev.kind if ev.kind in ("phase", "step", "warning") else "step")
    return ProgressEventSchema(
        seq=entry.seq,
        kind=kind,
        message=ev.message,
        current=ev.current,
        total=ev.total,
    )


def serialize_counts(c: Counts) -> SeverityCountsSchema:
    return SeverityCountsSchema(
        critical=c.critical,
        high=c.high,
        medium=c.medium,
        low=c.low,
        unknown=c.unknown,
    )


def serialize_component(c: Component) -> ComponentSchema:
    return ComponentSchema(
        purl=c.purl,
        name=c.name,
        version=c.version,
        ecosystem=c.ecosystem,
        relation=c.relation,
        resolved=c.resolved,
        sources=list(c.sources),
        source_package=c.source_package,
        cpe=c.cpe,
    )


def serialize_vulnerability(v: Vulnerability) -> VulnerabilitySchema:
    sev = v.severity.name if v.severity.name in ("CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN") else "UNKNOWN"
    return VulnerabilitySchema(
        id=v.id,
        summary=v.summary,
        aliases=list(v.aliases),
        upstream=list(v.upstream),
        severity=cast(SeverityName, sev),
        score=v.score,
        vector=v.vector,
        severity_source=v.severity_source,
        fixed=list(v.fixed),
        references=list(v.references),
    )


def serialize_finding(f: Finding) -> FindingSchema:
    return FindingSchema(
        component=serialize_component(f.component),
        vulnerability=serialize_vulnerability(f.vulnerability),
    )


def serialize_ignored(i: Ignored) -> IgnoredSchema:
    return IgnoredSchema(
        component=serialize_component(i.component),
        vulnerability=serialize_vulnerability(i.vulnerability),
        reason=i.reason,
        until=i.until,
    )


def serialize_image(img: ImageResult) -> ImageResultSchema:
    return ImageResultSchema(
        ref=img.ref,
        requested=img.requested,
        digest=img.digest,
        origins=list(img.origins),
        packages=img.packages,
        error=img.error,
        hint=img.hint,
        helm_chart=img.helm_chart,
    )


def serialize_member(m: StackMember) -> StackMemberSchema:
    return StackMemberSchema(
        name=m.name,
        kind=m.kind,
        image=m.image,
        requested=m.requested,
        packages=m.packages,
        counts=serialize_counts(m.counts),
        error=m.error,
        hint=m.hint,
        tag_from=m.tag_from,
        tag_key=m.tag_key,
        needs_tag=m.needs_tag,
        app_version=m.app_version,
        test=m.test,
    )


def serialize_placeholder(p: Placeholder) -> PlaceholderSchema:
    return PlaceholderSchema(
        token=p.token,
        name=p.name,
        images=list(p.images),
        value=p.value,
        suggestions=list(p.suggestions),
    )


def serialize_stack(stack: Stack) -> StackSchema:
    return StackSchema(
        name=stack.name,
        rendered=stack.rendered,
        members=[serialize_member(m) for m in stack.members],
        placeholders=[serialize_placeholder(p) for p in stack.placeholders],
        gitops=stack.gitops,
    )


def serialize_chart(c: ChartInfo) -> ChartInfoSchema:
    return ChartInfoSchema(
        path=c.path,
        name=c.name,
        version=c.version,
        dependencies=list(c.dependencies),
    )


def serialize_result(res: Result, fail_on: Severity | None, fail_on_unchecked: bool) -> ScanResultSchema:
    raw = res.summary(fail_on, fail_on_unchecked)
    raw_counts = raw["counts"]
    summary = ScanSummarySchema(
        packages=raw["packages"],
        findings=raw["findings"],
        affected_packages=raw["affectedPackages"],
        counts=SeverityCountsSchema(
            critical=raw_counts["critical"],
            high=raw_counts["high"],
            medium=raw_counts["medium"],
            low=raw_counts["low"],
            unknown=raw_counts["unknown"],
        ),
        ignored=raw["ignored"],
        unchecked=[
            UncheckedSchema(target=u["target"], error=u["error"], hint=u.get("hint", "")) for u in raw["unchecked"]
        ],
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
        components=[serialize_component(c) for c in res.components],
        findings=[serialize_finding(f) for f in ordered_findings],
        ignored=[serialize_ignored(i) for i in res.ignored],
        images=[serialize_image(i) for i in res.images],
        stack=serialize_stack(res.stack) if res.stack else None,
        charts=[serialize_chart(c) for c in res.charts],
        warnings=list(res.warnings),
        summary=summary,
    )


def serialize_job_summary(job: Job) -> ScanSummaryItem:
    status = job_status(job)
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
        status=status,
        findings_count=findings_count,
        unchecked_count=unchecked_count,
        gate_failed=gate_failed,
    )


def serialize_job_detail(job: Job) -> ScanDetailResponse:
    status = job_status(job)
    out = job.outcome
    events = [serialize_event(e) for e in job.snapshot_events()]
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
            missing_placeholders = [serialize_placeholder(p) for p in out.error.placeholders]
            missing_tags = [
                MissingTagSchema(
                    name=m.name,
                    image=m.image,
                    tag_key=m.tag_key,
                    app_version=m.app_version,
                    tags=list(m.tags),
                )
                for m in out.error.tags
            ]
            error = str(out.error)
            error_hint = out.error.hint or None
        elif isinstance(out.error, MissingTags):
            missing_tags = [
                MissingTagSchema(
                    name=m.name,
                    image=m.image,
                    tag_key=m.tag_key,
                    app_version=m.app_version,
                    tags=list(m.tags),
                )
                for m in out.error.members
            ]
            error = str(out.error)
            error_hint = out.error.hint or None
        elif out.error is not None and not out.cancelled:
            helm_chart_ref = isinstance(out.error, HelmChartRef)
            error = str(out.error) or type(out.error).__name__
            error_hint = out.error.hint if isinstance(out.error, ScanError) and out.error.hint else None

    return ScanDetailResponse(
        id=job.id,
        status=status,
        target=job.request.target,
        request=job.request.to_schema(),
        events=events,
        result=result,
        missing_tags=missing_tags,
        missing_placeholders=missing_placeholders,
        helm_chart_ref=helm_chart_ref,
        error=error,
        error_hint=error_hint,
    )


def serialize_stage(stage: Stage, current_dir: Path | None = None) -> GitOpsStageSchema:
    return GitOpsStageSchema(
        name=stage.name,
        dir=str(stage.dir),
        values=stage.values,
        values_spec=stage.values_spec,
        chart=stage.chart,
        version=stage.version,
        issue=stage.issue,
        is_current=current_dir is not None and stage.dir == current_dir,
    )


def serialize_deployment(dep: Deployment) -> GitOpsDeploymentSchema:
    return GitOpsDeploymentSchema(
        product=dep.product,
        dir=str(dep.dir),
        chart=dep.chart,
        local_chart=dep.local_chart,
        subchart=dep.subchart,
        stages=[serialize_stage(s, dep.current) for s in dep.stages],
    )


def serialize_inspect_image(img: InspectImage) -> InspectImageSchema:
    return InspectImageSchema(
        ref=img.ref,
        status=img.status,
        members=list(img.members),
        hint=img.hint,
        digest=img.digest,
        tag_key=img.tag_key,
        app_version=img.app_version,
        test=img.test,
        tags=list(img.tags),
        similar=list(img.similar),
    )


def serialize_inspect_workload(w: InspectWorkload) -> InspectWorkloadSchema:
    return InspectWorkloadSchema(
        name=w.name,
        status=w.status,
        containers=list(w.containers),
    )


def serialize_inspection(ins: Inspection) -> InspectionResponse:
    return InspectionResponse(
        stack=serialize_stack(ins.stack),
        images=[serialize_inspect_image(i) for i in ins.images],
        workloads=[serialize_inspect_workload(w) for w in ins.workloads],
        warnings=list(ins.warnings),
        chart_info=[serialize_chart(c) for c in ins.chart_info],
    )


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
        steps=[
            FixStepSchema(
                ecosystem=s.ecosystem,
                name=s.name,
                current=s.current,
                target=s.target,
                kind=s.kind,
                severity=cast(SeverityName, s.severity.name),
                files=list(s.files),
                sources=list(s.sources),
                fixes=list(s.fixes),
                remaining=list(s.remaining),
                added=list(s.added),
                checked=list(s.checked),
                next_major=s.next_major,
            )
            for s in p.steps
        ],
        not_planned=[
            FixNotPlannedSchema(
                ecosystem=n.ecosystem,
                name=n.name,
                version=n.version,
                reason=n.reason,
                hint=n.hint,
                severity=cast(SeverityName, n.severity.name),
                advisories=list(n.advisories),
                sources=list(n.sources),
                target=n.target,
                next_major=n.next_major,
            )
            for n in p.not_planned
        ],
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
    status = fix_plan_status(fix)
    error: str | None = None
    error_hint: str | None = None
    plan_data: FixPlanDataSchema | None = None
    if fix.plan is not None:
        plan_data = serialize_fix_plan_data(fix.plan)
    elif fix.error is not None and not fix.cancelled:
        error = str(fix.error) or type(fix.error).__name__
        error_hint = fix.error.hint if isinstance(fix.error, ScanError) and fix.error.hint else None
    return FixPlanResponse(
        scan_id=job.id,
        target=job.request.target,
        status=status,
        plan=plan_data,
        error=error,
        error_hint=error_hint,
    )


def render_fix_plan_download(p: plan.Plan, kind: FixPlanDownloadFormat) -> str:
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
    req_schema = ScanCreateRequest.model_validate_json(str(row["request_json"]))
    result_raw = row.get("result_json")
    result = ScanResultSchema.model_validate_json(str(result_raw)) if result_raw else None
    missing_tags = [
        MissingTagSchema.model_validate(item) for item in json.loads(str(row.get("missing_tags_json") or "[]"))
    ]
    missing_placeholders = [
        PlaceholderSchema.model_validate(item)
        for item in json.loads(str(row.get("missing_placeholders_json") or "[]"))
    ]
    events = [
        ProgressEventSchema(
            seq=int(ev["seq"]),
            kind=cast(EventKind, ev["kind"] if ev["kind"] in ("phase", "step", "warning") else "step"),
            message=str(ev["message"]),
            current=int(ev["current"] or 0),
            total=int(ev["total"] or 0),
        )
        for ev in event_rows
    ]
    return ScanDetailResponse(
        id=str(row["id"]),
        status=cast(ScanStatus, row["status"]),
        target=str(row["target"]),
        request=req_schema,
        events=events,
        result=result,
        missing_tags=missing_tags,
        missing_placeholders=missing_placeholders,
        helm_chart_ref=bool(row.get("helm_chart_ref")),
        error=row.get("error"),
        error_hint=row.get("error_hint"),
    )


def deserialize_fix_plan(scan_row: dict[str, Any], plan_row: dict[str, Any]) -> FixPlanResponse:
    plan_raw = plan_row.get("plan_json")
    plan_data = FixPlanDataSchema.model_validate_json(str(plan_raw)) if plan_raw else None
    return FixPlanResponse(
        scan_id=str(plan_row["scan_id"]),
        target=str(scan_row["target"]),
        status=cast(FixPlanStatus, plan_row["status"]),
        plan=plan_data,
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
    return CredentialSummaryResponse(
        id=rec.id,
        name=rec.name,
        kind=rec.kind,
        host=rec.host,
        username=rec.username,
        source=rec.source,
        extra=dict(rec.extra),
        created_by=rec.created_by,
        created_at=rec.created_at,
        updated_at=rec.updated_at,
    )
