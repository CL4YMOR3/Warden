"""Add role site_scope_mode / assigned_site_ids and user fre_completed

Revision ID: 0004_scope_fre_role_site
Revises: 0003_warden_prod_schema
Create Date: 2026-12-18
"""
from alembic import op
import sqlalchemy as sa

revision = "0004_scope_fre_role_site"
down_revision = "0003_warden_prod_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    role_cols = {c["name"] for c in inspector.get_columns("roles")}
    if "site_scope_mode" not in role_cols:
        op.add_column(
            "roles",
            sa.Column("site_scope_mode", sa.String(16), server_default="ASSIGNED", nullable=False),
        )
    if "assigned_site_ids" not in role_cols:
        op.add_column(
            "roles",
            sa.Column("assigned_site_ids", sa.JSON(), server_default="[]", nullable=False),
        )

    user_cols = {c["name"] for c in inspector.get_columns("users")}
    if "fre_completed" not in user_cols:
        op.add_column(
            "users",
            sa.Column("fre_completed", sa.Boolean(), server_default=sa.false(), nullable=False),
        )

    # Ensure seeded global roles default to ALL scope mode
    op.execute(
        sa.text(
            "UPDATE roles SET site_scope_mode = 'ALL' WHERE name IN ('SuperAdmin', 'HRManager', 'Viewer')"
        )
    )


def downgrade() -> None:
    op.drop_column("users", "fre_completed")
    op.drop_column("roles", "assigned_site_ids")
    op.drop_column("roles", "site_scope_mode")
