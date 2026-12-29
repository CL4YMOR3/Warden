import hashlib
from datetime import datetime, timedelta, timezone
import secrets
from uuid import UUID
import jwt
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import record_audit
from app.core.config import settings
from app.core.db import get_db
from app.core.email import is_email_configured, render_code_email, render_invite_email, send_transactional_email
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.rbac import AuthContext, build_auth_context, get_current_auth, require_permission
from app.core.security import create_token, decode_token, hash_password, verify_password
from app.modules.branding.models import ClientBranding
from app.modules.rbac.models import AuditLog, EmailVerificationCode, Invite, PasswordResetToken, Permission, Role, User, UserScope
from app.modules.rbac.schemas import (
    AdminResetPasswordOut,
    AuditLogOut,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    SendVerificationCodeRequest,
    InviteCreateRequest,
    InviteOut,
    InvitePreviewOut,
    LoginRequest,
    PermissionOut,
    RefreshRequest,
    RoleCreateRequest,
    RoleOut,
    RoleUpdateRequest,
    SignupRequest,
    TokenResponse,
    UserCreateRequest,
    UserMeOut,
    UserUpdateRequest,
)

router = APIRouter(prefix="/api/v1", tags=["Auth, Users, Invites & RBAC"])
_login_limiter = SlidingWindowRateLimiter(max_requests=settings.LOGIN_RATE_LIMIT_PER_MIN, window_seconds=60)
REFRESH_COOKIE_NAME = "__session"  # Firebase Hosting only forwards the __session cookie to Cloud Run


def _set_refresh_cookie(response: Response, refresh_token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/v1/auth",
    )


def _serialize_me(ctx: AuthContext) -> UserMeOut:
    return UserMeOut(
        id=ctx.user.id,
        email=ctx.user.email,
        full_name=ctx.user.full_name,
        org_name=ctx.user.org_name,
        team_name=ctx.user.team_name,
        manager_id=ctx.user.manager_id,
        is_active=ctx.user.is_active,
        is_superuser=ctx.is_superuser,
        fre_completed=bool(getattr(ctx.user, "fre_completed", False)),
        onboarded_at=ctx.user.onboarded_at,
        roles=sorted(ctx.roles),
        permissions=sorted(ctx.permissions),
        scopes={k: sorted(v) for k, v in ctx.scopes.items()},
        site_scope_mode=ctx.site_scope_mode,
    )


def _serialize_role(role: Role) -> RoleOut:
    return RoleOut(
        id=role.id,
        name=role.name,
        description=role.description,
        is_system=role.is_system,
        site_scope_mode=getattr(role, "site_scope_mode", "ASSIGNED") or "ASSIGNED",
        assigned_site_ids=[str(s) for s in (getattr(role, "assigned_site_ids", None) or [])],
        permissions=sorted(p.code for p in role.permissions),
    )


def _serialize_invite(inv: Invite, role_name: str) -> InviteOut:
    base = settings.PUBLIC_APP_URL.rstrip("/")
    return InviteOut(
        id=inv.id,
        token=inv.token,
        url=f"{base}/invite/{inv.token}",
        email=inv.email,
        role_id=inv.role_id,
        role_name=role_name,
        team_name=inv.team_name,
        manager_id=inv.manager_id,
        assigned_site_ids=inv.assigned_site_ids or [],
        status=inv.status,
        expires_at=inv.expires_at,
        created_at=inv.created_at,
    )



def _hash_otp(email: str, purpose: str, code: str) -> str:
    raw = f"{email.strip().lower()}:{purpose.upper()}:{code.strip()}:{settings.JWT_SECRET_KEY}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


async def _issue_verification_code(
    db: AsyncSession, email: str, purpose: str, expires_minutes: int = 15
) -> tuple[str, datetime]:
    normalized = email.strip().lower()
    now = datetime.now(timezone.utc)
    prior = (
        await db.execute(
            select(EmailVerificationCode).where(
                EmailVerificationCode.email == normalized,
                EmailVerificationCode.purpose == purpose,
                EmailVerificationCode.used_at.is_(None),
            )
        )
    ).scalars().all()
    for rec in prior:
        rec.used_at = now
    code = f"{secrets.randbelow(1_000_000):06d}"
    expires_at = now + timedelta(minutes=expires_minutes)
    db.add(
        EmailVerificationCode(
            email=normalized,
            purpose=purpose,
            code_hash=_hash_otp(normalized, purpose, code),
            expires_at=expires_at,
        )
    )
    return code, expires_at


