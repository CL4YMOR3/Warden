from datetime import date, time
import sys
from pathlib import Path
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import Settings
from app.core.db import Base, get_db
from app.main import app
from app.modules.rbac.models import AuditLog, Permission, Role
from app.modules.rbac.seed import PERMISSIONS, ROLE_MATRIX


@pytest_asyncio.fixture
async def client_and_db(tmp_path):
    db_file = tmp_path / "test_warden.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file}", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    SessionLocal = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    # Seed permissions and system roles
    async with SessionLocal() as db:
        perm_map = {}
        for code, module, desc in PERMISSIONS:
            p = Permission(code=code, module=module, description=desc)
            db.add(p)
            perm_map[code] = p
        await db.flush()
        for role_name, codes in ROLE_MATRIX.items():
            db.add(Role(name=role_name, is_system=True, permissions=[perm_map[c] for c in codes]))
        await db.commit()

    async def override_get_db():
        async with SessionLocal() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client, SessionLocal

    app.dependency_overrides.clear()
    await engine.dispose()


@pytest.mark.asyncio
async def test_health_and_production_config_guard(client_and_db):
    client, _ = client_and_db
    res = await client.get("/health")
    assert res.status_code == 200
    assert res.json()["service"] == "Warden"

    # Production config validation must reject default secrets
    bad_settings = Settings(ENVIRONMENT="production")
    with pytest.raises(RuntimeError, match="Unsafe production configuration"):
        bad_settings.validate_production_settings()


@pytest.mark.asyncio
async def test_first_signup_super_admin_invites_and_rbac(client_and_db):
    client, _ = client_and_db

    # Unauthenticated calls must be blocked
    assert (await client.get("/api/v1/rbac/users")).status_code == 401
    assert (await client.get("/api/v1/rbac/invites")).status_code == 401
    assert (await client.get("/api/v1/shifts/employees")).status_code == 401

    # Bootstrap status should report needs_super_admin = True
    boot = await client.get("/api/v1/auth/bootstrap-status")
    assert boot.status_code == 200
    assert boot.json()["needs_super_admin"] is True

    # 1. First signup always creates Super Admin with HttpOnly refresh cookie
    res = await client.post(
        "/api/v1/auth/signup",
        json={
            "org_name": "Warden Corp",
            "full_name": "Affan Shazer",
            "email": "affan@warden.app",
            "password": "StrongPassword123!",
        },
    )
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["user"]["is_superuser"] is True
    assert "SuperAdmin" in data["user"]["roles"]
    assert "__session" in res.cookies
    admin_headers = {"Authorization": f"Bearer {data['access_token']}"}
    admin_id = data["user"]["id"]

    # 2. Subsequent signup without invite token must fail with 403
    no_inv = await client.post(
        "/api/v1/auth/signup",
        json={
            "org_name": "Warden Corp",
            "full_name": "Random User",
            "email": "random@warden.app",
            "password": "StrongPassword123!",
        },
    )
    assert no_inv.status_code == 403

    # 3. Super Admin creates a signed invite for a StoreKeeper reporting to Super Admin
    inv_res = await client.post(
        "/api/v1/rbac/invites",
        headers=admin_headers,
        json={
            "email": "store@warden.app",
            "role_name": "StoreKeeper",
            "team_name": "Howrah Stores",
            "manager_id": admin_id,
        },
    )
    assert inv_res.status_code == 201, inv_res.text
    invite_token = inv_res.json()["token"]

    # Preview invite works publicly
    prev = await client.get(f"/api/v1/auth/invites/{invite_token}")
    assert prev.status_code == 200
    assert prev.json()["role_name"] == "StoreKeeper"

    # Invited user signs up
    join = await client.post(
        "/api/v1/auth/signup",
        json={
            "org_name": "Warden Corp",
            "full_name": "Ramesh Storekeeper",
            "email": "store@warden.app",
            "password": "StorePassword123!",
            "invite_token": invite_token,
        },
    )
    assert join.status_code == 201, join.text
    assert join.json()["user"]["is_superuser"] is False
    assert join.json()["user"]["manager_id"] == admin_id
    store_headers = {"Authorization": f"Bearer {join.json()['access_token']}"}

    # StoreKeeper cannot list users or create invites (403)
    assert (await client.get("/api/v1/rbac/users", headers=store_headers)).status_code == 403
    assert (
        await client.post(
            "/api/v1/rbac/invites",
            headers=store_headers,
            json={"email": "x@warden.app", "role_name": "Viewer"},
        )
    ).status_code == 403

    # Org tree shows hierarchy
    tree = await client.get("/api/v1/rbac/org-tree", headers=admin_headers)
    assert tree.status_code == 200
    assert tree.json()["total_users"] == 2
    assert admin_id in tree.json()["tree"]


