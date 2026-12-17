from datetime import datetime, timezone
import uuid
from sqlalchemy import DateTime, JSON, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class ClientBranding(Base):
    """Single-row (or tenant-keyed) white-label org identity, Liquid Glass theme, and terminology."""
    __tablename__ = "client_branding"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_key: Mapped[str] = mapped_column(String(40), unique=True, default="default", index=True)
    app_title: Mapped[str] = mapped_column(String(120), default="LedgerOps")
    org_name: Mapped[str] = mapped_column(String(120), default="Bengal Logistics & Estates")
    logo_url: Mapped[str] = mapped_column(String(500), default="")
    logo_data_url: Mapped[str] = mapped_column(Text, default="")
    accent_hex: Mapped[str] = mapped_column(String(16), default="#0F766E")
    glass_preset: Mapped[str] = mapped_column(String(24), default="liquid-glass")  # liquid-glass | crisp | matte
    default_mode: Mapped[str] = mapped_column(String(16), default="light")  # light | system | dark
    currency_symbol: Mapped[str] = mapped_column(String(8), default="₹")
    terminology: Mapped[dict] = mapped_column(
        JSON,
        default=lambda: {
            "warehouse": "Warehouse",
            "warehouses": "Warehouses",
            "department": "Department",
            "departments": "Departments",
            "employee": "Employee",
            "employees": "Staff",
        },
    )
    enabled_modules: Mapped[dict] = mapped_column(
        JSON,
        default=lambda: {
            "inventory": True,
            "sites": True,
            "attendance": True,
            "payroll": True,
            "wage_rules": True,
            "webauthn": True,
            "geofence": True,
        },
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
