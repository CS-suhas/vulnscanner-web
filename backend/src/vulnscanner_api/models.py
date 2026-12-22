"""Pydantic request and response schemas for the vulnscanner REST API (OpenAPI source for Orval)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

ScanKind = Literal["repository", "image", "stack"]
SeverityFilter = Literal["", "low", "medium", "high", "critical"]
SeverityName = Literal["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"]
ScanStatus = Literal["running", "done", "failed", "needs_tags", "needs_values", "cancelled"]
FixPlanStatus = Literal["running", "done", "failed", "cancelled"]
FixPlanDownloadFormat = Literal["markdown", "json", "renovate", "fixer"]
ReportFormat = Literal["json", "markdown", "sarif", "cyclonedx", "fixer"]
EventKind = Literal["phase", "step", "warning"]
CredentialKindLiteral = Literal["git_https", "git_ssh", "docker_registry", "helm_repo"]
CredentialSourceLiteral = Literal["db", "cluster"]


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    version: str
    vulnscanner_version: str
    workspace_root: str | None = None
    disable_local_fs: bool = False
    oidc_enabled: bool = False


class ReadinessResponse(BaseModel):
    status: Literal["ready", "not_ready"]
    database: Literal["ok", "error"]
    encryption_configured: bool = False


class AuthConfigResponse(BaseModel):
    enabled: bool = False
    issuer_url: str = ""
    client_id: str = ""
    disable_local_fs: bool = False
    admin_role: str = "vulnscanner-admin"
    vulnfixer_url: str = ""


class UserInfoResponse(BaseModel):
    sub: str
    username: str
    email: str | None = None
    roles: list[str] = Field(default_factory=list)
    is_admin: bool = False


class SseTicketResponse(BaseModel):
    ticket: str
    expires_in: int


class CredentialCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120, description="Display name for the credential")
    kind: CredentialKindLiteral = Field(
        ..., description="Credential type: git_https, git_ssh, docker_registry, helm_repo"
    )
    host: str = Field(..., min_length=1, max_length=512, description="Hostname, registry, or Helm repo URL")
    username: str = Field(default="", max_length=256, description="Username (optional for SSH keys or PATs)")
    secret: str = Field(..., min_length=1, description="PAT, password, or PEM SSH private key (stored encrypted)")
    extra: dict[str, Any] = Field(
        default_factory=dict,
        description="Optional non-secret metadata (e.g. repo_name, insecure)",
    )


class CredentialSummaryResponse(BaseModel):
    id: str
    name: str
    kind: CredentialKindLiteral
    host: str
    username: str = ""
    source: CredentialSourceLiteral = "db"
    extra: dict[str, Any] = Field(default_factory=dict)
    created_by: str = "anonymous"
    created_at: str = ""
    updated_at: str = ""


class KeyValuePair(BaseModel):
    key: str = Field(..., min_length=1, description="Key name (e.g. api.image.tag)")
    value: str = Field(..., description="Value for the key")


class InlineValuesFile(BaseModel):
    filename: str = Field(default="values.yaml", description="Original filename of the imported YAML values file")
    content: str = Field(..., description="Raw YAML content of the imported values file")
    key: str = Field(
        default="",
        description="Optional nested key path (like file.yaml#key) to select a sub-map inside the YAML file",
    )


class GitValuesFile(BaseModel):
    git_url: str = Field(
        ...,
        description="Git repository URL containing the values file (e.g. https://github.com/org/gitops-repo.git)",
    )
    git_ref: str = Field(
        default="",
        description="Optional Git branch or tag in the values repository",
    )
    path: str = Field(
        ...,
        description="Relative path to the values YAML file inside the repository (e.g. envs/prod/values.yaml)",
    )
    key: str = Field(
        default="",
        description="Optional nested key path (like file.yaml#key) to select a sub-map inside the YAML file",
    )


class ScanCreateRequest(BaseModel):
    kind: ScanKind = Field(default="repository", description="What type of target to scan")
    path: str = Field(
        default="",
        description="Local repository/Helm chart folder path, or optional subfolder when git_url is set",
    )
    git_url: str = Field(
        default="",
        description="Git repository URL to shallow-clone and scan (e.g. https://github.com/org/repo.git)",
    )
    git_ref: str = Field(
        default="",
        description="Optional Git branch or tag to check out when scanning a Git repository",
    )
    no_images: bool = Field(
        default=False,
        description="Repository scan only: skip scanning container images referenced in Dockerfiles",
    )
    extra_images: list[str] = Field(
        default_factory=list,
        description="Additional container image references to scan alongside the target",
    )
    ref: str = Field(default="", description="Container image reference (e.g. nginx:1.27 or acr.io/app@sha256:...)")
    chart: str = Field(default="", description="Remote Helm chart reference (e.g. oci://registry/path/chart)")
    version: str = Field(default="", description="Helm chart version (for remote charts)")
    values: list[str] = Field(
        default_factory=list,
        description="Helm values files (path/to/values.yaml or file.yaml#key)",
    )
    inline_values: list[InlineValuesFile] = Field(
        default_factory=list,
        description="Imported or pasted Helm values YAML files (applied after path-based values files)",
    )
    git_values: list[GitValuesFile] = Field(
        default_factory=list,
        description="Helm values YAML files pulled from external Git repositories (e.g. a separate GitOps repo)",
    )
    sets: dict[str, str] = Field(
        default_factory=dict,
        description="Helm --set key=value overrides (e.g. api.image.tag -> 1.2.3)",
    )
    subst: dict[str, str] = Field(
        default_factory=dict,
        description="Placeholder substitutions (e.g. myRegistry -> registry.example.com)",
    )
    stage: str = Field(
        default="",
        description="Optional GitOps deployment stage name (e.g. dev, staging, prod)",
    )
    no_repo: bool = Field(
        default=False,
        description="Helm stack only: skip scanning the chart repository's source dependencies",
    )
    allow_missing_values: bool = Field(
        default=False,
        description="Helm stack only: proceed with scan even if deploy-time {{...}} placeholders are unresolved",
    )
    config_file: str = Field(
        default="",
        description="Optional path to a .vulnscanner.yaml config file (defaults to the folder's .vulnscanner.yaml)",
    )
    fail_on: SeverityFilter = Field(
        default="",
        description="Minimum severity that fails the quality gate (empty uses config default)",
    )
    fail_on_unchecked: bool = Field(
        default=False,
        description="Fail the quality gate if any image or stack member could not be checked",
    )


class SubmitTagsRequest(BaseModel):
    tags: dict[str, str] = Field(
        ...,
        description="Map of Helm values key (tag_key) to deployed image tag",
    )


class SubmitValuesRequest(BaseModel):
    tags: dict[str, str] = Field(
        default_factory=dict,
        description="Map of Helm values key (tag_key) to deployed image tag",
    )
    subst: dict[str, str] = Field(
        default_factory=dict,
        description="Map of deploy-time placeholder name to value",
    )
    allow_missing_values: bool = Field(
        default=False,
        description="Proceed with scan even if some placeholders remain unresolved",
    )


class ProgressEventSchema(BaseModel):
    seq: int
    kind: EventKind
    message: str
    current: int = 0
    total: int = 0


class SeverityCountsSchema(BaseModel):
    critical: int = 0
    high: int = 0
    medium: int = 0
    low: int = 0
    unknown: int = 0


class UncheckedSchema(BaseModel):
    target: str
    error: str
    hint: str = ""


class ComponentSchema(BaseModel):
    purl: str
    name: str
    version: str
    ecosystem: str
    relation: str = ""
    resolved: bool = True
    sources: list[str] = Field(default_factory=list)
    source_package: str = ""
    cpe: str = ""


class VulnerabilitySchema(BaseModel):
    id: str
    summary: str = ""
    aliases: list[str] = Field(default_factory=list)
    upstream: list[str] = Field(default_factory=list)
    severity: SeverityName = "UNKNOWN"
    score: float = 0.0
    vector: str = ""
    severity_source: str = ""
    fixed: list[str] = Field(default_factory=list)
    references: list[str] = Field(default_factory=list)


class FindingSchema(BaseModel):
    component: ComponentSchema
    vulnerability: VulnerabilitySchema


class IgnoredSchema(BaseModel):
    component: ComponentSchema
    vulnerability: VulnerabilitySchema
    reason: str = ""
    until: str = ""


class ImageResultSchema(BaseModel):
    ref: str
    requested: str = ""
    digest: str = ""
    origins: list[str] = Field(default_factory=list)
    packages: int = 0
    error: str = ""
    hint: str = ""
    helm_chart: bool = False


class StackMemberSchema(BaseModel):
    name: str
    kind: str
    image: str
    requested: str = ""
    packages: int = 0
    counts: SeverityCountsSchema = Field(default_factory=SeverityCountsSchema)
    error: str = ""
    hint: str = ""
    tag_from: str = ""
    tag_key: str = ""
    needs_tag: bool = False
    app_version: str = ""
    test: bool = False


class PlaceholderSchema(BaseModel):
    token: str
    name: str
    images: list[str] = Field(default_factory=list)
    value: str = ""
    suggestions: list[str] = Field(default_factory=list)


class StackSchema(BaseModel):
    name: str
    rendered: bool
    members: list[StackMemberSchema] = Field(default_factory=list)
    placeholders: list[PlaceholderSchema] = Field(default_factory=list)
    gitops: str = ""


class ChartInfoSchema(BaseModel):
    path: str
    name: str
    version: str = ""
    dependencies: list[str] = Field(default_factory=list)


class ScanSummarySchema(BaseModel):
    packages: int
    findings: int
    affected_packages: int
    counts: SeverityCountsSchema
    ignored: int
    unchecked: list[UncheckedSchema] = Field(default_factory=list)
    fail_on: str = ""
    fail_on_unchecked: bool = False
    at_or_above_fail_on: int = 0
    failed: bool = False


class ScanResultSchema(BaseModel):
    root: str
    started_at: str = ""
    duration_ms: int = 0
    components: list[ComponentSchema] = Field(default_factory=list)
    findings: list[FindingSchema] = Field(default_factory=list)
    ignored: list[IgnoredSchema] = Field(default_factory=list)
    images: list[ImageResultSchema] = Field(default_factory=list)
    stack: StackSchema | None = None
    charts: list[ChartInfoSchema] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    summary: ScanSummarySchema


class MissingTagSchema(BaseModel):
    name: str
    image: str
    tag_key: str
    app_version: str = ""
    tags: list[str] = Field(default_factory=list)


class ScanSummaryItem(BaseModel):
    id: str
    kind: ScanKind
    target: str
    status: ScanStatus
    findings_count: int | None = None
    unchecked_count: int | None = None
    gate_failed: bool | None = None


def _default_report_formats() -> list[ReportFormat]:
    return ["json", "markdown", "sarif", "cyclonedx", "fixer"]


class ScanDetailResponse(BaseModel):
    id: str
    status: ScanStatus
    target: str
    request: ScanCreateRequest
    events: list[ProgressEventSchema] = Field(default_factory=list)
    result: ScanResultSchema | None = None
    missing_tags: list[MissingTagSchema] = Field(default_factory=list)
    missing_placeholders: list[PlaceholderSchema] = Field(default_factory=list)
    helm_chart_ref: bool = False
    error: str | None = None
    error_hint: str | None = None
    report_formats: list[ReportFormat] = Field(default_factory=_default_report_formats)


class InspectImageSchema(BaseModel):
    ref: str
    status: str
    members: list[str] = Field(default_factory=list)
    hint: str = ""
    digest: str = ""
    tag_key: str = ""
    app_version: str = ""
    test: bool = False
    tags: list[str] = Field(default_factory=list)
    similar: list[str] = Field(default_factory=list)


class InspectWorkloadSchema(BaseModel):
    name: str
    status: str
    containers: list[str] = Field(default_factory=list)


class InspectionResponse(BaseModel):
    stack: StackSchema
    images: list[InspectImageSchema] = Field(default_factory=list)
    workloads: list[InspectWorkloadSchema] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    chart_info: list[ChartInfoSchema] = Field(default_factory=list)


class FieldValidationError(BaseModel):
    field: str
    message: str


class ApiErrorResponse(BaseModel):
    detail: str
    hint: str | None = None
    field_errors: list[FieldValidationError] = Field(default_factory=list)


class FixStepSchema(BaseModel):
    ecosystem: str
    name: str
    current: str
    target: str
    kind: str
    severity: SeverityName
    files: list[str] = Field(default_factory=list)
    sources: list[str] = Field(default_factory=list)
    fixes: list[str] = Field(default_factory=list)
    remaining: list[str] = Field(default_factory=list)
    added: list[str] = Field(default_factory=list)
    checked: list[str] = Field(default_factory=list)
    next_major: str = ""


class FixNotPlannedSchema(BaseModel):
    ecosystem: str
    name: str
    version: str
    reason: str
    hint: str = ""
    severity: SeverityName
    advisories: list[str] = Field(default_factory=list)
    sources: list[str] = Field(default_factory=list)
    target: str = ""
    next_major: str = ""


class FixPlanSummarySchema(BaseModel):
    steps: int = 0
    patch: int = 0
    minor: int = 0
    fixes: int = 0
    not_planned: int = 0


class FixPlanDataSchema(BaseModel):
    root: str
    steps: list[FixStepSchema] = Field(default_factory=list)
    not_planned: list[FixNotPlannedSchema] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    summary: FixPlanSummarySchema


def _default_fix_plan_formats() -> list[FixPlanDownloadFormat]:
    return ["renovate", "markdown", "json", "fixer"]


class FixPlanResponse(BaseModel):
    scan_id: str
    target: str
    status: FixPlanStatus
    plan: FixPlanDataSchema | None = None
    error: str | None = None
    error_hint: str | None = None
    download_formats: list[FixPlanDownloadFormat] = Field(default_factory=_default_fix_plan_formats)


class GitOpsStageSchema(BaseModel):
    name: str
    dir: str
    values: str = ""
    values_spec: str = ""
    chart: str = ""
    version: str = ""
    issue: str = ""
    is_current: bool = False


class GitOpsDeploymentSchema(BaseModel):
    product: str
    dir: str
    chart: str
    local_chart: str = ""
    subchart: bool = False
    stages: list[GitOpsStageSchema] = Field(default_factory=list)


class DeploymentsRequest(BaseModel):
    path: str = ""
    git_url: str = ""
    git_ref: str = ""
    config_file: str = ""


class DeploymentsResponse(BaseModel):
    deployments: list[GitOpsDeploymentSchema] = Field(default_factory=list)
    message: str = ""


class FsEntrySchema(BaseModel):
    name: str
    path: str
    is_dir: bool
    is_chart: bool = False
    is_values: bool = False
    is_config: bool = False


class BrowseResponse(BaseModel):
    current_path: str
    parent_path: str | None = None
    entries: list[FsEntrySchema] = Field(default_factory=list)


class SavedScanCreateRequest(BaseModel):
    id: str | None = Field(default=None, description="Optional existing ID to update")
    name: str = Field(..., min_length=1, max_length=120)
    request: ScanCreateRequest
    shared: bool = True


class SavedScanResponse(BaseModel):
    id: str
    name: str
    kind: ScanKind
    request: ScanCreateRequest
    created_by: str = "anonymous"
    shared: bool = True
    created_at: str
    updated_at: str