@pytest.mark.asyncio
async def test_employee_kyc_encryption_shifts_leaves_and_inventory_reversals(client_and_db):
    client, SessionLocal = client_and_db

    # Create Super Admin
    signup = await client.post(
        "/api/v1/auth/signup",
        json={
            "org_name": "Warden Corp",
            "full_name": "Admin User",
            "email": "boss@warden.app",
            "password": "BossPassword123!",
        },
    )
    headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}

    # Department + Employee with KYC
    dept = (await client.post("/api/v1/shifts/departments", headers=headers, json={"code": "OPS", "name": "Operations"})).json()
    emp_res = await client.post(
        "/api/v1/shifts/employees",
        headers=headers,
        json={
            "employee_code": "EMP-501",
            "full_name": "Arjun Mondal",
            "phone": "+91 98300 11223",
            "joined_at": "2026-01-15",
            "aadhaar_no": "4812 9034 7712",
            "pan_no": "ABCDE1234F",
            "voter_id_no": "WB/21/144/8821",
            "department_id": dept["id"],
            "designation": "Site Operator",
        },
    )
    assert emp_res.status_code == 201, emp_res.text
    emp = emp_res.json()
    assert emp["aadhaar_masked"] == "XXXX XXXX 7712"
    assert emp["pan_masked"] == "XXXXXX234F"
    assert "4812" not in str(emp)

    # Reveal KYC returns decrypted values AND logs audit event
    rev = await client.post(f"/api/v1/shifts/employees/{emp['id']}/kyc/reveal", headers=headers)
    assert rev.status_code == 200
    assert rev.json()["aadhaar_no"] == "4812 9034 7712"
    assert rev.json()["pan_no"] == "ABCDE1234F"
    assert rev.json()["voter_id_no"] == "WB/21/144/8821"

    logs = (await client.get("/api/v1/rbac/audit-logs", headers=headers)).json()
    assert any(l["action"] == "employee.kyc.reveal" for l in logs)

    # Shifts CRUD
    sh = (
        await client.post(
            "/api/v1/shifts/types",
            headers=headers,
            json={"name": "Night Shift", "start_time": "21:00:00", "end_time": "05:00:00", "daily_allowance": "120.00"},
        )
    ).json()
    assert (await client.patch(f"/api/v1/shifts/types/{sh['id']}/toggle", headers=headers)).json()["is_active"] is False

    # Leaves & Advance Claims
    lv = (
        await client.post(
            "/api/v1/shifts/leaves",
            headers=headers,
            json={
                "employee_id": emp["id"],
                "leave_type": "LOP",
                "start_date": "2026-12-05",
                "end_date": "2026-12-06",
                "days": "2.00",
                "reason": "Personal",
            },
        )
    ).json()
    assert (await client.patch(f"/api/v1/shifts/leaves/{lv['id']}", headers=headers, json={"status": "APPROVED"})).json()["status"] == "APPROVED"

    cl = (
        await client.post(
            "/api/v1/shifts/claims",
            headers=headers,
            json={"employee_id": emp["id"], "claim_type": "EXPENSE", "amount": "450.00", "description": "Site fuel"},
        )
    ).json()
    assert (await client.patch(f"/api/v1/shifts/claims/{cl['id']}", headers=headers, json={"status": "APPROVED"})).json()["status"] == "APPROVED"

    # Inventory Item Master + Receipt + Site Use + Overdraft Block + Reversal
    wh = (await client.post("/api/v1/inventory/warehouses", headers=headers, json={"code": "WH-HOW", "name": "Howrah Central"})).json()
    item = (
        await client.post(
            "/api/v1/inventory/items",
            headers=headers,
            json={"sku": "SKU-901", "name": "Cement Bag", "item_group": "Civil", "uom": "BAG", "default_cost": "380.00"},
        )
    ).json()
    assert (await client.put(f"/api/v1/inventory/items/{item['id']}", headers=headers, json={"default_cost": "395.00"})).json()["default_cost"] == "395.00"

    # Receive 50
    rec = await client.post(
        "/api/v1/inventory/moves",
        headers=headers,
        json={"warehouse_id": wh["id"], "item_id": item["id"], "move_type": "RECEIPT", "qty": "50", "bin_location": "BIN-A1"},
    )
    assert rec.status_code == 201

    # Issue 20 for site usage
    use = await client.post(
        "/api/v1/inventory/moves",
        headers=headers,
        json={"warehouse_id": wh["id"], "item_id": item["id"], "move_type": "SITE_USE", "qty": "20", "reference_no": "JOB-10"},
    )
    assert use.status_code == 201
    assert use.json()["qty_delta"] == "-20.000"

    # Overdraft (issuing 40 when 30 left) must fail with 400
    over = await client.post(
        "/api/v1/inventory/moves",
        headers=headers,
        json={"warehouse_id": wh["id"], "item_id": item["id"], "move_type": "SITE_USE", "qty": "40"},
    )
    assert over.status_code == 400

    # Reverse the SITE_USE entry -> restores +20, and second reversal is blocked
    rev_move = await client.post(f"/api/v1/inventory/moves/{use.json()['id']}/reverse", headers=headers)
    assert rev_move.status_code == 201
    assert rev_move.json()["qty_delta"] == "20.000"
    assert (await client.post(f"/api/v1/inventory/moves/{use.json()['id']}/reverse", headers=headers)).status_code == 400


