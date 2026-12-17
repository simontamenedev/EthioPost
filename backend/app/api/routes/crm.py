import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from fastapi import APIRouter, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.api.audit import build_stamp, is_admin
from app.api.deps import AdminUser, CurrentUser, DbSession
from app.api.utils import conflict, get_or_404
from app.core.enums import AuditAction
from app.crud import (
    action_crud, contact_crud, organization_crud, stage_history_crud, use_case_crud,
)
from app.crud.audit import record_audit
from app.models.crm import (
    WEIGHTS, CrmAction, CrmContact, CrmOrganization, CrmStage, CrmStageHistory, CrmUseCase,
    OrganizationType, PriorityTier,
)
from app.schemas.crm import (
    ActionCreate, ActionRead, ActionUpdate, Bucket, ContactCreate, ContactRead, ContactUpdate,
    CrmOverview, OrganizationCreate, OrganizationDetail, OrganizationRead, OrganizationUpdate,
    OverviewActions, OverviewTotals, RecentStageChange, StageChange, StageHistoryRead,
    TopOrganization, UseCaseCreate, UseCaseRead, UseCaseUpdate,
)

router = APIRouter(prefix="/crm", tags=["crm"])

ORG = CrmOrganization
CLOSED_STAGES = (CrmStage.REJECTED, CrmStage.POSTPONED)
LIVE_ORG = ORG.deleted_at.is_(None)
# Actions of a soft-deleted organization must not show up anywhere.
LIVE_ORG_ACTION = CrmAction.organization_id.in_(select(ORG.id).where(LIVE_ORG))


# ───────────────────────── helpers ─────────────────────────
def _resolve_use_cases(db, ids: list[uuid.UUID]) -> list[CrmUseCase]:
    ids = list(set(ids))
    if not ids:
        return []
    found = use_case_crud.get_multi(db, CrmUseCase.id.in_(ids), skip=0, limit=len(ids))
    if len(found) != len(ids):
        raise conflict("One or more use cases do not exist")
    return found


def _scoring(current: dict, changes: dict) -> dict:
    """weighted_score (and tier, once all five scores exist) for the values after the change.
    Same rule as CrmOrganization.recalculate(), but computed before the write so it is one commit."""
    merged = {**current, **changes}
    if any(merged.get(f) is None for f in WEIGHTS):
        return {"weighted_score": None}  # a manually chosen tier is kept
    total = sum(merged[f] * w for f, w in WEIGHTS.items())
    tier = (PriorityTier.TIER_1 if total >= 4
            else PriorityTier.TIER_2 if total >= Decimal("2.5")
            else PriorityTier.TIER_3)
    return {"weighted_score": total.quantize(Decimal("0.01"), ROUND_HALF_UP), "tier": tier}


def _stage_row(org_id, from_stage, to_stage, actor_id) -> CrmStageHistory:
    return CrmStageHistory(
        organization_id=org_id, from_stage=from_stage, to_stage=to_stage,
        created_by=actor_id, updated_by=actor_id,
    )


def _check_contact(db, contact_id: uuid.UUID | None, organization_id: uuid.UUID) -> None:
    if not contact_id:
        return
    contact = get_or_404(contact_crud, db, contact_id, "Contact")
    if contact.organization_id != organization_id:
        raise conflict("Contact belongs to a different organization")


# ───────────────────────── organizations ─────────────────────────
@router.get("/organizations", response_model=list[OrganizationRead])
def list_organizations(
    db: DbSession,
    _: CurrentUser,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    stage: CrmStage | None = None,
    tier: PriorityTier | None = None,
    org_type: OrganizationType | None = None,
    owner_id: uuid.UUID | None = None,
    use_case_id: uuid.UUID | None = None,
    q: str | None = Query(None, description="Search by name"),
) -> list[CrmOrganization]:
    conditions = []
    if stage:
        conditions.append(ORG.stage == stage)
    if tier:
        conditions.append(ORG.tier == tier)
    if org_type:
        conditions.append(ORG.org_type == org_type)
    if owner_id:
        conditions.append(ORG.owner_id == owner_id)
    if use_case_id:
        conditions.append(ORG.use_cases.any(CrmUseCase.id == use_case_id))
    if q:
        conditions.append(ORG.name.ilike(f"%{q}%"))
    return organization_crud.get_multi(
        db, *conditions, skip=skip, limit=limit,
        options=[selectinload(ORG.use_cases)], order_by=[ORG.name],
    )


