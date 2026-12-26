"""app/api/routes/branches.py: list, detail, create, update, delete, history."""
import math
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func, or_, select

from app.api.audit_ctx import bind_audit_context
from app.api.common import history_for
from app.api.deps import DbSession, require_roles
from app.api.perm import require_permission
from app.api.utils import conflict, get_or_404
from app.core.enums import Status, UserRole
from app.crud import agent_crud, branch_crud
from app.models import Agent, Branch, Region, Tenant, User
from app.schemas.branch_schemas import BranchCreate, BranchDetail, BranchOut, BranchUpdate
from app.schemas.common import HistoryItem
from typing import Annotated
from fastapi import Depends
from app.api.audit_ctx import bind_audit_context
from app.api.perm import require_permission
from app.models import User

router = APIRouter(prefix="/branches", tags=["branches"], dependencies=[Depends(bind_audit_context)])

CanView = Annotated[User, Depends(require_permission("branches", "view"))]
CanCreate = Annotated[User, Depends(require_permission("branches", "create"))]
CanUpdate = Annotated[User, Depends(require_permission("branches", "update"))]
CanDelete = Annotated[User, Depends(require_permission("branches", "delete"))]

ADMIN_ROLES = (UserRole.ADMIN, UserRole.PLATFORM_ADMIN, UserRole.TENANT_ADMIN)
BranchAdmin = Annotated[User, Depends(require_roles(*ADMIN_ROLES))]
CanSeeAudit = Annotated[User, Depends(require_permission("audit_logs", "view"))]

SORTABLE = {
    "name": Branch.name,
    "code": Branch.code,
    "phone": Branch.phone,
    "region_name": Region.name,
    "tenant_name": Tenant.name,
    "is_active": Branch.status,
    "created_at": Branch.created_at,
}


class BranchPage(BaseModel):
    items: list[BranchOut]
    total: int
    page: int
    page_size: int
    pages: int


def _invalid(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, message)


def _base(user: User):
    """Branches this user is allowed to see, with region and organization names."""
    stmt = (
        select(Branch, Region.name, Tenant.name)
        .outerjoin(Region, Region.id == Branch.region_id)
        .outerjoin(Tenant, Tenant.id == Branch.tenant_id)
        .where(Branch.deleted_at.is_(None))
    )
    if user.role != UserRole.PLATFORM_ADMIN:
        stmt = stmt.where(Branch.tenant_id == user.tenant_id)
    return stmt


def _out(row, cls=BranchOut):
    branch, region_name, tenant_name = row
    data = {f: getattr(branch, f) for f in cls.model_fields if hasattr(branch, f)}
    data.update(
        region_name=region_name or "",
        tenant_name=tenant_name or "",
        code=branch.code or "",
        default_zoom=branch.default_zoom or 14,
        is_active=branch.status == Status.ACTIVE,
        disbursement_count=0,  # no disbursements table linked to branches yet
    )
    return cls.model_validate(data)


def _fetch(db: DbSession, branch_id: uuid.UUID, user: User):
    """404 for another organization's branch, so its existence is not revealed."""
    row = db.execute(_base(user).where(Branch.id == branch_id)).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Branch not found")
    return row


def _ensure_region(db: DbSession, region_id: uuid.UUID) -> None:
    if db.get(Region, region_id) is None:
        raise _invalid("Choose a valid region (region_id)")


def _ensure_code_free(db: DbSession, code: str) -> None:
    if db.scalar(select(Branch.id).where(Branch.code == code, Branch.deleted_at.is_(None))):
        raise conflict("A branch with this code already exists")


def _to_model(data: dict) -> dict:
    """The table stores `status`; the API speaks `is_active`."""
    if "is_active" in data:
        data["status"] = Status.ACTIVE if data.pop("is_active") else Status.INACTIVE
    return data


