"""Production readiness tests: SQLite persistence, Keycloak OIDC JWT auth, credentials, and local-FS lockdown."""

from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import jwt
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from conftest import FakeScanner, Plan
from vulnscanner_api.app import create_app
from vulnscanner_api.db import Database
from vulnscanner_api.settings import Settings


def _make_settings(tmp_path: Path, **overrides: Any) -> Settings:
    defaults: dict[str, Any] = {
        "data_dir": tmp_path / "data",
        "db_path": str(tmp_path / "data" / "vulnscanner.db"),
        "cache_dir": tmp_path / "data" / "cache",
        "tmp_dir": tmp_path / "tmp",
        "workspace_root": None,
        "disable_local_fs": False,
        "max_concurrent_scans": 2,
        "max_saved_jobs": 50,
        "cors_origins": ("http://localhost:3000",),
        "master_key": Fernet.generate_key().decode("ascii"),
        "secrets_dir": None,
        "oidc_enabled": False,
        "oidc_issuer_url": "",
        "oidc_client_id": "",
        "oidc_audience": "",
        "oidc_jwks_url": "",
        "oidc_admin_role": "vulnscanner-admin",
        "oidc_required_role": "",
        "log_format": "json",
        "log_level": "INFO",
        "allow_anonymous_local": True,
        "vulnfixer_url": "",
    }
    defaults.update(overrides)
    return Settings(**defaults)


def _wait_done(client: TestClient, scan_id: str, headers: dict[str, str] | None = None) -> dict[str, Any]:
    deadline = time.monotonic() + 5.0
    while time.monotonic() < deadline:
        resp = client.get(f"/api/scans/{scan_id}", headers=headers)
        assert resp.status_code == 200
        data: dict[str, Any] = resp.json()
        if data["status"] != "running":
            return data
        time.sleep(0.02)
    raise AssertionError(f"Scan {scan_id} did not finish")


def test_sqlite_persistence_survives_restart(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path)
    plan = Plan()

    # First pod lifecycle: run scan, create fix plan, save a scan config
    app1 = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(plan, config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )
    with TestClient(app1) as c1:
        ready = c1.get("/api/ready")
        assert ready.status_code == 200
        assert ready.json()["database"] == "ok"

        created = c1.post("/api/scans", json={"kind": "image", "ref": "nginx:1.27"})
        assert created.status_code == 201
        scan_id = created.json()["id"]
        _wait_done(c1, scan_id)

        plan_resp = c1.post(f"/api/scans/{scan_id}/plan")
        assert plan_resp.status_code == 201
        deadline = time.monotonic() + 5.0
        while time.monotonic() < deadline:
            cur = c1.get(f"/api/scans/{scan_id}/plan").json()
            if cur["status"] == "done":
                break
            time.sleep(0.02)
        assert cur["status"] == "done"

        saved = c1.post(
            "/api/saved-scans",
            json={"name": "Prod Nginx", "request": {"kind": "image", "ref": "nginx:1.27"}},
        )
        assert saved.status_code == 201
        saved_id = saved.json()["id"]

    # Simulate an interrupted running scan left in SQLite before restart
    db = Database(cfg.db_path)
    db.insert_scan(
        scan_id="interrupted1",
        kind="image",
        target="alpine:3.20",
        request_json=json.dumps({"kind": "image", "ref": "alpine:3.20"}),
        created_by="alice",
    )
    db.close()

    # Second pod lifecycle: fresh app pointing at the same SQLite DB
    app2 = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(plan, config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )
    with TestClient(app2) as c2:
        listed = c2.get("/api/scans").json()
        by_id = {item["id"]: item for item in listed}
        assert scan_id in by_id and by_id[scan_id]["status"] == "done"
        assert "interrupted1" in by_id and by_id["interrupted1"]["status"] == "failed"

        detail = c2.get(f"/api/scans/{scan_id}").json()
        assert detail["result"]["summary"]["findings"] == 1
        assert len(detail["events"]) >= 1

        # Pre-rendered reports and fix plan downloads survive restart
        rep = c2.get(f"/api/scans/{scan_id}/report/json")
        assert rep.status_code == 200
        assert len(rep.content) > 10

        persisted_plan = c2.get(f"/api/scans/{scan_id}/plan")
        assert persisted_plan.status_code == 200
        assert persisted_plan.json()["status"] == "done"

        renovate_dl = c2.get(f"/api/scans/{scan_id}/plan/download/renovate")
        assert renovate_dl.status_code == 200

        # SSE replay works for persisted scans
        with c2.stream("GET", f"/api/scans/{scan_id}/events") as stream:
            assert stream.status_code == 200
            body = "".join(stream.iter_text())
        assert "event: done" in body

        # Saved scans survive restart
        saved_list = c2.get("/api/saved-scans").json()
        assert any(item["id"] == saved_id and item["name"] == "Prod Nginx" for item in saved_list)


