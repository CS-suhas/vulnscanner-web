"""Validation and conversion from API request payloads into internal ScanRequest objects."""

from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field
from pathlib import Path

import yaml
from vulnscanner import Config, GitValues, InlineValues, Severity, StackOptions, is_valid_git_url, values_file

from .models import GitValuesFile, InlineValuesFile, ScanCreateRequest, ScanKind, SeverityFilter

MAX_INLINE_VALUES_FILES = 20
MAX_GIT_VALUES_FILES = 20
MAX_INLINE_VALUES_BYTES = 2 * 1024 * 1024


class ValidationError(ValueError):
    """A pre-scan validation error tied to a specific request field."""

    def __init__(self, field_name: str, message: str) -> None:
        super().__init__(message)
        self.field = field_name


@dataclass(frozen=True)
class ScanRequest:
    kind: ScanKind = "repository"
    path: str = ""
    git_url: str = ""
    git_ref: str = ""
    no_images: bool = False
    extra_images: tuple[str, ...] = ()
    ref: str = ""
    chart: str = ""
    version: str = ""
    values: tuple[str, ...] = ()
    inline_values: tuple[InlineValues, ...] = ()
    git_values: tuple[GitValues, ...] = ()
    sets: dict[str, str] = field(default_factory=dict)
    subst: dict[str, str] = field(default_factory=dict)
    stage: str = ""
    no_repo: bool = False
    allow_missing_values: bool = False
    config_file: str = ""
    fail_on: SeverityFilter = ""
    fail_on_unchecked: bool = False

    @property
    def target(self) -> str:
        if self.kind == "image":
            return self.ref
        if self.git_url:
            base = f"{self.git_url}@{self.git_ref}" if self.git_ref else self.git_url
            return f"{base} ({self.path})" if self.path else base
        return self.path or self.chart

    def with_sets(self, sets: dict[str, str]) -> ScanRequest:
        return dataclasses.replace(self, sets={**self.sets, **sets})

    def with_values(
        self,
        sets: dict[str, str],
        subst: dict[str, str],
        allow_missing_values: bool = False,
    ) -> ScanRequest:
        return dataclasses.replace(
            self,
            sets={**self.sets, **sets},
            subst={**self.subst, **subst},
            allow_missing_values=self.allow_missing_values or allow_missing_values,
        )

    def to_schema(self) -> ScanCreateRequest:
        return ScanCreateRequest(
            kind=self.kind,
            path=self.path,
            git_url=self.git_url,
            git_ref=self.git_ref,
            no_images=self.no_images,
            extra_images=list(self.extra_images),
            ref=self.ref,
            chart=self.chart,
            version=self.version,
            values=list(self.values),
            inline_values=[
                InlineValuesFile(filename=iv.filename, content=iv.content, key=iv.key)
                for iv in self.inline_values
            ],
            git_values=[
                GitValuesFile(git_url=gv.git_url, git_ref=gv.git_ref, path=gv.path, key=gv.key)
                for gv in self.git_values
            ],
            sets=dict(self.sets),
            subst=dict(self.subst),
            stage=self.stage,
            no_repo=self.no_repo,
            allow_missing_values=self.allow_missing_values,
            config_file=self.config_file,
            fail_on=self.fail_on,
            fail_on_unchecked=self.fail_on_unchecked,
        )

    def stack_options(self, repo_root: Path | None = None) -> StackOptions:
        opts: StackOptions = {}
        if self.chart:
            opts["chart"] = self.chart
        if self.version:
            opts["version"] = self.version
        if self.values:
            resolved_values: list[str] = []
            for v in self.values:
                file_path, key = values_file(v)
                p = Path(file_path)
                if repo_root is not None and not p.is_absolute():
                    resolved_file = str(repo_root / p)
                    resolved_values.append(f"{resolved_file}#{key}" if key else resolved_file)
                else:
                    resolved_values.append(v)
            opts["values"] = resolved_values
        if self.git_values:
            opts["git_values"] = list(self.git_values)
        if self.inline_values:
            opts["inline_values"] = list(self.inline_values)
        if self.sets:
            opts["sets"] = dict(self.sets)
        if self.subst:
            opts["subst"] = dict(self.subst)
        if self.stage:
            opts["stage"] = self.stage
        if self.no_repo:
            opts["no_repo"] = True
        if self.extra_images:
            opts["images"] = list(self.extra_images)
        if not self.allow_missing_values:
            opts["strict_placeholders"] = True
        return opts

    def load_config(self, resolved_path: Path | None = None) -> Config:
        if self.config_file:
            return Config.load(self.config_file)
        if resolved_path is not None:
            return Config.load(resolved_path)
        if self.kind != "image" and self.path and not self.git_url:
            return Config.load(self.path)
        return Config()

    def gates(self, config: Config) -> tuple[Severity | None, bool]:
        fail_on = Severity.parse(self.fail_on) if self.fail_on else config.fail_on
        return fail_on, self.fail_on_unchecked or config.fail_on_unchecked


