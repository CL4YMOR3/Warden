"""Add email_verification_codes table for 6-digit OTP signup & password reset

Revision ID: 0006_email_verification_codes
Revises: 0005_geofence_toggle_and_reset_tokens
Create Date: 2026-12-19
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0006_email_verification_codes"
down_revision = "0005_geofence_reset_tokens"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "email_verification_codes" not in set(inspector.get_table_names()):
        op.create_table(
            "email_verification_codes",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("email", sa.String(160), nullable=False),
            sa.Column("purpose", sa.String(32), nullable=False),
            sa.Column("code_hash", sa.String(128), nullable=False),
            sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_email_verification_codes_email", "email_verification_codes", ["email"])
        op.create_index("ix_email_verification_codes_purpose", "email_verification_codes", ["purpose"])


def downgrade() -> None:
    op.drop_index("ix_email_verification_codes_purpose", table_name="email_verification_codes")
    op.drop_index("ix_email_verification_codes_email", table_name="email_verification_codes")
    op.drop_table("email_verification_codes")
