"""app/api/routes/auth.py"""
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Annotated

import jwt
from fastapi import APIRouter, Form, HTTPException, Request, status
from sqlalchemy import func, or_, select

from app.api.deps import CurrentUser, DbSession
from app.core.enums import AuditAction, Status
from app.core.permissions import full_permissions
from app.core.security import create_access_token, hash_password, verify_password
from app.models import AuditLog, Tenant, User
from app.models.enums import BranchScope, UserRole
from app.schemas.auth import Token
from app.schemas.tenant import TenantOut
from app.schemas.user import ChangePasswordIn, UserRead

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])


class MeOut(UserRead):
    """EthioPost UserRead plus DFS fields."""

    full_name: str
    region_id: uuid.UUID | None = None  # set only when there is exactly one region
    region_name: str | None = None
    region_names: list[str] = []
    tenant: TenantOut | None = None
    permissions: dict[str, list[str]] = {}


class LoginOut(Token):
    expires_in: int | None = None
    user: MeOut | None = None


def build_user_out(user: User, db: DbSession) -> MeOut:
    tenant = db.get(Tenant, user.tenant_id) if user.tenant_id else None
    regions = user.regions if user.branch_scope == BranchScope.REGION else []
    only_region = regions[0] if len(regions) == 1 else None

    base = UserRead.model_validate(user, from_attributes=True).model_dump()
    base.update({
        "full_name": user.name,
        "region_id": only_region.id if only_region else None,
        "region_name": only_region.name if only_region else None,
        "region_names": [region.name for region in regions],
        "tenant": TenantOut.model_validate(tenant, from_attributes=True) if tenant else None,
        "permissions": (
            full_permissions()
            if user.role == UserRole.PLATFORM_ADMIN
            else (user.permissions or {})
        ),
    })
    return MeOut(**base)


def _find_user(db: DbSession, identity: str) -> User | None:
    identity = identity.strip().lower()
    return db.scalar(
        select(User).where(
            User.deleted_at.is_(None),
            or_(
                func.lower(User.email) == identity,
                func.lower(User.username) == identity,
            ),
        )
    )


async def _json_body(request: Request) -> dict:
    if "application/json" not in request.headers.get("content-type", ""):
        return {}
    try:
        body = await request.json()
    except Exception:
        return {}
    return body if isinstance(body, dict) else {}


def _audit_login(db: DbSession, user: User, request: Request) -> None:
    try:
        with db.begin_nested():
            db.add(AuditLog(
                user_id=user.id,
                action=AuditAction.LOGIN,
                description="User logged in",
                ip_address=request.client.host if request.client else None,
                user_agent=request.headers.get("user-agent"),
            ))
            db.flush()
    except Exception:
        logger.exception("Failed to record login audit event")


def _expires_in(token: str) -> int | None:
    try:
        payload = jwt.decode(
            token,
            options={"verify_signature": False, "verify_exp": False, "verify_aud": False},
        )
        exp = payload.get("exp")
        return None if exp is None else max(0, int(exp - time.time()))
    except Exception:
        logger.exception("Could not calculate token expiration")
        return None


@router.post("/login", response_model=LoginOut)
async def login(
    request: Request,
    db: DbSession,
    username: Annotated[str | None, Form()] = None,
    email: Annotated[str | None, Form()] = None,
    password: Annotated[str | None, Form()] = None,
):
    body = await _json_body(request)
    identity = body.get("email") or body.get("username") or email or username or ""
    password_value = body.get("password") or password

    if not isinstance(identity, str) or not isinstance(password_value, str) or not identity or not password_value:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Username/email and password are required")

    user = _find_user(db, identity)

    if not user or not verify_password(password_value, user.hashed_password):
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Incorrect username/email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if user.status != Status.ACTIVE:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your account is inactive")

    user.last_login_at = datetime.now(timezone.utc)
    _audit_login(db, user, request)
    db.commit()
    db.refresh(user)

    access_token = create_access_token(subject=str(user.id))

    return LoginOut(
        access_token=access_token,
        token_type="bearer",
        expires_in=_expires_in(access_token),
        user=build_user_out(user, db),
    )


@router.get("/me", response_model=MeOut)
def read_me(current_user: CurrentUser, db: DbSession):
    return build_user_out(current_user, db)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(payload: ChangePasswordIn, current_user: CurrentUser, db: DbSession):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect")

    if verify_password(payload.new_password, current_user.hashed_password):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "New password must be different from the current password",
        )

    current_user.hashed_password = hash_password(payload.new_password)
    current_user.updated_by = current_user.id
    db.commit()