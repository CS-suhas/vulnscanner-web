"""FastAPI APIRouter modules for vulnscanner_api."""

from __future__ import annotations

from fastapi import APIRouter

from . import credentials, plans, saved_scans, scans, stacks, system
from .deps import AppContext

ALL_ROUTERS: tuple[APIRouter, ...] = (
    system.router,
    scans.router,
    stacks.router,
    system.fs_router,
    plans.router,
    saved_scans.router,
    credentials.router,
)

__all__ = ["ALL_ROUTERS", "AppContext"]
