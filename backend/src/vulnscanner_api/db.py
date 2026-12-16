"""SQLite persistence layer (WAL mode) for scans, events, fix plans, saved scans, and encrypted credentials."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

SCHEMA_VERSION = 1

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS scans (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    target TEXT NOT NULL,
    status TEXT NOT NULL,
    request_json TEXT NOT NULL,
    result_json TEXT,
    missing_tags_json TEXT NOT NULL DEFAULT '[]',
    missing_placeholders_json TEXT NOT NULL DEFAULT '[]',
    helm_chart_ref INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    error_hint TEXT,
    fail_on TEXT,
    fail_on_unchecked INTEGER NOT NULL DEFAULT 0,
    findings_count INTEGER,
    unchecked_count INTEGER,
    gate_failed INTEGER,
    created_by TEXT NOT NULL DEFAULT 'anonymous',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_scans_created_at ON scans (created_at DESC);

CREATE TABLE IF NOT EXISTS scan_events (
    scan_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    kind TEXT NOT NULL,
    message TEXT NOT NULL,
    current INTEGER,
    total INTEGER,
    PRIMARY KEY (scan_id, seq),
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS scan_reports (
    scan_id TEXT NOT NULL,
    fmt TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (scan_id, fmt),
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fix_plans (
    scan_id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    plan_json TEXT,
    error TEXT,
    error_hint TEXT,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fix_plan_downloads (
    scan_id TEXT NOT NULL,
    fmt TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (scan_id, fmt),
    FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS saved_scans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    request_json TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT 'anonymous',
    shared INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credentials (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    host TEXT NOT NULL,
    username TEXT NOT NULL DEFAULT '',
    encrypted_secret TEXT NOT NULL,
    extra_json TEXT NOT NULL DEFAULT '{}',
    created_by TEXT NOT NULL DEFAULT 'anonymous',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_credentials_kind_host ON credentials (kind, host);
"""


def utc_now() -> str:
    return datetime.now(UTC).isoformat()


