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

    @property
    def is_superuser(self) -> bool:
        return self.user.is_superuser

    def has_permission(self, code: str) -> bool:
        return self.is_superuser or code in self.permissions

    def has_scope(self, scope_type: str, target_id: UUID) -> bool:
        if self.is_superuser:
            return True
        return target_id in self.scopes.get(scope_type, set())

    def allowed_scope_ids(self, scope_type: str) -> set[UUID] | None:
        if self.is_superuser:
            return None
        return self.scopes.get(scope_type, set())


def build_auth_context(user: User) -> AuthContext:
    roles = {r.name for r in user.roles}
    permissions = {p.code for r in user.roles for p in r.permissions}
    scopes: dict[str, set[UUID]] = defaultdict(set)
    for s in user.scopes:
        scopes[s.scope_type].add(s.scope_id)
    return AuthContext(user=user, roles=roles, permissions=permissions, scopes=dict(scopes))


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
