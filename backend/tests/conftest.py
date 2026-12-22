"""FastAPI TestClient fixtures with a FakeScanner (no network, no subprocesses)."""

from __future__ import annotations

import threading
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from vulnscanner import (
    Cancel,
    Cancelled,
    Component,
    Config,
    Deployment,
    Event,
    Finding,
    ImageResult,
    InspectImage,
    Inspection,
    MissingTag,
    MissingTags,
    MissingValues,
    OnEvent,
    Placeholder,
    Result,
    Severity,
    Stack,
    StackMember,
    Stage,
    Vulnerability,
)
from vulnscanner import plan as fixes

from vulnscanner_api.app import create_app


def sample_plan() -> fixes.Plan:
    step = fixes.Step(
        "npm",
        "lodash",
        "4.17.15",
        "4.17.21",
        "patch",
        Severity.HIGH,
        ["web/package.json"],
        ["web/package-lock.json"],
        ["GHSA-1111-2222-3333"],
        ["GHSA-4444-5555-6666"],
        [],
        ["4.17.19", "4.17.21"],
        "5.0.0",
    )
    skip = fixes.NotPlanned(
        "npm",
        "react",
        "17.0.2",
        "fixed only in a new major version (18.0.0)",
        "upgrade by hand",
        Severity.HIGH,
        ["GHSA-7777-8888-9999"],
        next_major="18.0.0",
    )
    return fixes.Plan("repo", [step], [skip], ["a plan warning"])


def sample_result(root: str = "repo") -> Result:
    comp = Component("pkg:npm/lodash@4.17.20", "lodash", "4.17.20", "npm", sources=["package-lock.json"])
    vuln = Vulnerability(
        "GHSA-xxxx-yyyy-zzzz",
        summary="Prototype pollution in lodash",
        aliases=["CVE-2020-8203"],
        severity=Severity.HIGH,
        score=7.4,
        fixed=["4.17.21"],
    )
    return Result(
        root=root,
        started_at="2026-12-14T10:00:00Z",
        duration_ms=1250,
        components=[comp],
        findings=[Finding(comp, vuln)],
        images=[ImageResult("registry.example/app:1", error="not authorized", hint="docker login registry.example")],
        warnings=["a warning"],
    )


@dataclass
class Plan:
    result: Result = field(default_factory=sample_result)
    block: bool = False
    inspection: Inspection | None = None
    deployments: list[Deployment] = field(default_factory=list)
    require_placeholder: str = ""
    calls: list[tuple[str, Any]] = field(default_factory=list)
    fix: fixes.Plan | Exception = field(default_factory=sample_plan)
    fix_block: bool = False


class FakeScanner:
    def __init__(self, state: Plan, config: Config, on_event: OnEvent, cancel: Cancel) -> None:
        self.state, self.config, self.on_event, self.cancel = state, config, on_event, cancel

    def _run(self) -> Result:
        self.on_event(Event("phase", "Looking for dependency files..."))
        self.on_event(Event("step", "Scanning image 1", 1, 2))
        while self.state.block:
            if self.cancel.cancelled:
                raise Cancelled("scan cancelled")
            threading.Event().wait(0.01)
        return self.state.result

    def scan_repository(self, path: str, images: bool = True, extra_images: tuple[str, ...] = ()) -> Result:
        self.state.calls.append(("repository", (path, images, extra_images)))
        return self._run()

    def scan_image(self, ref: str) -> Result:
        self.state.calls.append(("image", ref))
        return self._run()

    def scan_stack(self, path: str | None = None, **opts: Any) -> Result:
        self.state.calls.append(("stack", opts))
        ph_name = self.state.require_placeholder
        if ph_name and opts.get("strict_placeholders") and ph_name not in opts.get("subst", {}):
            ph = Placeholder(
                token=f"{{{{.metadata.annotations.{ph_name}}}}}",
                name=ph_name,
                images=["Deployment/api (api)"],
                suggestions=["registry.example.com"],
            )
            missing_tags = (
                [MissingTag("Deployment/api (api)", "acr.io/api", "api.image.tag", "1.0", ["2.0", "2.1"])]
                if "api.image.tag" not in opts.get("sets", {})
                else []
            )
            raise MissingValues(placeholders=[ph], tags=missing_tags)
        if "api.image.tag" not in opts.get("sets", {}):
            missing = MissingTag("Deployment/api (api)", "acr.io/api", "api.image.tag", "1.0", ["2.0", "2.1"])
            raise MissingTags([missing])
        res = self._run()
        res.stack = Stack("app", True, [StackMember("Deployment/api (api)", "container", "acr.io/api:2.0")])
        return res

    def inspect_stack(self, path: str | None = None, **opts: Any) -> Inspection:
        self.state.calls.append(("inspect", opts))
        if self.state.inspection is not None:
            return self.state.inspection
        return Inspection(Stack("app", True), [InspectImage("acr.io/api:2.0", "ready", ["Deployment/api"])])

    def discover_deployments(self, path: str | Path) -> list[Deployment]:
        self.state.calls.append(("deployments", str(path)))
        if self.state.deployments:
            return self.state.deployments
        p = Path(path)
        return [
            Deployment(
                root=p,
                product="demo",
                dir=p,
                chart="oci://registry.example.com/demo",
                stages=[Stage(name="dev", dir=p / "dev", values=str(p / "dev" / "values.yaml"))],
            )
        ]

    def plan(self, res: Result) -> fixes.Plan:
        self.state.calls.append(("plan", res.root))
        while self.state.fix_block:
            if self.cancel.cancelled:
                raise Cancelled("plan cancelled")
            threading.Event().wait(0.01)
        if isinstance(self.state.fix, Exception):
            raise self.state.fix
        return self.state.fix


@pytest.fixture
def plan() -> Plan:
    return Plan()


@pytest.fixture
def client(plan: Plan, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("VULNSCANNER_ALLOW_ANONYMOUS_LOCAL", "true")
    app = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(plan, config, on_event, cancel),
        heartbeat=0.05,
    )
    with TestClient(app) as c:
        yield c
