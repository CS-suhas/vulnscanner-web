"""Keycloak OIDC JWT verification (JWKS) and FastAPI authentication dependencies."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import jwt
from fastapi import HTTPException, Request

from .settings import Settings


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

    def __init__(self, settings: Settings, *, jwk_client: jwt.PyJWKClient | None = None) -> None:
        self.settings = settings
        self._jwk_client: jwt.PyJWKClient | None = jwk_client
        if settings.oidc_enabled and self._jwk_client is None and settings.oidc_jwks_url:
            self._jwk_client = jwt.PyJWKClient(settings.oidc_jwks_url, cache_keys=True, lifespan=300)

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
        except jwt.ExpiredSignatureError as exc:
            raise HTTPException(status_code=401, detail="Authentication token has expired.") from exc
        except jwt.PyJWTError as exc:
            raise HTTPException(status_code=401, detail=f"Invalid authentication token: {exc}") from exc

        roles = _extract_keycloak_roles(claims, self.settings.oidc_client_id)
        if self.settings.oidc_required_role and self.settings.oidc_required_role not in roles:
            raise HTTPException(status_code=403, detail="User does not have the required role to access this service.")

        sub = str(claims.get("sub") or "unknown")
        username = str(claims.get("preferred_username") or claims.get("email") or sub)
        email = str(claims["email"]) if claims.get("email") else None
        is_admin = self.settings.oidc_admin_role in roles
        return User(sub=sub, username=username, email=email, roles=roles, is_admin=is_admin)

    def authenticate_request(self, request: Request, *, allow_query_token: bool = False) -> User:
        if not self.settings.oidc_enabled:
            return LOCAL_ANONYMOUS_USER

        token = ""
        auth_header = request.headers.get("authorization", "").strip()
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
        elif allow_query_token:
            token = request.query_params.get("access_token", "").strip()

        if not token:
            raise HTTPException(
                status_code=401,
                detail="Authentication required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return self.verify_token(token)

    def require_admin(self, request: Request) -> User:
        user = self.authenticate_request(request)
        if self.settings.oidc_enabled and not user.is_admin:
            raise HTTPException(
                status_code=403,
                detail=f"Administrator role '{self.settings.oidc_admin_role}' is required for this action.",
            )
        return user
