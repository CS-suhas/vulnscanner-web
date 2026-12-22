"""Hybrid credentials manager: cluster-mounted K8s Secrets + Fernet-encrypted SQLite credentials.

Materializes merged Git (HTTPS/SSH), Docker/OCI registry, and Helm repository credentials into
a private runtime directory (RAM-backed emptyDir in Kubernetes) using atomic file replacement
so concurrent scan threads never race on os.environ.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import secrets
import shutil
import threading
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote, urlparse

import yaml
from cryptography.fernet import Fernet, InvalidToken

from .db import Database
from .settings import Settings

logger = logging.getLogger("vulnscanner_api.credentials")

CredentialKind = Literal["git_https", "git_ssh", "docker_registry", "helm_repo"]
CredentialSource = Literal["db", "cluster"]


@dataclass(frozen=True)
class CredentialRecord:
    id: str
    name: str
    kind: CredentialKind
    host: str
    username: str
    source: CredentialSource
    extra: dict[str, Any]
    created_by: str
    created_at: str
    updated_at: str


def _build_fernet(master_key: str) -> Fernet:
    raw = master_key.encode("utf-8")
    try:
        return Fernet(raw)
    except ValueError:
        derived = base64.urlsafe_b64encode(
            hashlib.pbkdf2_hmac("sha256", raw, b"vulnscanner-api-fernet-v1", 600_000)
        )
        return Fernet(derived)


def _atomic_write(path: Path, content: str, mode: int = 0o600) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(4)}.tmp")
    tmp.write_text(content, encoding="utf-8")
    with suppress(OSError):
        tmp.chmod(mode)
    os.replace(tmp, path)


def _normalize_host(kind: CredentialKind, host: str) -> str:
    cleaned = host.strip()
    if kind == "helm_repo":
        return cleaned.rstrip("/")
    if "://" in cleaned:
        parsed = urlparse(cleaned)
        return (parsed.netloc or parsed.path).strip().rstrip("/")
    return cleaned.rstrip("/")


class CredentialManager:
    """Encrypts/decrypts DB credentials, merges cluster K8s Secrets, and syncs runtime auth files."""

    def __init__(self, db: Database, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        self._lock = threading.Lock()
        self._runtime_dir = settings.tmp_dir / "auth"
        self._ephemeral_key = False
        if settings.master_key:
            self._fernet: Fernet | None = _build_fernet(settings.master_key)
        else:
            self._fernet = self._load_or_create_pvc_key(settings.data_dir)

    def _load_or_create_pvc_key(self, data_dir: Path | None) -> Fernet | None:
        if data_dir is None:
            if not self.settings.oidc_enabled:
                self._ephemeral_key = True
                return Fernet(Fernet.generate_key())
            return None
        key_path = data_dir / ".master-key"
        try:
            if key_path.is_file():
                existing = key_path.read_text(encoding="utf-8").strip()
                if existing:
                    logger.info("Loaded persisted credential master key from %s", key_path)
                    return _build_fernet(existing)
            generated = Fernet.generate_key().decode("ascii")
            _atomic_write(key_path, generated + "\n", mode=0o600)
            logger.info(
                "VULNSCANNER_MASTER_KEY is not set; generated and persisted a master key at %s",
                key_path,
            )
            return _build_fernet(generated)
        except OSError as exc:
            if not self.settings.oidc_enabled:
                self._ephemeral_key = True
                logger.warning(
                    "Could not persist master key at %s (%s); using an ephemeral key.",
                    key_path,
                    exc,
                )
                return Fernet(Fernet.generate_key())
            logger.warning(
                "VULNSCANNER_MASTER_KEY is not set and %s is not writable (%s); "
                "UI-managed credential writes are disabled.",
                key_path,
                exc,
            )
            return None

    @property
    def encryption_configured(self) -> bool:
        return self._fernet is not None

    def _require_fernet(self) -> Fernet:
        if self._fernet is None:
            raise RuntimeError(
                "VULNSCANNER_MASTER_KEY (or VULNSCANNER_MASTER_KEY_FILE) must be configured "
                "to store or decrypt credentials."
            )
        return self._fernet

    def _encrypt(self, secret_value: str) -> str:
        return self._require_fernet().encrypt(secret_value.encode("utf-8")).decode("ascii")

    def _decrypt(self, token: str) -> str:
        return self._require_fernet().decrypt(token.encode("ascii")).decode("utf-8")

    # -- CRUD ------------------------------------------------------------------

    def list_all(self) -> list[CredentialRecord]:
        records: list[CredentialRecord] = []
        records.extend(self._discover_cluster_credentials())
        for row in self.db.list_credentials():
            records.append(self._row_to_record(row))
        return records

    def create_or_update(
        self,
        *,
        name: str,
        kind: CredentialKind,
        host: str,
        username: str,
        secret: str,
        extra: dict[str, Any] | None,
        created_by: str,
        cred_id: str | None = None,
    ) -> CredentialRecord:
        norm_host = _normalize_host(kind, host)
        if not norm_host:
            raise ValueError("Host / registry / repository URL is required.")
        if not secret.strip():
            raise ValueError("Secret value (token, password, or SSH private key) is required.")

        cid = cred_id or f"cred-{secrets.token_hex(6)}"
        encrypted = self._encrypt(secret)
        row = self.db.upsert_credential(
            cred_id=cid,
            name=name.strip() or norm_host,
            kind=kind,
            host=norm_host,
            username=username.strip(),
            encrypted_secret=encrypted,
            extra=extra or {},
            created_by=created_by,
        )
        self.sync_runtime()
        return self._row_to_record(row)

    def delete(self, cred_id: str) -> bool:
        deleted = self.db.delete_credential(cred_id)
        if deleted:
            self.sync_runtime()
        return deleted

    def _row_to_record(self, row: dict[str, Any]) -> CredentialRecord:
        extra: dict[str, Any] = {}
        try:
            parsed = json.loads(row.get("extra_json") or "{}")
            if isinstance(parsed, dict):
                extra = parsed
        except json.JSONDecodeError:
            extra = {}
        return CredentialRecord(
            id=str(row["id"]),
            name=str(row["name"]),
            kind=row["kind"],
            host=str(row["host"]),
            username=str(row.get("username") or ""),
            source="db",
            extra=extra,
            created_by=str(row.get("created_by") or "anonymous"),
            created_at=str(row.get("created_at") or ""),
            updated_at=str(row.get("updated_at") or ""),
        )

    # -- Cluster Secret Discovery ----------------------------------------------

    def _discover_cluster_credentials(self) -> list[CredentialRecord]:
        items: list[CredentialRecord] = []
        raw_env = os.environ.get("DOCKER_AUTH_CONFIG", "").strip()
        if raw_env:
            items.extend(self._summarize_docker_config_json(raw_env, prefix="env-docker"))

        sec_dir = self.settings.secrets_dir
        if sec_dir is None or not sec_dir.is_dir():
            return items

        docker_cfg = sec_dir / "docker" / "config.json"
        if docker_cfg.is_file():
            with suppress(OSError):
                items.extend(
                    self._summarize_docker_config_json(
                        docker_cfg.read_text(encoding="utf-8"),
                        prefix="cluster-docker",
                    )
                )

        git_creds = sec_dir / "git" / "credentials"
        if git_creds.is_file():
            with suppress(OSError):
                for idx, line in enumerate(git_creds.read_text(encoding="utf-8").splitlines()):
                    stripped = line.strip()
                    if not stripped or stripped.startswith("#"):
                        continue
                    parsed = urlparse(stripped)
                    host = parsed.hostname or stripped
                    items.append(
                        CredentialRecord(
                            id=f"cluster-git-https-{idx}",
                            name=f"Cluster Git HTTPS ({host})",
                            kind="git_https",
                            host=host,
                            username=parsed.username or "",
                            source="cluster",
                            extra={},
                            created_by="kubernetes-secret",
                            created_at="",
                            updated_at="",
                        )
                    )

        ssh_dir = sec_dir / "git" / "ssh"
        if ssh_dir.is_dir():
            for key_file in sorted(ssh_dir.iterdir()):
                if key_file.is_file() and not key_file.name.endswith(".pub") and key_file.name != "known_hosts":
                    items.append(
                        CredentialRecord(
                            id=f"cluster-git-ssh-{key_file.name}",
                            name=f"Cluster Git SSH ({key_file.name})",
                            kind="git_ssh",
                            host="*",
                            username="git",
                            source="cluster",
                            extra={"key_file": key_file.name},
                            created_by="kubernetes-secret",
                            created_at="",
                            updated_at="",
                        )
                    )

        helm_repos = sec_dir / "helm" / "repositories.yaml"
        if helm_repos.is_file():
            with suppress(OSError, yaml.YAMLError):
                parsed_yaml = yaml.safe_load(helm_repos.read_text(encoding="utf-8"))
                if isinstance(parsed_yaml, dict):
                    for repo in parsed_yaml.get("repositories") or []:
                        if isinstance(repo, dict) and repo.get("url"):
                            items.append(
                                CredentialRecord(
                                    id=f"cluster-helm-{repo.get('name', 'repo')}",
                                    name=f"Cluster Helm ({repo.get('name', repo['url'])})",
                                    kind="helm_repo",
                                    host=str(repo["url"]),
                                    username=str(repo.get("username") or ""),
                                    source="cluster",
                                    extra={"repo_name": str(repo.get("name") or "")},
                                    created_by="kubernetes-secret",
                                    created_at="",
                                    updated_at="",
                                )
                            )
        return items

    def _summarize_docker_config_json(self, raw: str, *, prefix: str) -> list[CredentialRecord]:
        out: list[CredentialRecord] = []
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            return out
        auths = data.get("auths") if isinstance(data, dict) else None
        if not isinstance(auths, dict):
            return out
        for host, entry in auths.items():
            username = ""
            if isinstance(entry, dict):
                username = str(entry.get("username") or "")
            out.append(
                CredentialRecord(
                    id=f"{prefix}-{host}",
                    name=f"Cluster Registry ({host})",
                    kind="docker_registry",
                    host=str(host),
                    username=username,
                    source="cluster",
                    extra={},
                    created_by="kubernetes-secret",
                    created_at="",
                    updated_at="",
                )
            )
        return out

    # -- Runtime Materialization -----------------------------------------------

    def sync_runtime(self) -> None:
        """Atomically writes merged Docker, Helm, and Git credential files into the runtime RAM dir."""
        with self._lock:
            self._runtime_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            db_rows = self.db.list_credentials()
            decrypted_rows: list[tuple[dict[str, Any], str]] = []
            for row in db_rows:
                try:
                    secret_val = self._decrypt(str(row["encrypted_secret"]))
                except (InvalidToken, RuntimeError):
                    logger.error("Failed to decrypt credential id=%s (check VULNSCANNER_MASTER_KEY)", row["id"])
                    continue
                decrypted_rows.append((row, secret_val))

            self._sync_docker_config(decrypted_rows)
            self._sync_helm_repos(decrypted_rows)
            self._sync_git_credentials(decrypted_rows)

    def _sync_docker_config(self, decrypted: list[tuple[dict[str, Any], str]]) -> None:
        auths: dict[str, dict[str, str]] = {}

        # 1. Cluster mounted docker/config.json
        sec_dir = self.settings.secrets_dir
        if sec_dir is not None:
            cluster_cfg = sec_dir / "docker" / "config.json"
            if cluster_cfg.is_file():
                with suppress(OSError, json.JSONDecodeError):
                    data = json.loads(cluster_cfg.read_text(encoding="utf-8"))
                    if isinstance(data, dict) and isinstance(data.get("auths"), dict):
                        auths.update(data["auths"])

        # 2. Legacy DOCKER_AUTH_CONFIG env var
        raw_env = os.environ.get("DOCKER_AUTH_CONFIG", "").strip()
        if raw_env:
            with suppress(json.JSONDecodeError):
                data = json.loads(raw_env)
                if isinstance(data, dict) and isinstance(data.get("auths"), dict):
                    auths.update(data["auths"])

        # 3. UI/DB-managed docker_registry credentials
        for row, secret_val in decrypted:
            if row["kind"] != "docker_registry":
                continue
            host = str(row["host"])
            user = str(row.get("username") or "")
            token_b64 = base64.b64encode(f"{user}:{secret_val}".encode()).decode("ascii")
            auths[host] = {"username": user, "password": secret_val, "auth": token_b64}

        if not auths:
            return

        docker_dir = self._runtime_dir / "docker"
        config_file = docker_dir / "config.json"
        _atomic_write(config_file, json.dumps({"auths": auths}, indent=2) + "\n", mode=0o600)
        os.environ["REGISTRY_AUTH_FILE"] = str(config_file)
        os.environ["HELM_REGISTRY_CONFIG"] = str(config_file)
        os.environ["DOCKER_CONFIG"] = str(docker_dir)

    def _sync_helm_repos(self, decrypted: list[tuple[dict[str, Any], str]]) -> None:
        repos: list[dict[str, Any]] = []
        seen_names: set[str] = set()

        sec_dir = self.settings.secrets_dir
        if sec_dir is not None:
            cluster_helm = sec_dir / "helm" / "repositories.yaml"
            if cluster_helm.is_file():
                with suppress(OSError, yaml.YAMLError):
                    parsed = yaml.safe_load(cluster_helm.read_text(encoding="utf-8"))
                    if isinstance(parsed, dict) and isinstance(parsed.get("repositories"), list):
                        for entry in parsed["repositories"]:
                            if isinstance(entry, dict) and entry.get("name"):
                                repos.append(dict(entry))
                                seen_names.add(str(entry["name"]))

        for row, secret_val in decrypted:
            if row["kind"] != "helm_repo":
                continue
            extra: dict[str, Any] = {}
            with suppress(json.JSONDecodeError):
                extra = json.loads(row.get("extra_json") or "{}")
            repo_name = str(extra.get("repo_name") or row["name"]).strip().replace(" ", "-").lower()
            entry = {
                "name": repo_name,
                "url": str(row["host"]),
                "username": str(row.get("username") or ""),
                "password": secret_val,
                "insecure_skip_tls_verify": bool(extra.get("insecure", False)),
                "pass_credentials_all": bool(extra.get("pass_credentials_all", False)),
            }
            if repo_name in seen_names:
                repos = [r for r in repos if r.get("name") != repo_name]
            repos.append(entry)
            seen_names.add(repo_name)

        if not repos:
            return

        helm_file = self._runtime_dir / "helm" / "repositories.yaml"
        doc = {"apiVersion": "", "generated": "0001-01-01T00:00:00Z", "repositories": repos}
        _atomic_write(helm_file, yaml.safe_dump(doc, sort_keys=False), mode=0o600)
        os.environ["HELM_REPOSITORY_CONFIG"] = str(helm_file)

    def _sync_git_credentials(self, decrypted: list[tuple[dict[str, Any], str]]) -> None:
        cred_lines: list[str] = []
        sec_dir = self.settings.secrets_dir
        if sec_dir is not None:
            cluster_git = sec_dir / "git" / "credentials"
            if cluster_git.is_file():
                with suppress(OSError):
                    for line in cluster_git.read_text(encoding="utf-8").splitlines():
                        if line.strip() and not line.strip().startswith("#"):
                            cred_lines.append(line.strip())

        for row, secret_val in decrypted:
            if row["kind"] != "git_https":
                continue
            host = str(row["host"])
            user = quote(str(row.get("username") or "x-access-token"), safe="")
            token = quote(secret_val, safe="")
            cred_lines.append(f"https://{user}:{token}@{host}")

        if cred_lines:
            git_dir = self._runtime_dir / "git"
            creds_file = git_dir / "credentials"
            gitconfig_file = git_dir / "gitconfig"
            _atomic_write(creds_file, "\n".join(cred_lines) + "\n", mode=0o600)
            _atomic_write(
                gitconfig_file,
                f"[credential]\n\thelper = store --file={creds_file.as_posix()}\n",
                mode=0o600,
            )
            os.environ["GIT_CONFIG_GLOBAL"] = str(gitconfig_file)

        # SSH keys (cluster + DB)
        ssh_dir = self._runtime_dir / "git" / "ssh"
        ssh_config_blocks: list[str] = []
        known_hosts_path: Path | None = None

        if sec_dir is not None:
            cluster_ssh = sec_dir / "git" / "ssh"
            if cluster_ssh.is_dir():
                kh = cluster_ssh / "known_hosts"
                if kh.is_file():
                    known_hosts_path = kh
                for key_file in sorted(cluster_ssh.iterdir()):
                    if key_file.is_file() and not key_file.name.endswith(".pub") and key_file.name != "known_hosts":
                        dest = ssh_dir / f"cluster_{key_file.name}"
                        with suppress(OSError):
                            _atomic_write(dest, key_file.read_text(encoding="utf-8"), mode=0o600)
                            ssh_config_blocks.append(
                                f"Host *\n  IdentityFile {dest.as_posix()}\n  IdentitiesOnly yes\n"
                            )

        for row, secret_val in decrypted:
            if row["kind"] != "git_ssh":
                continue
            host = str(row["host"]) or "*"
            key_dest = ssh_dir / f"db_{row['id']}"
            key_text = secret_val if secret_val.endswith("\n") else f"{secret_val}\n"
            _atomic_write(key_dest, key_text, mode=0o600)
            ssh_config_blocks.append(
                f"Host {host}\n  IdentityFile {key_dest.as_posix()}\n  IdentitiesOnly yes\n"
            )

        if ssh_config_blocks:
            ssh_cfg = ssh_dir / "config"
            _atomic_write(ssh_cfg, "\n".join(ssh_config_blocks), mode=0o600)
            kh_opt = (
                f"-o UserKnownHostsFile={known_hosts_path.as_posix()} -o StrictHostKeyChecking=yes"
                if known_hosts_path is not None
                else "-o StrictHostKeyChecking=accept-new"
            )
            os.environ["GIT_SSH_COMMAND"] = f"ssh -F {ssh_cfg.as_posix()} {kh_opt}"

    def cleanup_runtime(self) -> None:
        with self._lock:
            shutil.rmtree(self._runtime_dir, ignore_errors=True)
