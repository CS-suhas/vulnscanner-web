"""Background scan jobs with cancellation and replayable progress event logs."""

from __future__ import annotations

import secrets
import threading
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol, Unpack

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
)

from .git_clone import clone_repository, resolve_subpath
from .validation import ScanRequest

MAX_EVENTS = 5000
MAX_DONE = 50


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
    def __init__(self, job_id: str, request: ScanRequest) -> None:
        self.id = job_id
        self.request = request
        self.cancel = Cancel()
        self._cond = threading.Condition()
        self._events: list[Entry] = []
        self._next = 1
        self._outcome: Outcome | None = None
        self._fix: Fix | None = None

    def emit(self, event: Event) -> None:
        with self._cond:
            if self._outcome is not None:
                return
            self._events.append(Entry(self._next, event))
            self._next += 1
            del self._events[:-MAX_EVENTS]
            self._cond.notify_all()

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
    """In-memory job registry; finished jobs beyond MAX_DONE are evicted oldest first."""

    def __init__(self, factory: ScannerFactory) -> None:
        self.factory = factory
        self.closing = threading.Event()
        self._lock = threading.Lock()
        self._jobs: list[Job] = []

    def start(self, req: ScanRequest) -> Job:
        job = Job(secrets.token_hex(6), req)
        with self._lock:
            self._jobs.append(job)
            done = [j for j in self._jobs if j.done]
            for old in done[: max(0, len(done) - MAX_DONE)]:
                self._jobs.remove(old)
        threading.Thread(target=self._work, args=(job,), name=f"scan-{job.id}", daemon=True).start()
        return job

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
            job.finish(Outcome(result=result, fail_on=fail_on, fail_on_unchecked=fail_unchecked))
        except Exception as e:
            job.finish(Outcome(error=e, fail_on=fail_on, fail_on_unchecked=fail_unchecked))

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
            threading.Thread(
                target=self._plan,
                args=(job, out.result, fix),
                name=f"plan-{job.id}",
                daemon=True,
            ).start()
        return job.fix

    def _plan(self, job: Job, result: Result, fix: Fix) -> None:
        try:
            scanner = self.factory(job.request.load_config(), lambda _e: None, fix.cancel)
            job.set_fix(Fix(fix.cancel, plan=scanner.plan(result)), fix)
        except Exception as e:
            job.set_fix(Fix(fix.cancel, error=e), fix)

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            return next((j for j in self._jobs if j.id == job_id), None)

    def delete(self, job_id: str) -> bool:
        with self._lock:
            job = next((j for j in self._jobs if j.id == job_id), None)
            if job is None:
                return False
            self._jobs.remove(job)
        job.cancel.cancel()
        if (fix := job.fix) is not None:
            fix.cancel.cancel()
        return True

    def jobs(self) -> list[Job]:
        with self._lock:
            return self._jobs[::-1]

    def shutdown(self) -> None:
        self.closing.set()
        for j in self.jobs():
            j.cancel.cancel()
            if (fix := j.fix) is not None:
                fix.cancel.cancel()
