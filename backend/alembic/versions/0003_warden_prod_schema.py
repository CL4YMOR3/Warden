"""Warden production schema: org tree, invites, rate limits, encrypted KYC, shifts, leaves, claims, site-usage inventory

Revision ID: 0003_warden_prod_schema
Revises: 0002_v5_sites_rules_branding
Create Date: 2026-12-16
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003_warden_prod_schema"
down_revision = "0002_v5_sites_rules_branding"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Users hierarchy + org fields
    op.add_column("users", sa.Column("org_name", sa.String(120), server_default="Warden", nullable=False))
    op.add_column("users", sa.Column("team_name", sa.String(80), server_default="Operations", nullable=False))
    op.add_column("users", sa.Column("manager_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True))
    op.add_column("users", sa.Column("onboarded_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_users_manager_id", "users", ["manager_id"])

    # 2. Invites table
    op.create_table(
        "invites",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("token", sa.String(64), nullable=False, unique=True),
        sa.Column("email", sa.String(160), nullable=False),
        sa.Column("role_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("roles.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("team_name", sa.String(80), server_default="Operations", nullable=False),
        sa.Column("manager_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("assigned_site_ids", sa.JSON(), server_default="[]", nullable=False),
        sa.Column("status", sa.String(20), server_default="PENDING", nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_invites_token", "invites", ["token"])
    op.create_index("ix_invites_email", "invites", ["email"])

    # 3. Shared DB rate limits
    op.create_table(
        "rate_limit_hits",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("key", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_rate_limit_hits_key", "rate_limit_hits", ["key"])
    op.create_index("ix_rate_limit_hits_created_at", "rate_limit_hits", ["created_at"])

    # 4. Employee KYC & photo fields
    op.add_column("employees", sa.Column("phone", sa.String(32), server_default="", nullable=False))
    op.add_column("employees", sa.Column("joined_at", sa.Date(), nullable=True))
    op.add_column("employees", sa.Column("photo_url", sa.String(512), server_default="", nullable=False))
    op.add_column("employees", sa.Column("photo_content_type", sa.String(64), server_default="", nullable=False))
    op.add_column("employees", sa.Column("photo_data", sa.LargeBinary(), nullable=True))
    op.add_column("employees", sa.Column("aadhaar_enc", sa.String(512), server_default="", nullable=False))
    op.add_column("employees", sa.Column("aadhaar_last4", sa.String(8), server_default="", nullable=False))
    op.add_column("employees", sa.Column("pan_enc", sa.String(512), server_default="", nullable=False))
    op.add_column("employees", sa.Column("pan_last4", sa.String(8), server_default="", nullable=False))
    op.add_column("employees", sa.Column("voter_id_enc", sa.String(512), server_default="", nullable=False))
    op.add_column("employees", sa.Column("voter_id_last4", sa.String(8), server_default="", nullable=False))

    # 5. Shift allowance & active flag
    op.add_column("shift_types", sa.Column("daily_allowance", sa.Numeric(10, 2), server_default="0.00", nullable=False))
    op.add_column("shift_types", sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False))

    # 6. Leave requests & Advance/Expense claims
    op.create_table(
        "leave_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("employee_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("site_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("work_sites.id", ondelete="SET NULL"), nullable=True),
        sa.Column("leave_type", sa.String(20), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("days", sa.Numeric(5, 2), server_default="1.00", nullable=False),
        sa.Column("reason", sa.String(240), server_default="", nullable=False),
        sa.Column("status", sa.String(20), server_default="PENDING", nullable=False),
        sa.Column("reviewed_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_leave_requests_employee_id", "leave_requests", ["employee_id"])

    op.create_table(
        "advance_claims",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("employee_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False),
        sa.Column("site_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("work_sites.id", ondelete="SET NULL"), nullable=True),
        sa.Column("claim_type", sa.String(20), nullable=False),
        sa.Column("amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("description", sa.String(240), server_default="", nullable=False),
        sa.Column("status", sa.String(20), server_default="PENDING", nullable=False),
        sa.Column("reviewed_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_advance_claims_employee_id", "advance_claims", ["employee_id"])

    # 7. Site-usage inventory upgrades
    op.add_column("warehouses", sa.Column("site_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("work_sites.id", ondelete="SET NULL"), nullable=True))
    op.add_column("items", sa.Column("item_group", sa.String(64), server_default="General", nullable=False))
    op.add_column("items", sa.Column("barcode", sa.String(80), server_default="", nullable=False))
    op.add_column("items", sa.Column("pack_uom", sa.String(24), server_default="", nullable=False))
    op.add_column("items", sa.Column("pack_size", sa.Numeric(12, 3), server_default="1", nullable=False))
    op.add_column("items", sa.Column("default_cost", sa.Numeric(12, 2), server_default="0.00", nullable=False))
    op.add_column("items", sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False))

    op.add_column("stock_ledger", sa.Column("site_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("work_sites.id", ondelete="SET NULL"), nullable=True))
    op.add_column("stock_ledger", sa.Column("bin_location", sa.String(64), server_default="", nullable=False))
    op.add_column("stock_ledger", sa.Column("batch_no", sa.String(64), server_default="", nullable=False))
    op.add_column("stock_ledger", sa.Column("expiry_date", sa.Date(), nullable=True))
    op.add_column("stock_ledger", sa.Column("reversed_entry_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("stock_ledger.id", ondelete="SET NULL"), nullable=True))


def downgrade() -> None:
    op.drop_column("stock_ledger", "reversed_entry_id")
    op.drop_column("stock_ledger", "expiry_date")
    op.drop_column("stock_ledger", "batch_no")
    op.drop_column("stock_ledger", "bin_location")
    op.drop_column("stock_ledger", "site_id")
    op.drop_column("items", "is_active")
    op.drop_column("items", "default_cost")
    op.drop_column("items", "pack_size")
    op.drop_column("items", "pack_uom")
    op.drop_column("items", "barcode")
    op.drop_column("items", "item_group")
    op.drop_column("warehouses", "site_id")
    op.drop_table("advance_claims")
    op.drop_table("leave_requests")
    op.drop_column("shift_types", "is_active")
    op.drop_column("shift_types", "daily_allowance")
    op.drop_column("employees", "voter_id_last4")
    op.drop_column("employees", "voter_id_enc")
    op.drop_column("employees", "pan_last4")
    op.drop_column("employees", "pan_enc")
    op.drop_column("employees", "aadhaar_last4")
    op.drop_column("employees", "aadhaar_enc")
    op.drop_column("employees", "photo_data")
    op.drop_column("employees", "photo_content_type")
    op.drop_column("employees", "photo_url")
    op.drop_column("employees", "joined_at")
    op.drop_column("employees", "phone")
    op.drop_table("rate_limit_hits")
    op.drop_table("invites")
    op.drop_index("ix_users_manager_id", table_name="users")
    op.drop_column("users", "onboarded_at")
    op.drop_column("users", "manager_id")
    op.drop_column("users", "team_name")
    op.drop_column("users", "org_name")
