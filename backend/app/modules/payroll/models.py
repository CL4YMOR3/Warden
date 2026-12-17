from datetime import date, datetime, timezone
from decimal import Decimal
import uuid
from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Numeric, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


class WageProfile(Base):
    __tablename__ = "wage_profiles"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="CASCADE"), unique=True, index=True
    )
    pay_mode: Mapped[str] = mapped_column(String(20), nullable=False)  # DAILY | MONTHLY
    base_rate: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    ot_hourly_multiplier: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("1.50"))
    standard_monthly_days: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("26.00"))
    fixed_allowance: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    other_deductions: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))


class WageRule(Base):
    """Org-customizable wage calculation rules applied to pay runs and exit settlements."""
    __tablename__ = "wage_rules"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    rule_type: Mapped[str] = mapped_column(
        String(24), nullable=False
    )  # OVERTIME | HALF_DAY | BONUS | DEDUCTION | SHIFT_DIFF
    calc_mode: Mapped[str] = mapped_column(
        String(20), nullable=False
    )  # MULTIPLIER | FIXED | PERCENT
    value: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    threshold_hours: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("0.00"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


class PayrollRun(Base):
    __tablename__ = "payroll_runs"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="DRAFT")
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    lines: Mapped[list["PayrollLine"]] = relationship(
        back_populates="run", cascade="all, delete-orphan", lazy="selectin"
    )


class PayrollLine(Base):
    __tablename__ = "payroll_lines"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("payroll_runs.id", ondelete="CASCADE"), index=True
    )
    employee_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("employees.id", ondelete="RESTRICT"), index=True
    )
    payable_days: Mapped[Decimal] = mapped_column(Numeric(6, 2), default=Decimal("0.00"))
    overtime_hours: Mapped[Decimal] = mapped_column(Numeric(6, 2), default=Decimal("0.00"))
    snapshot_daily_rate: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    gross_pay: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    ot_pay: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    deductions: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))
    net_pay: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"))

    run: Mapped[PayrollRun] = relationship(back_populates="lines")
