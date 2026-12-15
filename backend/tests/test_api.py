"""End-to-end API tests: health, scans, SSE streaming, cancellation, missing tags, reports, inspection, validation."""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from fastapi.testclient import TestClient
from pytest import MonkeyPatch

import vulnscanner_api.jobs as jobs_mod
from conftest import Plan
from vulnscanner_api.git_clone import is_valid_git_url, rewrite_clone_url


def wait_for_status(client: TestClient, scan_id: str, expected: set[str], timeout: float = 5.0) -> dict[str, object]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        resp = client.get(f"/api/scans/{scan_id}")
        assert resp.status_code == 200
        data: dict[str, object] = resp.json()
        if data["status"] in expected:
            return data
        time.sleep(0.02)
    raise AssertionError(f"Scan {scan_id} did not reach {expected} within {timeout}s")


def test_health(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert "vulnscanner_version" in body


def test_image_scan_lifecycle_and_reports(client: TestClient, plan: Plan) -> None:
    create = client.post("/api/scans", json={"kind": "image", "ref": "nginx:1.27", "fail_on": "high"})
    assert create.status_code == 201
    scan_id = create.json()["id"]

    detail = wait_for_status(client, scan_id, {"done"})
    assert detail["target"] == "nginx:1.27"
    result = detail["result"]
    assert isinstance(result, dict)
    assert result["summary"]["findings"] == 1
    assert result["summary"]["failed"] is True
    assert len(result["summary"]["unchecked"]) == 1
    assert result["warnings"] == ["a warning"]
    assert len(result["findings"]) == 1
    assert result["findings"][0]["vulnerability"]["id"] == "GHSA-xxxx-yyyy-zzzz"

    listed = client.get("/api/scans").json()
    assert any(item["id"] == scan_id and item["status"] == "done" for item in listed)

    for fmt in ("json", "markdown", "sarif", "cyclonedx"):
        rep = client.get(f"/api/scans/{scan_id}/report/{fmt}")
        assert rep.status_code == 200
        assert "attachment;" in rep.headers["content-disposition"]
        assert len(rep.content) > 10


def test_repository_scan_validation(client: TestClient, tmp_path: Path) -> None:
    bad = client.post("/api/scans", json={"kind": "repository", "path": str(tmp_path / "missing")})
    assert bad.status_code == 422
    err = bad.json()
    assert err["field_errors"][0]["field"] == "path"

    good = client.post(
        "/api/scans",
        json={"kind": "repository", "path": str(tmp_path), "no_images": True, "extra_images": ["alpine:3.20"]},
    )
    assert good.status_code == 201
    wait_for_status(client, good.json()["id"], {"done"})


def test_sse_stream_and_cancel(client: TestClient, plan: Plan) -> None:
    plan.block = True
    create = client.post("/api/scans", json={"kind": "image", "ref": "alpine:3.20"})
    assert create.status_code == 201
    scan_id = create.json()["id"]

    time.sleep(0.05)
    cancel_resp = client.post(f"/api/scans/{scan_id}/cancel")
    assert cancel_resp.status_code == 200

    detail = wait_for_status(client, scan_id, {"cancelled"})
    assert detail["status"] == "cancelled"

    with client.stream("GET", f"/api/scans/{scan_id}/events") as stream:
        assert stream.status_code == 200
        text = "".join(stream.iter_text())
    assert "event: progress" in text
    assert "event: done" in text
    assert json.dumps({"status": "cancelled"}) in text


def test_stack_missing_tags_and_rerun(client: TestClient, tmp_path: Path) -> None:
    create = client.post("/api/scans", json={"kind": "stack", "path": str(tmp_path)})
    assert create.status_code == 201
    scan_id = create.json()["id"]

    detail = wait_for_status(client, scan_id, {"needs_tags"})
    missing = detail["missing_tags"]
    assert isinstance(missing, list) and len(missing) == 1
    assert missing[0]["tag_key"] == "api.image.tag"
    assert missing[0]["tags"] == ["2.0", "2.1"]

    rerun = client.post(f"/api/scans/{scan_id}/tags", json={"tags": {"api.image.tag": "2.0"}})
    assert rerun.status_code == 201
    new_id = rerun.json()["id"]
    assert new_id != scan_id

    finished = wait_for_status(client, new_id, {"done"})
    result = finished["result"]
    assert isinstance(result, dict)
    assert result["stack"]["name"] == "app"


def test_inspect_stack(client: TestClient, tmp_path: Path) -> None:
    bad_kind = client.post("/api/inspect", json={"kind": "image", "ref": "nginx:1.27"})
    assert bad_kind.status_code == 422

    ok = client.post("/api/inspect", json={"kind": "stack", "path": str(tmp_path)})
    assert ok.status_code == 200
    body = ok.json()
    assert body["stack"]["name"] == "app"
    assert body["images"][0]["status"] == "ready"


def test_git_url_validation_and_localhost_rewrite(client: TestClient, monkeypatch: MonkeyPatch) -> None:
    assert is_valid_git_url("https://github.com/org/repo.git")
    assert is_valid_git_url("http://127.0.0.1:3000/org/sample-service")
    assert is_valid_git_url("git@github.com:org/repo.git")
    assert not is_valid_git_url("--upload-pack=evil")
    assert not is_valid_git_url("/local/path")

    monkeypatch.setenv("VULNSCANNER_REWRITE_LOCALHOST_TO", "host.docker.internal")
    assert rewrite_clone_url("http://127.0.0.1:3000/org/repo") == "http://host.docker.internal:3000/org/repo"
    assert rewrite_clone_url("https://github.com/org/repo.git") == "https://github.com/org/repo.git"

    bad_url = client.post("/api/scans", json={"kind": "repository", "git_url": "/not/a/url"})
    assert bad_url.status_code == 422
    assert bad_url.json()["field_errors"][0]["field"] == "git_url"

    bad_ref = client.post(
        "/api/scans",
        json={"kind": "repository", "git_url": "http://127.0.0.1:3000/org/repo", "git_ref": "--bad"},
    )
    assert bad_ref.status_code == 422
    assert bad_ref.json()["field_errors"][0]["field"] == "git_ref"

    bad_sub = client.post(
        "/api/scans",
        json={"kind": "repository", "git_url": "http://127.0.0.1:3000/org/repo", "path": "../escape"},
    )
    assert bad_sub.status_code == 422
    assert bad_sub.json()["field_errors"][0]["field"] == "path"


def test_git_repository_scan(client: TestClient, tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    sub = tmp_path / "services" / "api"
    sub.mkdir(parents=True)

    @contextmanager
    def fake_clone(url: str, ref: str, on_event: object, cancel: object) -> Iterator[Path]:
        assert url == "http://127.0.0.1:3000/org/sample-service"
        assert ref == "main"
        yield tmp_path

    monkeypatch.setattr(jobs_mod, "clone_repository", fake_clone)

    resp = client.post(
        "/api/scans",
        json={
            "kind": "repository",
            "git_url": "http://127.0.0.1:3000/org/sample-service",
            "git_ref": "main",
            "path": "services/api",
        },
    )
    assert resp.status_code == 201
    detail = wait_for_status(client, resp.json()["id"], {"done"})
    assert detail["target"] == "http://127.0.0.1:3000/org/sample-service@main (services/api)"
    result = detail["result"]
    assert isinstance(result, dict)
    assert result["root"] == "http://127.0.0.1:3000/org/sample-service@main (services/api)"


def wait_for_plan(client: TestClient, scan_id: str, expected: set[str], timeout: float = 5.0) -> dict[str, object]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        resp = client.get(f"/api/scans/{scan_id}/plan")
        assert resp.status_code == 200
        data: dict[str, object] = resp.json()
        if data["status"] in expected:
            return data
        time.sleep(0.02)
    raise AssertionError(f"Plan {scan_id} did not reach {expected} within {timeout}s")


def test_fix_plan_lifecycle_and_downloads(client: TestClient, tmp_path: Path) -> None:
    create = client.post("/api/scans", json={"kind": "repository", "path": str(tmp_path)})
    assert create.status_code == 201
    scan_id = create.json()["id"]
    wait_for_status(client, scan_id, {"done"})

    assert client.get(f"/api/scans/{scan_id}/plan").status_code == 404

    start = client.post(f"/api/scans/{scan_id}/plan")
    assert start.status_code == 201

    finished = wait_for_plan(client, scan_id, {"done"})
    plan_data = finished["plan"]
    assert isinstance(plan_data, dict)
    assert plan_data["summary"]["steps"] == 1
    assert plan_data["summary"]["not_planned"] == 1
    assert plan_data["steps"][0]["target"] == "4.17.21"

    renovate = client.get(f"/api/scans/{scan_id}/plan/download/renovate")
    assert renovate.status_code == 200
    assert "renovate.json" in renovate.headers["content-disposition"]
    assert "lodash" in renovate.text

    md = client.get(f"/api/scans/{scan_id}/plan/download/markdown")
    assert md.status_code == 200
    assert "lodash" in md.text

    js = client.get(f"/api/scans/{scan_id}/plan/download/json")
    assert js.status_code == 200
    assert json.loads(js.text)["steps"][0]["target"] == "4.17.21"


def test_fix_plan_cancel(client: TestClient, plan: Plan, tmp_path: Path) -> None:
    create = client.post("/api/scans", json={"kind": "repository", "path": str(tmp_path)})
    assert create.status_code == 201
    scan_id = create.json()["id"]
    wait_for_status(client, scan_id, {"done"})

    plan.fix_block = True
    start = client.post(f"/api/scans/{scan_id}/plan")
    assert start.status_code == 201

    time.sleep(0.05)
    cancel = client.post(f"/api/scans/{scan_id}/plan/cancel")
    assert cancel.status_code == 200

    cancelled = wait_for_plan(client, scan_id, {"cancelled"})
    assert cancelled["status"] == "cancelled"


def test_inline_values_and_missing_values_flow(client: TestClient, plan: Plan, tmp_path: Path) -> None:
    bad_yaml = client.post(
        "/api/scans",
        json={
            "kind": "stack",
            "path": str(tmp_path),
            "inline_values": [{"filename": "bad.yaml", "content": "a: [unclosed"}],
        },
    )
    assert bad_yaml.status_code == 422
    assert bad_yaml.json()["field_errors"][0]["field"] == "inline_values"

    plan.require_placeholder = "myRegistry"
    create = client.post(
        "/api/scans",
        json={
            "kind": "stack",
            "path": str(tmp_path),
            "inline_values": [{"filename": "override.yaml", "content": "api:\n  replicas: 2\n", "key": "api"}],
        },
    )
    assert create.status_code == 201
    scan_id = create.json()["id"]

    detail = wait_for_status(client, scan_id, {"needs_values"})
    phs = detail["missing_placeholders"]
    assert isinstance(phs, list) and len(phs) == 1
    assert phs[0]["name"] == "myRegistry"
    assert len(detail["missing_tags"]) == 1  # type: ignore[arg-type]

    rerun = client.post(
        f"/api/scans/{scan_id}/values",
        json={"tags": {"api.image.tag": "2.0"}, "subst": {"myRegistry": "registry.example.com"}},
    )
    assert rerun.status_code == 201
    finished = wait_for_status(client, rerun.json()["id"], {"done"})
    res = finished["result"]
    assert isinstance(res, dict)
    assert len(res["components"]) == 1
    assert res["components"][0]["name"] == "lodash"


def test_deployments_browse_and_delete(client: TestClient, tmp_path: Path) -> None:
    chart_dir = tmp_path / "mychart"
    chart_dir.mkdir()
    (chart_dir / "Chart.yaml").write_text("apiVersion: v2\nname: mychart\nversion: 0.1.0\n", encoding="utf-8")
    (tmp_path / "values.yaml").write_text("replicaCount: 1\n", encoding="utf-8")

    deps = client.post("/api/stack/deployments", json={"path": str(tmp_path)})
    assert deps.status_code == 200
    body = deps.json()
    assert len(body["deployments"]) == 1
    assert body["deployments"][0]["stages"][0]["name"] == "dev"

    browse = client.get("/api/fs/browse", params={"path": str(tmp_path)})
    assert browse.status_code == 200
    entries = browse.json()["entries"]
    assert any(e["name"] == "mychart" and e["is_chart"] is True for e in entries)
    assert any(e["name"] == "values.yaml" and e["is_values"] is True for e in entries)

    create = client.post("/api/scans", json={"kind": "image", "ref": "nginx:1.27"})
    scan_id = create.json()["id"]
    wait_for_status(client, scan_id, {"done"})
    deleted = client.delete(f"/api/scans/{scan_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/scans/{scan_id}").status_code == 404


def test_git_values_validation_and_passthrough(
    client: TestClient,
    plan: Plan,
    tmp_path: Path,
) -> None:
    bad_url = client.post(
        "/api/scans",
        json={
            "kind": "stack",
            "path": str(tmp_path),
            "git_values": [{"git_url": "not-a-url", "path": "values.yaml"}],
        },
    )
    assert bad_url.status_code == 422

    bad_traversal = client.post(
        "/api/scans",
        json={
            "kind": "stack",
            "path": str(tmp_path),
            "git_values": [{"git_url": "https://example.com/org/gitops.git", "path": "../secret.yaml"}],
        },
    )
    assert bad_traversal.status_code == 422

    create = client.post(
        "/api/scans",
        json={
            "kind": "stack",
            "path": str(tmp_path),
            "sets": {"api.image.tag": "2.0"},
            "git_values": [
                {
                    "git_url": "https://example.com/org/gitops.git",
                    "git_ref": "main",
                    "path": "envs/prod/values.yaml",
                },
                {
                    "git_url": "https://example.com/org/gitops.git",
                    "git_ref": "main",
                    "path": "envs/prod/release.yaml",
                    "key": "spec.values",
                },
            ],
        },
    )
    assert create.status_code == 201
    detail = wait_for_status(client, create.json()["id"], {"done"})
    req_obj = detail["request"]
    assert isinstance(req_obj, dict)
    assert len(req_obj["git_values"]) == 2
    stack_calls = [opts for kind, opts in plan.calls if kind == "stack"]
    assert len(stack_calls) == 1
    passed_git_values = stack_calls[0].get("git_values", [])
    assert len(passed_git_values) == 2
    assert passed_git_values[0].git_url == "https://example.com/org/gitops.git"
    assert passed_git_values[1].key == "spec.values"