def parse_scan_request(
    payload: ScanCreateRequest,
    *,
    disable_local_fs: bool = False,
    workspace_root: Path | None = None,
) -> ScanRequest:
    """Normalizes and validates a ScanCreateRequest before starting a scan or inspection."""
    inline = tuple(
        InlineValues(
            filename=Path(iv.filename.strip() or "values.yaml").name,
            content=iv.content,
            key=iv.key.strip(),
        )
        for iv in payload.inline_values
        if iv.content.strip()
    )
    git_vals = tuple(
        GitValues(
            git_url=gv.git_url.strip(),
            git_ref=gv.git_ref.strip(),
            path=gv.path.strip(),
            key=gv.key.strip(),
        )
        for gv in payload.git_values
        if gv.git_url.strip() or gv.path.strip()
    )
    req = ScanRequest(
        kind=payload.kind,
        path=payload.path.strip(),
        git_url=payload.git_url.strip(),
        git_ref=payload.git_ref.strip(),
        no_images=payload.no_images,
        extra_images=tuple(s.strip() for s in payload.extra_images if s.strip()),
        ref=payload.ref.strip(),
        chart=payload.chart.strip(),
        version=payload.version.strip(),
        values=tuple(s.strip() for s in payload.values if s.strip()),
        inline_values=inline,
        git_values=git_vals,
        sets={k.strip(): v.strip() for k, v in payload.sets.items() if k.strip()},
        subst={k.strip(): v.strip() for k, v in payload.subst.items() if k.strip()},
        stage=payload.stage.strip(),
        no_repo=payload.no_repo,
        allow_missing_values=payload.allow_missing_values,
        config_file=payload.config_file.strip(),
        fail_on=payload.fail_on,
        fail_on_unchecked=payload.fail_on_unchecked,
    )
    validate_scan_request(req, disable_local_fs=disable_local_fs, workspace_root=workspace_root)
    return req


def _ensure_within_workspace(path_str: str, workspace_root: Path, field_name: str) -> None:
    resolved = Path(path_str).expanduser().resolve()
    try:
        resolved.relative_to(workspace_root)
    except ValueError as exc:
        raise ValidationError(field_name, f"Path must be inside WORKSPACE_ROOT ({workspace_root}).") from exc


