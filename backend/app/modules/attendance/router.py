import base64
import csv
import io
import json
import secrets
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy import and_, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from webauthn import verify_authentication_response, verify_registration_response

from app.core.audit import record_audit
from app.core.config import settings
from app.core.db import get_db
from app.core.rbac import AuthContext, assert_scope_access, assert_site_access, require_permission
from app.modules.attendance.biometrics import find_best_face_match
from app.modules.attendance.geofence import check_geofence
from app.modules.attendance.models import (
    AttendanceRecord,
    EmployeeFaceProfile,
    ImportBatch,
    RawPunch,
    WebAuthnChallenge,
    WebAuthnCredential,
    WorkSite,
)
from app.modules.attendance.schemas import (
    AttendanceManualUpsert,
    AttendanceOut,
    FaceCheckInOut,
    FaceCheckInRequest,
    FaceEnrollIn,
    ForcePunchOutRequest,
    ImportResultOut,
    OfflineSyncOut,
    OfflineSyncRequest,
    WebAuthnChallengeOut,
    WebAuthnPunchIn,
    WebAuthnRegisterIn,
    WorkSiteCreate,
    WorkSiteOut,
    WorkSiteUpdate,
)
from app.modules.shifts.models import Employee, ShiftAssignment, ShiftType

router = APIRouter(prefix="/api/v1/attendance", tags=["Attendance, Biometrics & Geofence"])


def _b64url_decode(val: str) -> bytes:
    pad = "=" * ((4 - len(val) % 4) % 4)
    return base64.urlsafe_b64decode(val + pad)


async def _validate_geofence(
    db: AsyncSession,
    latitude: float | None,
    longitude: float | None,
    department_id: UUID | None = None,
    site_id: UUID | None = None,
) -> tuple[UUID | None, str | None, float | None]:
    if not settings.ENFORCE_GEOFENCE:
        return site_id, None, None

    sites: list[WorkSite] = []
    if site_id is not None:
        target = (
            await db.execute(select(WorkSite).where(WorkSite.id == site_id, WorkSite.is_active.is_(True)))
        ).scalar_one_or_none()
        if target:
            sites = [target]
    if not sites:
        stmt = select(WorkSite).where(WorkSite.is_active.is_(True))
        if department_id is not None:
            stmt = stmt.where(or_(WorkSite.department_id == department_id, WorkSite.department_id.is_(None)))
        sites = list((await db.execute(stmt)).scalars().all())
    if not sites:
        return None, None, None

    if len(sites) == 1 and not sites[0].geofence_enabled:
        s = sites[0]
        dist_m = None
        if latitude is not None and longitude is not None:
            _, _, _, dist_m = check_geofence(
                latitude, longitude, [(str(s.id), s.name, s.latitude, s.longitude, s.radius_meters)]
            )
        return s.id, s.name, dist_m

    enforced_sites = [s for s in sites if s.geofence_enabled]
    if not enforced_sites:
        s = sites[0]
        return s.id, s.name, None

    if latitude is None or longitude is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"GPS coordinates required for site geofence ({enforced_sites[0].name})",
        )

    allowed, matched_site_id, site_name, dist_m = check_geofence(
        latitude,
        longitude,
        [(str(s.id), s.name, s.latitude, s.longitude, s.radius_meters) for s in enforced_sites],
    )
    if not allowed:
        nearest = next((s for s in enforced_sites if s.name == site_name), enforced_sites[0])
        detail = (
            f"Outside site geofence ({site_name}): {round(dist_m)}m away, allowed {round(nearest.radius_meters)}m"
            if dist_m is not None
            else f"GPS coordinates required for site geofence ({site_name})"
        )
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
    return UUID(matched_site_id) if matched_site_id else None, site_name, dist_m


@router.post("/sites", response_model=WorkSiteOut, status_code=status.HTTP_201_CREATED)
async def create_work_site(
    payload: WorkSiteCreate,
    request: Request,
    auth: AuthContext = Depends(require_permission("attendance:write")),
    db: AsyncSession = Depends(get_db),
):
    if auth.allowed_site_ids() is not None:
        raise HTTPException(status_code=403, detail="Site-scoped roles cannot create new sites")
    site = WorkSite(**payload.model_dump())
    db.add(site)
    await db.flush()
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="attendance.site.create",
        entity_type="work_site",
        entity_id=str(site.id),
        details={"code": site.code, "radius_meters": site.radius_meters},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(site)
    return site