@router.get("", response_model=BranchPage)
def list_branches(
    db: DbSession,
    user: CanView,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=1000),
    q: str | None = None,
    sort: str | None = None,
    region_id: list[uuid.UUID] | None = Query(None),
    tenant_name: list[str] | None = Query(None),
    is_active: bool | None = None,
) -> BranchPage:
    stmt = _base(user)
    if q and q.strip():
        term = q.strip()
        columns = (Branch.name, Branch.code, Branch.name_am, Branch.address, Region.name)
        stmt = stmt.where(or_(*(c.icontains(term, autoescape=True) for c in columns)))
    if region_id:
        stmt = stmt.where(Branch.region_id.in_(region_id))
    if tenant_name:
        stmt = stmt.where(Tenant.name.in_(tenant_name))
    if is_active is not None:
        stmt = stmt.where(Branch.status == (Status.ACTIVE if is_active else Status.INACTIVE))

    total = db.scalar(select(func.count()).select_from(stmt.subquery()))

    # accepts "name", "-name", "name:asc" and "name:desc"
    key, _, direction = (sort or "name").partition(":")
    descending = key.startswith("-") or direction == "desc"
    column = SORTABLE.get(key.lstrip("-"), Branch.name)
    stmt = stmt.order_by(column.desc() if descending else column.asc(), Branch.id)

    rows = db.execute(stmt.offset((page - 1) * page_size).limit(page_size)).all()
    return BranchPage(
        items=[_out(r) for r in rows],
        total=total,
        page=page,
        page_size=page_size,
        pages=math.ceil(total / page_size),
    )


@router.get("/{branch_id}", response_model=BranchDetail)
def get_branch(branch_id: uuid.UUID, db: DbSession, user: CanView) -> BranchDetail:
    return _out(_fetch(db, branch_id, user), BranchDetail)


@router.post("", response_model=BranchOut, status_code=status.HTTP_201_CREATED)
def create_branch(body: BranchCreate, db: DbSession, admin: CanCreate) -> BranchOut:
    data = body.model_dump()
    if admin.role != UserRole.PLATFORM_ADMIN:
        data["tenant_id"] = admin.tenant_id
    if data["tenant_id"] is None or db.get(Tenant, data["tenant_id"]) is None:
        raise _invalid("Choose a valid organization (tenant_id)")
    _ensure_region(db, body.region_id)
    _ensure_code_free(db, body.code)
    branch = branch_crud.create(db, _to_model(data), actor_id=admin.id)
    return _out(_fetch(db, branch.id, admin))


@router.put("/{branch_id}", response_model=BranchOut)
@router.patch("/{branch_id}", response_model=BranchOut)
def update_branch(
    branch_id: uuid.UUID, body: BranchUpdate, db: DbSession, admin: CanUpdate
) -> BranchOut:
    branch = _fetch(db, branch_id, admin)[0]
    if body.region_id != branch.region_id:
        _ensure_region(db, body.region_id)
    if body.code != branch.code:
        _ensure_code_free(db, body.code)
    # only what was sent, so fields the form doesn't have (boundary etc.) are not wiped
    data = _to_model(body.model_dump(exclude_unset=True))
    branch_crud.update(db, branch, data, actor_id=admin.id)
    return _out(_fetch(db, branch_id, admin))


@router.delete("/{branch_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_branch(branch_id: uuid.UUID, db: DbSession, admin: CanDelete) -> None:
    branch = get_or_404(branch_crud, db, _fetch(db, branch_id, admin)[0].id, "Branch")
    if agent_crud.count(db, Agent.branch_id == branch_id):
        raise conflict("Branch still has agents; delete or move them first")
    branch_crud.soft_delete(db, branch, actor_id=admin.id)


@router.get("/{branch_id}/history", response_model=list[HistoryItem])
def branch_history(branch_id: uuid.UUID, db: DbSession, user: CanSeeAudit):
    _fetch(db, branch_id, user)  # 404 for branches this user can't see
    return history_for(db, "Branch", branch_id)