class Database:
    """Thread-safe SQLite store designed for single-pod Kubernetes PVC deployments."""

    def __init__(self, db_path: str = ":memory:") -> None:
        self.db_path = db_path
        self._lock = threading.RLock()
        if db_path != ":memory:":
            path = Path(db_path)
            path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(db_path, check_same_thread=False, timeout=15.0)
        self._conn.row_factory = sqlite3.Row
        self._configure()
        self._migrate()

    def _configure(self) -> None:
        with self._lock:
            self._conn.execute("PRAGMA foreign_keys = ON")
            self._conn.execute("PRAGMA busy_timeout = 5000")
            if self.db_path != ":memory:":
                self._conn.execute("PRAGMA journal_mode = WAL")
                self._conn.execute("PRAGMA synchronous = NORMAL")

    def _migrate(self) -> None:
        with self._lock:
            row = self._conn.execute("PRAGMA user_version").fetchone()
            current = int(row[0]) if row else 0
            if current < SCHEMA_VERSION:
                self._conn.executescript(SCHEMA_SQL)
                self._conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
                self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def ping(self) -> bool:
        """Verifies SQLite is readable and writable for Kubernetes readiness probes."""
        with self._lock:
            row = self._conn.execute("SELECT 1").fetchone()
            return bool(row and row[0] == 1)

    def mark_interrupted_jobs(self) -> int:
        """Marks scans/fix-plans left in 'running' state after a pod crash or restart as failed."""
        now = utc_now()
        with self._lock:
            cur = self._conn.execute(
                """
                UPDATE scans
                SET status = 'failed',
                    error = 'Scan was interrupted by a server restart.',
                    error_hint = 'Re-run the scan to obtain fresh results.',
                    updated_at = ?,
                    finished_at = ?
                WHERE status = 'running'
                """,
                (now, now),
            )
            self._conn.execute(
                """
                UPDATE fix_plans
                SET status = 'failed',
                    error = 'Fix plan was interrupted by a server restart.',
                    updated_at = ?
                WHERE status = 'running'
                """,
                (now,),
            )
            self._conn.commit()
            return cur.rowcount

    # -- Scans -----------------------------------------------------------------

    def insert_scan(
        self,
        *,
        scan_id: str,
        kind: str,
        target: str,
        request_json: str,
        created_by: str,
    ) -> None:
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO scans (
                    id, kind, target, status, request_json, created_by, created_at, updated_at
                ) VALUES (?, ?, ?, 'running', ?, ?, ?, ?)
                """,
                (scan_id, kind, target, request_json, created_by, now, now),
            )
            self._conn.commit()

    def append_scan_event(
        self,
        *,
        scan_id: str,
        seq: int,
        kind: str,
        message: str,
        current: int | None,
        total: int | None,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO scan_events (scan_id, seq, kind, message, current, total)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (scan_id, seq, kind, message, current, total),
            )
            self._conn.commit()

    def update_scan_completion(
        self,
        *,
        scan_id: str,
        status: str,
        result_json: str | None,
        missing_tags_json: str,
        missing_placeholders_json: str,
        helm_chart_ref: bool,
        error: str | None,
        error_hint: str | None,
        fail_on: str | None,
        fail_on_unchecked: bool,
        findings_count: int | None,
        unchecked_count: int | None,
        gate_failed: bool | None,
        reports_map: dict[str, str] | None = None,
    ) -> None:
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """
                UPDATE scans
                SET status = ?,
                    result_json = ?,
                    missing_tags_json = ?,
                    missing_placeholders_json = ?,
                    helm_chart_ref = ?,
                    error = ?,
                    error_hint = ?,
                    fail_on = ?,
                    fail_on_unchecked = ?,
                    findings_count = ?,
                    unchecked_count = ?,
                    gate_failed = ?,
                    updated_at = ?,
                    finished_at = ?
                WHERE id = ?
                """,
                (
                    status,
                    result_json,
                    missing_tags_json,
                    missing_placeholders_json,
                    int(helm_chart_ref),
                    error,
                    error_hint,
                    fail_on,
                    int(fail_on_unchecked),
                    findings_count,
                    unchecked_count,
                    None if gate_failed is None else int(gate_failed),
                    now,
                    now,
                    scan_id,
                ),
            )
            if reports_map:
                for fmt, body in reports_map.items():
                    self._conn.execute(
                        "INSERT OR REPLACE INTO scan_reports (scan_id, fmt, body) VALUES (?, ?, ?)",
                        (scan_id, fmt, body),
                    )
            self._conn.commit()

    def prune_old_scans(self, max_done: int) -> None:
        with self._lock:
            self._conn.execute(
                """
                DELETE FROM scans
                WHERE id IN (
                    SELECT id FROM scans
                    WHERE status != 'running'
                    ORDER BY created_at DESC
                    LIMIT -1 OFFSET ?
                )
                """,
                (max_done,),
            )
            self._conn.commit()

    def list_scans(self, limit: int = 200) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT id, kind, target, status, findings_count, unchecked_count, gate_failed,
                       created_by, created_at
                FROM scans
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_scan(self, scan_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
            return dict(row) if row else None

    def get_scan_events(self, scan_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT seq, kind, message, current, total FROM scan_events WHERE scan_id = ? ORDER BY seq ASC",
                (scan_id,),
            ).fetchall()
            return [dict(r) for r in rows]

    def get_scan_report(self, scan_id: str, fmt: str) -> str | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT body FROM scan_reports WHERE scan_id = ? AND fmt = ?",
                (scan_id, fmt),
            ).fetchone()
            return str(row["body"]) if row else None

    def delete_scan(self, scan_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM scans WHERE id = ?", (scan_id,))
            self._conn.commit()
            return cur.rowcount > 0

    # -- Fix Plans -------------------------------------------------------------

    def upsert_fix_plan(
        self,
        *,
        scan_id: str,
        status: str,
        plan_json: str | None = None,
        error: str | None = None,
        error_hint: str | None = None,
        downloads: dict[str, str] | None = None,
    ) -> None:
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO fix_plans (scan_id, status, plan_json, error, error_hint, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(scan_id) DO UPDATE SET
                    status = excluded.status,
                    plan_json = excluded.plan_json,
                    error = excluded.error,
                    error_hint = excluded.error_hint,
                    updated_at = excluded.updated_at
                """,
                (scan_id, status, plan_json, error, error_hint, now),
            )
            if downloads:
                for fmt, body in downloads.items():
                    self._conn.execute(
                        "INSERT OR REPLACE INTO fix_plan_downloads (scan_id, fmt, body) VALUES (?, ?, ?)",
                        (scan_id, fmt, body),
                    )
            self._conn.commit()

    def get_fix_plan(self, scan_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM fix_plans WHERE scan_id = ?", (scan_id,)).fetchone()
            return dict(row) if row else None

    def get_fix_plan_download(self, scan_id: str, fmt: str) -> str | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT body FROM fix_plan_downloads WHERE scan_id = ? AND fmt = ?",
                (scan_id, fmt),
            ).fetchone()
            return str(row["body"]) if row else None

    # -- Saved Scans -----------------------------------------------------------

    def list_saved_scans(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM saved_scans ORDER BY updated_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    def upsert_saved_scan(
        self,
        *,
        entry_id: str,
        name: str,
        kind: str,
        request_json: str,
        created_by: str,
        shared: bool = True,
    ) -> dict[str, Any]:
        now = utc_now()
        with self._lock:
            existing = self._conn.execute("SELECT * FROM saved_scans WHERE id = ?", (entry_id,)).fetchone()
            if existing:
                self._conn.execute(
                    """
                    UPDATE saved_scans
                    SET name = ?, kind = ?, request_json = ?, shared = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (name, kind, request_json, int(shared), now, entry_id),
                )
            else:
                self._conn.execute(
                    """
                    INSERT INTO saved_scans (id, name, kind, request_json, created_by, shared, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (entry_id, name, kind, request_json, created_by, int(shared), now, now),
                )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM saved_scans WHERE id = ?", (entry_id,)).fetchone()
            assert row is not None
            return dict(row)

    def delete_saved_scan(self, entry_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM saved_scans WHERE id = ?", (entry_id,))
            self._conn.commit()
            return cur.rowcount > 0

    # -- Credentials -----------------------------------------------------------

    def list_credentials(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM credentials ORDER BY kind ASC, host ASC, name ASC"
            ).fetchall()
            return [dict(r) for r in rows]

    def get_credential(self, cred_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM credentials WHERE id = ?", (cred_id,)).fetchone()
            return dict(row) if row else None

    def upsert_credential(
        self,
        *,
        cred_id: str,
        name: str,
        kind: str,
        host: str,
        username: str,
        encrypted_secret: str,
        extra: dict[str, Any],
        created_by: str,
    ) -> dict[str, Any]:
        now = utc_now()
        extra_json = json.dumps(extra)
        with self._lock:
            existing = self._conn.execute("SELECT * FROM credentials WHERE id = ?", (cred_id,)).fetchone()
            if existing:
                self._conn.execute(
                    """
                    UPDATE credentials
                    SET name = ?, kind = ?, host = ?, username = ?, encrypted_secret = ?,
                        extra_json = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (name, kind, host, username, encrypted_secret, extra_json, now, cred_id),
                )
            else:
                self._conn.execute(
                    """
                    INSERT INTO credentials (
                        id, name, kind, host, username, encrypted_secret, extra_json,
                        created_by, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (cred_id, name, kind, host, username, encrypted_secret, extra_json, created_by, now, now),
                )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM credentials WHERE id = ?", (cred_id,)).fetchone()
            assert row is not None
            return dict(row)

    def delete_credential(self, cred_id: str) -> bool:
        with self._lock:
            cur = self._conn.execute("DELETE FROM credentials WHERE id = ?", (cred_id,))
            self._conn.commit()
            return cur.rowcount > 0