@router.get("/sites", response_model=list[WorkSiteOut])
async def list_work_sites(
    auth: AuthContext = Depends(require_permission("attendance:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(WorkSite).where(WorkSite.is_active.is_(True))
    allowed = auth.allowed_site_ids()
    if allowed is not None:
        stmt = stmt.where(WorkSite.id.in_(allowed))
    return list((await db.execute(stmt)).scalars().all())

@router.patch("/sites/{site_id}", response_model=WorkSiteOut)
async def update_work_site(
    site_id: UUID,
    payload: WorkSiteUpdate,
    request: Request,
    auth: AuthContext = Depends(require_permission("attendance:write")),
    db: AsyncSession = Depends(get_db),
):
    site = (await db.execute(select(WorkSite).where(WorkSite.id == site_id))).scalar_one_or_none()
    if not site:
        raise HTTPException(status_code=404, detail="Work site not found")
    assert_site_access(auth, site.id)
    updates = payload.model_dump(exclude_unset=True)
    for k, v in updates.items():
        setattr(site, k, v)
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="attendance.site.update",
        entity_type="work_site",
        entity_id=str(site.id),
        details=updates,
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(site)
    return site


@router.post("/face/enroll")
async def enroll_face(
    payload: FaceEnrollIn,
    request: Request,
    auth: AuthContext = Depends(require_permission("attendance:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == payload.employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_scope_access(auth, "department", emp.department_id)
    assert_site_access(auth, emp.site_id)

    profile = (
        await db.execute(select(EmployeeFaceProfile).where(EmployeeFaceProfile.employee_id == emp.id))
    ).scalar_one_or_none()
    if profile:
        profile.embedding = payload.embedding
        profile.model_version = payload.model_version
        profile.enrolled_by = auth.user.id
        profile.enrolled_at = datetime.now(timezone.utc)
    else:
        db.add(
            EmployeeFaceProfile(
                employee_id=emp.id,
                embedding=payload.embedding,
                model_version=payload.model_version,
                enrolled_by=auth.user.id,
            )
        )
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="attendance.face.enroll",
        entity_type="employee",
        entity_id=str(emp.id),
        details={"employee_code": emp.employee_code, "model_version": payload.model_version},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    return {"status": "enrolled", "employee_code": emp.employee_code}


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


@router.post("/face/checkin", response_model=FaceCheckInOut)
async def face_checkin(
    payload: FaceCheckInRequest,
    auth: AuthContext = Depends(require_permission("attendance:take")),
    db: AsyncSession = Depends(get_db),
):
    if settings.REQUIRE_FACE_LIVENESS and not payload.liveness_verified:
        raise HTTPException(status_code=400, detail="Liveness check (blink/motion) required for face check-in")

    stmt = (
        select(Employee, EmployeeFaceProfile)
        .join(EmployeeFaceProfile, EmployeeFaceProfile.employee_id == Employee.id)
        .where(Employee.is_active.is_(True))
    )
    allowed_depts = auth.allowed_scope_ids("department")
    if allowed_depts is not None:
        stmt = stmt.where(Employee.department_id.in_(allowed_depts))
    allowed_sites = auth.allowed_site_ids()
    if allowed_sites is not None:
        stmt = stmt.where(Employee.site_id.in_(allowed_sites))
    if payload.site_id is not None:
        stmt = stmt.where(Employee.site_id == payload.site_id)
    if payload.employee_code:
        stmt = stmt.where(Employee.employee_code == payload.employee_code)

    rows = (await db.execute(stmt)).all()
    candidates = [(emp.employee_code, prof.embedding) for emp, prof in rows]
    emp_map = {emp.employee_code: emp for emp, _ in rows}

    matched_code, dist, sim = find_best_face_match(
        payload.embedding, candidates, threshold=settings.FACE_MATCH_THRESHOLD
    )
    if not matched_code:
        return FaceCheckInOut(
            matched=False, employee_code=None, employee_name=None, distance=dist, similarity=sim, punched_at=None
        )

    matched_emp = emp_map[matched_code]
    target_site_id = payload.site_id or matched_emp.site_id
    site_id, site_name, geo_dist = await _validate_geofence(
        db,
        payload.latitude,
        payload.longitude,
        matched_emp.department_id,
        site_id=target_site_id,
    )

    now = datetime.now(timezone.utc)
    local_today = now.astimezone(ZoneInfo(settings.DEFAULT_TIMEZONE)).date()

    rec = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.employee_id == matched_emp.id,
                AttendanceRecord.work_date == local_today,
            )
        )
    ).scalar_one_or_none()

    requested = payload.punch_type
    if requested == "AUTO":
        actual_punch = "OUT" if (rec and rec.first_in is not None and rec.last_out is None) else "IN"
    else:
        actual_punch = requested

    if actual_punch == "IN":
        if rec and rec.first_in is not None:
            raise HTTPException(status_code=400, detail=f"{matched_emp.full_name} is already punched in today")
        if rec:
            rec.first_in = now
            rec.status = "CHECKED_IN"
        else:
            rec = AttendanceRecord(
                employee_id=matched_emp.id,
                work_date=local_today,
                first_in=now,
                last_out=None,
                worked_minutes=0,
                overtime_minutes=0,
                status="CHECKED_IN",
            )
            db.add(rec)
    else:
        if not rec or rec.first_in is None:
            raise HTTPException(status_code=400, detail=f"{matched_emp.full_name} must punch in before punching out")
        if rec.last_out is not None:
            raise HTTPException(status_code=400, detail=f"{matched_emp.full_name} is already punched out today")
        rec.last_out = now
        worked = max(1, int((_ensure_utc(now) - _ensure_utc(rec.first_in)).total_seconds() // 60))
        rec.worked_minutes = worked
        rec.overtime_minutes = max(0, worked - 480)
        rec.status = "PRESENT"

    db.add(
        RawPunch(
            employee_code=matched_code,
            punched_at=now,
            source_device=f"{payload.device_name[:60]}:{actual_punch}",
            latitude=payload.latitude,
            longitude=payload.longitude,
            site_id=site_id,
            geofence_distance_m=geo_dist,
        )
    )
    await db.commit()
    await db.refresh(rec)
    return FaceCheckInOut(
        matched=True,
        employee_code=matched_code,
        employee_name=matched_emp.full_name,
        distance=dist,
        similarity=sim,
        punched_at=now,
        site_name=site_name,
        geofence_distance_m=geo_dist,
        punch_type=actual_punch,
        first_in=rec.first_in,
        last_out=rec.last_out,
        worked_minutes=rec.worked_minutes,
    )


@router.post("/biometric/challenge", response_model=WebAuthnChallengeOut)
async def get_biometric_challenge(
    purpose: str = "auth",
    auth: AuthContext = Depends(require_permission("attendance:take")),
    db: AsyncSession = Depends(get_db),
):
    challenge = secrets.token_urlsafe(32)
    db.add(
        WebAuthnChallenge(
            user_id=auth.user.id,
            challenge=challenge,
            purpose=purpose,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
        )
    )
    await db.commit()
    return WebAuthnChallengeOut(
        challenge=challenge, rp_id=settings.WEBAUTHN_RP_ID, rp_name=settings.WEBAUTHN_RP_NAME
    )


@router.post("/biometric/register")
async def register_biometric_device(
    payload: WebAuthnRegisterIn,
    auth: AuthContext = Depends(require_permission("attendance:take")),
    db: AsyncSession = Depends(get_db),
):
    ch_row = (
        await db.execute(
            select(WebAuthnChallenge).where(
                WebAuthnChallenge.user_id == auth.user.id,
                WebAuthnChallenge.challenge == payload.challenge,
                WebAuthnChallenge.expires_at >= datetime.now(timezone.utc),
            )
        )
    ).scalar_one_or_none()
    if not ch_row:
        raise HTTPException(status_code=400, detail="Invalid or expired WebAuthn challenge")

    try:
        verified = verify_registration_response(
            credential=json.dumps(payload.credential),
            expected_challenge=_b64url_decode(payload.challenge),
            expected_rp_id=settings.WEBAUTHN_RP_ID,
            expected_origin=settings.WEBAUTHN_ORIGIN,
            require_user_verification=True,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"WebAuthn registration verification failed: {exc}")

    cred_id_b64 = base64.urlsafe_b64encode(verified.credential_id).decode().rstrip("=")
    pub_key_b64 = base64.b64encode(verified.credential_public_key).decode()

    existing = (
        await db.execute(select(WebAuthnCredential).where(WebAuthnCredential.credential_id == cred_id_b64))
    ).scalar_one_or_none()
    if not existing:
        db.add(
            WebAuthnCredential(
                user_id=auth.user.id,
                employee_code=payload.employee_code,
                credential_id=cred_id_b64,
                public_key_b64=pub_key_b64,
                sign_count=verified.sign_count,
                device_name=payload.device_name,
            )
        )
    await db.delete(ch_row)
    await db.commit()
    return {"status": "registered", "credential_id": cred_id_b64}


@router.post("/biometric/checkin")
async def biometric_checkin(
    payload: WebAuthnPunchIn,
    auth: AuthContext = Depends(require_permission("attendance:take")),
    db: AsyncSession = Depends(get_db),
):
    ch_row = (
        await db.execute(
            select(WebAuthnChallenge).where(
                WebAuthnChallenge.user_id == auth.user.id,
                WebAuthnChallenge.challenge == payload.challenge,
                WebAuthnChallenge.expires_at >= datetime.now(timezone.utc),
            )
        )
    ).scalar_one_or_none()
    if not ch_row:
        raise HTTPException(status_code=400, detail="Invalid or expired biometric challenge")

    cred_id = str(payload.credential.get("id", ""))
    cred = (
        await db.execute(
            select(WebAuthnCredential).where(
                WebAuthnCredential.credential_id == cred_id,
                WebAuthnCredential.user_id == auth.user.id,
            )
        )
    ).scalar_one_or_none()
    if not cred:
        raise HTTPException(status_code=404, detail="Biometric credential not registered for user")

    try:
        verified = verify_authentication_response(
            credential=json.dumps(payload.credential),
            expected_challenge=_b64url_decode(payload.challenge),
            expected_rp_id=settings.WEBAUTHN_RP_ID,
            expected_origin=settings.WEBAUTHN_ORIGIN,
            credential_public_key=base64.b64decode(cred.public_key_b64),
            credential_current_sign_count=cred.sign_count,
            require_user_verification=True,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"WebAuthn signature verification failed: {exc}")

    emp = (await db.execute(select(Employee).where(Employee.employee_code == cred.employee_code))).scalar_one_or_none()
    site_id, site_name, geo_dist = await _validate_geofence(
        db, payload.latitude, payload.longitude, emp.department_id if emp else None
    )

    cred.sign_count = verified.new_sign_count
    now = datetime.now(timezone.utc)
    db.add(
        RawPunch(
            employee_code=cred.employee_code,
            punched_at=now,
            source_device=f"WEBAUTHN:{cred.device_name}"[:80],
            latitude=payload.latitude,
            longitude=payload.longitude,
            site_id=site_id,
            geofence_distance_m=geo_dist,
        )
    )
    await db.delete(ch_row)
    await db.commit()
    return {
        "status": "punched",
        "employee_code": cred.employee_code,
        "punched_at": now,
        "site_name": site_name,
        "geofence_distance_m": geo_dist,
    }


@router.post("/mobile/sync-offline", response_model=OfflineSyncOut)
async def sync_offline_punches(
    payload: OfflineSyncRequest,
    _: AuthContext = Depends(require_permission("attendance:take")),
    db: AsyncSession = Depends(get_db),
):
    """Idempotent batch sync for offline PWA punch queues."""
    accepted = 0
    skipped = 0
    rejected_geo = 0

    for item in payload.punches:
        try:
            site_id, _, geo_dist = await _validate_geofence(db, item.latitude, item.longitude)
        except HTTPException:
            rejected_geo += 1
            continue

        ts_utc = (
            item.punched_at.replace(tzinfo=ZoneInfo(settings.DEFAULT_TIMEZONE)).astimezone(timezone.utc)
            if item.punched_at.tzinfo is None
            else item.punched_at.astimezone(timezone.utc)
        )
        stmt = (
            pg_insert(RawPunch)
            .values(
                employee_code=item.employee_code,
                punched_at=ts_utc,
                source_device=item.source_device[:80],
                latitude=item.latitude,
                longitude=item.longitude,
                site_id=site_id,
                geofence_distance_m=geo_dist,
            )
            .on_conflict_do_nothing(constraint="uq_raw_punch")
            .returning(RawPunch.id)
        )
        if (await db.execute(stmt)).fetchone():
            accepted += 1
        else:
            skipped += 1

    await db.commit()
    return OfflineSyncOut(accepted=accepted, skipped_duplicates=skipped, rejected_geofence=rejected_geo)


@router.post("/import-csv", response_model=ImportResultOut)
async def import_biometric_csv(
    file: UploadFile = File(...),
    auth: AuthContext = Depends(require_permission("attendance:import")),
    db: AsyncSession = Depends(get_db),
):
    local_tz = ZoneInfo(settings.DEFAULT_TIMEZONE)
    raw_bytes = await file.read()
    reader = csv.DictReader(io.StringIO(raw_bytes.decode("utf-8-sig")))

    batch = ImportBatch(filename=file.filename or "upload.csv", uploaded_by=auth.user.id)
    db.add(batch)
    await db.flush()

    rows_to_insert = []
    for row in reader:
        emp_code = (row.get("employee_code") or "").strip()
        ts_raw = (row.get("punched_at") or "").strip()
        device = (row.get("source_device") or "CSV").strip()
        if not emp_code or not ts_raw:
            continue
        punched_at = datetime.fromisoformat(ts_raw)
        if punched_at.tzinfo is None:
            punched_at = punched_at.replace(tzinfo=local_tz)
        rows_to_insert.append(
            {
                "batch_id": batch.id,
                "employee_code": emp_code,
                "punched_at": punched_at.astimezone(timezone.utc),
                "source_device": device,
            }
        )

    inserted = 0
    if rows_to_insert:
        stmt = (
            pg_insert(RawPunch)
            .values(rows_to_insert)
            .on_conflict_do_nothing(constraint="uq_raw_punch")
            .returning(RawPunch.id)
        )
        inserted = len((await db.execute(stmt)).fetchall())

    batch.total_rows = len(rows_to_insert)
    batch.inserted_rows = inserted
    batch.skipped_duplicates = len(rows_to_insert) - inserted
    await db.commit()

    return ImportResultOut(
        batch_id=batch.id,
        total_rows=batch.total_rows,
        inserted_rows=batch.inserted_rows,
        skipped_duplicates=batch.skipped_duplicates,
    )


@router.post("/compute", response_model=list[AttendanceOut])
async def compute_daily_attendance(
    start_date: date,
    end_date: date,
    auth: AuthContext = Depends(require_permission("attendance:write")),
    db: AsyncSession = Depends(get_db),
):
    local_tz = ZoneInfo(settings.DEFAULT_TIMEZONE)
    emp_stmt = select(Employee).where(Employee.is_active.is_(True))
    allowed = auth.allowed_scope_ids("department")
    if allowed is not None:
        emp_stmt = emp_stmt.where(Employee.department_id.in_(allowed))
    employees = list((await db.execute(emp_stmt)).scalars().all())
    emp_by_code = {e.employee_code: e for e in employees}
    if not emp_by_code:
        return []

    start_utc = datetime.combine(start_date, datetime.min.time(), tzinfo=local_tz).astimezone(timezone.utc)
    end_utc = datetime.combine(end_date, datetime.max.time(), tzinfo=local_tz).astimezone(timezone.utc)

    punches = (
        await db.execute(
            select(RawPunch).where(
                RawPunch.employee_code.in_(emp_by_code.keys()),
                RawPunch.punched_at >= start_utc,
                RawPunch.punched_at <= end_utc,
            )
        )
    ).scalars().all()

    grouped: dict[tuple[str, date], list[datetime]] = defaultdict(list)
    for p in punches:
        local_day = p.punched_at.astimezone(local_tz).date()
        grouped[(p.employee_code, local_day)].append(p.punched_at)

    results: list[AttendanceRecord] = []
    for (code, work_day), timestamps in grouped.items():
        emp = emp_by_code[code]
        first_in, last_out = min(timestamps), max(timestamps)
        worked_mins = int((last_out - first_in).total_seconds() // 60)

        shift = (
            await db.execute(
                select(ShiftType)
                .join(ShiftAssignment, ShiftAssignment.shift_type_id == ShiftType.id)
                .where(
                    ShiftAssignment.employee_id == emp.id,
                    ShiftAssignment.effective_from <= work_day,
                    or_(ShiftAssignment.effective_to.is_(None), ShiftAssignment.effective_to >= work_day),
                )
                .order_by(ShiftAssignment.effective_from.desc())
                .limit(1)
            )
        ).scalar_one_or_none()

        min_half = shift.min_half_day_mins if shift else 240
        min_full = shift.min_full_day_mins if shift else 450
        ot_thresh = shift.ot_threshold_mins if shift else 480

        if worked_mins >= min_full:
            status_val = "PRESENT"
        elif worked_mins >= min_half:
            status_val = "HALF_DAY"
        else:
            status_val = "ABSENT"
        ot_mins = max(0, worked_mins - ot_thresh)

        existing = (
            await db.execute(
                select(AttendanceRecord).where(
                    and_(AttendanceRecord.employee_id == emp.id, AttendanceRecord.work_date == work_day)
                )
            )
        ).scalar_one_or_none()

        if existing:
            existing.first_in = first_in
            existing.last_out = last_out
            existing.worked_minutes = worked_mins
            existing.overtime_minutes = ot_mins
            existing.status = status_val
            results.append(existing)
        else:
            rec = AttendanceRecord(
                employee_id=emp.id,
                work_date=work_day,
                first_in=first_in,
                last_out=last_out,
                worked_minutes=worked_mins,
                overtime_minutes=ot_mins,
                status=status_val,
            )
            db.add(rec)
            results.append(rec)

    await db.commit()
    for r in results:
        await db.refresh(r)
    return results


@router.get("/records", response_model=list[AttendanceOut])
async def list_attendance(
    start_date: date,
    end_date: date,
    auth: AuthContext = Depends(require_permission("attendance:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(AttendanceRecord)
        .join(Employee, Employee.id == AttendanceRecord.employee_id)
        .where(AttendanceRecord.work_date >= start_date, AttendanceRecord.work_date <= end_date)
        .order_by(AttendanceRecord.work_date.desc())
    )
    allowed = auth.allowed_scope_ids("department")
    if allowed is not None:
        stmt = stmt.where(Employee.department_id.in_(allowed))
    allowed_sites = auth.allowed_site_ids()
    if allowed_sites is not None:
        stmt = stmt.where(Employee.site_id.in_(allowed_sites))
    today_local = datetime.now(ZoneInfo(settings.DEFAULT_TIMEZONE)).date()
    records = list((await db.execute(stmt)).scalars().all())
    out: list[AttendanceOut] = []
    for r in records:
        item = AttendanceOut.model_validate(r)
        item.missed_punch_out = bool(r.work_date < today_local and r.first_in is not None and r.last_out is None)
        out.append(item)
    return out


@router.post("/force-punch-out", response_model=AttendanceOut)
async def force_punch_out(
    payload: ForcePunchOutRequest,
    request: Request,
    auth: AuthContext = Depends(require_permission("attendance:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == payload.employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_scope_access(auth, "department", emp.department_id)
    assert_site_access(auth, emp.site_id)

    rec = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.employee_id == payload.employee_id,
                AttendanceRecord.work_date == payload.attendance_date,
            )
        )
    ).scalar_one_or_none()
    if not rec:
        raise HTTPException(status_code=404, detail="No punch-in record found for this employee on that date")

    out_dt = _ensure_utc(payload.punch_out_time)
    if rec.first_in is not None:
        in_dt = _ensure_utc(rec.first_in)
        if out_dt < in_dt:
            raise HTTPException(status_code=400, detail="Punch-out time cannot be earlier than punch-in time")
        worked = max(1, int((out_dt - in_dt).total_seconds() // 60))
    else:
        worked = rec.worked_minutes or 480

    rec.last_out = out_dt
    rec.worked_minutes = worked
    rec.overtime_minutes = max(0, worked - 480)
    rec.status = "PRESENT"

    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="attendance.force_punch_out",
        entity_type="attendance_record",
        entity_id=str(rec.id),
        details={
            "employee_code": emp.employee_code,
            "work_date": payload.attendance_date.isoformat(),
            "punch_out_time": out_dt.isoformat(),
            "reason": payload.reason.strip(),
            "worked_minutes": worked,
        },
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(rec)
    res = AttendanceOut.model_validate(rec)
    res.missed_punch_out = False
    return res


@router.post("/manual", response_model=AttendanceOut)
async def upsert_manual_attendance(
    payload: AttendanceManualUpsert,
    auth: AuthContext = Depends(require_permission("attendance:write")),
    db: AsyncSession = Depends(get_db),
):
    emp = (await db.execute(select(Employee).where(Employee.id == payload.employee_id))).scalar_one_or_none()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    assert_scope_access(auth, "department", emp.department_id)
    assert_site_access(auth, emp.site_id)

    rec = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.employee_id == payload.employee_id,
                AttendanceRecord.work_date == payload.work_date,
            )
        )
    ).scalar_one_or_none()
    if rec:
        rec.worked_minutes = payload.worked_minutes
        rec.overtime_minutes = payload.overtime_minutes
        rec.status = payload.status
    else:
        rec = AttendanceRecord(**payload.model_dump())
        db.add(rec)
    await db.commit()
    await db.refresh(rec)
    return rec
