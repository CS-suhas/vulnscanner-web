"""FastAPI application factory and Uvicorn entrypoint."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import jwt
import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from vulnscanner import Cache, Cancel, Config, OnEvent, Scanner, default_dir

from . import __version__
from .auth import OidcVerifier
from .credentials import CredentialManager
from .db import Database
from .jobs import Registry, ScannerFactory, ScannerLike
from .logging_config import configure_logging
from .models import ApiErrorResponse, FieldValidationError
from .routers import ALL_ROUTERS, AppContext
from .settings import Settings
from .validation import ValidationError

HEARTBEAT = 15.0


def default_scanner_factory(cache_dir: Path | None = None) -> ScannerFactory:
    cache = Cache(cache_dir if cache_dir is not None else default_dir())

    def make(config: Config, on_event: OnEvent, cancel: Cancel) -> ScannerLike:
        return Scanner(config, on_event, cancel, cache=cache)

    return make


def create_app(
    factory: ScannerFactory | None = None,
    heartbeat: float = HEARTBEAT,
    *,
    settings: Settings | None = None,
    jwk_client: jwt.PyJWKClient | None = None,
) -> FastAPI:
    cfg = settings or Settings.from_env()
    configure_logging(cfg.log_format, cfg.log_level)

    db = Database(cfg.db_path)
    db.mark_interrupted_jobs()
    creds = CredentialManager(db, cfg)
    creds.sync_runtime()
    verifier = OidcVerifier(cfg, jwk_client=jwk_client)
    registry = Registry(
        factory or default_scanner_factory(cfg.cache_dir),
        db=db,
        max_concurrent_scans=cfg.max_concurrent_scans,
        max_done=cfg.max_saved_jobs,
    )
    ctx = AppContext(settings=cfg, db=db, registry=registry, creds=creds, verifier=verifier, heartbeat=heartbeat)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            registry.shutdown()
            creds.cleanup_runtime()
            db.close()

    app = FastAPI(
        title="vulnscanner API",
        version=__version__,
        description="Backend API for scanning repositories, container images, and Helm stacks with vulnscanner.",
        lifespan=lifespan,
    )
    app.state.ctx = ctx

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.exception_handler(ValidationError)
    async def validation_error_handler(_req: Request, exc: ValidationError) -> JSONResponse:
        body = ApiErrorResponse(
            detail=str(exc),
            field_errors=[FieldValidationError(field=exc.field, message=str(exc))],
        )
        return JSONResponse(status_code=422, content=body.model_dump())

    for router in ALL_ROUTERS:
        app.include_router(router)
    return app


app = create_app()


def main() -> None:
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run("vulnscanner_api.app:app", host=host, port=port, reload=False)


if __name__ == "__main__":
    main()
