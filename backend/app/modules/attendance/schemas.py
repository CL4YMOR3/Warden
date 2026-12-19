from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class WorkSiteCreate(BaseModel):
    code: str
    name: str
    latitude: float
    longitude: float
    radius_meters: float = Field(default=150.0, ge=25.0, le=5000.0)
    geofence_enabled: bool = True
    department_id: UUID | None = None


class WorkSiteUpdate(BaseModel):
    name: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    radius_meters: float | None = Field(default=None, ge=25.0, le=5000.0)
    geofence_enabled: bool | None = None
    is_active: bool | None = None


class WorkSiteOut(WorkSiteCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    is_active: bool


class ImportResultOut(BaseModel):
    batch_id: UUID
    total_rows: int
    inserted_rows: int
    skipped_duplicates: int


class AttendanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    employee_id: UUID
    work_date: date
    first_in: datetime | None
    last_out: datetime | None
    worked_minutes: int
    overtime_minutes: int
    status: str
    missed_punch_out: bool = False


class ForcePunchOutRequest(BaseModel):
    employee_id: UUID
    attendance_date: date
    punch_out_time: datetime
    reason: str = Field(min_length=5, max_length=240)


class AttendanceManualUpsert(BaseModel):
    employee_id: UUID
    work_date: date
    worked_minutes: int
    overtime_minutes: int = 0
    status: str = "PRESENT"


class FaceEnrollIn(BaseModel):
    employee_id: UUID
    embedding: list[float] = Field(min_length=16, max_length=512)
    model_version: str = "face-api-128d-v1"


class FaceCheckInRequest(BaseModel):
    embedding: list[float] = Field(min_length=16, max_length=512)
    liveness_verified: bool = False
    liveness_score: float = 0.0
    employee_code: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    device_name: str = "MOBILE_FACE"
    punch_type: Literal["IN", "OUT", "AUTO"] = "AUTO"
    site_id: UUID | None = None


class FaceCheckInOut(BaseModel):
    matched: bool
    employee_code: str | None
    employee_name: str | None
    distance: float
    similarity: float
    punched_at: datetime | None
    site_name: str | None = None
    geofence_distance_m: float | None = None
    punch_type: str | None = None
    first_in: datetime | None = None
    last_out: datetime | None = None
    worked_minutes: int | None = None


class WebAuthnChallengeOut(BaseModel):
    challenge: str
    rp_id: str
    rp_name: str


class WebAuthnRegisterIn(BaseModel):
    employee_code: str
    challenge: str
    credential: dict[str, Any]  # Full WebAuthn PublicKeyCredential JSON from browser
    device_name: str = "Android Biometric"


class WebAuthnPunchIn(BaseModel):
    challenge: str
    credential: dict[str, Any]  # Full WebAuthn assertion JSON from browser
    latitude: float | None = None
    longitude: float | None = None


class OfflinePunchItem(BaseModel):
    employee_code: str
    punched_at: datetime
    source_device: str = "OFFLINE_PWA"
    latitude: float | None = None
    longitude: float | None = None


class OfflineSyncRequest(BaseModel):
    punches: list[OfflinePunchItem]


class OfflineSyncOut(BaseModel):
    accepted: int
    skipped_duplicates: int
    rejected_geofence: int
