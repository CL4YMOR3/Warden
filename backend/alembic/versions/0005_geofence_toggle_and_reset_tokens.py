"""Add work_sites.geofence_enabled and password_reset_tokens table

Revision ID: 0005_geofence_toggle_and_reset_tokens
Revises: 0004_scope_fre_role_site
Create Date: 2026-12-19
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005_geofence_reset_tokens"
down_revision = "0004_scope_fre_role_site"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    site_cols = {c["name"] for c in inspector.get_columns("work_sites")}
    if "geofence_enabled" not in site_cols:
        op.add_column(
            "work_sites",
            sa.Column("geofence_enabled", sa.Boolean(), server_default=sa.true(), nullable=False),
        )

    tables = set(inspector.get_table_names())
    if "password_reset_tokens" not in tables:
        op.create_table(
            "password_reset_tokens",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("token", sa.String(64), nullable=False, unique=True),
            sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("ix_password_reset_tokens_token", "password_reset_tokens", ["token"], unique=True)
        op.create_index("ix_password_reset_tokens_user_id", "password_reset_tokens", ["user_id"])


def downgrade() -> None:
    op.drop_table("password_reset_tokens")
    op.drop_column("work_sites", "geofence_enabled")