async def _verify_and_consume_otp(
    db: AsyncSession, email: str, purpose: str, code: str
) -> None:
    normalized = email.strip().lower()
    now = datetime.now(timezone.utc)
    rec = (
        await db.execute(
            select(EmailVerificationCode)
            .where(
                EmailVerificationCode.email == normalized,
                EmailVerificationCode.purpose == purpose,
                EmailVerificationCode.used_at.is_(None),
            )
            .order_by(EmailVerificationCode.created_at.desc())
        )
    ).scalars().first()
    if not rec:
        raise HTTPException(status_code=400, detail="No active verification code found. Request a new code.")
    exp = rec.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        rec.used_at = now
        await db.commit()
        raise HTTPException(status_code=400, detail="Verification code expired. Request a new code.")
    if rec.attempts >= 5:
        rec.used_at = now
        await db.commit()
        raise HTTPException(status_code=400, detail="Too many incorrect code attempts. Request a new code.")
    expected = _hash_otp(normalized, purpose, code)
    if not secrets.compare_digest(rec.code_hash, expected):
        rec.attempts += 1
        await db.commit()
        raise HTTPException(status_code=400, detail="Invalid 6-digit verification code.")
    rec.used_at = now


@router.get("/auth/bootstrap-status")
async def bootstrap_status(db: AsyncSession = Depends(get_db)):
    """Indicates whether the first Super Admin account still needs to be created."""
    user_count = (await db.execute(select(func.count(User.id)))).scalar_one()
    return {
        "needs_super_admin": user_count == 0,
        "email_verification_required": is_email_configured(),
    }


