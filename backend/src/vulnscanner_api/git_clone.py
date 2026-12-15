"""Thin re-export of vulnscanner's Git cloning and subpath helpers."""

from __future__ import annotations

from vulnscanner import (
    clone_repository,
    is_valid_git_url,
    resolve_file_subpath,
    resolve_subpath,
    rewrite_clone_url,
)

__all__ = [
    "clone_repository",
    "is_valid_git_url",
    "resolve_file_subpath",
    "resolve_subpath",
    "rewrite_clone_url",
]
