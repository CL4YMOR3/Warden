from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class DepartmentCreate(BaseModel):
    code: str
    name: str


class DepartmentOut(DepartmentCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class EmployeeCreate(BaseModel):
    employee_code: str
    full_name: str
    phone: str = ""
    joined_at: date | None = None
    photo_url: str = ""
    aadhaar_no: str = ""
    pan_no: str = ""
    voter_id_no: str = ""
    department_id: UUID
    site_id: UUID | None = None
    designation: str = ""


class EmployeeUpdate(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    joined_at: date | None = None
    photo_url: str | None = None
    aadhaar_no: str | None = None
    pan_no: str | None = None
    voter_id_no: str | None = None
    department_id: UUID | None = None
    site_id: UUID | None = None
    designation: str | None = None
    is_active: bool | None = None


class EmployeeOffboard(BaseModel):
    left_at: date
    exit_reason: str = "Resigned"


class EmployeeOut(BaseModel):
    id: UUID
    employee_code: str
    full_name: str
    phone: str = ""
    joined_at: date | None = None
    photo_url: str = ""
    aadhaar_masked: str = ""
    pan_masked: str = ""
    voter_id_masked: str = ""
    department_id: UUID
    site_id: UUID | None = None
    designation: str = ""
    is_active: bool
    face_enrolled: bool = False
    left_at: date | None = None
    exit_reason: str = ""


class EmployeeKycRevealOut(BaseModel):
    employee_id: UUID
    employee_code: str
    aadhaar_no: str
    pan_no: str
    voter_id_no: str


class ShiftTypeCreate(BaseModel):
    name: str
    start_time: time
    end_time: time
    grace_minutes: int = 15
    daily_allowance: Decimal = Decimal("0.00")
    is_active: bool = True
    min_half_day_mins: int = 240
    min_full_day_mins: int = 450
    ot_threshold_mins: int = 480


class ShiftTypeUpdate(BaseModel):
    name: str | None = None
    start_time: time | None = None
    end_time: time | None = None
    grace_minutes: int | None = None
    daily_allowance: Decimal | None = None
    is_active: bool | None = None
    min_half_day_mins: int | None = None
    min_full_day_mins: int | None = None
    ot_threshold_mins: int | None = None


class ShiftTypeOut(ShiftTypeCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class ShiftAssignmentCreate(BaseModel):
    employee_id: UUID
    shift_type_id: UUID
    effective_from: date
    effective_to: date | None = None


class ShiftAssignmentOut(ShiftAssignmentCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class LeaveRequestCreate(BaseModel):
    employee_id: UUID
    site_id: UUID | None = None
    leave_type: Literal["CASUAL", "SICK", "EARNED", "LOP"]
    start_date: date
    end_date: date
    days: Decimal = Field(default=Decimal("1.00"), gt=0)
    reason: str = ""


class LeaveStatusUpdate(BaseModel):
    status: Literal["APPROVED", "REJECTED"]


class LeaveRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    employee_id: UUID
    site_id: UUID | None = None
    leave_type: str
    start_date: date
    end_date: date
    days: Decimal
    reason: str
    status: str
    reviewed_by: UUID | None = None
    created_at: datetime


class AdvanceClaimCreate(BaseModel):
    employee_id: UUID
    site_id: UUID | None = None
    claim_type: Literal["ADVANCE", "EXPENSE"]
    amount: Decimal = Field(gt=0)
    description: str = ""


class AdvanceClaimStatusUpdate(BaseModel):
    status: Literal["APPROVED", "REJECTED", "SETTLED"]


class AdvanceClaimOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    employee_id: UUID
    site_id: UUID | None = None
    claim_type: str
    amount: Decimal
    description: str
    status: str
    reviewed_by: UUID | None = None
    created_at: datetime