@dataclass
class _FakeSigningKey:
    key: Any


class _FakeJwkClient:
    def __init__(self, public_key: Any) -> None:
        self._key = _FakeSigningKey(public_key)

    def get_signing_key_from_jwt(self, _token: str) -> _FakeSigningKey:
        return self._key


def test_keycloak_oidc_jwt_auth_and_rbac(tmp_path: Path) -> None:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()

    issuer = "https://keycloak.company.internal/realms/platform"
    client_id = "vulnscanner-web"
    cfg = _make_settings(
        tmp_path,
        oidc_enabled=True,
        oidc_issuer_url=issuer,
        oidc_client_id=client_id,
        oidc_audience=client_id,
        oidc_jwks_url=f"{issuer}/protocol/openid-connect/certs",
        oidc_admin_role="vulnscanner-admin",
    )

    def make_token(username: str, roles: list[str], *, expired: bool = False) -> str:
        now = datetime.now(UTC)
        exp = now - timedelta(minutes=5) if expired else now + timedelta(minutes=15)
        claims = {
            "sub": f"sub-{username}",
            "preferred_username": username,
            "email": f"{username}@company.internal",
            "iss": issuer,
            "aud": client_id,
            "iat": int(now.timestamp()),
            "exp": int(exp.timestamp()),
            "realm_access": {"roles": roles},
        }
        return jwt.encode(claims, private_key, algorithm="RS256")

    plan = Plan()
    app = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(plan, config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
        jwk_client=_FakeJwkClient(public_key),  # type: ignore[arg-type]
    )

    with TestClient(app) as client:
        # Public endpoints require no auth
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/ready").status_code == 200
        auth_cfg = client.get("/api/auth/config").json()
        assert auth_cfg["enabled"] is True
        assert auth_cfg["issuer_url"] == issuer

        # Missing or expired tokens get 401
        assert client.get("/api/scans").status_code == 401
        expired_hdr = {"Authorization": f"Bearer {make_token('bob', [], expired=True)}"}
        assert client.get("/api/scans", headers=expired_hdr).status_code == 401

        # Regular user can authenticate and run scans, but cannot mutate credentials
        user_token = make_token("bob", ["developer"])
        user_hdr = {"Authorization": f"Bearer {user_token}"}
        me = client.get("/api/auth/me", headers=user_hdr)
        assert me.status_code == 200
        assert me.json()["username"] == "bob"
        assert me.json()["is_admin"] is False

        created = client.post("/api/scans", json={"kind": "image", "ref": "nginx:1.27"}, headers=user_hdr)
        assert created.status_code == 201
        scan_id = created.json()["id"]
        _wait_done(client, scan_id, headers=user_hdr)

        # SSE endpoint rejects ?access_token= query parameter
        rejected = client.get(f"/api/scans/{scan_id}/events?access_token={user_token}")
        assert rejected.status_code == 401

        # SSE endpoint supports Authorization: Bearer header
        with client.stream("GET", f"/api/scans/{scan_id}/events", headers=user_hdr) as stream:
            assert stream.status_code == 200
            assert "event: done" in "".join(stream.iter_text())

        # SSE endpoint supports short-lived, single-use tickets bound to scan_id
        ticket_resp = client.post(f"/api/scans/{scan_id}/events/ticket", headers=user_hdr)
        assert ticket_resp.status_code == 200
        ticket_body = ticket_resp.json()
        assert ticket_body["expires_in"] == 30
        ticket = ticket_body["ticket"]
        assert isinstance(ticket, str) and len(ticket) >= 32

        with client.stream("GET", f"/api/scans/{scan_id}/events?ticket={ticket}") as stream:
            assert stream.status_code == 200
            assert "event: done" in "".join(stream.iter_text())

        # Replaying the same ticket fails with 401
        replay = client.get(f"/api/scans/{scan_id}/events?ticket={ticket}")
        assert replay.status_code == 401

        forbidden = client.post(
            "/api/credentials",
            json={
                "name": "Company Registry",
                "kind": "docker_registry",
                "host": "registry.company.internal",
                "username": "ci",
                "secret": "super-secret",
            },
            headers=user_hdr,
        )
        assert forbidden.status_code == 403

        # Admin can create and delete credentials
        admin_hdr = {"Authorization": f"Bearer {make_token('alice', ['vulnscanner-admin'])}"}
        cred = client.post(
            "/api/credentials",
            json={
                "name": "Company Registry",
                "kind": "docker_registry",
                "host": "registry.company.internal",
                "username": "ci",
                "secret": "super-secret",
            },
            headers=admin_hdr,
        )
        assert cred.status_code == 201
        cred_body = cred.json()
        assert "secret" not in cred_body
        assert cred_body["host"] == "registry.company.internal"