def validate_scan_request(
    req: ScanRequest,
    *,
    disable_local_fs: bool = False,
    workspace_root: Path | None = None,
) -> None:
    """Checks paths, Git URLs, and required fields up front so typos never produce clean-looking empty results."""
    if req.kind == "image" and not req.ref:
        raise ValidationError("ref", "Enter an image reference, e.g. nginx:1.27 or registry.example.com/app@sha256:...")
    if req.kind == "repository" and not (req.path or req.git_url):
        raise ValidationError(
            "git_url" if disable_local_fs else "path",
            "Enter a Git repository URL"
            if disable_local_fs
            else "Enter a local repository folder path or a Git repository URL",
        )
    if req.kind == "stack" and not (req.path or req.chart or req.git_url):
        raise ValidationError(
            "git_url" if disable_local_fs else "path",
            "Enter a Git repository URL or a remote chart (oci://...)"
            if disable_local_fs
            else "Enter a local Helm chart folder, a Git repository URL, or a remote chart (oci://...)",
        )
    if req.git_url and not is_valid_git_url(req.git_url):
        raise ValidationError(
            "git_url",
            "Enter a valid Git repository URL (http://, https://, ssh://, or git@host:org/repo.git)",
        )
    if req.git_ref and (req.git_ref.startswith("-") or any(ch.isspace() for ch in req.git_ref)):
        raise ValidationError("git_ref", "Enter a valid Git branch or tag name without spaces")
    if req.kind != "image" and req.path:
        if req.git_url:
            sub = Path(req.path.replace("\\", "/"))
            if sub.is_absolute() or ".." in sub.parts:
                raise ValidationError("path", "Subfolder inside a Git repository must be a relative path without '..'")
        elif disable_local_fs:
            raise ValidationError(
                "path",
                "Local filesystem scanning is disabled on this server. Provide a Git repository URL or remote chart.",
            )
        else:
            if workspace_root is not None:
                _ensure_within_workspace(req.path, workspace_root, "path")
            if not Path(req.path).is_dir():
                raise ValidationError("path", f"Folder not found: {req.path}")
    if req.config_file:
        if disable_local_fs:
            raise ValidationError("config_file", "Local config_file paths are disabled on this server.")
        if workspace_root is not None:
            _ensure_within_workspace(req.config_file, workspace_root, "config_file")
        if not Path(req.config_file).is_file():
            raise ValidationError("config_file", f"Config file not found: {req.config_file}")
    for v in req.values:
        file_path, _ = values_file(v)
        p = Path(file_path)
        if not req.git_url or p.is_absolute():
            if disable_local_fs:
                raise ValidationError(
                    "values",
                    "Local values file paths are disabled on this server. Use Git values or imported inline values.",
                )
            if workspace_root is not None:
                _ensure_within_workspace(file_path, workspace_root, "values")
            if not p.is_file():
                raise ValidationError("values", f"Values file not found: {file_path}")
    if len(req.inline_values) > MAX_INLINE_VALUES_FILES:
        raise ValidationError("inline_values", f"Too many imported values files (max {MAX_INLINE_VALUES_FILES})")
    for iv in req.inline_values:
        if len(iv.content.encode("utf-8")) > MAX_INLINE_VALUES_BYTES:
            raise ValidationError("inline_values", f"Imported values file '{iv.filename}' exceeds 2 MB limit")
        try:
            parsed = yaml.safe_load(iv.content)
        except yaml.YAMLError as exc:
            raise ValidationError("inline_values", f"Invalid YAML in '{iv.filename}': {exc}") from exc
        if parsed is not None and not isinstance(parsed, dict):
            raise ValidationError(
                "inline_values",
                f"Imported values file '{iv.filename}' must be a YAML mapping (key: value)",
            )
    _validate_git_values(req.git_values)


def _validate_git_values(git_values: tuple[GitValues, ...]) -> None:
    if len(git_values) > MAX_GIT_VALUES_FILES:
        raise ValidationError("git_values", f"Too many Git values files (max {MAX_GIT_VALUES_FILES})")
    for gv in git_values:
        if not is_valid_git_url(gv.git_url):
            raise ValidationError(
                "git_values",
                f"Enter a valid Git repository URL for values file (got '{gv.git_url or '<empty>'}')",
            )
        if gv.git_ref and (gv.git_ref.startswith("-") or any(ch.isspace() for ch in gv.git_ref)):
            raise ValidationError("git_values", f"Invalid Git branch/tag for values repo: '{gv.git_ref}'")
        if not gv.path:
            raise ValidationError("git_values", "Enter a relative file path inside the values Git repository")
        sub = Path(gv.path.replace("\\", "/"))
        if sub.is_absolute() or ".." in sub.parts:
            raise ValidationError(
                "git_values",
                f"Values file path inside Git repository must be relative without '..': '{gv.path}'",
            )
