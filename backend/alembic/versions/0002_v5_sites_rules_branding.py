"""v5_sites_rules_branding

Revision ID: 0002_v5_sites_rules_branding
Revises: 0001_initial_schema
Create Date: 2026-12-16
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0002_v5_sites_rules_branding"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("employees", sa.Column("site_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("employees", sa.Column("left_at", sa.Date(), nullable=True))
    op.add_column("employees", sa.Column("exit_reason", sa.String(length=160), nullable=False, server_default=""))
    op.create_foreign_key("fk_employees_site_id", "employees", "work_sites", ["site_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_employees_site_id", "employees", ["site_id"])

    op.add_column(
        "client_branding",
        sa.Column("org_name", sa.String(length=120), nullable=False, server_default="Bengal Logistics & Estates"),
    )
    op.add_column(
        "client_branding",
        sa.Column("logo_data_url", sa.Text(), nullable=False, server_default=""),
    )

    op.create_table(
        "wage_rules",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("rule_type", sa.String(length=24), nullable=False),
        sa.Column("calc_mode", sa.String(length=20), nullable=False),
        sa.Column("value", sa.Numeric(10, 2), nullable=False),
        sa.Column("threshold_hours", sa.Numeric(5, 2), nullable=False, server_default="0.00"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("wage_rules")
    op.drop_column("client_branding", "logo_data_url")
    op.drop_column("client_branding", "org_name")
    op.drop_index("ix_employees_site_id", table_name="employees")
    op.drop_constraint("fk_employees_site_id", "employees", type_="foreignkey")
    op.drop_column("employees", "exit_reason")
    op.drop_column("employees", "left_at")
    op.drop_column("employees", "site_id")
