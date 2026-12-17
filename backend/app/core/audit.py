from typing import Any
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.rbac.models import AuditLog


async def record_audit(
    db: AsyncSession,
    *,
    actor_user_id: UUID | None,
    action: str,
    entity_type: str,
    entity_id: str,
    details: dict[str, Any] | None = None,
    ip_address: str = "",
) -> None:
    db.add(
        AuditLog(
            actor_user_id=actor_user_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            details=details or {},
            ip_address=ip_address[:64],
        )
    )
