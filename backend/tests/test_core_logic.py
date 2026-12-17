import sys
import unittest
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.db_utils import normalize_asyncpg_url
from app.core.rate_limit import SlidingWindowRateLimiter
from app.modules.attendance.biometrics import find_best_face_match
from app.modules.attendance.geofence import check_geofence, haversine_meters
from app.modules.payroll.calculator import compute_detailed_breakdown, compute_line_pay


class TestCoreLogic(unittest.TestCase):
    def test_neon_url_normalization(self):
        raw = "postgresql://user:pass@ep-cool-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
        clean_url, args = normalize_asyncpg_url(raw)
        self.assertTrue(clean_url.startswith("postgresql+asyncpg://"))
        self.assertNotIn("sslmode", clean_url)
        self.assertNotIn("channel_binding", clean_url)
        self.assertEqual(args.get("ssl"), "require")
        self.assertEqual(args.get("statement_cache_size"), 0)

    def test_face_matching_threshold(self):
        enrolled = [("EMP001", [0.1] * 128), ("EMP002", [0.9] * 128)]
        code, dist, sim = find_best_face_match([0.11] * 128, enrolled, threshold=0.50)
        self.assertEqual(code, "EMP001")
        self.assertLess(dist, 0.50)
        self.assertGreater(sim, 0.99)

        miss_code, _, _ = find_best_face_match([0.5] * 128, enrolled, threshold=0.50)
        self.assertIsNone(miss_code)

    def test_geofence_haversine_and_radius(self):
        sites = [("site-1", "Main Plant", 22.5513, 88.3526, 150.0)]
        self.assertLess(haversine_meters(22.5513, 88.3526, 22.5517, 88.3526), 60.0)

        ok, sid, name, dist = check_geofence(22.5517, 88.3526, sites)
        self.assertTrue(ok)
        self.assertEqual(sid, "site-1")
        self.assertEqual(name, "Main Plant")
        self.assertLess(dist, 150.0)

        blocked, sid2, _, dist2 = check_geofence(22.6000, 88.3526, sites)
        self.assertFalse(blocked)
        self.assertIsNone(sid2)
        self.assertGreater(dist2, 5000.0)

    def test_login_rate_limiter(self):
        rl = SlidingWindowRateLimiter(max_requests=3, window_seconds=60)
        self.assertTrue(rl.allow("ip1", now=100.0))
        self.assertTrue(rl.allow("ip1", now=101.0))
        self.assertTrue(rl.allow("ip1", now=102.0))
        self.assertFalse(rl.allow("ip1", now=103.0))
        self.assertTrue(rl.allow("ip1", now=161.0))

    def test_payroll_daily_and_monthly_math(self):
        daily = compute_line_pay(
            pay_mode="DAILY",
            base_rate=Decimal("600.00"),
            standard_monthly_days=Decimal("26.00"),
            ot_hourly_multiplier=Decimal("1.50"),
            fixed_allowance=Decimal("200.00"),
            other_deductions=Decimal("100.00"),
            payable_days=Decimal("20.50"),
            ot_minutes=120,
        )
        self.assertEqual(daily["gross_pay"], Decimal("12500.00"))
        self.assertEqual(daily["ot_pay"], Decimal("225.00"))
        self.assertEqual(daily["net_pay"], Decimal("12625.00"))

        monthly = compute_line_pay(
            pay_mode="MONTHLY",
            base_rate=Decimal("26000.00"),
            standard_monthly_days=Decimal("26.00"),
            ot_hourly_multiplier=Decimal("2.00"),
            fixed_allowance=Decimal("0.00"),
            other_deductions=Decimal("500.00"),
            payable_days=Decimal("26.00"),
            ot_minutes=60,
        )
        self.assertEqual(monthly["snapshot_daily_rate"], Decimal("1000.00"))
        self.assertEqual(monthly["ot_pay"], Decimal("250.00"))
        self.assertEqual(monthly["net_pay"], Decimal("25750.00"))

    def test_custom_wage_rules_and_exit_settlement(self):
        rules = [
            {"name": "Double OT Rule", "rule_type": "OVERTIME", "calc_mode": "MULTIPLIER", "value": "2.00", "is_active": True},
            {"name": "Attendance Bonus", "rule_type": "BONUS", "calc_mode": "FIXED", "value": "500.00", "is_active": True},
            {"name": "PF Deduction", "rule_type": "DEDUCTION", "calc_mode": "PERCENT", "value": "10.00", "is_active": True},
        ]
        res = compute_detailed_breakdown(
            pay_mode="DAILY",
            base_rate=Decimal("800.00"),
            standard_monthly_days=Decimal("26.00"),
            ot_hourly_multiplier=Decimal("1.50"),
            fixed_allowance=Decimal("0.00"),
            other_deductions=Decimal("0.00"),
            payable_days=Decimal("10.00"),
            ot_minutes=120,
            rules=rules,
            is_exit_settlement=True,
        )
        # Base = 8000, OT = 2h * 100 * 2.0 = 400, Bonus = 500 -> Gross = 8900
        # PF = 10% of 8000 = 800 -> Net = 8100
        self.assertTrue(res["is_exit_settlement"])
        self.assertEqual(res["ot_pay"], 400.0)
        self.assertEqual(res["bonuses"], 500.0)
        self.assertEqual(res["deductions"], 800.0)
        self.assertEqual(res["net_pay"], 8100.0)
        self.assertGreaterEqual(len(res["steps"]), 4)


if __name__ == "__main__":
    unittest.main()