@router.get("/organizations/{organization_id}", response_model=OrganizationDetail)
def get_organization(organization_id: uuid.UUID, db: DbSession, user: CurrentUser) -> OrganizationDetail:
    org = get_or_404(organization_crud, db, organization_id, "Organization")
    open_ = (CrmAction.organization_id == organization_id, CrmAction.completed_at.is_(None))
    contacts = contact_crud.get_multi(
        db, CrmContact.organization_id == organization_id, skip=0, limit=200, order_by=[CrmContact.full_name],
    )
    return OrganizationDetail.model_validate(org).model_copy(
        update={
            "contacts": [ContactRead.model_validate(c) for c in contacts],  # excludes soft-deleted
            "open_action_count": action_crud.count(db, *open_),
            "overdue_action_count": action_crud.count(db, *open_, CrmAction.due_date < date.today()),
            "audit": build_stamp(db, org) if is_admin(user) else None,
        }
    )


@router.post("/organizations", response_model=OrganizationRead, status_code=status.HTTP_201_CREATED)
def create_organization(payload: OrganizationCreate, db: DbSession, admin: AdminUser) -> CrmOrganization:
    if organization_crud.count(db, func.lower(ORG.name) == payload.name.lower()):
        raise conflict("An organization with this name already exists")
    data = payload.model_dump(exclude={"use_case_ids"})
    data.update(_scoring({}, data))
    data["use_cases"] = _resolve_use_cases(db, payload.use_case_ids)
    # The first history row is saved in the same commit as the organization.
    data["stage_history"] = [_stage_row(None, None, payload.stage, admin.id)]
    return organization_crud.create(db, data, actor_id=admin.id)


@router.patch("/organizations/{organization_id}", response_model=OrganizationRead)
def update_organization(
    organization_id: uuid.UUID, payload: OrganizationUpdate, db: DbSession, admin: AdminUser
) -> CrmOrganization:
    org = get_or_404(organization_crud, db, organization_id, "Organization")
    data = payload.model_dump(exclude_unset=True, exclude={"use_case_ids"})
    name = data.get("name")
    if name and organization_crud.count(
        db, func.lower(ORG.name) == name.lower(), ORG.id != organization_id
    ):
        raise conflict("An organization with this name already exists")

    if any(f in data for f in WEIGHTS):
        data.update(_scoring({f: getattr(org, f) for f in WEIGHTS}, data))
    use_cases = _resolve_use_cases(db, payload.use_case_ids) if payload.use_case_ids is not None else None

    org = organization_crud.update(db, org, data, actor_id=admin.id)

    if use_cases is not None and {u.id for u in use_cases} != {u.id for u in org.use_cases}:
        # Set outside CRUDBase.update: its audit values must be JSON-safe, and ORM objects are not.
        org.use_cases = use_cases
        record_audit(
            db, action=AuditAction.UPDATE, obj=org, actor_id=admin.id,
            new_values={"use_case_ids": sorted(str(u.id) for u in use_cases)},
        )
        db.commit()
        db.refresh(org)
    return org


@router.post("/organizations/{organization_id}/stage", response_model=OrganizationRead)
def change_stage(
    organization_id: uuid.UUID, payload: StageChange, db: DbSession, admin: AdminUser
) -> CrmOrganization:
    org = get_or_404(organization_crud, db, organization_id, "Organization")
    if org.stage == payload.to_stage:
        raise conflict("Organization is already in this stage")
    # Added first, so update()'s commit saves the stage and its history row together.
    db.add(_stage_row(org.id, org.stage, payload.to_stage, admin.id))
    return organization_crud.update(db, org, {"stage": payload.to_stage}, actor_id=admin.id)


@router.get("/organizations/{organization_id}/history", response_model=list[StageHistoryRead])
def stage_history(organization_id: uuid.UUID, db: DbSession, _: CurrentUser) -> list[CrmStageHistory]:
    get_or_404(organization_crud, db, organization_id, "Organization")
    return stage_history_crud.get_multi(
        db, CrmStageHistory.organization_id == organization_id, skip=0, limit=200,
    )  # newest first (CRUDBase default)