@pytest.mark.asyncio
async def test_face_geofence_punch_in_out_force_override_and_password_reset(client_and_db):
    client, _ = client_and_db

    # 0. Health endpoints (GET & HEAD)
    assert (await client.get("/health")).status_code == 200
    assert (await client.head("/health")).status_code == 200

    # 1. Bootstrap Super Admin
    signup = await client.post(
        "/api/v1/auth/signup",
        json={
            "org_name": "Eastern Rail & Interiors",
            "full_name": "Rajesh Director",
            "email": "rajesh@easternrail.in",
            "password": "OldPassword123!",
        },
    )
    assert signup.status_code == 201
    admin_id = signup.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {signup.json()['access_token']}"}

    # 2. Create site with geofence ON and 150m radius + employee
    site_res = await client.post(
        "/api/v1/attendance/sites",
        headers=headers,
        json={
            "code": "IIT-LH1",
            "name": "IIT Dhanbad Lecture Hall",
            "latitude": 23.8143,
            "longitude": 86.4412,
            "radius_meters": 150.0,
            "geofence_enabled": True,
        },
    )
    assert site_res.status_code == 201, site_res.text
    site = site_res.json()
    assert site["geofence_enabled"] is True
    assert site["radius_meters"] == 150.0

    dept = (await client.post("/api/v1/shifts/departments", headers=headers, json={"code": "WLD", "name": "Welding"})).json()
    emp = (
        await client.post(
            "/api/v1/shifts/employees",
            headers=headers,
            json={
                "employee_code": "WKR-01",
                "full_name": "Manoj Mahto",
                "phone": "9832200401",
                "joined_at": "2026-07-01",
                "department_id": dept["id"],
                "site_id": site["id"],
                "designation": "Welder",
            },
        )
    ).json()

    # 3. Enroll 128-D face embedding and verify face_enrolled=True in list_employees
    emb = [0.12 if i % 2 == 0 else -0.08 for i in range(128)]
    enr = await client.post(
        "/api/v1/attendance/face/enroll",
        headers=headers,
        json={"employee_id": emp["id"], "embedding": emb},
    )
    assert enr.status_code == 200, enr.text
    emps_list = (await client.get("/api/v1/shifts/employees", headers=headers)).json()
    assert any(e["id"] == emp["id"] and e["face_enrolled"] is True for e in emps_list)

    # 4. Out-of-radius face check-in must fail with HTTP 403 when geofence_enabled=True
    far = await client.post(
        "/api/v1/attendance/face/checkin",
        headers=headers,
        json={
            "embedding": emb,
            "liveness_verified": True,
            "site_id": site["id"],
            "latitude": 23.8250,
            "longitude": 86.4550,
            "punch_type": "IN",
        },
    )
    assert far.status_code == 403, far.text

    # 5. Inside-radius Punch In succeeds
    pin = await client.post(
        "/api/v1/attendance/face/checkin",
        headers=headers,
        json={
            "embedding": emb,
            "liveness_verified": True,
            "site_id": site["id"],
            "latitude": 23.8144,
            "longitude": 86.4413,
            "punch_type": "IN",
        },
    )
    assert pin.status_code == 200, pin.text
    pin_data = pin.json()
    assert pin_data["matched"] is True
    assert pin_data["punch_type"] == "IN"
    assert pin_data["first_in"] is not None

    # 6. Toggle geofence_enabled=False and widen radius via PATCH /attendance/sites/{id}
    patch_res = await client.patch(
        f"/api/v1/attendance/sites/{site['id']}",
        headers=headers,
        json={"geofence_enabled": False, "radius_meters": 500.0},
    )
    assert patch_res.status_code == 200, patch_res.text
    assert patch_res.json()["geofence_enabled"] is False
    assert patch_res.json()["radius_meters"] == 500.0

    # 7. Now Punch Out succeeds even without GPS when geofence_enabled=False
    pout = await client.post(
        "/api/v1/attendance/face/checkin",
        headers=headers,
        json={
            "embedding": emb,
            "liveness_verified": True,
            "site_id": site["id"],
            "punch_type": "OUT",
        },
    )
    assert pout.status_code == 200, pout.text
    assert pout.json()["punch_type"] == "OUT"
    assert pout.json()["last_out"] is not None
    assert pout.json()["worked_minutes"] >= 1

    # 8. Force Punch-Out override on a manual open record + audit log check
    from datetime import date, datetime, timezone
    today_iso = date.today().isoformat()
    fpo = await client.post(
        "/api/v1/attendance/force-punch-out",
        headers=headers,
        json={
            "employee_id": emp["id"],
            "attendance_date": today_iso,
            "punch_out_time": datetime.now(timezone.utc).isoformat(),
            "reason": "Supervisor forgot end-of-shift scan",
        },
    )
    assert fpo.status_code == 200, fpo.text
    logs = (await client.get("/api/v1/rbac/audit-logs", headers=headers)).json()
    assert any(l["action"] == "attendance.force_punch_out" for l in logs)

    # 9. Admin password reset -> reset-password -> reuse rejected -> login with new password
    adm_rst = await client.post(f"/api/v1/rbac/users/{admin_id}/reset-password", headers=headers)
    assert adm_rst.status_code == 200, adm_rst.text
    reset_token = adm_rst.json()["reset_url"].rsplit("/", 1)[-1]

    # Public forgot-password returns generic 200
    fp = await client.post("/api/v1/auth/forgot-password", json={"email": "rajesh@easternrail.in"})
    assert fp.status_code == 200

    # Complete reset
    done = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_token, "new_password": "NewPassword456!"},
    )
    assert done.status_code == 200, done.text

    # Reusing the same token must fail with 400
    reuse = await client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_token, "new_password": "AnotherPassword789!"},
    )
    assert reuse.status_code == 400

    # Login works with new password
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "rajesh@easternrail.in", "password": "NewPassword456!"},
    )
    assert login.status_code == 200


