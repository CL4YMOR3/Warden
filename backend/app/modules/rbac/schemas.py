from datetime import datetime
from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(max_length=128)


class SignupRequest(BaseModel):
    org_name: str = Field(default="Warden", min_length=2, max_length=120)
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    invite_token: str | None = None
    verification_code: str | None = Field(default=None, min_length=6, max_length=6)


class RefreshRequest(BaseModel):
    refresh_token: str | None = None


class ScopeOut(BaseModel):
    scope_type: str
    scope_id: UUID


class PermissionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    code: str
    module: str
    description: str


class UserMeOut(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    org_name: str = "Warden"
    team_name: str = "Operations"
    manager_id: UUID | None = None
    is_active: bool = True
    is_superuser: bool
    fre_completed: bool = False
    onboarded_at: datetime | None = None
    roles: list[str]
    permissions: list[str]
    scopes: dict[str, list[UUID]]
    site_scope_mode: str = "ALL"


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserMeOut


class UserCreateRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=8)
    team_name: str = "Operations"
    manager_id: UUID | None = None
    role_names: list[str] = []
    scopes: list[ScopeOut] = []


class UserUpdateRequest(BaseModel):
    full_name: str | None = None
    team_name: str | None = None
    manager_id: UUID | None = None
    is_active: bool | None = None
    role_names: list[str] | None = None
    scopes: list[ScopeOut] | None = None


class RoleCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    description: str = ""
    permission_codes: list[str] = []
    site_scope_mode: str = "ASSIGNED"
    assigned_site_ids: list[str] = []


class RoleUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=60)
    description: str | None = None
    permission_codes: list[str] | None = None
    site_scope_mode: str | None = None
    assigned_site_ids: list[str] | None = None


class RoleOut(BaseModel):
    id: UUID
    name: str
    description: str
    is_system: bool
    site_scope_mode: str = "ASSIGNED"
    assigned_site_ids: list[str] = []
    permissions: list[str]


class InviteCreateRequest(BaseModel):
    email: EmailStr
    role_name: str
    team_name: str = "Operations"
    manager_id: UUID | None = None
    assigned_site_ids: list[UUID] = []
    expires_in_days: int = Field(default=7, ge=1, le=30)


class InviteOut(BaseModel):
    id: UUID
    token: str
    url: str
    email: EmailStr
    role_id: UUID
    role_name: str
    team_name: str
    manager_id: UUID | None = None
    assigned_site_ids: list[str] = []
    status: str
    expires_at: datetime
    created_at: datetime
    email_sent: bool = False


class InvitePreviewOut(BaseModel):
    email: EmailStr
    role_name: str
    team_name: str
    org_name: str
    expires_at: datetime


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    actor_user_id: UUID | None
    action: str
    entity_type: str
    entity_id: str
    details: dict[str, Any]
    ip_address: str
    created_at: datetime


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class SendVerificationCodeRequest(BaseModel):
    email: EmailStr
    purpose: Literal["SIGNUP", "PASSWORD_RESET"] = "SIGNUP"


class ResetPasswordRequest(BaseModel):
    token: str | None = Field(default=None, min_length=12, max_length=128)
    email: EmailStr | None = None
    code: str | None = Field(default=None, min_length=6, max_length=6)
    new_password: str = Field(min_length=8, max_length=128)


class AdminResetPasswordOut(BaseModel):
    email_sent: bool
    reset_url: str
    expires_at: datetime
