from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import undefer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import record_audit
from app.core.config import settings
from app.core.storage import save_employee_photo
from app.core.crypto import decrypt_pii, encrypt_pii, mask_aadhaar, mask_pan, mask_voter_id
from app.core.db import get_db
from app.core.rbac import AuthContext, assert_scope_access, assert_site_access, require_permission
from app.modules.attendance.models import EmployeeFaceProfile
from app.modules.shifts.models import (
    AdvanceClaim,
    Department,
    Employee,
    LeaveRequest,
    ShiftAssignment,
    ShiftType,
)
from app.modules.shifts.schemas import (
    AdvanceClaimCreate,
    AdvanceClaimOut,
    AdvanceClaimStatusUpdate,
    DepartmentCreate,
    DepartmentOut,
    EmployeeCreate,
    EmployeeKycRevealOut,
    EmployeeOffboard,
    EmployeeOut,
    EmployeeUpdate,
    LeaveRequestCreate,
    LeaveRequestOut,
    LeaveStatusUpdate,
    ShiftAssignmentCreate,
    ShiftAssignmentOut,
    ShiftTypeCreate,
    ShiftTypeOut,
    ShiftTypeUpdate,
)

router = APIRouter(prefix="/api/v1/shifts", tags=["Shifts, Employees, Leaves & Claims"])
ALLOWED_PHOTO_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
MAX_PHOTO_BYTES = 2 * 1024 * 1024  # 2 MB


def _serialize_employee(emp: Employee, face_enrolled: bool = False) -> EmployeeOut:
    return EmployeeOut(
        id=emp.id,
        employee_code=emp.employee_code,
        full_name=emp.full_name,
        phone=emp.phone,
        joined_at=emp.joined_at,
        photo_url=emp.photo_url,
        aadhaar_masked=mask_aadhaar(emp.aadhaar_last4),
        pan_masked=mask_pan(emp.pan_last4),
        voter_id_masked=mask_voter_id(emp.voter_id_last4),
        department_id=emp.department_id,
        site_id=emp.site_id,
        designation=emp.designation,
        is_active=emp.is_active,
        face_enrolled=face_enrolled,
        left_at=emp.left_at,
        exit_reason=emp.exit_reason,
    )


