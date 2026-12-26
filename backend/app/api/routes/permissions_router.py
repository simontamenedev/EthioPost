"""app/api/routes/permissions.py"""
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.api.audit_ctx import bind_audit_context
from app.api.deps import DB, CurrentUser
from app.api.perm import require_permission
from app.core.enums import UserRole
from app.core.permissions import GLOBAL_MODULES, MODULES, Permissions, default_permissions, validate_permissions
from app.models import User
from app.services import user_access as access

router = APIRouter(tags=["permissions"], dependencies=[Depends(bind_audit_context)])

Editor = Annotated[User, Depends(require_permission("users", "update"))]

ROLE_INFO = {
    UserRole.PLATFORM_ADMIN: ("Platform admin", "Runs the platform: every organization, region and user."),
    UserRole.TENANT_ADMIN: ("Organization admin", "Manages one organization: its users, data and branding."),
    UserRole.FUND_MANAGER: ("Fund manager", "Records donors, contributions, allocations and disbursements."),
    UserRole.FIELD_OFFICER: ("Field officer", "Registers beneficiaries and sees programs and payouts in one region."),
    UserRole.AUDITOR: ("Auditor", "Read-only access to work data, users and the audit trail."),
    UserRole.USER: ("User", "Basic read-only access."),
}


class PermissionsBody(BaseModel):
    permissions: Permissions


@router.get("/permissions/catalog")
def catalog(_: CurrentUser) -> dict[str, list[str]]:
    return {m: list(a) for m, a in MODULES.items()}


@router.get("/roles")
def roles(actor: CurrentUser) -> list[dict]:
    def assignable(role: UserRole) -> bool:
        if access.is_platform(actor):
            return True
        if role == UserRole.PLATFORM_ADMIN:
            return False
        return role != UserRole.TENANT_ADMIN or actor.role == UserRole.TENANT_ADMIN

    return [
        {"role": r.value, "label": label, "description": desc,
         "assignable": assignable(r), "permissions": default_permissions(r)}
        for r, (label, desc) in ROLE_INFO.items()
    ]


def _editable(db, user_id: uuid.UUID, actor: User) -> User:
    target = access.get_visible_user(db, user_id, actor)
    if access.is_platform(target):
        raise access.forbidden("Platform admin permissions are fixed")
    if target.id == actor.id:
        raise access.forbidden("You cannot change your own permissions")
    access.assert_can_manage(actor, target)
    return target


@router.put("/users/{user_id}/permissions", response_model=PermissionsBody)
def set_permissions(user_id: uuid.UUID, body: PermissionsBody, db: DB, actor: Editor):
    target = _editable(db, user_id, actor)
    try:
        clean = validate_permissions(body.permissions)
    except ValueError as e:
        raise access.invalid(str(e))
    for module, actions in clean.items():
        if module in GLOBAL_MODULES and set(actions) - {"view"}:
            # has_permission() refuses these for everyone but platform admins anyway
            raise access.forbidden(f"Only platform admins can write to {module}")
        if not access.is_platform(actor) and not set(actions) <= set((actor.permissions or {}).get(module, [])):
            raise access.forbidden(f"You cannot grant rights you do not hold on {module}")
    target.permissions = clean
    target.updated_by = actor.id
    db.commit()
    return PermissionsBody(permissions=target.permissions)


@router.post("/users/{user_id}/permissions/reset", response_model=PermissionsBody)
def reset_permissions(user_id: uuid.UUID, db: DB, actor: Editor):
    target = _editable(db, user_id, actor)
    target.permissions = access.role_permissions(actor, target.role)
    target.updated_by = actor.id
    db.commit()
    return PermissionsBody(permissions=target.permissions)
