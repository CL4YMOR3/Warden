import csv
import io
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import record_audit
from app.core.db import get_db
from app.core.rbac import AuthContext, assert_site_access, require_permission
from app.modules.attendance.models import AttendanceRecord
from app.modules.payroll.calculator import compute_detailed_breakdown, compute_line_pay
from app.modules.payroll.models import PayrollLine, PayrollRun, WageProfile, WageRule
from app.modules.payroll.schemas import (
    PayrollRunCreate,
    PayrollRunOut,
    WageProfileOut,
    WageProfileUpsert,
    WageRuleCreate,
    WageRuleOut,
)
from app.modules.shifts.models import AdvanceClaim, Employee, LeaveRequest

router = APIRouter(prefix="/api/v1/payroll", tags=["Wage, Rules & Settlements"])


@router.get("/rules", response_model=list[WageRuleOut])
async def list_wage_rules(
    _: AuthContext = Depends(require_permission("payroll:read")),
    db: AsyncSession = Depends(get_db),
):
    return list((await db.execute(select(WageRule).order_by(WageRule.created_at.desc()))).scalars().all())


@router.post("/rules", response_model=WageRuleOut, status_code=status.HTTP_201_CREATED)
async def create_wage_rule(
    payload: WageRuleCreate,
    request: Request,
    auth: AuthContext = Depends(require_permission("payroll:run")),
    db: AsyncSession = Depends(get_db),
):
    rule = WageRule(**payload.model_dump())
    db.add(rule)
    await db.flush()
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="payroll.rule.create",
        entity_type="wage_rule",
        entity_id=str(rule.id),
        details={"name": rule.name, "rule_type": rule.rule_type, "value": str(rule.value)},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(rule)
    return rule


@router.patch("/rules/{rule_id}/toggle", response_model=WageRuleOut)
async def toggle_wage_rule(
    rule_id: UUID,
    _: AuthContext = Depends(require_permission("payroll:run")),
    db: AsyncSession = Depends(get_db),
):
    rule = (await db.execute(select(WageRule).where(WageRule.id == rule_id))).scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=404, detail="Wage rule not found")
    rule.is_active = not rule.is_active
    await db.commit()
    await db.refresh(rule)
    return rule


