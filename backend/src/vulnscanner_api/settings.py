"""Centralized runtime settings loaded from environment variables."""

from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name, "").strip().lower()
    if not raw:
        return default
    return raw in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int, minimum: int = 1) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        return max(minimum, int(raw))
    except ValueError:
        return default


def _read_secret_env(value_var: str, file_var: str) -> str:
    file_path = os.environ.get(file_var, "").strip()
    if file_path:
        p = Path(file_path)
        if p.is_file():
            return p.read_text(encoding="utf-8").strip()
    return os.environ.get(value_var, "").strip()


@dataclass(frozen=True)
class Settings:
    data_dir: Path | None
    db_path: str
    cache_dir: Path | None
    tmp_dir: Path
    workspace_root: Path | None
    disable_local_fs: bool
    max_concurrent_scans: int
    max_saved_jobs: int
    cors_origins: tuple[str, ...]
    # Credentials & secrets
    master_key: str
    secrets_dir: Path | None
    # Keycloak / OIDC
    oidc_enabled: bool
    oidc_issuer_url: str
    oidc_client_id: str
    oidc_audience: str
    oidc_jwks_url: str
    oidc_admin_role: str
    oidc_required_role: str
    # Logging
    log_format: str
    log_level: str
    # Local development opt-in (anonymous admin when OIDC is disabled)
    allow_anonymous_local: bool = False
    # External integrations
    vulnfixer_url: str = ""

    @classmethod
    def from_env(cls) -> Settings:
        data_dir_raw = os.environ.get("VULNSCANNER_DATA_DIR", "").strip()
        data_dir = Path(data_dir_raw).resolve() if data_dir_raw else None

        db_path_raw = os.environ.get("VULNSCANNER_DB_PATH", "").strip()
        if db_path_raw:
            db_path = db_path_raw
        elif data_dir is not None:
            db_path = str(data_dir / "vulnscanner.db")
        else:
            db_path = ":memory:"

        cache_dir_raw = os.environ.get("VULNSCANNER_CACHE_DIR", "").strip()
        if cache_dir_raw:
            cache_dir: Path | None = Path(cache_dir_raw).resolve()
        elif data_dir is not None:
            cache_dir = data_dir / "cache"
        else:
            cache_dir = None

        tmp_dir_raw = os.environ.get("VULNSCANNER_TMP_DIR", "").strip()
        tmp_dir = Path(tmp_dir_raw).resolve() if tmp_dir_raw else Path(tempfile.gettempdir()) / "vulnscanner-runtime"

        ws_root_raw = os.environ.get("WORKSPACE_ROOT", "").strip()
        workspace_root = Path(ws_root_raw).resolve() if ws_root_raw else None

        secrets_dir_raw = os.environ.get("VULNSCANNER_SECRETS_DIR", "").strip()
        secrets_dir = Path(secrets_dir_raw).resolve() if secrets_dir_raw else None

        cors_raw = os.environ.get(
            "CORS_ORIGINS",
            "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3000,http://localhost:3000",
        )
        cors_origins = tuple(origin.strip() for origin in cors_raw.split(",") if origin.strip())

        issuer = os.environ.get("OIDC_ISSUER_URL", "").strip().rstrip("/")
        client_id = os.environ.get("OIDC_CLIENT_ID", "").strip()
        audience = os.environ.get("OIDC_AUDIENCE", "").strip() or client_id
        jwks_url = os.environ.get("OIDC_JWKS_URL", "").strip()
        if not jwks_url and issuer:
            jwks_url = f"{issuer}/protocol/openid-connect/certs"

        return cls(
            data_dir=data_dir,
            db_path=db_path,
            cache_dir=cache_dir,
            tmp_dir=tmp_dir,
            workspace_root=workspace_root,
            disable_local_fs=_env_bool("VULNSCANNER_DISABLE_LOCAL_FS", False),
            max_concurrent_scans=_env_int("VULNSCANNER_MAX_CONCURRENT_SCANS", 3),
            max_saved_jobs=_env_int("VULNSCANNER_MAX_SAVED_JOBS", 200),
            cors_origins=cors_origins,
            master_key=_read_secret_env("VULNSCANNER_MASTER_KEY", "VULNSCANNER_MASTER_KEY_FILE"),
            secrets_dir=secrets_dir,
            oidc_enabled=_env_bool("OIDC_ENABLED", False),
            oidc_issuer_url=issuer,
            oidc_client_id=client_id,
            oidc_audience=audience,
            oidc_jwks_url=jwks_url,
            oidc_admin_role=os.environ.get("OIDC_ADMIN_ROLE", "vulnscanner-admin").strip() or "vulnscanner-admin",
            oidc_required_role=os.environ.get("OIDC_REQUIRED_ROLE", "").strip(),
            log_format=os.environ.get("LOG_FORMAT", "text").strip().lower(),
            log_level=os.environ.get("LOG_LEVEL", "INFO").strip().upper(),
            allow_anonymous_local=_env_bool("VULNSCANNER_ALLOW_ANONYMOUS_LOCAL", False),
            vulnfixer_url=os.environ.get("VULNFIXER_URL", "").strip().rstrip("/"),
        )
