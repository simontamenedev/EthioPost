"""app/services/user_access.py - who may manage whom, and which branches a user sees."""
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.enums import BRANCH_ROLES, TENANT_ROLES, BranchScope, UserRole
from app.core.permissions import default_permissions
from app.models import Branch, Region, User, UserBranch

ADMIN_ROLES = {UserRole.PLATFORM_ADMIN, UserRole.TENANT_ADMIN}


def forbidden(message: str) -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, message)


def invalid(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, message)


def is_platform(user: User) -> bool:
    return user.role == UserRole.PLATFORM_ADMIN


def apply_role_rules(
    role: UserRole, tenant_id: uuid.UUID | None, scope: BranchScope,
) -> tuple[uuid.UUID | None, BranchScope]:
    """Returns the organization and branch scope this role must have."""
    if role == UserRole.PLATFORM_ADMIN:
        return None, BranchScope.ALL
    if role in TENANT_ROLES:
        if tenant_id is None:
            raise invalid("This role needs an organization")
        return tenant_id, BranchScope.ALL
    if role in BRANCH_ROLES:
        return None, BranchScope.SELECTED  # resolve_scope requires at least one branch
    return tenant_id, scope


def get_visible_user(db: Session, user_id: uuid.UUID, actor: User) -> User:
    user = db.scalar(select(User).where(User.id == user_id, User.deleted_at.is_(None)))
    if user is None or (not is_platform(actor) and user.tenant_id != actor.tenant_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    return user


def assert_can_manage(actor: User, target: User) -> None:
    """Stops someone taking over an account more powerful than their own."""
    if is_platform(actor):
        return
    if is_platform(target) or (target.role == UserRole.TENANT_ADMIN and actor.role != UserRole.TENANT_ADMIN):
        raise forbidden("You cannot manage this user")
    held = actor.permissions or {}
    for module, actions in (target.permissions or {}).items():
        if not set(actions) <= set(held.get(module, [])):
            raise forbidden("This user has rights you do not hold")


def assert_can_assign_role(actor: User, role: UserRole) -> None:
    if is_platform(actor):
        return
    if role in BRANCH_ROLES:
        raise forbidden("Only platform admins can manage this role")
    if role == UserRole.PLATFORM_ADMIN or (role in ADMIN_ROLES and actor.role != UserRole.TENANT_ADMIN):
        raise forbidden("You cannot assign this role")


def role_permissions(actor: User, role: UserRole) -> dict[str, list[str]]:
    """Role defaults, limited to what the actor holds."""
    defaults = default_permissions(role)
    if is_platform(actor):
        return defaults
    held = actor.permissions or {}
    clipped = {m: [a for a in acts if a in held.get(m, [])] for m, acts in defaults.items()}
    return {m: a for m, a in clipped.items() if a}


def branch_query(tenant_id: uuid.UUID | None):
    """Live branches. No organization means no organization filter."""
    stmt = select(Branch).where(Branch.deleted_at.is_(None))
    if tenant_id is not None and hasattr(Branch, "tenant_id"):
        stmt = stmt.where(Branch.tenant_id == tenant_id)
    return stmt


def allowed_branch_ids(db: Session, user: User) -> set[uuid.UUID] | None:
    """None means unrestricted (platform admin). Use this to filter branch data."""
    if is_platform(user):
        return None
    if user.branch_scope == BranchScope.SELECTED:
        return set(user.branch_ids)
    stmt = branch_query(user.tenant_id)
    if user.branch_scope == BranchScope.REGION:
        if not hasattr(Branch, "region_id"):
            return set()
        stmt = stmt.where(Branch.region_id.in_(user.region_ids))
    return {branch.id for branch in db.scalars(stmt)}


def resolve_scope(
    db: Session, actor: User, tenant_id: uuid.UUID | None, role: UserRole,
    scope: BranchScope, region_ids: list[uuid.UUID], branch_ids: list[uuid.UUID],
    existing: list[UserBranch] | None = None,
) -> dict:
    """Validates the scope and returns the attributes to save."""
    if role == UserRole.PLATFORM_ADMIN:
        scope = BranchScope.ALL

    regions: list[Region] = []
    branches: list[Branch] = []
    if scope == BranchScope.REGION:
        wanted = set(region_ids)
        if not wanted:
            raise invalid("Select at least one region")
        regions = list(db.scalars(select(Region).where(Region.id.in_(wanted), Region.deleted_at.is_(None))))
        if len(regions) != len(wanted):
            raise invalid("One or more regions were not found")
    elif scope == BranchScope.SELECTED:
        wanted = set(branch_ids)
        if not wanted:
            raise invalid("Select at least one branch")
        branches = list(db.scalars(branch_query(tenant_id).where(Branch.id.in_(wanted))))
        if len(branches) != len(wanted):
            raise invalid("One or more branches were not found")

    # Nobody can grant wider access than their own.
    if role != UserRole.PLATFORM_ADMIN and not is_platform(actor) and actor.branch_scope != BranchScope.ALL:
        own_regions = (
            scope == BranchScope.REGION
            and actor.branch_scope == BranchScope.REGION
            and {r.id for r in regions} <= set(actor.region_ids)
        )
        own_branches = (
            scope == BranchScope.SELECTED
            and {b.id for b in branches} <= allowed_branch_ids(db, actor)
        )
        if not (own_regions or own_branches):
            raise forbidden("You cannot grant branch access wider than your own")

    # Reuse rows that stay, so an update never re-inserts the same user and branch.
    current = {link.branch_id: link for link in existing or []}
    links = [current.get(b.id) or UserBranch(tenant_id=tenant_id or getattr(b, "tenant_id", None), branch_id=b.id) for b in branches]
    return {"branch_scope": scope, "regions": regions, "branch_links": links}