@router.post("/departments", response_model=DepartmentOut, status_code=status.HTTP_201_CREATED)
async def create_department(
    payload: DepartmentCreate,
    _: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    dept = Department(**payload.model_dump())
    db.add(dept)
    await db.commit()
    await db.refresh(dept)
    return dept


@router.get("/departments", response_model=list[DepartmentOut])
async def list_departments(
    auth: AuthContext = Depends(require_permission("shifts:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Department).order_by(Department.name)
    allowed = auth.allowed_scope_ids("department")
    if allowed is not None:
        stmt = stmt.where(Department.id.in_(allowed))
    return list((await db.execute(stmt)).scalars().all())


@router.post("/employees", response_model=EmployeeOut, status_code=status.HTTP_201_CREATED)
async def create_employee(
    payload: EmployeeCreate,
    request: Request,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    assert_scope_access(auth, "department", payload.department_id)
    assert_site_access(auth, payload.site_id)

    aadhaar_enc, aadhaar_last4 = encrypt_pii(payload.aadhaar_no)
    pan_enc, pan_last4 = encrypt_pii(payload.pan_no)
    voter_enc, voter_last4 = encrypt_pii(payload.voter_id_no)

    data = payload.model_dump(exclude={"aadhaar_no", "pan_no", "voter_id_no"})
    emp = Employee(
        **data,
        aadhaar_enc=aadhaar_enc,
        aadhaar_last4=aadhaar_last4,
        pan_enc=pan_enc,
        pan_last4=pan_last4,
        voter_id_enc=voter_enc,
        voter_id_last4=voter_last4,
    )
    db.add(emp)
    await db.flush()
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="employee.create",
        entity_type="employee",
        entity_id=str(emp.id),
        details={"employee_code": emp.employee_code, "site_id": str(emp.site_id) if emp.site_id else None},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(emp)
    return _serialize_employee(emp)


@router.get("/employees/{employee_id}/photo")
async def get_employee_photo(
    employee_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    emp = (
        await db.execute(
            select(Employee).options(undefer(Employee.photo_data)).where(Employee.id == employee_id)
        )
    ).scalar_one_or_none()
    if not emp or not emp.photo_data:
        raise HTTPException(status_code=404, detail="Photo not found")
    return Response(
        content=emp.photo_data,
        media_type=emp.photo_content_type or "image/jpeg",
        headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/employees", response_model=list[EmployeeOut])
async def list_employees(
    site_id: UUID | None = None,
    auth: AuthContext = Depends(require_permission("shifts:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Employee).order_by(Employee.employee_code)
    allowed_dept = auth.allowed_scope_ids("department")
    if allowed_dept is not None:
        stmt = stmt.where(Employee.department_id.in_(allowed_dept))
    allowed_site = auth.allowed_site_ids()
    if allowed_site is not None:
        stmt = stmt.where(Employee.site_id.in_(allowed_site))
    if site_id is not None:
        stmt = stmt.where(Employee.site_id == site_id)
    rows = (await db.execute(stmt)).scalars().all()
    enrolled_ids = set((await db.execute(select(EmployeeFaceProfile.employee_id))).scalars().all())
    return [_serialize_employee(e, face_enrolled=e.id in enrolled_ids) for e in rows]


@router.put("/employees/{employee_id}", response_model=EmployeeOut)
async def update_employee(
    employee_id: UUID,
    payload: EmployeeUpdate,
    request: Request,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_site_access(auth, emp.site_id)
    if payload.site_id is not None:
        assert_site_access(auth, payload.site_id)

    updates = payload.model_dump(exclude_unset=True)
    if "aadhaar_no" in updates:
        emp.aadhaar_enc, emp.aadhaar_last4 = encrypt_pii(updates.pop("aadhaar_no"))
    if "pan_no" in updates:
        emp.pan_enc, emp.pan_last4 = encrypt_pii(updates.pop("pan_no"))
    if "voter_id_no" in updates:
        emp.voter_id_enc, emp.voter_id_last4 = encrypt_pii(updates.pop("voter_id_no"))

    for k, v in updates.items():
        setattr(emp, k, v)

    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="employee.update",
        entity_type="employee",
        entity_id=str(emp.id),
        details={"updated_fields": sorted(payload.model_dump(exclude_unset=True).keys())},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(emp)
    return _serialize_employee(emp)


@router.delete("/employees/{employee_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_employee(
    employee_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_site_access(auth, emp.site_id)
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="employee.delete",
        entity_type="employee",
        entity_id=str(emp.id),
        details={"employee_code": emp.employee_code},
        ip_address=request.client.host if request.client else "",
    )
    await db.delete(emp)
    await db.commit()


@router.post("/employees/{employee_id}/kyc/reveal", response_model=EmployeeKycRevealOut)
async def reveal_employee_kyc(
    employee_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_permission("employees:kyc_reveal")),
    db: AsyncSession = Depends(get_db),
):
    """Decrypts Aadhaar/PAN/Voter ID on demand and records a mandatory audit log entry."""
    emp = (await db.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_site_access(auth, emp.site_id)

    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="employee.kyc.reveal",
        entity_type="employee",
        entity_id=str(emp.id),
        details={"employee_code": emp.employee_code},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    return EmployeeKycRevealOut(
        employee_id=emp.id,
        employee_code=emp.employee_code,
        aadhaar_no=decrypt_pii(emp.aadhaar_enc),
        pan_no=decrypt_pii(emp.pan_enc),
        voter_id_no=decrypt_pii(emp.voter_id_enc),
    )


@router.post("/employees/{employee_id}/photo", response_model=EmployeeOut)
async def upload_employee_photo(
    employee_id: UUID,
    request: Request,
    file: UploadFile = File(...),
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_site_access(auth, emp.site_id)
    if file.content_type not in ALLOWED_PHOTO_TYPES:
        raise HTTPException(status_code=400, detail="Only JPEG, PNG, and WebP photos are allowed")
    raw = await file.read()
    if len(raw) > MAX_PHOTO_BYTES:
        raise HTTPException(status_code=400, detail="Photo exceeds 2 MB limit")
    is_valid_magic = (
        (file.content_type == "image/jpeg" and raw.startswith(b"\xff\xd8\xff"))
        or (file.content_type == "image/png" and raw.startswith(b"\x89PNG\r\n\x1a\n"))
        or (file.content_type == "image/webp" and len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP")
    )
    if not is_valid_magic:
        raise HTTPException(status_code=400, detail="Uploaded file content does not match declared image type")

    ext = ALLOWED_PHOTO_TYPES[file.content_type]
    if settings.STORAGE_BACKEND.lower() == "db":
        emp.photo_data = raw
        emp.photo_content_type = file.content_type
        emp.photo_url = f"/api/v1/shifts/employees/{emp.id}/photo?v={int(datetime.now(timezone.utc).timestamp())}"
    else:
        emp.photo_url = save_employee_photo(str(emp.id), ext, raw, file.content_type)

    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="employee.photo.upload",
        entity_type="employee",
        entity_id=str(emp.id),
        details={"photo_url": emp.photo_url, "bytes": len(raw)},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(emp)
    return _serialize_employee(emp)


@router.post("/employees/{employee_id}/offboard", response_model=EmployeeOut)
async def offboard_employee(
    employee_id: UUID,
    payload: EmployeeOffboard,
    request: Request,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_site_access(auth, emp.site_id)
    emp.is_active = False
    emp.left_at = payload.left_at
    emp.exit_reason = payload.exit_reason
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="employee.offboard",
        entity_type="employee",
        entity_id=str(emp.id),
        details={"left_at": str(payload.left_at), "exit_reason": payload.exit_reason},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(emp)
    return _serialize_employee(emp)


@router.post("/types", response_model=ShiftTypeOut, status_code=status.HTTP_201_CREATED)
async def create_shift_type(
    payload: ShiftTypeCreate,
    _: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    st = ShiftType(**payload.model_dump())
    db.add(st)
    await db.commit()
    await db.refresh(st)
    return st


@router.get("/types", response_model=list[ShiftTypeOut])
async def list_shift_types(
    _: AuthContext = Depends(require_permission("shifts:read")),
    db: AsyncSession = Depends(get_db),
):
    return list((await db.execute(select(ShiftType).order_by(ShiftType.name))).scalars().all())


@router.put("/types/{shift_id}", response_model=ShiftTypeOut)
async def update_shift_type(
    shift_id: UUID,
    payload: ShiftTypeUpdate,
    _: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    st = (await db.execute(select(ShiftType).where(ShiftType.id == shift_id))).scalar_one_or_none()
    if not st:
        raise HTTPException(status_code=404, detail="Shift type not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(st, k, v)
    await db.commit()
    await db.refresh(st)
    return st


@router.patch("/types/{shift_id}/toggle", response_model=ShiftTypeOut)
async def toggle_shift_type(
    shift_id: UUID,
    _: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    st = (await db.execute(select(ShiftType).where(ShiftType.id == shift_id))).scalar_one_or_none()
    if not st:
        raise HTTPException(status_code=404, detail="Shift type not found")
    st.is_active = not st.is_active
    await db.commit()
    await db.refresh(st)
    return st


@router.post("/assignments", response_model=ShiftAssignmentOut, status_code=status.HTTP_201_CREATED)
async def assign_shift(
    payload: ShiftAssignmentCreate,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == payload.employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_scope_access(auth, "department", emp.department_id)
    assert_site_access(auth, emp.site_id)

    assignment = ShiftAssignment(**payload.model_dump())
    db.add(assignment)
    await db.commit()
    await db.refresh(assignment)
    return assignment


@router.get("/assignments", response_model=list[ShiftAssignmentOut])
async def list_assignments(
    auth: AuthContext = Depends(require_permission("shifts:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(ShiftAssignment)
        .join(Employee, Employee.id == ShiftAssignment.employee_id)
        .order_by(ShiftAssignment.effective_from.desc())
    )
    allowed = auth.allowed_scope_ids("department")
    if allowed is not None:
        stmt = stmt.where(Employee.department_id.in_(allowed))
    allowed_sites = auth.allowed_site_ids()
    if allowed_sites is not None:
        stmt = stmt.where(Employee.site_id.in_(allowed_sites))
    return list((await db.execute(stmt)).scalars().all())


@router.post("/leaves", response_model=LeaveRequestOut, status_code=status.HTTP_201_CREATED)
async def create_leave(
    payload: LeaveRequestCreate,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == payload.employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_site_access(auth, payload.site_id or emp.site_id)
    lr = LeaveRequest(**payload.model_dump())
    db.add(lr)
    await db.commit()
    await db.refresh(lr)
    return lr


@router.get("/leaves", response_model=list[LeaveRequestOut])
async def list_leaves(
    site_id: UUID | None = None,
    auth: AuthContext = Depends(require_permission("shifts:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(LeaveRequest).order_by(LeaveRequest.created_at.desc())
    allowed = auth.allowed_site_ids()
    if allowed is not None:
        stmt = stmt.where(LeaveRequest.site_id.in_(allowed))
    if site_id is not None:
        stmt = stmt.where(LeaveRequest.site_id == site_id)
    return list((await db.execute(stmt)).scalars().all())


@router.patch("/leaves/{leave_id}", response_model=LeaveRequestOut)
async def review_leave(
    leave_id: UUID,
    payload: LeaveStatusUpdate,
    request: Request,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    lr = (await db.execute(select(LeaveRequest).where(LeaveRequest.id == leave_id))).scalar_one_or_none()
    if not lr:
        raise HTTPException(status_code=404, detail="Leave request not found")
    assert_site_access(auth, lr.site_id)
    lr.status = payload.status
    lr.reviewed_by = auth.user.id
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action=f"leave.{payload.status.lower()}",
        entity_type="leave_request",
        entity_id=str(lr.id),
        details={"employee_id": str(lr.employee_id), "leave_type": lr.leave_type, "days": str(lr.days)},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(lr)
    return lr


@router.post("/claims", response_model=AdvanceClaimOut, status_code=status.HTTP_201_CREATED)
async def create_claim(
    payload: AdvanceClaimCreate,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == payload.employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_site_access(auth, payload.site_id or emp.site_id)
    claim = AdvanceClaim(**payload.model_dump())
    db.add(claim)
    await db.commit()
    await db.refresh(claim)
    return claim


@router.get("/claims", response_model=list[AdvanceClaimOut])
async def list_claims(
    site_id: UUID | None = None,
    auth: AuthContext = Depends(require_permission("shifts:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(AdvanceClaim).order_by(AdvanceClaim.created_at.desc())
    allowed = auth.allowed_site_ids()
    if allowed is not None:
        stmt = stmt.where(AdvanceClaim.site_id.in_(allowed))
    if site_id is not None:
        stmt = stmt.where(AdvanceClaim.site_id == site_id)
    return list((await db.execute(stmt)).scalars().all())


@router.patch("/claims/{claim_id}", response_model=AdvanceClaimOut)
async def review_claim(
    claim_id: UUID,
    payload: AdvanceClaimStatusUpdate,
    request: Request,
    auth: AuthContext = Depends(require_permission("shifts:write")),
    db: AsyncSession = Depends(get_db),
):
    claim = (await db.execute(select(AdvanceClaim).where(AdvanceClaim.id == claim_id))).scalar_one_or_none()
    if not claim:
        raise HTTPException(status_code=404, detail="Claim not found")
    assert_site_access(auth, claim.site_id)
    claim.status = payload.status
    claim.reviewed_by = auth.user.id
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action=f"claim.{payload.status.lower()}",
        entity_type="advance_claim",
        entity_id=str(claim.id),
        details={"employee_id": str(claim.employee_id), "claim_type": claim.claim_type, "amount": str(claim.amount)},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(claim)
    return claim
