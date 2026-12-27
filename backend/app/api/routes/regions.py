import uuid
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select

from app.api.audit_ctx import bind_audit_context
from app.api.deps import DB
from app.api.perm import require_permission
from app.models import AuditLog, Program, Region, User
from app.schemas.region import (
    RegionCreate, RegionDetail, RegionHistoryItem, RegionOut, RegionUpdate,
)
from app.services.search import Page, SearchQuery, SearchSpec, apply_filters, make_page, run_search

router = APIRouter(prefix="/regions", tags=["regions"], dependencies=[Depends(bind_audit_context)])

CanView = Annotated[User, Depends(require_permission("regions", "view"))]
CanCreate = Annotated[User, Depends(require_permission("regions", "create"))]
CanUpdate = Annotated[User, Depends(require_permission("regions", "update"))]
CanDelete = Annotated[User, Depends(require_permission("regions", "delete"))]
CanSeeAudit = Annotated[User, Depends(require_permission("audit_logs", "view"))]

SPEC = SearchSpec(
    pk=Region.id,
    fields={
        "code": Region.code, "name": Region.name, "name_am": Region.name_am, "capital": Region.capital,
        "latitude": Region.latitude, "longitude": Region.longitude, "default_zoom": Region.default_zoom,
        "created_at": Region.created_at, "updated_at": Region.updated_at,
    },
    text=[Region.name, Region.name_am, Region.code, Region.capital],
    default_sort="name",
)


def _get(db, region_id: uuid.UUID) -> Region:
    region = db.scalar(select(Region).where(Region.id == region_id, Region.deleted_at.is_(None)))
    if region is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Region not found")
    return region


def _count_programs(db, region_id: uuid.UUID, tenant_id: uuid.UUID | None = None) -> int:
    stmt = select(func.count()).select_from(Program).where(
        Program.region_id == region_id, Program.deleted_at.is_(None)
    )
    if tenant_id is not None:
        stmt = stmt.where(Program.tenant_id == tenant_id)
    return db.scalar(stmt) or 0


def _count_users(db, region_id: uuid.UUID, tenant_id: uuid.UUID | None = None) -> int:
    # a user can have several regions, so go through the relationship
    stmt = select(func.count()).select_from(User).where(
        User.regions.any(Region.id == region_id), User.deleted_at.is_(None)
    )
    if tenant_id is not None:
        stmt = stmt.where(User.tenant_id == tenant_id)
    return db.scalar(stmt) or 0


@router.get("", response_model=Page[RegionOut] | list[RegionOut])
def list_regions(request: Request, db: DB, _: CanView, sq: Annotated[SearchQuery, Depends()]):
    """Paged search ({items,total,...}) when ?page or ?page_size is sent; otherwise the full list as a plain
    array, which is what the existing dropdowns (program form, filters) expect."""
    stmt = select(Region).where(Region.deleted_at.is_(None))
    if "page" not in request.query_params and "page_size" not in request.query_params:
        return db.scalars(apply_filters(stmt, SPEC, sq).order_by(Region.name)).all()
    rows, total = run_search(db, stmt, SPEC, sq)
    return make_page([RegionOut.model_validate(r[0]) for r in rows], total, sq)


@router.get("/{region_id}", response_model=RegionDetail)
def get_region(region_id: uuid.UUID, db: DB, user: CanView):
    region = _get(db, region_id)
    # counts are limited to the caller's tenant (no cross-tenant leaks)
    return RegionDetail(
        **RegionOut.model_validate(region).model_dump(),
        program_count=_count_programs(db, region.id, user.tenant_id),
        user_count=_count_users(db, region.id, user.tenant_id),
    )


@router.post("", response_model=RegionOut, status_code=status.HTTP_201_CREATED)
def create_region(body: RegionCreate, db: DB, user: CanCreate):
    data = body.model_dump()
    data["code"] = code = body.code.upper()
    if db.scalar(select(Region.id).where(Region.code == code, Region.deleted_at.is_(None))):
        raise HTTPException(status.HTTP_409_CONFLICT, "A region with this code already exists")
    region = Region(**data, created_by=user.id)
    db.add(region)
    db.commit()  # audit row (CREATE) is written in this same transaction
    db.refresh(region)
    return region


@router.put("/{region_id}", response_model=RegionOut)
def update_region(region_id: uuid.UUID, body: RegionUpdate, db: DB, user: CanUpdate):
    region = _get(db, region_id)
    for key, value in body.model_dump().items():
        setattr(region, key, value)
    region.updated_by = user.id
    db.commit()  # audit row (UPDATE, old/new diff) written automatically
    db.refresh(region)
    return region


@router.delete("/{region_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_region(region_id: uuid.UUID, db: DB, user: CanDelete):
    region = _get(db, region_id)
    # usage by ANY tenant blocks deletion
    if _count_programs(db, region.id) or _count_users(db, region.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Region is used by programs or users and cannot be deleted")
    region.deleted_at = datetime.now(timezone.utc)
    region.updated_by = user.id
    db.commit()  # audit row (DELETE) written automatically


@router.get("/{region_id}/history", response_model=list[RegionHistoryItem])
def region_history(region_id: uuid.UUID, db: DB, user: CanSeeAudit):
    if user.tenant_id is not None:  # regions are platform data; their edit trail is too
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only platform staff can view region history")
    _get(db, region_id)
    rows = db.scalars(
        select(AuditLog).where(AuditLog.model_name == "Region", AuditLog.record_id == region_id)
        .order_by(AuditLog.created_at.desc()).limit(100)
    ).all()
    return [
        RegionHistoryItem(
            id=r.id, action=getattr(r.action, "value", str(r.action)),
            user_name=r.user.name if r.user else None,
            created_at=r.created_at, old_values=r.old_values, new_values=r.new_values,
        ) for r in rows
    ]