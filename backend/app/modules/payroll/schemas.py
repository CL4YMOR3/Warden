from datetime import date, datetime
from decimal import Decimal
from uuid import UUID
from pydantic import BaseModel, ConfigDict


class WageProfileUpsert(BaseModel):
    employee_id: UUID
    pay_mode: str
    base_rate: Decimal
    ot_hourly_multiplier: Decimal = Decimal("1.50")
    standard_monthly_days: Decimal = Decimal("26.00")
    fixed_allowance: Decimal = Decimal("0.00")
    other_deductions: Decimal = Decimal("0.00")


class WageProfileOut(WageProfileUpsert):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class WageRuleCreate(BaseModel):
    name: str
    rule_type: str  # OVERTIME | HALF_DAY | BONUS | DEDUCTION | SHIFT_DIFF
    calc_mode: str  # MULTIPLIER | FIXED | PERCENT
    value: Decimal
    threshold_hours: Decimal = Decimal("0.00")
    is_active: bool = True


class WageRuleOut(WageRuleCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    created_at: datetime


class PayrollRunCreate(BaseModel):
    period_start: date
    period_end: date


class PayrollLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    employee_id: UUID
    payable_days: Decimal
    overtime_hours: Decimal
    snapshot_daily_rate: Decimal
    gross_pay: Decimal
    ot_pay: Decimal
    deductions: Decimal
    net_pay: Decimal


class PayrollRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    period_start: date
    period_end: date
    status: str
    created_at: datetime
    locked_at: datetime | None
    lines: list[PayrollLineOut] = []
