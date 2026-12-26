import uuid

from sqlalchemy import Select, false

from app.models.user import User
from app.models.enums import BRANCH_ROLES, BranchScope, UserRole
from app.models.region import Region  # adjust to your path
from app.models.branch import Branch  # adjust to your path

# reference data with no tenant owner
SHARED_MODELS = (Region, Branch)


def _apply_tenant(stmt: Select, model, tenant_id: uuid.UUID) -> Select:
    if model in SHARED_MODELS:
        return stmt
    # any other model without tenant_id raises here instead of leaking rows
    return stmt.where(model.tenant_id == tenant_id)


def region_limit(user: User) -> list[uuid.UUID] | None:
    """Region IDs the user is limited to, or None if not limited by region."""
    return user.region_ids if user.branch_scope == BranchScope.REGION else None


def restrict_region(stmt: Select, column, user: User, region_id: uuid.UUID | None = None) -> Select:
    """Applies the user's region limit, then the requested region (if any)."""
    allowed = region_limit(user)
    if allowed is not None:  # an empty list matches nothing
        stmt = stmt.where(column.in_(allowed))
    if region_id:
        stmt = stmt.where(column == region_id)
    return stmt


def scope(stmt: Select, model, user: User, tenant_id: uuid.UUID | None = None) -> Select:
    stmt = stmt.where(model.deleted_at.is_(None))

    if user.role == UserRole.PLATFORM_ADMIN:
        if tenant_id:
            stmt = _apply_tenant(stmt, model, tenant_id)
        return stmt

    # no organization: these roles see only what belongs to their branches
    if user.role in BRANCH_ROLES:
        if model is Branch:
            return stmt.where(Branch.id.in_(user.branch_ids))
        if model in SHARED_MODELS:
            return stmt
        if hasattr(model, "branch_id"):
            return stmt.where(model.branch_id.in_(user.branch_ids))
        return stmt.where(false())

    stmt = _apply_tenant(stmt, model, user.tenant_id)
    if hasattr(model, "region_id"):
        stmt = restrict_region(stmt, model.region_id, user)
    return stmt