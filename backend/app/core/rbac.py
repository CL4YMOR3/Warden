from collections import defaultdict
from dataclasses import dataclass
from typing import Callable
from uuid import UUID
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.security import decode_token
from app.modules.rbac.models import User

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthContext:
    user: User
    roles: set[str]
    permissions: set[str]
    scopes: dict[str, set[UUID]]
    site_scope_mode: str = "ALL"

    @property
    def is_superuser(self) -> bool:
        return self.user.is_superuser

    def has_permission(self, code: str) -> bool:
        return self.is_superuser or code in self.permissions

    def allowed_site_ids(self) -> set[UUID] | None:
        """Returns None when unrestricted across all sites, or set[UUID] when site-scoped."""
        if self.is_superuser:
            return None
        explicit_sites = self.scopes.get("site")
        if explicit_sites:
            return explicit_sites
        if self.site_scope_mode == "ALL":
            return None
        return set()

    def has_scope(self, scope_type: str, target_id: UUID) -> bool:
        if self.is_superuser:
            return True
        if scope_type == "site":
            allowed = self.allowed_site_ids()
            return True if allowed is None else target_id in allowed
        scoped_vals = self.scopes.get(scope_type)
        if not scoped_vals:
            return True
        return target_id in scoped_vals

    def allowed_scope_ids(self, scope_type: str) -> set[UUID] | None:
        if self.is_superuser:
            return None
        if scope_type == "site":
            return self.allowed_site_ids()
        return self.scopes.get(scope_type) or None


def build_auth_context(user: User) -> AuthContext:
    roles = {r.name for r in user.roles}
    permissions = {p.code for r in user.roles for p in r.permissions}
    scopes: dict[str, set[UUID]] = defaultdict(set)
    for s in user.scopes:
        scopes[s.scope_type].add(s.scope_id)

    has_all_role = user.is_superuser or any(getattr(r, "site_scope_mode", "ASSIGNED") == "ALL" for r in user.roles)
    if not has_all_role and not scopes.get("site"):
        for r in user.roles:
            for sid in getattr(r, "assigned_site_ids", None) or []:
                try:
                    scopes["site"].add(UUID(str(sid)))
                except ValueError:
                    continue

    site_scope_mode = "ASSIGNED" if (scopes.get("site") or not has_all_role) else "ALL"
    return AuthContext(
        user=user,
        roles=roles,
        permissions=permissions,
        scopes=dict(scopes),
        site_scope_mode=site_scope_mode,
    )


async def get_current_auth(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> AuthContext:
    if not creds:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing token")
    try:
        user_id = UUID(decode_token(creds.credentials, expected_type="access"))
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

    result = await db.execute(select(User).where(User.id == user_id, User.is_active.is_(True)))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User inactive or not found")

    return build_auth_context(user)


def require_permission(permission_code: str) -> Callable:
    async def _guard(auth: AuthContext = Depends(get_current_auth)) -> AuthContext:
        if not auth.has_permission(permission_code):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing permission: {permission_code}",
            )
        return auth
    return _guard


def assert_scope_access(auth: AuthContext, scope_type: str, target_id: UUID) -> None:
    if not auth.has_scope(scope_type, target_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"No access to {scope_type} {target_id}",
        )


def assert_site_access(auth: AuthContext, site_id: UUID | None) -> None:
    allowed = auth.allowed_site_ids()
    if allowed is None:
        return
    if site_id is None or site_id not in allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No access to this site",
        )