@router.post("/auth/send-verification-code")
async def send_verification_code(
    payload: SendVerificationCodeRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    normalized_email = payload.email.lower()
    if not await _login_limiter.allow_shared(db, f"otp:{client_ip}:{normalized_email}:{payload.purpose}"):
        raise HTTPException(status_code=429, detail="Too many verification code requests. Try again in a minute.")

    if payload.purpose == "SIGNUP":
        existing = (await db.execute(select(User).where(User.email == normalized_email))).scalar_one_or_none()
        if existing:
            raise HTTPException(status_code=409, detail="Email already registered")
    else:
        user = (
            await db.execute(select(User).where(User.email == normalized_email, User.is_active.is_(True)))
        ).scalar_one_or_none()
        if not user:
            return {
                "status": "ok",
                "email_sent": False,
                "expires_in_minutes": 15,
                "message": "If an account exists for that email, a 6-digit verification code has been sent.",
            }

    code, _ = await _issue_verification_code(db, normalized_email, payload.purpose, expires_minutes=15)
    await db.commit()

    subject = (
        f"Your {settings.APP_NAME} verification code: {code}"
        if payload.purpose == "SIGNUP"
        else f"Your {settings.APP_NAME} password reset code: {code}"
    )
    intro = (
        "Enter this 6-digit verification code in Warden to verify your email address and complete signup."
        if payload.purpose == "SIGNUP"
        else "Enter this 6-digit verification code in Warden to reset your password."
    )
    email_sent = await send_transactional_email(
        to_email=normalized_email,
        to_name=normalized_email,
        subject=subject,
        html_content=render_code_email(title=subject, intro=intro, code=code, expires_minutes=15),
    )
    return {
        "status": "ok",
        "email_sent": email_sent,
        "expires_in_minutes": 15,
        "message": (
            "6-digit verification code sent to your email."
            if email_sent
            else "Verification code generated (email delivery is not configured on this server)."
        ),
    }


@router.post("/auth/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def signup(
    payload: SignupRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    if not await _login_limiter.allow_shared(db, f"signup:{client_ip}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many signup attempts")

    normalized_email = payload.email.lower()
    existing = (await db.execute(select(User).where(User.email == normalized_email))).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")

    total_users = (await db.execute(select(func.count(User.id)))).scalar_one()
    is_first_user = total_users == 0

    assigned_roles: list[Role] = []
    user_scopes: list[UserScope] = []
    team_name = "Executive" if is_first_user else "Operations"
    manager_id: UUID | None = None
    org_name = payload.org_name

    if is_first_user:
        if is_email_configured() or payload.verification_code:
            if not payload.verification_code:
                raise HTTPException(
                    status_code=400,
                    detail="Please enter the 6-digit verification code sent to your email.",
                )
            await _verify_and_consume_otp(db, normalized_email, "SIGNUP", payload.verification_code)
        super_role = (await db.execute(select(Role).where(Role.name == "SuperAdmin"))).scalar_one_or_none()
        if not super_role:
            super_role = Role(
                name="SuperAdmin",
                description="Full organization control",
                is_system=True,
                site_scope_mode="ALL",
            )
            db.add(super_role)
            await db.flush()
        assigned_roles = [super_role]
        branding = (await db.execute(select(ClientBranding).where(ClientBranding.tenant_key == "default"))).scalar_one_or_none()
        if not branding:
            db.add(ClientBranding(tenant_key="default", org_name=org_name))
        else:
            branding.org_name = org_name
    else:
        if not payload.invite_token:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="An invite link is required after the Super Admin account is created.",
            )
        invite = (
            await db.execute(
                select(Invite).where(
                    Invite.token == payload.invite_token,
                    Invite.status == "PENDING",
                )
            )
        ).scalar_one_or_none()
        now_utc = datetime.now(timezone.utc)
        expires_at = invite.expires_at if invite else None
        if expires_at and expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if not invite or (expires_at and expires_at < now_utc):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired invite link.")
        if invite.email.lower() != normalized_email:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invite link is bound to a different email address.",
            )
        role = (await db.execute(select(Role).where(Role.id == invite.role_id))).scalar_one_or_none()
        if role:
            assigned_roles = [role]
        team_name = invite.team_name
        manager_id = invite.manager_id
        branding = (await db.execute(select(ClientBranding).where(ClientBranding.tenant_key == "default"))).scalar_one_or_none()
        if branding and branding.org_name and branding.org_name.strip() != "Warden Operations":
            org_name = branding.org_name.strip()
        elif invite.created_by:
            creator = (await db.execute(select(User).where(User.id == invite.created_by))).scalar_one_or_none()
            if creator and creator.org_name:
                org_name = creator.org_name
        for sid in invite.assigned_site_ids or []:
            try:
                user_scopes.append(UserScope(scope_type="site", scope_id=UUID(str(sid))))
            except ValueError:
                continue
        invite.status = "ACCEPTED"

    user = User(
        email=normalized_email,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        org_name=org_name,
        team_name=team_name,
        manager_id=manager_id,
        is_superuser=is_first_user,
        onboarded_at=datetime.now(timezone.utc),
        roles=assigned_roles,
        scopes=user_scopes,
    )
    db.add(user)
    await db.flush()
    await record_audit(
        db,
        actor_user_id=user.id,
        action="auth.signup.super_admin" if is_first_user else "auth.signup.invite",
        entity_type="user",
        entity_id=str(user.id),
        details={"email": user.email, "team_name": team_name, "is_superuser": is_first_user},
        ip_address=client_ip,
    )
    await db.commit()
    await db.refresh(user)

    ctx = build_auth_context(user)
    access = create_token(str(user.id), "access")
    refresh = create_token(str(user.id), "refresh")
    _set_refresh_cookie(response, refresh)
    return TokenResponse(access_token=access, refresh_token=refresh, user=_serialize_me(ctx))