@router.get("/wage-profiles", response_model=list[WageProfileOut])
async def list_wage_profiles(
    auth: AuthContext = Depends(require_permission("payroll:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(WageProfile).join(Employee, Employee.id == WageProfile.employee_id)
    allowed_sites = auth.allowed_site_ids()
    if allowed_sites is not None:
        stmt = stmt.where(Employee.site_id.in_(allowed_sites))
    return list((await db.execute(stmt)).scalars().all())


@router.post("/wage-profiles", response_model=WageProfileOut)
async def upsert_wage_profile(
    payload: WageProfileUpsert,
    auth: AuthContext = Depends(require_permission("payroll:run")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == payload.employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_site_access(auth, emp.site_id)
    profile = (
        await db.execute(select(WageProfile).where(WageProfile.employee_id == payload.employee_id))
    ).scalar_one_or_none()
    if profile:
        for k, v in payload.model_dump().items():
            setattr(profile, k, v)
    else:
        profile = WageProfile(**payload.model_dump())
        db.add(profile)
    await db.commit()
    await db.refresh(profile)
    return profile



async def _approved_leave_and_claim_adjustments(
    db: AsyncSession, employee_id: UUID, period_start: date, period_end: date
) -> tuple[Decimal, Decimal, Decimal]:
    """Returns (lop_days, approved_expense_total, approved_advance_total)."""
    leaves = (
        await db.execute(
            select(LeaveRequest).where(
                LeaveRequest.employee_id == employee_id,
                LeaveRequest.leave_type == "LOP",
                LeaveRequest.status == "APPROVED",
                LeaveRequest.start_date <= period_end,
                LeaveRequest.end_date >= period_start,
            )
        )
    ).scalars().all()
    lop_days = sum((lr.days for lr in leaves), Decimal("0.00"))

    claims = (
        await db.execute(
            select(AdvanceClaim).where(
                AdvanceClaim.employee_id == employee_id,
                AdvanceClaim.status == "APPROVED",
            )
        )
    ).scalars().all()
    expense_total = sum((c.amount for c in claims if c.claim_type == "EXPENSE"), Decimal("0.00"))
    advance_total = sum((c.amount for c in claims if c.claim_type == "ADVANCE"), Decimal("0.00"))
    return lop_days, expense_total, advance_total


@router.get("/breakdown/{employee_id}")
async def get_employee_wage_breakdown(
    employee_id: UUID,
    period_start: date,
    period_end: date,
    exit_settlement: bool = False,
    auth: AuthContext = Depends(require_permission("payroll:read")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    prof = (await db.execute(select(WageProfile).where(WageProfile.employee_id == employee_id))).scalar_one_or_none()
    if not emp or not prof:
        raise HTTPException(status_code=404, detail="Employee or wage profile not found")
    assert_site_access(auth, emp.site_id)

    records = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.employee_id == employee_id,
                AttendanceRecord.work_date >= period_start,
                AttendanceRecord.work_date <= period_end,
            )
        )
    ).scalars().all()

    payable_days = Decimal("0.00")
    ot_mins = 0
    for rec in records:
        if rec.status == "PRESENT":
            payable_days += Decimal("1.00")
        elif rec.status == "HALF_DAY":
            payable_days += Decimal("0.50")
        ot_mins += rec.overtime_minutes

    lop_days, expense_total, advance_total = await _approved_leave_and_claim_adjustments(
        db, employee_id, period_start, period_end
    )
    net_payable_days = max(Decimal("0.00"), payable_days - lop_days)
    rules = [
        {"name": r.name, "rule_type": r.rule_type, "calc_mode": r.calc_mode, "value": r.value, "is_active": r.is_active}
        for r in (await db.execute(select(WageRule))).scalars().all()
    ]
    return compute_detailed_breakdown(
        pay_mode=prof.pay_mode,
        base_rate=prof.base_rate,
        standard_monthly_days=prof.standard_monthly_days,
        ot_hourly_multiplier=prof.ot_hourly_multiplier,
        fixed_allowance=prof.fixed_allowance + expense_total,
        other_deductions=prof.other_deductions + advance_total,
        payable_days=net_payable_days,
        ot_minutes=ot_mins,
        rules=rules,
        is_exit_settlement=exit_settlement or emp.left_at is not None,
    )


@router.post("/runs", response_model=PayrollRunOut, status_code=status.HTTP_201_CREATED)
async def generate_payroll_run(
    payload: PayrollRunCreate,
    auth: AuthContext = Depends(require_permission("payroll:run")),
    db: AsyncSession = Depends(get_db),
):
    if auth.allowed_site_ids() is not None:
        raise HTTPException(status_code=403, detail="Site-scoped roles cannot generate org-wide payroll runs")
    profiles = list((await db.execute(select(WageProfile))).scalars().all())
    run = PayrollRun(
        period_start=payload.period_start,
        period_end=payload.period_end,
        created_by=auth.user.id,
        status="DRAFT",
    )
    db.add(run)
    await db.flush()

    for prof in profiles:
        records = (
            await db.execute(
                select(AttendanceRecord).where(
                    AttendanceRecord.employee_id == prof.employee_id,
                    AttendanceRecord.work_date >= payload.period_start,
                    AttendanceRecord.work_date <= payload.period_end,
                )
            )
        ).scalars().all()

        payable_days = Decimal("0.00")
        ot_mins = 0
        for rec in records:
            if rec.status == "PRESENT":
                payable_days += Decimal("1.00")
            elif rec.status == "HALF_DAY":
                payable_days += Decimal("0.50")
            ot_mins += rec.overtime_minutes

        lop_days, expense_total, advance_total = await _approved_leave_and_claim_adjustments(
            db, prof.employee_id, payload.period_start, payload.period_end
        )
        net_payable_days = max(Decimal("0.00"), payable_days - lop_days)
        calc = compute_line_pay(
            pay_mode=prof.pay_mode,
            base_rate=prof.base_rate,
            standard_monthly_days=prof.standard_monthly_days,
            ot_hourly_multiplier=prof.ot_hourly_multiplier,
            fixed_allowance=prof.fixed_allowance + expense_total,
            other_deductions=prof.other_deductions + advance_total,
            payable_days=net_payable_days,
            ot_minutes=ot_mins,
        )
        db.add(
            PayrollLine(
                run_id=run.id,
                employee_id=prof.employee_id,
                payable_days=net_payable_days,
                **calc,
            )
        )

    await db.commit()
    await db.refresh(run)
    return run


@router.post("/runs/{run_id}/lock", response_model=PayrollRunOut)
async def lock_payroll_run(
    run_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_permission("payroll:run")),
    db: AsyncSession = Depends(get_db),
):
    run = (await db.execute(select(PayrollRun).where(PayrollRun.id == run_id))).scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Payroll run not found")
    if auth.allowed_site_ids() is not None:
        raise HTTPException(status_code=403, detail="Site-scoped roles cannot lock org-wide payroll runs")
    if run.status == "LOCKED":
        raise HTTPException(status_code=409, detail="Payroll run already locked")

    run.status = "LOCKED"
    run.locked_at = datetime.now(timezone.utc)
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="payroll.run.lock",
        entity_type="payroll_run",
        entity_id=str(run.id),
        details={"period": f"{run.period_start}..{run.period_end}", "lines": len(run.lines)},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(run)
    return run


@router.get("/runs", response_model=list[PayrollRunOut])
async def list_payroll_runs(
    _: AuthContext = Depends(require_permission("payroll:read")),
    db: AsyncSession = Depends(get_db),
):
    return list(
        (await db.execute(select(PayrollRun).order_by(PayrollRun.period_end.desc(), PayrollRun.created_at.desc())))
        .scalars()
        .all()
    )


def _csv_safe(val: object) -> str:
    s = str(val)
    return f"'{s}" if s and s[0] in ("=", "+", "-", "@", "\t", "\r") else s


@router.get("/runs/{run_id}/export.csv")
async def export_payroll_csv(
    run_id: UUID,
    auth: AuthContext = Depends(require_permission("payroll:read")),
    db: AsyncSession = Depends(get_db),
):
    run = (await db.execute(select(PayrollRun).where(PayrollRun.id == run_id))).scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Payroll run not found")
    allowed_sites = auth.allowed_site_ids()
    allowed_emp_ids: set[UUID] | None = None
    if allowed_sites is not None:
        allowed_emp_ids = set(
            (await db.execute(select(Employee.id).where(Employee.site_id.in_(allowed_sites)))).scalars().all()
        )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["employee_id", "payable_days", "overtime_hours", "daily_rate", "gross_pay", "ot_pay", "deductions", "net_pay"]
    )
    for line in run.lines:
        if allowed_emp_ids is not None and line.employee_id not in allowed_emp_ids:
            continue
        writer.writerow(
            [
                _csv_safe(line.employee_id),
                _csv_safe(line.payable_days),
                _csv_safe(line.overtime_hours),
                _csv_safe(line.snapshot_daily_rate),
                _csv_safe(line.gross_pay),
                _csv_safe(line.ot_pay),
                _csv_safe(line.deductions),
                _csv_safe(line.net_pay),
            ]
        )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="payroll_{run.period_start}_{run.period_end}.csv"'},
    )
