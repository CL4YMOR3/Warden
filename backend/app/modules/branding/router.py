from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import record_audit
from app.core.db import get_db
from app.core.rbac import AuthContext, require_permission
from app.modules.branding.models import ClientBranding
from app.modules.branding.schemas import BrandingOut, BrandingUpdate

router = APIRouter(prefix="/api/v1/config", tags=["Client Branding & White-Label"])


async def _get_or_create_branding(db: AsyncSession) -> ClientBranding:
    row = (await db.execute(select(ClientBranding).where(ClientBranding.tenant_key == "default"))).scalar_one_or_none()
    if not row:
        row = ClientBranding(tenant_key="default")
        db.add(row)
        await db.commit()
        await db.refresh(row)
    return row


@router.get("/branding", response_model=BrandingOut)
async def get_branding(db: AsyncSession = Depends(get_db)):
    """Public endpoint so the login screen and shell hydrate client branding before sign-in."""
    return await _get_or_create_branding(db)


@router.put("/branding", response_model=BrandingOut)
async def update_branding(
    payload: BrandingUpdate,
    request: Request,
    auth: AuthContext = Depends(require_permission("branding:manage")),
    db: AsyncSession = Depends(get_db),
):
    row = await _get_or_create_branding(db)
    data = payload.model_dump(exclude_unset=True)
    if data.get("logo_url"):
        lu = str(data["logo_url"]).strip()
        if not (lu.startswith("https://") or lu.startswith("http://") or lu.startswith("/")):
            raise HTTPException(status_code=400, detail="logo_url must be http(s) or a relative path")
    if data.get("logo_data_url"):
        ldu = str(data["logo_data_url"]).strip()
        if not ldu.startswith(("data:image/png;", "data:image/jpeg;", "data:image/webp;")):
            raise HTTPException(status_code=400, detail="logo_data_url must be a PNG, JPEG, or WebP data URI")
    for k, v in data.items():
        if k in {"terminology", "enabled_modules"} and isinstance(v, dict):
            merged = dict(getattr(row, k) or {})
            merged.update(v)
            setattr(row, k, merged)
        else:
            setattr(row, k, v)
    row.updated_at = datetime.now(timezone.utc)
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="branding.update",
        entity_type="client_branding",
        entity_id=str(row.id),
        details={"updated_fields": list(data.keys())},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(row)
    return row
