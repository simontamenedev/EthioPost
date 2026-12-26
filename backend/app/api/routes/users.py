"""app/api/routes/users.py"""
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from sqlalchemy import select

from app.api.audit_ctx import bind_audit_context
from app.api.deps import DB
from app.api.perm import require_permission
from app.api.utils import bad_request
from app.core.enums import Status
from app.core.security import hash_password
from app.crud import user_crud
from app.models import AuditLog, Region, User
from app.models.enums import UserRole
from app.schemas.user import UserCreate, UserRead, UserUpdate
from app.services import user_access as access

router = APIRouter(prefix="/users", tags=["users"], dependencies=[Depends(bind_audit_context)])

Viewer = Annotated[User, Depends(require_permission("users", "view"))]
Creator = Annotated[User, Depends(require_permission("users", "create"))]
Editor = Annotated[User, Depends(require_permission("users", "update"))]
Deleter = Annotated[User, Depends(require_permission("users", "delete"))]
Auditor = Annotated[User, Depends(require_permission("audit_logs", "view"))]


@router.get("", response_model=list[UserRead])
def list_users(
    db: DB,
    actor: Viewer,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    role: UserRole | None = None,
    status_: Status | None = Query(None, alias="status"),
    q: str | None = Query(None, description="Search name, username or email"),
) -> list[User]:
    conditions = []
    if not access.is_platform(actor):
        conditions.append(User.tenant_id == actor.tenant_id)
    if role:
        conditions.append(User.role == role)
    if status_:
        conditions.append(User.status == status_)
    if q:
        like = f"%{q}%"
        conditions.append(User.name.ilike(like) | User.username.ilike(like) | User.email.ilike(like))
    return user_crud.get_multi(db, *conditions, skip=skip, limit=limit)


# Must stay above "/{user_id}", or "branch-tree" is read as a user id.
@router.get("/branch-tree")
def branch_tree(db: DB, actor: Viewer, tenant_id: uuid.UUID | None = None) -> list[dict]:
    """Regions, each with its branches, for the access picker."""
    if not access.is_platform(actor):
        tenant_id = actor.tenant_id
    regions = db.scalars(select(Region).where(Region.deleted_at.is_(None)).order_by(Region.name))
    nodes = {r.id: {"id": str(r.id), "name": r.name, "branches": []} for r in regions}
    other = {"id": None, "name": "No region", "branches": []}
    for branch in db.scalars(access.branch_query(tenant_id)):
        node = nodes.get(getattr(branch, "region_id", None), other)
        node["branches"].append({"id": str(branch.id), "name": branch.name})
    result = [*nodes.values(), *([other] if other["branches"] else [])]
    for node in result:
        node["branches"].sort(key=lambda b: b["name"])
    return result


@router.get("/{user_id}/activity")
def user_activity(
    user_id: uuid.UUID, db: DB, actor: Auditor,
    skip: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100),
) -> list[dict]:
    """Audit entries for actions this user performed, newest first."""
    access.get_visible_user(db, user_id, actor)
    rows = db.scalars(
        select(AuditLog).where(AuditLog.user_id == user_id)
        .order_by(AuditLog.created_at.desc()).offset(skip).limit(limit)
    )
    return [
        {
            "id": str(row.id),
            "action": getattr(row.action, "value", row.action),
            "description": getattr(row, "description", None),
            "ip_address": str(row.ip_address) if getattr(row, "ip_address", None) else None,
            "created_at": row.created_at,
        }
        for row in rows
    ]


@router.get("/{user_id}", response_model=UserRead)
def get_user(user_id: uuid.UUID, db: DB, actor: Viewer) -> User:
    return access.get_visible_user(db, user_id, actor)


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(payload: UserCreate, db: DB, actor: Creator) -> User:
    access.assert_can_assign_role(actor, payload.role)

    if access.is_platform(actor):
        tenant_id = payload.tenant_id
    else:
        tenant_id = actor.tenant_id  # never trust the client's tenant_id
    tenant_id, branch_scope = access.apply_role_rules(payload.role, tenant_id, payload.branch_scope)

    data = payload.model_dump(exclude={"password", "tenant_id", "branch_scope", "region_ids", "branch_ids"})
    data.update(access.resolve_scope(
        db, actor, tenant_id, payload.role, branch_scope, payload.region_ids, payload.branch_ids,
    ))
    data["tenant_id"] = tenant_id
    data["permissions"] = access.role_permissions(actor, payload.role)
    data["hashed_password"] = hash_password(payload.password)
    return user_crud.create(db, data, actor_id=actor.id)


@router.patch("/{user_id}", response_model=UserRead)
def update_user(user_id: uuid.UUID, payload: UserUpdate, db: DB, actor: Editor) -> User:
    user = access.get_visible_user(db, user_id, actor)
    access.assert_can_manage(actor, user)

    data = payload.model_dump(
        exclude_unset=True, exclude_none=True,
        exclude={"password", "tenant_id", "branch_scope", "region_ids", "branch_ids"},
    )
    role = payload.role or user.role
    role_changed = role != user.role

    scope = payload.branch_scope or user.branch_scope
    region_ids = payload.region_ids if payload.region_ids is not None else user.region_ids
    branch_ids = payload.branch_ids if payload.branch_ids is not None else user.branch_ids
    tenant_id = user.tenant_id
    if "tenant_id" in payload.model_fields_set and payload.tenant_id != user.tenant_id:
        if not access.is_platform(actor):
            raise access.forbidden("Only platform admins can change the organization")
        tenant_id = payload.tenant_id
    tenant_id, scope = access.apply_role_rules(role, tenant_id, scope)
    org_changed = tenant_id != user.tenant_id

    # The edit form resends every field, so compare values, not just presence.
    scope_changed = (
        org_changed
        or scope != user.branch_scope
        or set(region_ids) != set(user.region_ids)
        or set(branch_ids) != set(user.branch_ids)
    )

    if user.id == actor.id and (role_changed or scope_changed):
        raise access.forbidden("You cannot change your own role or branch access")

    if role_changed:
        access.assert_can_assign_role(actor, role)
        data["permissions"] = access.role_permissions(actor, role)  # new role, new defaults

    if role_changed or scope_changed:
        data.update(access.resolve_scope(db, actor, tenant_id, role, scope, region_ids, branch_ids, user.branch_links))

    if org_changed:
        data["tenant_id"] = tenant_id
    if payload.password:
        data["hashed_password"] = hash_password(payload.password)
    return user_crud.update(db, user, data, actor_id=actor.id)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: uuid.UUID, db: DB, actor: Deleter) -> None:
    if user_id == actor.id:
        raise bad_request("You cannot delete your own account")
    user = access.get_visible_user(db, user_id, actor)
    access.assert_can_manage(actor, user)
    user_crud.soft_delete(db, user, actor_id=actor.id)