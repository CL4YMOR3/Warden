from decimal import Decimal, ROUND_HALF_UP


def q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def compute_line_pay(
    *,
    pay_mode: str,
    base_rate: Decimal,
    standard_monthly_days: Decimal,
    ot_hourly_multiplier: Decimal,
    fixed_allowance: Decimal,
    other_deductions: Decimal,
    payable_days: Decimal,
    ot_minutes: int,
) -> dict[str, Decimal]:
    daily_rate = base_rate if pay_mode == "DAILY" else q2(base_rate / standard_monthly_days)
    hourly_rate = daily_rate / Decimal("8.00")
    ot_hours = q2(Decimal(ot_minutes) / Decimal("60.00"))
    gross_pay = q2(payable_days * daily_rate + fixed_allowance)
    ot_pay = q2(ot_hours * hourly_rate * ot_hourly_multiplier)
    deductions = q2(other_deductions)
    net_pay = q2(max(Decimal("0.00"), gross_pay + ot_pay - deductions))
    return {
        "snapshot_daily_rate": daily_rate,
        "overtime_hours": ot_hours,
        "gross_pay": gross_pay,
        "ot_pay": ot_pay,
        "deductions": deductions,
        "net_pay": net_pay,
    }


def compute_detailed_breakdown(
    *,
    pay_mode: str,
    base_rate: Decimal,
    standard_monthly_days: Decimal,
    ot_hourly_multiplier: Decimal,
    fixed_allowance: Decimal,
    other_deductions: Decimal,
    payable_days: Decimal,
    ot_minutes: int,
    rules: list[dict] | None = None,
    is_exit_settlement: bool = False,
) -> dict:
    """Compute itemized wage calculation with custom rules and exit-settlement pro-rata support."""
    daily_rate = base_rate if pay_mode == "DAILY" else q2(base_rate / standard_monthly_days)
    hourly_rate = daily_rate / Decimal("8.00")
    ot_hours = q2(Decimal(ot_minutes) / Decimal("60.00"))
    base_pay = q2(payable_days * daily_rate)

    active_rules = [r for r in (rules or []) if r.get("is_active", True)]
    ot_rule = next((r for r in active_rules if r["rule_type"] == "OVERTIME" and r["calc_mode"] == "MULTIPLIER"), None)
    effective_ot_mult = Decimal(str(ot_rule["value"])) if ot_rule else ot_hourly_multiplier
    ot_pay = q2(ot_hours * hourly_rate * effective_ot_mult)

    steps = [
        {
            "label": "Base wages (pro-rata)" if is_exit_settlement else "Base wages",
            "formula": f"{payable_days} days × {daily_rate}/day",
            "amount": float(base_pay),
        },
        {
            "label": f"Overtime ({effective_ot_mult}x)",
            "formula": f"{ot_hours} hrs × {q2(hourly_rate)}/hr × {effective_ot_mult}",
            "amount": float(ot_pay),
        },
    ]
    if fixed_allowance > 0:
        steps.append(
            {"label": "Fixed allowance", "formula": "Monthly/cycle allowance", "amount": float(q2(fixed_allowance))}
        )

    bonus_total = Decimal("0.00")
    deduction_total = q2(other_deductions)
    if other_deductions > 0:
        steps.append(
            {"label": "Advances / base deductions", "formula": "Employee profile", "amount": float(-q2(other_deductions))}
        )

    for rule in active_rules:
        rtype = rule["rule_type"]
        if rtype == "OVERTIME":
            continue
        cmode = rule["calc_mode"]
        val = Decimal(str(rule["value"]))
        if rtype in ("BONUS", "SHIFT_DIFF"):
            amt = q2(base_pay * val / Decimal("100.00")) if cmode == "PERCENT" else q2(val)
            bonus_total += amt
            steps.append({"label": rule["name"], "formula": f"{val}% of base" if cmode == "PERCENT" else "Fixed rule", "amount": float(amt)})
        elif rtype == "DEDUCTION":
            amt = q2(base_pay * val / Decimal("100.00")) if cmode == "PERCENT" else q2(val)
            deduction_total += amt
            steps.append({"label": rule["name"], "formula": f"{val}% of base" if cmode == "PERCENT" else "Fixed deduction", "amount": float(-amt)})

    gross_pay = q2(base_pay + ot_pay + fixed_allowance + bonus_total)
    net_pay = q2(max(Decimal("0.00"), gross_pay - deduction_total))

    return {
        "is_exit_settlement": is_exit_settlement,
        "snapshot_daily_rate": float(daily_rate),
        "payable_days": float(payable_days),
        "overtime_hours": float(ot_hours),
        "gross_pay": float(gross_pay),
        "ot_pay": float(ot_pay),
        "bonuses": float(q2(bonus_total)),
        "deductions": float(q2(deduction_total)),
        "net_pay": float(net_pay),
        "steps": steps,
    }
