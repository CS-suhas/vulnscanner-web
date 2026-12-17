"""Background scan jobs with bounded concurrency, SQLite persistence, and replayable SSE event logs."""

from __future__ import annotations

import json
import logging
import secrets
import threading
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol, Unpack

from vulnscanner import (
    Cancel,
    Cancelled,
    Config,
    Deployment,
    Event,
    Inspection,
    OnEvent,
    Result,
    Severity,
    StackOptions,
    plan,
    reports,
)

from .db import Database
from .git_clone import clone_repository, resolve_subpath
from .validation import ScanRequest

logger = logging.getLogger("vulnscanner_api.jobs")

MAX_EVENTS = 5000
MAX_DONE = 200
REPORT_FORMATS: tuple[str, ...] = ("json", "markdown", "sarif", "cyclonedx", "fixer")


class ScannerLike(Protocol):
    """The subset of vulnscanner.Scanner used by the API (tests inject a fake)."""

    def scan_repository(self, path: str, images: bool = ..., extra_images: tuple[str, ...] = ...) -> Result: ...
    def scan_image(self, ref: str) -> Result: ...
    def scan_stack(self, path: str | None = ..., **opts: Unpack[StackOptions]) -> Result: ...
    def inspect_stack(self, path: str | None = ..., **opts: Unpack[StackOptions]) -> Inspection: ...
    def discover_deployments(self, path: str | Path) -> list[Deployment]: ...
    def plan(self, res: Result) -> plan.Plan: ...


ScannerFactory = Callable[[Config, OnEvent, Cancel], ScannerLike]


@dataclass(frozen=True)
class Entry:
    seq: int
    event: Event


@dataclass(frozen=True)
class Outcome:
    result: Result | None = None
    error: Exception | None = None
    fail_on: Severity | None = None
    fail_on_unchecked: bool = False

    @property
    def cancelled(self) -> bool:
        return isinstance(self.error, Cancelled)


@dataclass(frozen=True)
class Fix:
    """The fix plan of a job's result: running (neither set), done (plan) or failed (error)."""

    cancel: Cancel
    plan: plan.Plan | None = None
    error: Exception | None = None

    @property
    def running(self) -> bool:
        return self.plan is None and self.error is None

    @property
    def cancelled(self) -> bool:
        return isinstance(self.error, Cancelled)


class Job:
    def __init__(
        self,
        job_id: str,
        request: ScanRequest,
        *,
        created_by: str = "anonymous",
        on_emit: Callable[[Job, Entry], None] | None = None,
    ) -> None:
        self.id = job_id
        self.request = request
        self.created_by = created_by
        self._on_emit = on_emit
        self.cancel = Cancel()
        self._cond = threading.Condition()
        self._events: list[Entry] = []
        self._next = 1
        self._outcome: Outcome | None = None
        self._fix: Fix | None = None

    def emit(self, event: Event) -> None:
        entry: Entry | None = None
        with self._cond:
            if self._outcome is not None:
                return
            entry = Entry(self._next, event)
            self._events.append(entry)
            self._next += 1
            del self._events[:-MAX_EVENTS]
            self._cond.notify_all()
        if entry is not None and self._on_emit is not None:
            self._on_emit(self, entry)

    def finish(self, outcome: Outcome) -> None:
        with self._cond:
            self._outcome = outcome
            self._cond.notify_all()

    @property
    def outcome(self) -> Outcome | None:
        with self._cond:
            return self._outcome

    @property
    def done(self) -> bool:
        return self.outcome is not None

    @property
    def fix(self) -> Fix | None:
        with self._cond:
            return self._fix

    def set_fix(self, fix: Fix, expected: Fix | None) -> bool:
        """Replaces the fix state if it still is `expected` (so two clicks start one plan)."""
        with self._cond:
            if self._fix is not expected:
                return False
            self._fix = fix
            return True

    def snapshot_events(self) -> list[Entry]:
        with self._cond:
            return list(self._events)

    def since(self, seq: int) -> tuple[list[Entry], bool]:
        with self._cond:
            return [e for e in self._events if e.seq > seq], self._outcome is not None

    def wait(self, seq: int, timeout: float) -> None:
        with self._cond:
            self._cond.wait_for(lambda: self._outcome is not None or self._next - 1 > seq, timeout)

    def follow(self, seq: int, closing: threading.Event, heartbeat: float) -> Iterator[Entry | None]:
        while not closing.is_set():
            entries, done = self.since(seq)
            for e in entries:
                seq = e.seq
                yield e
            if done:
                return
            if not entries:
                yield None
            self.wait(seq, heartbeat)


def run_scan(
    scanner: ScannerLike,
    req: ScanRequest,
    resolved_path: Path | None = None,
    repo_root: Path | None = None,
) -> Result:
    target_path = str(resolved_path) if resolved_path is not None else req.path
    match req.kind:
        case "image":
            return scanner.scan_image(req.ref)
        case "stack":
            return scanner.scan_stack(target_path or None, **req.stack_options(repo_root))
    return scanner.scan_repository(target_path, images=not req.no_images, extra_images=req.extra_images)