@router.get("/auth/invites/{token}", response_model=InvitePreviewOut)
async def preview_invite(token: str, request: Request, db: AsyncSession = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    if not await _login_limiter.allow_shared(db, f"invprev:{client_ip}"):
        raise HTTPException(status_code=429, detail="Too many invite lookup attempts")
    invite = (
        await db.execute(select(Invite).where(Invite.token == token, Invite.status == "PENDING"))
    ).scalar_one_or_none()
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found or no longer active")
    expires_at = invite.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Invite link has expired")
    role = (await db.execute(select(Role).where(Role.id == invite.role_id))).scalar_one_or_none()
    branding = (await db.execute(select(ClientBranding).where(ClientBranding.tenant_key == "default"))).scalar_one_or_none()
    resolved_org = settings.APP_NAME
    if branding and branding.org_name and branding.org_name.strip() and branding.org_name.strip() != "Warden Operations":
        resolved_org = branding.org_name.strip()
    elif invite.created_by:
        creator = (await db.execute(select(User).where(User.id == invite.created_by))).scalar_one_or_none()
        if creator and creator.org_name:
            resolved_org = creator.org_name
    return InvitePreviewOut(
        email=invite.email,
        role_name=role.name if role else "Member",
        team_name=invite.team_name,
        org_name=resolved_org,
        expires_at=invite.expires_at,
    )


@router.post("/auth/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    if not await _login_limiter.allow_shared(db, f"login:{client_ip}"):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many login attempts")

    result = await db.execute(select(User).where(User.email == payload.email.lower()))
    user = result.scalar_one_or_none()
    if not user or not user.is_active or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    ctx = build_auth_context(user)
    access = create_token(str(user.id), "access")
    refresh = create_token(str(user.id), "refresh")
    _set_refresh_cookie(response, refresh)
    return TokenResponse(access_token=access, refresh_token=refresh, user=_serialize_me(ctx))


@router.post("/auth/refresh", response_model=TokenResponse)
async def refresh_tokens(
    response: Response,
    payload: RefreshRequest | None = None,
    session_cookie: str | None = Cookie(default=None, alias="__session"),
    warden_refresh_token: str | None = Cookie(default=None),
    db: AsyncSession = Depends(get_db),
):
    raw_token = (payload.refresh_token if payload and payload.refresh_token else None) or session_cookie or warden_refresh_token
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing refresh token")
    try:
        user_id = UUID(decode_token(raw_token, expected_type="refresh"))
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    result = await db.execute(select(User).where(User.id == user_id, User.is_active.is_(True)))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    ctx = build_auth_context(user)
    access = create_token(str(user.id), "access")
    refresh = create_token(str(user.id), "refresh")
    _set_refresh_cookie(response, refresh)
    return TokenResponse(access_token=access, refresh_token=refresh, user=_serialize_me(ctx))


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(response: Response):
    response.delete_cookie(key=REFRESH_COOKIE_NAME, path="/api/v1/auth")


@router.get("/auth/me", response_model=UserMeOut)
async def get_me(auth: AuthContext = Depends(get_current_auth)):
    return _serialize_me(auth)


@router.post("/auth/me/fre-complete")
async def complete_fre(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    auth.user.fre_completed = True
    await db.commit()
    return {"fre_completed": True}


@router.get("/rbac/permissions", response_model=list[PermissionOut])
async def list_permissions(
    _: AuthContext = Depends(require_permission("rbac:read")),
    db: AsyncSession = Depends(get_db),
):
    return list((await db.execute(select(Permission).order_by(Permission.module, Permission.code))).scalars().all())


@router.get("/rbac/roles", response_model=list[RoleOut])
async def list_roles(
    _: AuthContext = Depends(require_permission("rbac:read")),
    db: AsyncSession = Depends(get_db),
):
    roles = (await db.execute(select(Role).order_by(Role.name))).scalars().all()
    return [_serialize_role(r) for r in roles]


@router.post("/rbac/roles", response_model=RoleOut, status_code=status.HTTP_201_CREATED)
async def create_custom_role(
    payload: RoleCreateRequest,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    exists = (await db.execute(select(Role).where(func.lower(Role.name) == payload.name.strip().lower()))).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Role name already exists")
    if payload.name.strip().lower().replace(" ", "") == "superadmin":
        raise HTTPException(status_code=400, detail="Cannot create a role named SuperAdmin")

    perms = []
    if payload.permission_codes:
        perms = list((await db.execute(select(Permission).where(Permission.code.in_(payload.permission_codes)))).scalars().all())

    role = Role(
        name=payload.name,
        description=payload.description,
        is_system=False,
        site_scope_mode=payload.site_scope_mode or "ASSIGNED",
        assigned_site_ids=payload.assigned_site_ids or [],
        permissions=perms,
    )
    db.add(role)
    await db.flush()
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.role.create",
        entity_type="role",
        entity_id=str(role.id),
        details={"name": role.name, "permissions": sorted(p.code for p in perms)},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(role)
    return _serialize_role(role)


@router.put("/rbac/roles/{role_id}", response_model=RoleOut)
async def update_role(
    role_id: UUID,
    payload: RoleUpdateRequest,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    role = (await db.execute(select(Role).where(Role.id == role_id))).scalar_one_or_none()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    if role.name == "SuperAdmin":
        raise HTTPException(status_code=400, detail="SuperAdmin role cannot be modified")

    if payload.name is not None:
        if payload.name.strip().lower().replace(" ", "") == "superadmin":
            raise HTTPException(status_code=400, detail="Cannot rename a role to SuperAdmin")
        role.name = payload.name
    if payload.description is not None:
        role.description = payload.description
    if payload.site_scope_mode is not None:
        role.site_scope_mode = payload.site_scope_mode
    if payload.assigned_site_ids is not None:
        role.assigned_site_ids = payload.assigned_site_ids
    if payload.permission_codes is not None:
        perms = list((await db.execute(select(Permission).where(Permission.code.in_(payload.permission_codes)))).scalars().all())
        role.permissions = perms

    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.role.update",
        entity_type="role",
        entity_id=str(role.id),
        details={"name": role.name, "permissions": sorted(p.code for p in role.permissions)},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(role)
    return _serialize_role(role)


@router.delete("/rbac/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_custom_role(
    role_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    role = (await db.execute(select(Role).where(Role.id == role_id))).scalar_one_or_none()
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    if role.is_system:
        raise HTTPException(status_code=400, detail="System roles cannot be deleted; edit their permissions instead")

    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.role.delete",
        entity_type="role",
        entity_id=str(role.id),
        details={"name": role.name},
        ip_address=request.client.host if request.client else "",
    )
    await db.delete(role)
    await db.commit()


@router.get("/rbac/users", response_model=list[UserMeOut])
async def list_users(
    _: AuthContext = Depends(require_permission("rbac:read")),
    db: AsyncSession = Depends(get_db),
):
    users = (await db.execute(select(User).order_by(User.email))).scalars().all()
    return [_serialize_me(build_auth_context(u)) for u in users]


@router.get("/rbac/org-tree")
async def get_org_tree(
    _: AuthContext = Depends(require_permission("rbac:read")),
    db: AsyncSession = Depends(get_db),
):
    users = (await db.execute(select(User).order_by(User.full_name))).scalars().all()
    by_manager: dict[str, list[dict]] = {}
    for u in users:
        key = str(u.manager_id) if u.manager_id else "ROOT"
        by_manager.setdefault(key, []).append(_serialize_me(build_auth_context(u)).model_dump(mode="json"))
    return {"tree": by_manager, "total_users": len(users)}


@router.post("/rbac/users", response_model=UserMeOut, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: UserCreateRequest,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    existing = (await db.execute(select(User).where(User.email == payload.email.lower()))).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")

    roles = []
    if payload.role_names:
        roles = list((await db.execute(select(Role).where(Role.name.in_(payload.role_names)))).scalars().all())

    user = User(
        email=payload.email.lower(),
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        team_name=payload.team_name,
        manager_id=payload.manager_id,
        roles=roles,
        scopes=[UserScope(scope_type=s.scope_type, scope_id=s.scope_id) for s in payload.scopes],
    )
    db.add(user)
    await db.flush()
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.user.create",
        entity_type="user",
        entity_id=str(user.id),
        details={"email": user.email, "roles": payload.role_names, "team_name": payload.team_name},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(user)
    return _serialize_me(build_auth_context(user))


@router.put("/rbac/users/{user_id}", response_model=UserMeOut)
async def update_user(
    user_id: UUID,
    payload: UserUpdateRequest,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_superuser and payload.is_active is False:
        raise HTTPException(status_code=400, detail="Super Admin cannot be suspended")

    if payload.full_name is not None:
        user.full_name = payload.full_name
    if payload.team_name is not None:
        user.team_name = payload.team_name
    if payload.manager_id is not None:
        if payload.manager_id == user.id:
            raise HTTPException(status_code=400, detail="User cannot report to themselves")
        user.manager_id = payload.manager_id
    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.role_names is not None:
        lowered = [n.strip().lower() for n in payload.role_names]
        user.roles = list((await db.execute(select(Role).where(func.lower(Role.name).in_(lowered)))).scalars().all())
    if payload.scopes is not None:
        deduped = list(dict.fromkeys((s.scope_type, s.scope_id) for s in payload.scopes))
        await db.execute(delete(UserScope).where(UserScope.user_id == user.id))
        await db.flush()
        db.expire(user, ["scopes"])
        for stype, sid in deduped:
            db.add(UserScope(user_id=user.id, scope_type=stype, scope_id=sid))
        await db.flush()

    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.user.update",
        entity_type="user",
        entity_id=str(user.id),
        details={"roles": payload.role_names, "team_name": user.team_name, "is_active": user.is_active},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(user)
    return _serialize_me(build_auth_context(user))


@router.post("/rbac/invites", response_model=InviteOut, status_code=status.HTTP_201_CREATED)
async def create_invite(
    payload: InviteCreateRequest,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    role = (
        await db.execute(select(Role).where(func.lower(Role.name) == payload.role_name.strip().lower()))
    ).scalar_one_or_none()
    if not role:
        raise HTTPException(status_code=404, detail=f"Role not found: {payload.role_name}")
    token = secrets.token_urlsafe(24)
    inv = Invite(
        token=token,
        email=payload.email.lower(),
        role_id=role.id,
        team_name=payload.team_name,
        manager_id=payload.manager_id,
        assigned_site_ids=[str(s) for s in payload.assigned_site_ids],
        status="PENDING",
        created_by=auth.user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=payload.expires_in_days),
    )
    db.add(inv)
    await db.flush()
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.invite.create",
        entity_type="invite",
        entity_id=str(inv.id),
        details={"email": inv.email, "role": role.name, "team_name": inv.team_name},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(inv)
    out = _serialize_invite(inv, role.name)
    branding = (await db.execute(select(ClientBranding).where(ClientBranding.tenant_key == "default"))).scalar_one_or_none()
    org_display = branding.org_name if branding and branding.org_name else settings.APP_NAME
    email_sent = await send_transactional_email(
        to_email=inv.email,
        to_name=inv.email,
        subject=f"You're invited to join {org_display} on Warden",
        html_content=render_invite_email(
            org_name=org_display,
            role_name=role.name,
            team_name=inv.team_name,
            invite_url=out.url,
            expires_days=payload.expires_in_days,
        ),
    )
    out.email_sent = email_sent
    return out


@router.post("/rbac/invites/{invite_id}/resend")
async def resend_invite_email(
    invite_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    inv = (await db.execute(select(Invite).where(Invite.id == invite_id))).scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Invite not found")
    if inv.status != "PENDING":
        raise HTTPException(status_code=400, detail="Only pending invites can be emailed again.")
    role = (await db.execute(select(Role).where(Role.id == inv.role_id))).scalar_one_or_none()
    role_name = role.name if role else "Member"
    out = _serialize_invite(inv, role_name)
    branding = (await db.execute(select(ClientBranding).where(ClientBranding.tenant_key == "default"))).scalar_one_or_none()
    org_display = branding.org_name if branding and branding.org_name else settings.APP_NAME
    email_sent = await send_transactional_email(
        to_email=inv.email,
        to_name=inv.email,
        subject=f"Reminder: You're invited to join {org_display} on Warden",
        html_content=render_invite_email(
            org_name=org_display,
            role_name=role_name,
            team_name=inv.team_name,
            invite_url=out.url,
        ),
    )
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.invite.resend",
        entity_type="invite",
        entity_id=str(inv.id),
        details={"email": inv.email, "email_sent": email_sent},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    return {"email_sent": email_sent, "email": inv.email, "url": out.url}


@router.get("/rbac/invites", response_model=list[InviteOut])
async def list_invites(
    _: AuthContext = Depends(require_permission("rbac:read")),
    db: AsyncSession = Depends(get_db),
):
    invites = (await db.execute(select(Invite).order_by(Invite.created_at.desc()))).scalars().all()
    roles = {r.id: r.name for r in (await db.execute(select(Role))).scalars().all()}
    return [_serialize_invite(inv, roles.get(inv.role_id, "Member")) for inv in invites]


@router.delete("/rbac/invites/{invite_id}", response_model=InviteOut)
async def revoke_invite(
    invite_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    inv = (await db.execute(select(Invite).where(Invite.id == invite_id))).scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Invite not found")
    inv.status = "REVOKED"
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.invite.revoke",
        entity_type="invite",
        entity_id=str(inv.id),
        details={"email": inv.email},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(inv)
    role = (await db.execute(select(Role).where(Role.id == inv.role_id))).scalar_one_or_none()
    return _serialize_invite(inv, role.name if role else "Member")


@router.get("/rbac/audit-logs", response_model=list[AuditLogOut])
async def list_audit_logs(
    limit: int = 100,
    _: AuthContext = Depends(require_permission("rbac:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(AuditLog).order_by(AuditLog.created_at.desc()).limit(min(limit, 500))
    return list((await db.execute(stmt)).scalars().all())


def _reset_url_for(token: str) -> str:
    base = (settings.PUBLIC_APP_URL or "").rstrip("/")
    return f"{base}/reset-password/{token}" if base else f"/reset-password/{token}"


@router.post("/auth/forgot-password")
async def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    if not await _login_limiter.allow_shared(db, f"forgot:{client_ip}:{payload.email.lower()}"):
        raise HTTPException(status_code=429, detail="Too many reset requests. Try again in a minute.")
    user = (
        await db.execute(select(User).where(User.email == payload.email.lower(), User.is_active.is_(True)))
    ).scalar_one_or_none()
    if user:
        token = secrets.token_urlsafe(24)
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=30)
        db.add(PasswordResetToken(token=token, user_id=user.id, expires_at=expires_at))
        code, _ = await _issue_verification_code(db, user.email, "PASSWORD_RESET", expires_minutes=15)
        await record_audit(
            db,
            actor_user_id=user.id,
            action="auth.password_reset.requested",
            entity_type="user",
            entity_id=str(user.id),
            details={"email": user.email},
            ip_address=client_ip,
        )
        await db.commit()
        reset_url = _reset_url_for(token)
        await send_transactional_email(
            to_email=user.email,
            to_name=user.full_name,
            subject=f"Your {settings.APP_NAME} password reset code: {code}",
            html_content=render_code_email(
                title=f"Reset your {settings.APP_NAME} password",
                intro=f"Hi {user.full_name}, enter this 6-digit verification code in Warden or click the button below to set a new password.",
                code=code,
                cta_label="Reset password",
                cta_url=reset_url,
                expires_minutes=15,
            ),
        )
    return {"status": "ok", "message": "If an account exists for that email, a 6-digit verification code has been sent."}


@router.post("/auth/reset-password")
async def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    if not await _login_limiter.allow_shared(db, f"reset:{client_ip}"):
        raise HTTPException(status_code=429, detail="Too many password reset attempts. Try again shortly.")
    now = datetime.now(timezone.utc)
    user: User | None = None
    if payload.email and payload.code:
        await _verify_and_consume_otp(db, payload.email, "PASSWORD_RESET", payload.code)
        user = (
            await db.execute(select(User).where(User.email == payload.email.lower(), User.is_active.is_(True)))
        ).scalar_one_or_none()
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
    elif payload.token:
        rec = (
            await db.execute(
                select(PasswordResetToken).where(
                    PasswordResetToken.token == payload.token,
                    PasswordResetToken.used_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        exp = rec.expires_at if rec else None
        if exp and exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if not rec or not exp or exp < now:
            raise HTTPException(status_code=400, detail="Invalid or expired password reset link.")
        user = (await db.execute(select(User).where(User.id == rec.user_id))).scalar_one_or_none()
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        rec.used_at = now
    else:
        raise HTTPException(status_code=400, detail="Provide either a 6-digit verification code or a reset token.")

    user.password_hash = hash_password(payload.new_password)
    await record_audit(
        db,
        actor_user_id=user.id,
        action="auth.password_reset.completed",
        entity_type="user",
        entity_id=str(user.id),
        details={"email": user.email},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    return {"status": "ok", "message": "Password updated. You can sign in now."}


@router.post("/rbac/users/{user_id}/reset-password", response_model=AdminResetPasswordOut)
async def admin_reset_user_password(
    user_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_permission("rbac:manage")),
    db: AsyncSession = Depends(get_db),
):
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    token = secrets.token_urlsafe(24)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=30)
    db.add(PasswordResetToken(token=token, user_id=user.id, expires_at=expires_at))
    code, _ = await _issue_verification_code(db, user.email, "PASSWORD_RESET", expires_minutes=15)
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="rbac.user.reset_password",
        entity_type="user",
        entity_id=str(user.id),
        details={"email": user.email},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()

    reset_url = _reset_url_for(token)
    email_sent = await send_transactional_email(
        to_email=user.email,
        to_name=user.full_name,
        subject=f"Your {settings.APP_NAME} password reset code: {code}",
        html_content=render_code_email(
            title=f"Reset your {settings.APP_NAME} password",
            intro=f"Hi {user.full_name}, an administrator initiated a password reset for your account. Enter this 6-digit code or click the button below.",
            code=code,
            cta_label="Reset password",
            cta_url=reset_url,
            expires_minutes=15,
        ),
    )
    return AdminResetPasswordOut(email_sent=email_sent, reset_url=reset_url, expires_at=expires_at)
