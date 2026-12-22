"""Keycloak OIDC JWT verification (JWKS), single-use SSE tickets, and FastAPI auth dependencies."""

from __future__ import annotations

import logging
import secrets
import threading
import time
from dataclasses import dataclass
from typing import Any

import jwt
from fastapi import HTTPException, Request

from .settings import Settings

logger = logging.getLogger("vulnscanner_api.auth")

DEFAULT_SSE_TICKET_TTL_SECONDS = 30.0


@dataclass(frozen=True)
class User:
    sub: str
    username: str
    email: str | None
    roles: frozenset[str]
    is_admin: bool


LOCAL_ANONYMOUS_USER = User(
    sub="local",
    username="local",
    email=None,
    roles=frozenset({"vulnscanner-admin"}),
    is_admin=True,
)


class SseTicketStore:
    """Thread-safe, in-memory store for short-lived, single-use SSE stream tickets."""

    def __init__(self, ttl_seconds: float = DEFAULT_SSE_TICKET_TTL_SECONDS) -> None:
        self.ttl_seconds = ttl_seconds
        self._lock = threading.Lock()
        self._tickets: dict[str, tuple[User, str | None, float]] = {}

    def _prune_locked(self, now: float) -> None:
        expired = [tok for tok, (_, _, exp) in self._tickets.items() if now > exp]
        for tok in expired:
            self._tickets.pop(tok, None)

    def issue(self, user: User, *, scan_id: str | None = None) -> tuple[str, int]:
        now = time.monotonic()
        ticket = secrets.token_urlsafe(32)
        with self._lock:
            self._prune_locked(now)
            self._tickets[ticket] = (user, scan_id, now + self.ttl_seconds)
        return ticket, max(1, int(self.ttl_seconds))

    def consume(self, ticket: str, *, scan_id: str | None = None) -> User | None:
        if not ticket:
            return None
        now = time.monotonic()
        with self._lock:
            entry = self._tickets.pop(ticket, None)
            self._prune_locked(now)
        if entry is None:
            return None
        user, bound_scan_id, expires_at = entry
        if now > expires_at:
            return None
        if bound_scan_id is not None and bound_scan_id != scan_id:
            return None
        return user


def _extract_keycloak_roles(claims: dict[str, Any], client_id: str) -> frozenset[str]:
    roles: set[str] = set()
    realm_access = claims.get("realm_access")
    if isinstance(realm_access, dict):
        realm_roles = realm_access.get("roles")
        if isinstance(realm_roles, list):
            roles.update(str(r) for r in realm_roles)

    resource_access = claims.get("resource_access")
    if isinstance(resource_access, dict) and client_id:
        client_access = resource_access.get(client_id)
        if isinstance(client_access, dict):
            client_roles = client_access.get("roles")
            if isinstance(client_roles, list):
                roles.update(str(r) for r in client_roles)

    groups = claims.get("groups")
    if isinstance(groups, list):
        roles.update(str(g).lstrip("/") for g in groups)

    return frozenset(roles)


class OidcVerifier:
    """Validates Keycloak OIDC JWT access tokens via JWKS (or custom key in tests)."""

    def __init__(
        self,
        settings: Settings,
        *,
        jwk_client: jwt.PyJWKClient | None = None,
        sse_tickets: SseTicketStore | None = None,
    ) -> None:
        self.settings = settings
        self.sse_tickets = sse_tickets or SseTicketStore()
        self._jwk_client: jwt.PyJWKClient | None = jwk_client
        if settings.oidc_enabled and self._jwk_client is None and settings.oidc_jwks_url:
            self._jwk_client = jwt.PyJWKClient(settings.oidc_jwks_url, cache_keys=True, lifespan=300)

    def _resolve_anonymous_or_fail(self) -> User:
        if self.settings.allow_anonymous_local:
            return LOCAL_ANONYMOUS_USER
        raise HTTPException(
            status_code=503,
            detail=(
                "Authentication is not configured. Enable OIDC or set "
                "VULNSCANNER_ALLOW_ANONYMOUS_LOCAL=true for local development."
            ),
        )

    def verify_token(self, token: str) -> User:
        if self._jwk_client is None:
            raise HTTPException(status_code=503, detail="OIDC is enabled but JWKS URL is not configured.")
        try:
            signing_key = self._jwk_client.get_signing_key_from_jwt(token)
            decode_kwargs: dict[str, Any] = {
                "algorithms": ["RS256", "RS384", "RS512", "ES256", "ES384"],
                "options": {"verify_aud": bool(self.settings.oidc_audience)},
            }
            if self.settings.oidc_issuer_url:
                decode_kwargs["issuer"] = self.settings.oidc_issuer_url
            if self.settings.oidc_audience:
                decode_kwargs["audience"] = self.settings.oidc_audience
            claims: dict[str, Any] = jwt.decode(token, signing_key.key, **decode_kwargs)
        except jwt.PyJWTError as exc:
            logger.warning("JWT verification failed: %s", exc)
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired access token",
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc

        roles = _extract_keycloak_roles(claims, self.settings.oidc_client_id)
        if self.settings.oidc_required_role and self.settings.oidc_required_role not in roles:
            raise HTTPException(status_code=403, detail="User does not have the required role to access this service.")

        sub = str(claims.get("sub") or "unknown")
        username = str(claims.get("preferred_username") or claims.get("email") or sub)
        email = str(claims["email"]) if claims.get("email") else None
        is_admin = self.settings.oidc_admin_role in roles
        return User(sub=sub, username=username, email=email, roles=roles, is_admin=is_admin)

    def _extract_bearer_token(self, request: Request) -> str:
        auth_header = request.headers.get("authorization", "").strip()
        if auth_header.lower().startswith("bearer "):
            return auth_header[7:].strip()
        return ""

    def authenticate_request(self, request: Request) -> User:
        if not self.settings.oidc_enabled:
            return self._resolve_anonymous_or_fail()

        token = self._extract_bearer_token(request)
        if not token:
            raise HTTPException(
                status_code=401,
                detail="Authentication required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return self.verify_token(token)

    def authenticate_stream_request(self, request: Request, *, scan_id: str) -> User:
        if not self.settings.oidc_enabled:
            return self._resolve_anonymous_or_fail()

        token = self._extract_bearer_token(request)
        if token:
            return self.verify_token(token)

        ticket = request.query_params.get("ticket", "").strip()
        if ticket:
            user = self.sse_tickets.consume(ticket, scan_id=scan_id)
            if user is not None:
                return user
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired stream ticket.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        raise HTTPException(
            status_code=401,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    def require_admin(self, request: Request) -> User:
        user = self.authenticate_request(request)
        if self.settings.oidc_enabled and not user.is_admin:
            raise HTTPException(
                status_code=403,
                detail=f"Administrator role '{self.settings.oidc_admin_role}' is required for this action.",
            )
        return user