class Registry:
    """Bounded worker pool + SQLite-backed job registry with live in-memory SSE tracking."""

    def __init__(
        self,
        factory: ScannerFactory,
        *,
        db: Database | None = None,
        max_concurrent_scans: int = 3,
        max_done: int = MAX_DONE,
    ) -> None:
        self.factory = factory
        self.db = db
        self.max_done = max_done
        self.closing = threading.Event()
        self._lock = threading.Lock()
        self._jobs: list[Job] = []
        self._scan_pool = ThreadPoolExecutor(max_workers=max(1, max_concurrent_scans), thread_name_prefix="scan")
        plan_workers = max(1, min(2, max_concurrent_scans))
        self._plan_pool = ThreadPoolExecutor(max_workers=plan_workers, thread_name_prefix="plan")

    def _persist_event(self, job: Job, entry: Entry) -> None:
        if self.db is None:
            return
        try:
            self.db.append_scan_event(
                scan_id=job.id,
                seq=entry.seq,
                kind=entry.event.kind,
                message=entry.event.message,
                current=entry.event.current,
                total=entry.event.total,
            )
        except Exception:
            logger.exception("Failed to persist scan event scan_id=%s seq=%s", job.id, entry.seq)

    def start(self, req: ScanRequest, *, created_by: str = "anonymous") -> Job:
        job = Job(secrets.token_hex(6), req, created_by=created_by, on_emit=self._persist_event)
        if self.db is not None:
            self.db.insert_scan(
                scan_id=job.id,
                kind=req.kind,
                target=req.target,
                request_json=req.to_schema().model_dump_json(),
                created_by=created_by,
            )
        with self._lock:
            self._jobs.append(job)
            done = [j for j in self._jobs if j.done]
            for old in done[: max(0, len(done) - self.max_done)]:
                self._jobs.remove(old)
        self._scan_pool.submit(self._work, job)
        return job

    def _persist_completion(self, job: Job, outcome: Outcome) -> None:
        if self.db is None:
            return
        from .serializers import serialize_job_detail  # noqa: PLC0415

        try:
            detail = serialize_job_detail(job)
            reports_map: dict[str, str] | None = None
            findings_count: int | None = None
            unchecked_count: int | None = None
            gate_failed: bool | None = None
            if outcome.result is not None:
                raw_summary = outcome.result.summary(outcome.fail_on, outcome.fail_on_unchecked)
                findings_count = int(raw_summary["findings"])
                unchecked_count = len(raw_summary["unchecked"])
                gate_failed = bool(raw_summary["failed"])
                reports_map = {}
                for fmt in REPORT_FORMATS:
                    try:
                        reports_map[fmt] = reports.render(
                            outcome.result, fmt, outcome.fail_on, outcome.fail_on_unchecked
                        )
                    except Exception:
                        logger.exception("Failed to pre-render %s report for scan_id=%s", fmt, job.id)

            self.db.update_scan_completion(
                scan_id=job.id,
                status=detail.status,
                result_json=detail.result.model_dump_json() if detail.result is not None else None,
                missing_tags_json=json.dumps([t.model_dump() for t in detail.missing_tags]),
                missing_placeholders_json=json.dumps([p.model_dump() for p in detail.missing_placeholders]),
                helm_chart_ref=detail.helm_chart_ref,
                error=detail.error,
                error_hint=detail.error_hint,
                fail_on=outcome.fail_on.name.lower() if outcome.fail_on is not None else None,
                fail_on_unchecked=outcome.fail_on_unchecked,
                findings_count=findings_count,
                unchecked_count=unchecked_count,
                gate_failed=gate_failed,
                reports_map=reports_map,
            )
            self.db.prune_old_scans(self.max_done)
        except Exception:
            logger.exception("Failed to persist scan completion for scan_id=%s", job.id)

    def _work(self, job: Job) -> None:
        fail_on, fail_unchecked = None, False
        req = job.request
        try:
            if req.git_url and req.kind != "image":
                with clone_repository(req.git_url, req.git_ref, job.emit, job.cancel) as repo_dir:
                    target_dir = resolve_subpath(repo_dir, req.path)
                    config = req.load_config(target_dir)
                    fail_on, fail_unchecked = req.gates(config)
                    result = run_scan(
                        self.factory(config, job.emit, job.cancel),
                        req,
                        resolved_path=target_dir,
                        repo_root=repo_dir,
                    )
                    result.root = req.target
            else:
                config = req.load_config()
                fail_on, fail_unchecked = req.gates(config)
                result = run_scan(self.factory(config, job.emit, job.cancel), req)
            outcome = Outcome(result=result, fail_on=fail_on, fail_on_unchecked=fail_unchecked)
            job.finish(outcome)
            self._persist_completion(job, outcome)
        except Exception as e:
            outcome = Outcome(error=e, fail_on=fail_on, fail_on_unchecked=fail_unchecked)
            job.finish(outcome)
            self._persist_completion(job, outcome)

    def inspect(self, req: ScanRequest) -> Inspection:
        events: list[Event] = []
        cancel = Cancel()
        if req.git_url:
            with clone_repository(req.git_url, req.git_ref, events.append, cancel) as repo_dir:
                target_dir = resolve_subpath(repo_dir, req.path)
                scanner = self.factory(req.load_config(target_dir), events.append, cancel)
                return scanner.inspect_stack(str(target_dir), **req.stack_options(repo_dir))
        scanner = self.factory(req.load_config(), events.append, cancel)
        return scanner.inspect_stack(req.path or None, **req.stack_options())

    def discover_deployments(
        self,
        path: str,
        git_url: str = "",
        git_ref: str = "",
        config_file: str = "",
    ) -> list[Deployment]:
        events: list[Event] = []
        cancel = Cancel()
        if git_url:
            with clone_repository(git_url, git_ref, events.append, cancel) as repo_dir:
                target_dir = resolve_subpath(repo_dir, path)
                cfg = Config.load(config_file) if config_file else Config.load(target_dir)
                scanner = self.factory(cfg, events.append, cancel)
                return scanner.discover_deployments(target_dir)
        target = Path(path)
        cfg = Config.load(config_file) if config_file else Config.load(target)
        scanner = self.factory(cfg, events.append, cancel)
        return scanner.discover_deployments(target)

    def plan(self, job: Job) -> Fix | None:
        """Starts the fix plan of a finished scan (unless one is running or done); None when the job has no result."""
        out = job.outcome
        if out is None or out.result is None:
            return None
        current = job.fix
        if current is not None and (current.running or current.plan is not None):
            return current
        fix = Fix(Cancel())
        if job.set_fix(fix, current):
            if self.db is not None:
                self.db.upsert_fix_plan(scan_id=job.id, status="running")
            self._plan_pool.submit(self._plan, job, out.result, fix)
        return job.fix

    def _plan(self, job: Job, result: Result, fix: Fix) -> None:
        from vulnscanner import reports  # noqa: PLC0415

        from .serializers import render_fix_plan_download, serialize_fix_plan  # noqa: PLC0415

        try:
            scanner = self.factory(job.request.load_config(), lambda _e: None, fix.cancel)
            done_fix = Fix(fix.cancel, plan=scanner.plan(result))
            job.set_fix(done_fix, fix)
            if self.db is not None and done_fix.plan is not None:
                resp = serialize_fix_plan(job, done_fix)
                plan_formats: tuple[Literal["markdown", "json", "renovate"], ...] = ("markdown", "json", "renovate")
                downloads: dict[str, str] = {
                    fmt: render_fix_plan_download(done_fix.plan, fmt)
                    for fmt in plan_formats
                }
                req = job.request.to_schema()
                out = job.outcome
                downloads["fixer"] = reports.fixer.render(
                    result,
                    done_fix.plan,
                    target={
                        "scan_id": job.id,
                        "kind": req.kind,
                        "repo_url": req.git_url,
                        "git_ref": req.git_ref,
                        "local_path": req.path,
                        "image_ref": req.ref,
                    },
                    fail_on=out.fail_on if out is not None else None,
                    fail_on_unchecked=out.fail_on_unchecked if out is not None else False,
                )
                self.db.upsert_fix_plan(
                    scan_id=job.id,
                    status=resp.status,
                    plan_json=resp.plan.model_dump_json() if resp.plan is not None else None,
                    downloads=downloads,
                )
        except Exception as e:
            err_fix = Fix(fix.cancel, error=e)
            job.set_fix(err_fix, fix)
            if self.db is not None:
                resp = serialize_fix_plan(job, err_fix)
                self.db.upsert_fix_plan(
                    scan_id=job.id,
                    status=resp.status,
                    error=resp.error,
                    error_hint=resp.error_hint,
                )

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            return next((j for j in self._jobs if j.id == job_id), None)

    def delete(self, job_id: str) -> bool:
        removed_mem = False
        job: Job | None = None
        with self._lock:
            job = next((j for j in self._jobs if j.id == job_id), None)
            if job is not None:
                self._jobs.remove(job)
                removed_mem = True
        if job is not None:
            job.cancel.cancel()
            if (fix := job.fix) is not None:
                fix.cancel.cancel()
        removed_db = self.db.delete_scan(job_id) if self.db is not None else False
        return removed_mem or removed_db

    def jobs(self) -> list[Job]:
        with self._lock:
            return self._jobs[::-1]

    def shutdown(self) -> None:
        self.closing.set()
        for j in self.jobs():
            j.cancel.cancel()
            if (fix := j.fix) is not None:
                fix.cancel.cancel()
        self._scan_pool.shutdown(wait=False, cancel_futures=True)
        self._plan_pool.shutdown(wait=False, cancel_futures=True)
