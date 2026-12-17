"""Initial schema across RBAC, Shifts, Attendance (Face + WebAuthn + CSV), Payroll, and Inventory.

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-16
"""
from alembic import op

from app.core.db import Base
from app.modules.rbac import models as _rbac_models  # noqa: F401
from app.modules.branding import models as _branding_models  # noqa: F401
from app.modules.shifts import models as _shifts_models  # noqa: F401
from app.modules.attendance import models as _attendance_models  # noqa: F401
from app.modules.payroll import models as _payroll_models  # noqa: F401
from app.modules.inventory import models as _inventory_models  # noqa: F401

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind, checkfirst=True)


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