@pytest.mark.asyncio
async def test_otp_email_verification_password_reset_and_invite_resend(client_and_db, monkeypatch):
    client, _ = client_and_db
    sent_emails: list[dict] = []

    async def fake_send(to_email: str, to_name: str, subject: str, html_content: str) -> bool:
        sent_emails.append({"to": to_email, "subject": subject, "html": html_content})
        return True

    import re
    import app.modules.rbac.router as rbac_router
    monkeypatch.setattr(rbac_router, "send_transactional_email", fake_send)
    monkeypatch.setattr(rbac_router, "is_email_configured", lambda: True)

    # 1. Bootstrap reports email_verification_required=True when Brevo is configured
    boot = await client.get("/api/v1/auth/bootstrap-status")
    assert boot.status_code == 200
    assert boot.json()["email_verification_required"] is True

    # 2. Request 6-digit signup verification code
    otp_res = await client.post(
        "/api/v1/auth/send-verification-code",
        json={"email": "verify@easternrail.in", "purpose": "SIGNUP"},
    )
    assert otp_res.status_code == 200
    assert otp_res.json()["email_sent"] is True
    m = re.search(r"\b(\d{6})\b", sent_emails[-1]["subject"])
    assert m, f"Expected 6-digit code in subject: {sent_emails[-1]['subject']}"
    signup_code = m.group(1)

    # Wrong code rejected
    bad_signup = await client.post(
        "/api/v1/auth/signup",
        json={
            "org_name": "Eastern Rail & Interiors",
            "full_name": "Affan Shazer",
            "email": "verify@easternrail.in",
            "password": "StrongPassword1!",
            "verification_code": "000000" if signup_code != "000000" else "111111",
        },
    )
    assert bad_signup.status_code == 400

    # Valid code succeeds
    ok_signup = await client.post(
        "/api/v1/auth/signup",
        json={
            "org_name": "Eastern Rail & Interiors",
            "full_name": "Affan Shazer",
            "email": "verify@easternrail.in",
            "password": "StrongPassword1!",
            "verification_code": signup_code,
        },
    )
    assert ok_signup.status_code == 201
    admin_token = ok_signup.json()["access_token"]
    headers = {"Authorization": f"Bearer {admin_token}"}

    # 3. Direct email invite + resend
    inv_res = await client.post(
        "/api/v1/rbac/invites",
        headers=headers,
        json={"email": "sitelead@easternrail.in", "role_name": "SiteSupervisor", "team_name": "Field Ops"},
    )
    assert inv_res.status_code == 201
    inv_body = inv_res.json()
    assert inv_body["email_sent"] is True
    assert sent_emails[-1]["to"] == "sitelead@easternrail.in"

    resend_res = await client.post(f"/api/v1/rbac/invites/{inv_body['id']}/resend", headers=headers)
    assert resend_res.status_code == 200
    assert resend_res.json()["email_sent"] is True

    # 4. Forgot password -> reset via 6-digit OTP code
    fp_res = await client.post(
        "/api/v1/auth/forgot-password",
        json={"email": "verify@easternrail.in"},
    )
    assert fp_res.status_code == 200
    m2 = re.search(r"\b(\d{6})\b", sent_emails[-1]["subject"])
    assert m2, f"Expected 6-digit reset code in subject: {sent_emails[-1]['subject']}"
    reset_code = m2.group(1)

    rp_res = await client.post(
        "/api/v1/auth/reset-password",
        json={
            "email": "verify@easternrail.in",
            "code": reset_code,
            "new_password": "BrandNewPassword9!",
        },
    )
    assert rp_res.status_code == 200

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": "verify@easternrail.in", "password": "BrandNewPassword9!"},
    )
    assert login_res.status_code == 200
