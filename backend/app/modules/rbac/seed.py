import asyncio
from sqlalchemy import select

from app.core.config import settings
from app.core.db import AsyncSessionLocal, Base, engine
from app.core.security import hash_password
from app.modules.rbac.models import Permission, Role, User

from app.modules.branding import models as _branding_models  # noqa: F401
from app.modules.shifts import models as _shifts_models  # noqa: F401
from app.modules.attendance import models as _attendance_models  # noqa: F401
from app.modules.payroll import models as _payroll_models  # noqa: F401
from app.modules.inventory import models as _inventory_models  # noqa: F401

PERMISSIONS = [
    ("rbac:read", "rbac", "View users, roles, org tree, invites, and audit logs"),
    ("rbac:manage", "rbac", "Create and edit roles, users, invites, and site/department scopes"),
    ("branding:manage", "branding", "Customize branding, theme, and terminology"),
    ("shifts:read", "shifts", "View departments, employees, shifts, leaves, and claims"),
    ("shifts:write", "shifts", "Create and edit employees, shifts, leaves, and claims"),
    ("employees:kyc_reveal", "shifts", "Reveal unmasked employee Aadhaar, PAN, and Voter ID (audited)"),
    ("attendance:read", "attendance", "View attendance records, sites, and punch logs"),
    ("attendance:take", "attendance", "Mobile face kiosk, biometric roll-call, and offline sync"),
    ("attendance:write", "attendance", "Enroll employee faces, manage geofence sites, compute/override attendance"),
    ("attendance:import", "attendance", "Upload biometric machine CSV punch batches"),
    ("payroll:read", "payroll", "View wage profiles and payroll runs"),
    ("payroll:run", "payroll", "Generate, lock, and export payroll runs"),
    ("inventory:read", "inventory", "View stores, items, ledger, and live site stock balances"),
    ("inventory:write", "inventory", "Record site usage, receipts, returns, and transfers"),
    ("inventory:adjust", "inventory", "Post stock reconciliations, reversals, and manage stores"),
]

ROLE_MATRIX = {
    "SuperAdmin": [p[0] for p in PERMISSIONS],
    "HRManager": [
        "shifts:read", "shifts:write", "employees:kyc_reveal",
        "attendance:read", "attendance:take", "attendance:write", "attendance:import",
        "payroll:read", "payroll:run",
    ],
    "SiteSupervisor": [
        "shifts:read", "shifts:write",
        "attendance:read", "attendance:take", "attendance:write", "attendance:import",
        "inventory:read", "inventory:write",
    ],
    "StoreKeeper": [
        "attendance:read", "inventory:read", "inventory:write", "inventory:adjust",
    ],
    "Viewer": [
        "shifts:read", "attendance:read", "inventory:read",
    ],
}


async def seed() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        perm_map: dict[str, Permission] = {}
        for code, module, desc in PERMISSIONS:
            perm = (await db.execute(select(Permission).where(Permission.code == code))).scalar_one_or_none()
            if not perm:
                perm = Permission(code=code, module=module, description=desc)
                db.add(perm)
            else:
                perm.description = desc
            perm_map[code] = perm
        await db.flush()

        role_map: dict[str, Role] = {}
        global_scope_roles = {"SuperAdmin", "HRManager", "Viewer"}
        for role_name, codes in ROLE_MATRIX.items():
            role = (await db.execute(select(Role).where(Role.name == role_name))).scalar_one_or_none()
            if not role:
                role = Role(
                    name=role_name,
                    is_system=True,
                    site_scope_mode="ALL" if role_name in global_scope_roles else "ASSIGNED",
                )
                db.add(role)
            role.permissions = [perm_map[c] for c in codes]
            role_map[role_name] = role
        await db.flush()

        admin_email = settings.SEED_ADMIN_EMAIL.lower()
        admin = (await db.execute(select(User).where(User.email == admin_email))).scalar_one_or_none()
        if not admin:
            admin = User(
                email=admin_email,
                full_name=settings.SEED_ADMIN_NAME,
                password_hash=hash_password(settings.SEED_ADMIN_PASSWORD),
                org_name=settings.APP_NAME,
                team_name="Executive",
                is_superuser=True,
                roles=[role_map["SuperAdmin"]],
            )
            db.add(admin)

        await db.commit()
        print(f"Seeded {len(perm_map)} permissions, {len(role_map)} roles, and admin ({admin_email}).")


if __name__ == "__main__":
    asyncio.run(seed())