def test_hybrid_credentials_materialization(tmp_path: Path) -> None:
    secrets_dir = tmp_path / "k8s-secrets"
    (secrets_dir / "docker").mkdir(parents=True)
    (secrets_dir / "docker" / "config.json").write_text(
        json.dumps({"auths": {"cluster-reg.internal": {"username": "k8s", "password": "pw", "auth": "azhzOnB3"}}}),
        encoding="utf-8",
    )
    (secrets_dir / "git").mkdir(parents=True)
    (secrets_dir / "git" / "credentials").write_text("https://bot:tok@git.internal\n", encoding="utf-8")

    cfg = _make_settings(tmp_path, secrets_dir=secrets_dir)
    plan = Plan()
    app = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(plan, config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )

    with TestClient(app) as client:
        # Cluster secrets discovered automatically
        initial = client.get("/api/credentials").json()
        assert any(c["source"] == "cluster" and c["host"] == "cluster-reg.internal" for c in initial)
        assert any(c["source"] == "cluster" and c["host"] == "git.internal" for c in initial)

        # Add UI-managed Git HTTPS, Docker registry, and Helm repo credentials
        for payload in (
            {
                "name": "GitHub PAT",
                "kind": "git_https",
                "host": "github.com",
                "username": "x-access-token",
                "secret": "ghp_test123",
            },
            {
                "name": "Private ACR",
                "kind": "docker_registry",
                "host": "myorg.azurecr.io",
                "username": "acr-user",
                "secret": "acr-pass",
            },
            {
                "name": "Internal Helm",
                "kind": "helm_repo",
                "host": "https://charts.company.internal",
                "username": "helm-user",
                "secret": "helm-pass",
                "extra": {"repo_name": "company"},
            },
        ):
            r = client.post("/api/credentials", json=payload)
            assert r.status_code == 201

        # Verify materialized auth files exist in runtime dir with both cluster + DB creds
        docker_cfg = Path(os.environ["REGISTRY_AUTH_FILE"])
        assert docker_cfg.is_file()
        parsed_docker = json.loads(docker_cfg.read_text(encoding="utf-8"))
        assert "cluster-reg.internal" in parsed_docker["auths"]
        assert "myorg.azurecr.io" in parsed_docker["auths"]

        helm_cfg = Path(os.environ["HELM_REPOSITORY_CONFIG"])
        assert helm_cfg.is_file()
        assert "https://charts.company.internal" in helm_cfg.read_text(encoding="utf-8")

        git_cfg = Path(os.environ["GIT_CONFIG_GLOBAL"])
        assert git_cfg.is_file()
        creds_text = (git_cfg.parent / "credentials").read_text(encoding="utf-8")
        assert "github.com" in creds_text
        assert "git.internal" in creds_text