@router.delete("/organizations/{organization_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_organization(organization_id: uuid.UUID, db: DbSession, admin: AdminUser) -> None:
    org = get_or_404(organization_crud, db, organization_id, "Organization")
    organization_crud.soft_delete(db, org, actor_id=admin.id)


# ───────────────────────── contacts ─────────────────────────
@router.get("/organizations/{organization_id}/contacts", response_model=list[ContactRead])
def list_contacts(organization_id: uuid.UUID, db: DbSession, _: CurrentUser) -> list[CrmContact]:
    get_or_404(organization_crud, db, organization_id, "Organization")
    return contact_crud.get_multi(
        db, CrmContact.organization_id == organization_id, skip=0, limit=200, order_by=[CrmContact.full_name],
    )


@router.post(
    "/organizations/{organization_id}/contacts",
    response_model=ContactRead, status_code=status.HTTP_201_CREATED,
)
def create_contact(
    organization_id: uuid.UUID, payload: ContactCreate, db: DbSession, admin: AdminUser
) -> CrmContact:
    get_or_404(organization_crud, db, organization_id, "Organization")
    return contact_crud.create(db, {**payload.model_dump(), "organization_id": organization_id}, actor_id=admin.id)


@router.patch("/contacts/{contact_id}", response_model=ContactRead)
def update_contact(contact_id: uuid.UUID, payload: ContactUpdate, db: DbSession, admin: AdminUser) -> CrmContact:
    contact = get_or_404(contact_crud, db, contact_id, "Contact")
    return contact_crud.update(db, contact, payload.model_dump(exclude_unset=True), actor_id=admin.id)


@router.delete("/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact(contact_id: uuid.UUID, db: DbSession, admin: AdminUser) -> None:
    contact = get_or_404(contact_crud, db, contact_id, "Contact")
    contact_crud.soft_delete(db, contact, actor_id=admin.id)


# ───────────────────────── actions ─────────────────────────
@router.get("/actions", response_model=list[ActionRead])
def list_actions(
    db: DbSession,
    _: CurrentUser,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    organization_id: uuid.UUID | None = None,
    assigned_to_id: uuid.UUID | None = None,
    completed: bool | None = Query(None, description="true = done, false = open"),
    overdue: bool = Query(False, description="Open actions past their due date"),
    due_before: date | None = None,
) -> list[CrmAction]:
    conditions = [LIVE_ORG_ACTION]
    if organization_id:
        conditions.append(CrmAction.organization_id == organization_id)
    if assigned_to_id:
        conditions.append(CrmAction.assigned_to_id == assigned_to_id)
    if completed is True:
        conditions.append(CrmAction.completed_at.is_not(None))
    elif completed is False or overdue:
        conditions.append(CrmAction.completed_at.is_(None))
    if overdue:
        conditions.append(CrmAction.due_date < date.today())
    if due_before:
        conditions.append(CrmAction.due_date <= due_before)
    return action_crud.get_multi(
        db, *conditions, skip=skip, limit=limit,
        order_by=[CrmAction.due_date.asc().nulls_last(), CrmAction.created_at.desc()],
    )


@router.post("/actions", response_model=ActionRead, status_code=status.HTTP_201_CREATED)
def create_action(payload: ActionCreate, db: DbSession, admin: AdminUser) -> CrmAction:
    get_or_404(organization_crud, db, payload.organization_id, "Organization")
    _check_contact(db, payload.contact_id, payload.organization_id)
    return action_crud.create(db, payload.model_dump(), actor_id=admin.id)


@router.patch("/actions/{action_id}", response_model=ActionRead)
def update_action(action_id: uuid.UUID, payload: ActionUpdate, db: DbSession, admin: AdminUser) -> CrmAction:
    action = get_or_404(action_crud, db, action_id, "Action")
    data = payload.model_dump(exclude_unset=True)
    _check_contact(db, data.get("contact_id"), action.organization_id)
    return action_crud.update(db, action, data, actor_id=admin.id)


@router.post("/actions/{action_id}/complete", response_model=ActionRead)
def complete_action(action_id: uuid.UUID, db: DbSession, admin: AdminUser) -> CrmAction:
    action = get_or_404(action_crud, db, action_id, "Action")
    if action.completed_at:
        raise conflict("Action is already completed")
    return action_crud.update(db, action, {"completed_at": datetime.now(UTC)}, actor_id=admin.id)


@router.post("/actions/{action_id}/reopen", response_model=ActionRead)
def reopen_action(action_id: uuid.UUID, db: DbSession, admin: AdminUser) -> CrmAction:
    action = get_or_404(action_crud, db, action_id, "Action")
    if not action.completed_at:
        raise conflict("Action is not completed")
    return action_crud.update(db, action, {"completed_at": None}, actor_id=admin.id)


@router.delete("/actions/{action_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_action(action_id: uuid.UUID, db: DbSession, admin: AdminUser) -> None:
    action = get_or_404(action_crud, db, action_id, "Action")
    action_crud.soft_delete(db, action, actor_id=admin.id)


# ───────────────────────── use cases ─────────────────────────
@router.get("/use-cases", response_model=list[UseCaseRead])
def list_use_cases(
    db: DbSession, _: CurrentUser,
    skip: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=200),
    q: str | None = None,
) -> list[CrmUseCase]:
    conditions = [CrmUseCase.name.ilike(f"%{q}%")] if q else []
    return use_case_crud.get_multi(db, *conditions, skip=skip, limit=limit, order_by=[CrmUseCase.name])


@router.post("/use-cases", response_model=UseCaseRead, status_code=status.HTTP_201_CREATED)
def create_use_case(payload: UseCaseCreate, db: DbSession, admin: AdminUser) -> CrmUseCase:
    if use_case_crud.count(db, func.lower(CrmUseCase.name) == payload.name.lower()):
        raise conflict("A use case with this name already exists")
    return use_case_crud.create(db, payload.model_dump(), actor_id=admin.id)


@router.patch("/use-cases/{use_case_id}", response_model=UseCaseRead)
def update_use_case(use_case_id: uuid.UUID, payload: UseCaseUpdate, db: DbSession, admin: AdminUser) -> CrmUseCase:
    use_case = get_or_404(use_case_crud, db, use_case_id, "Use case")
    data = payload.model_dump(exclude_unset=True)
    name = data.get("name")
    if name and use_case_crud.count(db, func.lower(CrmUseCase.name) == name.lower(), CrmUseCase.id != use_case_id):
        raise conflict("A use case with this name already exists")
    return use_case_crud.update(db, use_case, data, actor_id=admin.id)


@router.delete("/use-cases/{use_case_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_use_case(use_case_id: uuid.UUID, db: DbSession, admin: AdminUser) -> None:
    use_case = get_or_404(use_case_crud, db, use_case_id, "Use case")
    if organization_crud.count(db, ORG.use_cases.any(CrmUseCase.id == use_case_id)):
        raise conflict("Use case is still linked to organizations; unlink it first")
    use_case_crud.soft_delete(db, use_case, actor_id=admin.id)


# ───────────────────────── dashboard overview ─────────────────────────
def _buckets(db, column, order: list | None = None) -> list[Bucket]:
    rows = db.execute(
        select(column, func.count(ORG.id), func.coalesce(func.sum(ORG.annual_value_etb), 0))
        .where(LIVE_ORG)
        .group_by(column)
    ).all()
    found = {(k.value if k is not None else None): (n, Decimal(v)) for k, n, v in rows}
    if order:  # every enum member in funnel order, zeros included
        keys = [m.value for m in order] + [k for k in found if k not in {m.value for m in order}]
    else:
        keys = sorted(found, key=lambda k: (k is None, -found[k][0]))
    zero = (0, Decimal(0))
    return [Bucket(key=k, count=found.get(k, zero)[0], value_etb=found.get(k, zero)[1]) for k in keys]


@router.get("/overview", response_model=CrmOverview)
def overview(db: DbSession, _: CurrentUser) -> CrmOverview:
    """One call that feeds every dashboard widget. Split into smaller endpoints later if needed."""
    today = date.today()
    now = datetime.now(UTC)

    pipeline, weighted = db.execute(
        select(
            func.coalesce(func.sum(ORG.annual_value_etb), 0),
            func.coalesce(func.sum(ORG.annual_value_etb * ORG.success_probability / 100), 0),
        ).where(LIVE_ORG, ORG.stage.not_in(CLOSED_STAGES))
    ).one()

    open_ = CrmAction.completed_at.is_(None)
    actions = OverviewActions(
        open=action_crud.count(db, LIVE_ORG_ACTION, open_),
        overdue=action_crud.count(db, LIVE_ORG_ACTION, open_, CrmAction.due_date < today),
        due_next_7_days=action_crud.count(
            db, LIVE_ORG_ACTION, open_, CrmAction.due_date >= today, CrmAction.due_date <= today + timedelta(days=7)
        ),
        completed_last_30_days=action_crud.count(
            db, LIVE_ORG_ACTION, CrmAction.completed_at >= now - timedelta(days=30)
        ),
    )

    top = db.scalars(
        select(ORG).where(LIVE_ORG, ORG.weighted_score.is_not(None), ORG.stage.not_in(CLOSED_STAGES))
        .order_by(ORG.weighted_score.desc(), ORG.annual_value_etb.desc().nulls_last()).limit(5)
    ).all()

    recent = db.execute(
        select(CrmStageHistory, ORG.name)
        .join(ORG, ORG.id == CrmStageHistory.organization_id)
        .where(CrmStageHistory.deleted_at.is_(None), LIVE_ORG)
        .order_by(CrmStageHistory.created_at.desc()).limit(10)
    ).all()

    return CrmOverview(
        totals=OverviewTotals(
            organizations=organization_crud.count(db),
            pipeline_value_etb=Decimal(pipeline),
            weighted_pipeline_etb=Decimal(weighted),
            operating=organization_crud.count(db, ORG.stage == CrmStage.OPERATING),
            agreements_signed=organization_crud.count(db, ORG.stage == CrmStage.AGREEMENT_SIGNED),
        ),
        by_stage=_buckets(db, ORG.stage, order=list(CrmStage)),
        by_tier=_buckets(db, ORG.tier, order=list(PriorityTier)),
        by_type=_buckets(db, ORG.org_type),
        actions=actions,
        top_organizations=[TopOrganization.model_validate(o) for o in top],
        recent_stage_changes=[
            RecentStageChange(
                organization_id=h.organization_id, organization_name=name,
                from_stage=h.from_stage, to_stage=h.to_stage, changed_at=h.created_at,
            )
            for h, name in recent
        ],
    )