def test_disable_local_fs_and_workspace_boundary(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path, disable_local_fs=True)
    plan = Plan()
    app = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(plan, config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )

    with TestClient(app) as client:
        assert client.get("/api/fs/browse").status_code == 403

        bad_repo = client.post("/api/scans", json={"kind": "repository", "path": str(tmp_path)})
        assert bad_repo.status_code == 422

        bad_cfg = client.post(
            "/api/scans",
            json={"kind": "image", "ref": "nginx:1.27", "config_file": "/etc/passwd"},
        )
        assert bad_cfg.status_code == 422

        bad_deps = client.post("/api/stack/deployments", json={"path": str(tmp_path)})
        assert bad_deps.status_code == 422

        # Container image scans still work
        ok_img = client.post("/api/scans", json={"kind": "image", "ref": "nginx:1.27"})
        assert ok_img.status_code == 201


def test_pvc_auto_master_key_survives_restart(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path, master_key="")
    plan = Plan()

    app1 = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(plan, config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )
    with TestClient(app1) as c1:
        r = c1.post(
            "/api/credentials",
            json={
                "name": "Dev Harbor",
                "kind": "docker_registry",
                "host": "harbor.dev.internal",
                "username": "dev",
                "secret": "dev-pass",
            },
        )
        assert r.status_code == 201

    assert (cfg.data_dir / ".master-key").is_file()

    # Restart with fresh app and empty master_key: should decrypt using persisted .master-key
    app2 = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(plan, config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )
    with TestClient(app2) as c2:
        creds = c2.get("/api/credentials").json()
        assert any(c["host"] == "harbor.dev.internal" for c in creds)
        docker_cfg = Path(os.environ["REGISTRY_AUTH_FILE"])
        parsed = json.loads(docker_cfg.read_text(encoding="utf-8"))
        assert "harbor.dev.internal" in parsed["auths"]


def test_vulnfixer_url_exposed_in_runtime_config(tmp_path: Path, monkeypatch: Any) -> None:
    """VULNFIXER_URL env var is normalized and exposed on /api/auth/config."""
    monkeypatch.setenv("VULNFIXER_URL", "https://vulnfixer.example.com/ ")
    env_settings = Settings.from_env()
    assert env_settings.vulnfixer_url == "https://vulnfixer.example.com"

    cfg = _make_settings(tmp_path, vulnfixer_url=env_settings.vulnfixer_url)
    app = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(Plan(), config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )
    with TestClient(app) as client:
        auth_cfg = client.get("/api/auth/config").json()
        assert auth_cfg["vulnfixer_url"] == "https://vulnfixer.example.com"


def test_sse_ticket_scan_binding_and_expiry(tmp_path: Path) -> None:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    issuer = "https://keycloak.company.internal/realms/platform"
    client_id = "vulnscanner-web"
    cfg = _make_settings(
        tmp_path,
        oidc_enabled=True,
        oidc_issuer_url=issuer,
        oidc_client_id=client_id,
        oidc_audience=client_id,
        oidc_jwks_url=f"{issuer}/protocol/openid-connect/certs",
    )
    now = datetime.now(UTC)
    token = jwt.encode(
        {
            "sub": "sub-alice",
            "preferred_username": "alice",
            "iss": issuer,
            "aud": client_id,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=15)).timestamp()),
            "realm_access": {"roles": ["developer"]},
        },
        private_key,
        algorithm="RS256",
    )
    hdr = {"Authorization": f"Bearer {token}"}

    app = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(Plan(), config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
        jwk_client=_FakeJwkClient(public_key),  # type: ignore[arg-type]
    )

    with TestClient(app) as client:
        scan1 = client.post("/api/scans", json={"kind": "image", "ref": "nginx:1.27"}, headers=hdr).json()["id"]
        scan2 = client.post("/api/scans", json={"kind": "image", "ref": "alpine:3.20"}, headers=hdr).json()["id"]
        _wait_done(client, scan1, headers=hdr)
        _wait_done(client, scan2, headers=hdr)

        # Ticket issued for scan1 must be rejected for scan2
        ticket1 = client.post(f"/api/scans/{scan1}/events/ticket", headers=hdr).json()["ticket"]
        wrong_scan = client.get(f"/api/scans/{scan2}/events?ticket={ticket1}")
        assert wrong_scan.status_code == 401

        # Expired ticket must be rejected with 401
        app.state.ctx.verifier.sse_tickets.ttl_seconds = 0.01
        expired_ticket = client.post(f"/api/scans/{scan1}/events/ticket", headers=hdr).json()["ticket"]
        time.sleep(0.05)
        expired_resp = client.get(f"/api/scans/{scan1}/events?ticket={expired_ticket}")
        assert expired_resp.status_code == 401

        # ?access_token= query parameter is always rejected
        query_jwt = client.get(f"/api/scans/{scan1}/events?access_token={token}")
        assert query_jwt.status_code == 401


def test_generic_jwt_401_error_does_not_leak_details(tmp_path: Path) -> None:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    issuer = "https://keycloak.company.internal/realms/platform"
    client_id = "vulnscanner-web"
    cfg = _make_settings(
        tmp_path,
        oidc_enabled=True,
        oidc_issuer_url=issuer,
        oidc_client_id=client_id,
        oidc_audience=client_id,
        oidc_jwks_url=f"{issuer}/protocol/openid-connect/certs",
    )
    app = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(Plan(), config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
        jwk_client=_FakeJwkClient(public_key),  # type: ignore[arg-type]
    )

    now = datetime.now(UTC)
    expired_token = jwt.encode(
        {
            "sub": "sub-bob",
            "iss": issuer,
            "aud": client_id,
            "exp": int((now - timedelta(minutes=5)).timestamp()),
        },
        private_key,
        algorithm="RS256",
    )
    wrong_sig_token = jwt.encode(
        {
            "sub": "sub-bob",
            "iss": issuer,
            "aud": client_id,
            "exp": int((now + timedelta(minutes=5)).timestamp()),
        },
        other_key,
        algorithm="RS256",
    )

    with TestClient(app) as client:
        for bad_token in ("not-a-jwt", expired_token, wrong_sig_token):
            resp = client.get("/api/scans", headers={"Authorization": f"Bearer {bad_token}"})
            assert resp.status_code == 401
            assert resp.json()["detail"] == "Invalid or expired access token"


def test_anonymous_local_fails_closed_by_default(tmp_path: Path, monkeypatch: Any) -> None:
    monkeypatch.delenv("OIDC_ENABLED", raising=False)
    monkeypatch.delenv("VULNSCANNER_ALLOW_ANONYMOUS_LOCAL", raising=False)
    env_cfg = Settings.from_env()
    assert env_cfg.oidc_enabled is False
    assert env_cfg.allow_anonymous_local is False

    cfg = _make_settings(tmp_path, oidc_enabled=False, allow_anonymous_local=False)
    app = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(Plan(), config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/auth/config").status_code == 200
        assert client.get("/api/auth/me").status_code == 503
        assert client.get("/api/scans").status_code == 503
        assert client.get("/api/credentials").status_code == 503
        assert client.get("/api/scans/nonexistent/events").status_code == 503


def test_passphrase_master_key_pbkdf2_roundtrip(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path, master_key="my-strong-arbitrary-passphrase")
    app1 = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(Plan(), config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )
    with TestClient(app1) as c1:
        r = c1.post(
            "/api/credentials",
            json={
                "name": "Passphrase Registry",
                "kind": "docker_registry",
                "host": "pbkdf2.registry.internal",
                "username": "user",
                "secret": "top-secret",
            },
        )
        assert r.status_code == 201

    app2 = create_app(
        factory=lambda config, on_event, cancel: FakeScanner(Plan(), config, on_event, cancel),
        heartbeat=0.05,
        settings=cfg,
    )
    with TestClient(app2) as c2:
        creds = c2.get("/api/credentials").json()
        assert any(c["host"] == "pbkdf2.registry.internal" for c in creds)
        docker_cfg = Path(os.environ["REGISTRY_AUTH_FILE"])
        parsed = json.loads(docker_cfg.read_text(encoding="utf-8"))
        assert "pbkdf2.registry.internal" in parsed["auths"]

