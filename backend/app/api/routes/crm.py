import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.api.audit import build_stamp, is_admin
from app.api.deps import DbSession
from app.api.utils import conflict, get_or_404
from app.core.enums import AuditAction
from app.crud import (
    account_owner_crud, action_crud, contact_crud, organization_crud, scoring_config_crud,
    stage_history_crud, use_case_crud, workstream_crud,
)
from app.crud.audit import record_audit, snapshot
from app.models.crm import (
    DEFAULT_RULES, SCORE_FIELDS, ActionPriority, CrmAccountOwner, CrmAction, CrmContact,
    CrmOrganization, CrmScoringConfig, CrmStage, CrmStageHistory, CrmUseCase, CrmWorkstream,
    OrganizationType, PriorityTier, ScoringRules, score_and_tier,
)
from app.schemas.crm import (
    ActionCreate, ActionRead, ActionUpdate, BulkOrganizationCreate, BulkOrganizationResult,
    BulkOrganizationUpdate, Bucket, ContactCreate, ContactRead, ContactUpdate,
    CrmOverview, OrganizationCreate, OrganizationDetail, OrganizationRead, OrganizationUpdate,
    OverviewActions, OverviewTotals, OwnerCreate, OwnerRead, OwnerUpdate, RecentStageChange,
    ScoringConfigRead, ScoringConfigUpdate, StageChange, StageHistoryRead, TopOrganization,
    UseCaseCreate, UseCaseRead, UseCaseUpdate, WorkstreamCreate, WorkstreamRead, WorkstreamUpdate,
)
from typing import Annotated
from fastapi import Depends
from app.api.audit_ctx import bind_audit_context
from app.api.perm import require_permission
from app.models import User

router = APIRouter(prefix="/crm", tags=["crm"], dependencies=[Depends(bind_audit_context)])

CanView = Annotated[User, Depends(require_permission("crm", "view"))]
CanCreate = Annotated[User, Depends(require_permission("crm", "create"))]
CanUpdate = Annotated[User, Depends(require_permission("crm", "update"))]
CanDelete = Annotated[User, Depends(require_permission("crm", "delete"))]

ORG = CrmOrganization
CLOSED_STAGES = (CrmStage.REJECTED, CrmStage.POSTPONED)
LIVE_ORG = ORG.deleted_at.is_(None)
# Actions of a soft-deleted organization must not show up anywhere.
LIVE_ORG_ACTION = CrmAction.organization_id.in_(select(ORG.id).where(LIVE_ORG))
ACTION_LOADS = [selectinload(CrmAction.assigned_to), selectinload(CrmAction.workstream)]

WORKFLOW_FIELDS = ("next_action", "next_action_date", "last_contact_name")


def _pop_workflow(data: dict) -> dict:
    """Remove the workflow fields from `data` (they are not organization columns to set directly)."""
    return {k: data.pop(k) for k in WORKFLOW_FIELDS if k in data}


def _set_next_action(db, org: CrmOrganization, wf: dict, actor_id: uuid.UUID) -> None:
    """Edit the organization's next action through its open actions, so the action log stays real.
    Text + date change the earliest open action (or create one). Empty text completes it."""
    has_text, has_due = "next_action" in wf, "next_action_date" in wf
    if not (has_text or has_due):
        return
    text, due = wf.get("next_action"), wf.get("next_action_date")
    current = db.scalars(
        select(CrmAction)
        .where(CrmAction.organization_id == org.id, CrmAction.completed_at.is_(None), CrmAction.deleted_at.is_(None))
        .order_by(CrmAction.due_date.asc().nulls_last(), CrmAction.created_at)
        .limit(1)
    ).first()

    if has_text and not text:
        if current:
            action_crud.update(db, current, {"completed_at": datetime.now(UTC)}, actor_id=actor_id, commit=False)
    elif current:
        changes = {}
        if has_text and text != current.description:
            changes["description"] = text
        if has_due and due != current.due_date:
            changes["due_date"] = due
        if changes:
            if current.start_date and changes.get("due_date") and changes["due_date"] < current.start_date:
                raise conflict("due_date cannot be before start_date")
            action_crud.update(db, current, changes, actor_id=actor_id, commit=False)
    else:
        if not text:
            raise conflict("Next action text is required to set a next action date")
        action_crud.create(
            db, {"organization_id": org.id, "description": text, "due_date": due},
            actor_id=actor_id, commit=False,
        )
    _sync_next_action(db, org.id, actor_id, commit=False)


def _set_last_contact(db, org: CrmOrganization, name: str | None, actor_id: uuid.UUID) -> None:
    """Make the named person the organization's last contact (registering them if new)."""
    if not name:
        _clear_last_contact(db, org.id, actor_id)
        return
    match = db.scalars(
        select(CrmContact).where(
            CrmContact.organization_id == org.id, CrmContact.deleted_at.is_(None),
            func.lower(CrmContact.full_name) == name.lower(),
        )
    ).first()
    if match is None:
        _clear_last_contact(db, org.id, actor_id)
        contact_crud.create(
            db, {"organization_id": org.id, "full_name": name, "is_last_contact": True},
            actor_id=actor_id, commit=False,
        )
    else:
        _clear_last_contact(db, org.id, actor_id, keep_id=match.id)
        if not match.is_last_contact:
            contact_crud.update(db, match, {"is_last_contact": True}, actor_id=actor_id, commit=False)


def _apply_workflow(db, org: CrmOrganization, wf: dict, actor_id: uuid.UUID) -> None:
    if not wf:
        return
    _set_next_action(db, org, wf, actor_id)
    if "last_contact_name" in wf:
        _set_last_contact(db, org, wf["last_contact_name"], actor_id)

# ───────────────────────── helpers ─────────────────────────
def _resolve_use_cases(db, ids: list[uuid.UUID]) -> list[CrmUseCase]:
    ids = list(set(ids))
    if not ids:
        return []
    found = use_case_crud.get_multi(db, CrmUseCase.id.in_(ids), skip=0, limit=len(ids))
    if len(found) != len(ids):
        raise conflict("One or more use cases do not exist")
    return found


def _exists(crud, db, obj_id: uuid.UUID | None, label: str) -> None:
    """A referenced row (owner, workstream...) must exist and not be deleted."""
    if obj_id is not None and crud.get(db, obj_id) is None:
        raise conflict(f"{label} does not exist")


def _name_taken(db, crud, column, value: str, exclude_id: uuid.UUID | None = None) -> bool:
    conditions = [func.lower(column) == value.lower()]
    if exclude_id:
        conditions.append(crud.model.id != exclude_id)
    return bool(crud.count(db, *conditions))


def _current_config(db) -> CrmScoringConfig | None:
    return db.scalars(
        select(CrmScoringConfig).where(CrmScoringConfig.deleted_at.is_(None))
        .order_by(CrmScoringConfig.created_at.desc())
    ).first()


def _rules(db) -> ScoringRules:
    cfg = _current_config(db)
    return cfg.to_rules() if cfg else DEFAULT_RULES


def _scoring(current: dict, changes: dict, rules: ScoringRules) -> dict:
    """weighted_score (and tier, once all five scores exist) for the values after the change.
    Same rule as CrmOrganization.recalculate(), but computed before the write so it is one commit."""
    score, tier = score_and_tier({**current, **changes}, rules)
    if score is None:
        return {"weighted_score": None}  # a manually chosen tier is kept
    return {"weighted_score": score, "tier": tier}


def _rescore_all(db, rules: ScoringRules, actor_id: uuid.UUID) -> int:
    """Re-apply the rules to every organization that has all five scores. Overwrites their tier.
    Each change is audited (old and new score and tier)."""
    orgs = db.scalars(
        select(ORG).where(LIVE_ORG, *(getattr(ORG, f).is_not(None) for f in SCORE_FIELDS))
    ).all()
    for org in orgs:
        score, tier = score_and_tier({f: getattr(org, f) for f in SCORE_FIELDS}, rules)
        organization_crud.update(
            db, org, {"weighted_score": score, "tier": tier}, actor_id=actor_id, commit=False
        )
    db.commit()
    return len(orgs)


def _stage_row(org_id, from_stage, to_stage, actor_id, note=None) -> CrmStageHistory:
    return CrmStageHistory(
        organization_id=org_id, from_stage=from_stage, to_stage=to_stage, note=note,
        created_by=actor_id, updated_by=actor_id,
    )


def _add_stage_row(db, org_id, from_stage, to_stage, actor_id, note=None) -> CrmStageHistory:
    """Stage-history row, flushed and audited. The caller commits."""
    row = _stage_row(org_id, from_stage, to_stage, actor_id, note)
    db.add(row)
    db.flush()
    db.refresh(row)
    record_audit(db, action=AuditAction.CREATE, obj=row, actor_id=actor_id, new_values=snapshot(row))
    return row


def _check_contact(db, contact_id: uuid.UUID | None, organization_id: uuid.UUID) -> None:
    if not contact_id:
        return
    contact = get_or_404(contact_crud, db, contact_id, "Contact")
    if contact.organization_id != organization_id:
        raise conflict("Contact belongs to a different organization")


def _check_action_refs(db, data: dict) -> None:
    _exists(account_owner_crud, db, data.get("assigned_to_id"), "Assignment holder")
    _exists(workstream_crud, db, data.get("workstream_id"), "Workstream")


def _sync_next_action(db, organization_id: uuid.UUID, actor_id: uuid.UUID, *, commit: bool = True) -> None:
    """Keep the organization's Next Action / Next Action Date equal to its earliest open action.
    The change is audited, in the same commit."""
    org = organization_crud.get(db, organization_id)
    if org is None:
        return
    db.refresh(org, attribute_names=["actions"])
    before = (org.next_action, org.next_action_date)
    org.sync_next_action()
    after = (org.next_action, org.next_action_date)
    if after != before:
        org.updated_by = actor_id
        record_audit(
            db, action=AuditAction.UPDATE, obj=org, actor_id=actor_id,
            old_values={"next_action": before[0], "next_action_date": before[1]},
            new_values={"next_action": after[0], "next_action_date": after[1]},
        )
        if commit:
            db.commit()
        else:
            db.flush()


def _clear_last_contact(
    db, organization_id: uuid.UUID, actor_id: uuid.UUID, keep_id: uuid.UUID | None = None
) -> None:
    """Only one contact per organization is the 'last contact person'. Each cleared contact is
    audited; the caller's next commit saves them together with the change that caused it."""
    conditions = [CrmContact.organization_id == organization_id, CrmContact.is_last_contact.is_(True)]
    if keep_id:
        conditions.append(CrmContact.id != keep_id)
    for c in contact_crud.get_multi(db, *conditions, skip=0, limit=200):
        contact_crud.update(db, c, {"is_last_contact": False}, actor_id=actor_id, commit=False)


def _next_ref_no(db) -> int:
    # Matrix ID: next number, counting soft-deleted rows so an ID is never reused.
    # (Two simultaneous creates could collide on the unique index; the second would get a 500, retry.)
    return (db.scalar(select(func.max(ORG.ref_no))) or 0) + 1


def _get_or_create_owner(db, actor_id, full_name: str, cache: dict, created: list) -> uuid.UUID:
    """Find an account owner by full name (case-insensitive) or register a new one.
    `cache` makes ten rows naming the same new person create one owner; `created` collects the new ones."""
    key = full_name.lower()
    if key in cache:
        return cache[key]
    owner = db.scalars(
        select(CrmAccountOwner).where(
            func.lower(CrmAccountOwner.full_name) == key, CrmAccountOwner.deleted_at.is_(None)
        )
    ).first()
    if owner is None:
        owner = account_owner_crud.create(db, {"full_name": full_name}, actor_id=actor_id, commit=False)
        created.append(owner)
    cache[key] = owner.id
    return owner.id


def _owner_from_name(db, actor_id, data: dict, cache: dict, created: list) -> None:
    """Turn owner_name into owner_id (creating the owner if new). Edits `data` in place."""
    name = data.pop("owner_name", None)
    if name:
        data["owner_id"] = _get_or_create_owner(db, actor_id, name, cache, created)


def _build_create_data(db, payload, rules, actor_id, ref_no: int, cache: dict, created: list) -> dict:
    data = payload.model_dump(exclude={"use_case_ids"})
    _owner_from_name(db, actor_id, data, cache, created)
    data.update(_scoring({}, data, rules))
    data["ref_no"] = ref_no
    data["use_cases"] = _resolve_use_cases(db, payload.use_case_ids)
    # The first history row is saved in the same commit as the organization.
    data["stage_history"] = [_stage_row(None, None, payload.stage, actor_id)]
    return data


def _create_org(db, data: dict, actor_id: uuid.UUID, *, commit: bool) -> CrmOrganization:
    """Create an organization and audit everything that goes with it: the organization, its first
    stage-history row, its use-case links, its first action and its last contact. One transaction."""
    workflow = _pop_workflow(data)
    org = organization_crud.create(db, data, actor_id=actor_id, commit=False)
    for h in org.stage_history:
        db.refresh(h)
        record_audit(db, action=AuditAction.CREATE, obj=h, actor_id=actor_id, new_values=snapshot(h))
    if org.use_cases:
        record_audit(
            db, action=AuditAction.UPDATE, obj=org, actor_id=actor_id,
            new_values={"use_case_ids": sorted(str(u.id) for u in org.use_cases)},
        )
    _apply_workflow(db, org, workflow, actor_id)
    if commit:
        db.commit()
        db.refresh(org)
    else:
        db.flush()
    return org


def _apply_update(
    db, org, data: dict, use_case_ids, rules, actor_id, cache: dict, created: list, *, commit: bool
) -> CrmOrganization:
    """Shared by the single PATCH and the bulk PATCH. With commit=False the caller commits."""
    workflow = _pop_workflow(data)
    _owner_from_name(db, actor_id, data, cache, created)
    if any(f in data for f in SCORE_FIELDS):
        data.update(_scoring({f: getattr(org, f) for f in SCORE_FIELDS}, data, rules))
    use_cases = _resolve_use_cases(db, use_case_ids) if use_case_ids is not None else None

    org = organization_crud.update(db, org, data, actor_id=actor_id, commit=False)

    if use_cases is not None and {u.id for u in use_cases} != {u.id for u in org.use_cases}:
        # Set outside CRUDBase.update: its audit values must be JSON-safe, and ORM objects are not.
        old_ids = sorted(str(u.id) for u in org.use_cases)
        org.use_cases = use_cases
        record_audit(
            db, action=AuditAction.UPDATE, obj=org, actor_id=actor_id,
            old_values={"use_case_ids": old_ids},
            new_values={"use_case_ids": sorted(str(u.id) for u in use_cases)},
        )

    _apply_workflow(db, org, workflow, actor_id)
    if commit:
        db.commit()
        db.refresh(org)
    else:
        db.flush()
    return org


def _row_error(row: int, label: str, field: str, message: str) -> dict:
    return {"row": row, "organization": label, "field": field, "message": message}


def _raise_row_errors(errors: list[dict]) -> None:
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail={"message": "Nothing was saved. Fix these rows and send the request again.", "errors": errors},
    )


def _reference_errors(db, rows: list[tuple]) -> list[dict]:
    """rows: (row number, label, owner_id, use_case_ids). One query each, not one per row."""
    owner_ids = {r[2] for r in rows if r[2]}
    case_ids = {u for r in rows for u in (r[3] or [])}
    good_owners = set(db.scalars(
        select(CrmAccountOwner.id).where(CrmAccountOwner.id.in_(owner_ids), CrmAccountOwner.deleted_at.is_(None))
    )) if owner_ids else set()
    good_cases = set(db.scalars(
        select(CrmUseCase.id).where(CrmUseCase.id.in_(case_ids), CrmUseCase.deleted_at.is_(None))
    )) if case_ids else set()
    errors = []
    for row, label, owner_id, use_case_ids in rows:
        if owner_id and owner_id not in good_owners:
            errors.append(_row_error(row, label, "owner_id", "Account owner does not exist"))
        if set(use_case_ids or []) - good_cases:
            errors.append(_row_error(row, label, "use_case_ids", "One or more use cases do not exist"))
    return errors


def _bulk_create_errors(db, items) -> list[dict]:
    errors = _reference_errors(db, [(n, i.name, i.owner_id, i.use_case_ids) for n, i in enumerate(items, 1)])
    keys = [i.name.lower() for i in items]
    taken = set(db.scalars(select(func.lower(ORG.name)).where(LIVE_ORG, func.lower(ORG.name).in_(keys))))
    seen: dict[str, int] = {}
    for n, item in enumerate(items, 1):
        key = item.name.lower()
        if key in taken:
            errors.append(_row_error(n, item.name, "name", "An organization with this name already exists"))
        elif key in seen:
            errors.append(_row_error(n, item.name, "name", f"Same name as row {seen[key]} in this request"))
        seen.setdefault(key, n)
    return sorted(errors, key=lambda e: e["row"])


def _bulk_update_errors(db, items) -> list[dict]:
    errors = _reference_errors(
        db, [(n, i.name or str(i.id), i.owner_id, i.use_case_ids) for n, i in enumerate(items, 1)]
    )
    found = set(db.scalars(select(ORG.id).where(ORG.id.in_([i.id for i in items]), LIVE_ORG)))
    wanted = [i.name.lower() for i in items if i.name]
    holder = dict(db.execute(
        select(func.lower(ORG.name), ORG.id).where(LIVE_ORG, func.lower(ORG.name).in_(wanted))
    ).all()) if wanted else {}
    seen_id: dict[uuid.UUID, int] = {}
    seen_name: dict[str, int] = {}
    for n, item in enumerate(items, 1):
        label = item.name or str(item.id)
        if item.id not in found:
            errors.append(_row_error(n, label, "id", "Organization not found"))
        if item.id in seen_id:
            errors.append(_row_error(n, label, "id", f"Same organization as row {seen_id[item.id]}"))
        seen_id.setdefault(item.id, n)
        if item.name:
            key = item.name.lower()
            if holder.get(key, item.id) != item.id:
                errors.append(_row_error(n, label, "name", "An organization with this name already exists"))
            elif key in seen_name:
                errors.append(_row_error(n, label, "name", f"Same name as row {seen_name[key]} in this request"))
            seen_name.setdefault(key, n)
    return sorted(errors, key=lambda e: e["row"])


def _reload(db, ids: list[uuid.UUID]) -> list[CrmOrganization]:
    """Fresh rows with owner and use cases loaded, in matrix order, for the bulk responses."""
    return organization_crud.get_multi(
        db, ORG.id.in_(ids), skip=0, limit=len(ids),
        options=[selectinload(ORG.use_cases), selectinload(ORG.owner), selectinload(ORG.contacts)],
        order_by=[ORG.ref_no.asc().nulls_last(), ORG.name],
    )


# ───────────────────────── organizations ─────────────────────────
@router.get("/organizations", response_model=list[OrganizationRead])
def list_organizations(
    db: DbSession,
    _: CanView,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    stage: CrmStage | None = None,
    tier: PriorityTier | None = None,
    org_type: OrganizationType | None = None,
    owner_id: uuid.UUID | None = None,
    use_case_id: uuid.UUID | None = None,
    next_action_due_before: date | None = Query(None, description="Next Action Date on or before"),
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
    if next_action_due_before:
        conditions.append(ORG.next_action_date <= next_action_due_before)
    if q:
        conditions.append(ORG.name.ilike(f"%{q}%"))
    return organization_crud.get_multi(
        db, *conditions, skip=skip, limit=limit,
        options=[selectinload(ORG.use_cases), selectinload(ORG.owner), selectinload(ORG.contacts)],
        order_by=[ORG.ref_no.asc().nulls_last(), ORG.name],  # matrix order
    )


@router.post("/organizations/bulk", response_model=BulkOrganizationResult, status_code=status.HTTP_201_CREATED)
def bulk_create_organizations(
    payload: BulkOrganizationCreate, db: DbSession, admin: CanCreate
) -> dict:
    """Create many organizations at once. All or nothing: if any row is invalid, nothing is saved and
    every bad row is listed. Owners given by `owner_name` that do not exist yet are registered."""
    errors = _bulk_create_errors(db, payload.items)
    if errors:
        _raise_row_errors(errors)
    rules, first_ref = _rules(db), _next_ref_no(db)
    cache: dict = {}
    created: list = []
    try:
        ids = []
        for n, item in enumerate(payload.items):
            data = _build_create_data(db, item, rules, admin.id, first_ref + n, cache, created)
            ids.append(_create_org(db, data, admin.id, commit=False).id)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"organizations": _reload(db, ids), "created_owners": created}


@router.patch("/organizations/bulk", response_model=BulkOrganizationResult)
def bulk_update_organizations(
    payload: BulkOrganizationUpdate, db: DbSession, admin: CanUpdate
) -> dict:
    """Update many organizations at once (each item: its id plus only the fields to change).
    All or nothing. A stage change writes a stage-history row. New `owner_name`s are registered."""
    errors = _bulk_update_errors(db, payload.items)
    if errors:
        _raise_row_errors(errors)
    orgs = {o.id: o for o in db.scalars(select(ORG).where(ORG.id.in_([i.id for i in payload.items]), LIVE_ORG))}
    rules = _rules(db)
    cache: dict = {}
    created: list = []
    try:
        for item in payload.items:
            org = orgs[item.id]
            data = item.model_dump(exclude_unset=True, exclude={"id", "use_case_ids", "stage", "stage_note"})
            if item.stage is not None and item.stage != org.stage:
                _add_stage_row(db, org.id, org.stage, item.stage, admin.id, item.stage_note)
                data["stage"] = item.stage
            _apply_update(db, org, data, item.use_case_ids, rules, admin.id, cache, created, commit=False)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"organizations": _reload(db, list(orgs)), "created_owners": created}


@router.get("/organizations/{organization_id}", response_model=OrganizationDetail)
def get_organization(organization_id: uuid.UUID, db: DbSession, user: CanView) -> OrganizationDetail:
    org = get_or_404(organization_crud, db, organization_id, "Organization")
    open_ = (CrmAction.organization_id == organization_id, CrmAction.completed_at.is_(None))
    contacts = contact_crud.get_multi(
        db, CrmContact.organization_id == organization_id, skip=0, limit=200,
        order_by=[CrmContact.is_last_contact.desc(), CrmContact.full_name],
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
def create_organization(payload: OrganizationCreate, db: DbSession, admin: CanCreate) -> CrmOrganization:
    if _name_taken(db, organization_crud, ORG.name, payload.name):
        raise conflict("An organization with this name already exists")
    _exists(account_owner_crud, db, payload.owner_id, "Account owner")
    # A new owner (owner_name) is saved in the same commit as the organization.
    data = _build_create_data(db, payload, _rules(db), admin.id, _next_ref_no(db), {}, [])
    return _create_org(db, data, admin.id, commit=True)


@router.patch("/organizations/{organization_id}", response_model=OrganizationRead)
def update_organization(
    organization_id: uuid.UUID, payload: OrganizationUpdate, db: DbSession, admin: CanUpdate
) -> CrmOrganization:
    org = get_or_404(organization_crud, db, organization_id, "Organization")
    data = payload.model_dump(exclude_unset=True, exclude={"use_case_ids"})
    name = data.get("name")
    if name and _name_taken(db, organization_crud, ORG.name, name, organization_id):
        raise conflict("An organization with this name already exists")
    _exists(account_owner_crud, db, data.get("owner_id"), "Account owner")
    return _apply_update(db, org, data, payload.use_case_ids, _rules(db), admin.id, {}, [], commit=True)


@router.post("/organizations/{organization_id}/stage", response_model=OrganizationRead)
def change_stage(
    organization_id: uuid.UUID, payload: StageChange, db: DbSession, admin: CanUpdate
) -> CrmOrganization:
    org = get_or_404(organization_crud, db, organization_id, "Organization")
    if org.stage == payload.to_stage:
        raise conflict("Organization is already in this stage")
    # Added (and audited) first, so update()'s commit saves the stage and its history row together.
    _add_stage_row(db, org.id, org.stage, payload.to_stage, admin.id, payload.note)
    return organization_crud.update(db, org, {"stage": payload.to_stage}, actor_id=admin.id)


@router.get("/organizations/{organization_id}/history", response_model=list[StageHistoryRead])
def stage_history(organization_id: uuid.UUID, db: DbSession, _: CanView) -> list[CrmStageHistory]:
    get_or_404(organization_crud, db, organization_id, "Organization")
    return stage_history_crud.get_multi(
        db, CrmStageHistory.organization_id == organization_id, skip=0, limit=200,
    )  # newest first (CRUDBase default)


@router.delete("/organizations/{organization_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_organization(organization_id: uuid.UUID, db: DbSession, admin: CanDelete) -> None:
    org = get_or_404(organization_crud, db, organization_id, "Organization")
    organization_crud.soft_delete(db, org, actor_id=admin.id)


# ───────────────────────── contacts ─────────────────────────
@router.get("/organizations/{organization_id}/contacts", response_model=list[ContactRead])
def list_contacts(organization_id: uuid.UUID, db: DbSession, _: CanView) -> list[CrmContact]:
    get_or_404(organization_crud, db, organization_id, "Organization")
    return contact_crud.get_multi(
        db, CrmContact.organization_id == organization_id, skip=0, limit=200,
        order_by=[CrmContact.is_last_contact.desc(), CrmContact.full_name],
    )


@router.post(
    "/organizations/{organization_id}/contacts",
    response_model=ContactRead, status_code=status.HTTP_201_CREATED,
)
def create_contact(
    organization_id: uuid.UUID, payload: ContactCreate, db: DbSession, admin: CanCreate
) -> CrmContact:
    get_or_404(organization_crud, db, organization_id, "Organization")
    if payload.is_last_contact:
        _clear_last_contact(db, organization_id, admin.id)  # saved in the same commit as the new contact
    return contact_crud.create(db, {**payload.model_dump(), "organization_id": organization_id}, actor_id=admin.id)


@router.patch("/contacts/{contact_id}", response_model=ContactRead)
def update_contact(contact_id: uuid.UUID, payload: ContactUpdate, db: DbSession, admin: CanUpdate) -> CrmContact:
    contact = get_or_404(contact_crud, db, contact_id, "Contact")
    data = payload.model_dump(exclude_unset=True)
    if data.get("is_last_contact"):
        _clear_last_contact(db, contact.organization_id, admin.id, keep_id=contact.id)
    return contact_crud.update(db, contact, data, actor_id=admin.id)


@router.delete("/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact(contact_id: uuid.UUID, db: DbSession, admin: CanDelete) -> None:
    contact = get_or_404(contact_crud, db, contact_id, "Contact")
    contact_crud.soft_delete(db, contact, actor_id=admin.id)


# ───────────────────────── actions ─────────────────────────
@router.get("/actions", response_model=list[ActionRead])
def list_actions(
    db: DbSession,
    _: CanView,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    organization_id: uuid.UUID | None = None,
    assigned_to_id: uuid.UUID | None = None,
    workstream_id: uuid.UUID | None = None,
    priority: ActionPriority | None = None,
    completed: bool | None = Query(None, description="true = done, false = open"),
    overdue: bool = Query(False, description="Open actions past their due date"),
    due_before: date | None = None,
) -> list[CrmAction]:
    conditions = [LIVE_ORG_ACTION]
    if organization_id:
        conditions.append(CrmAction.organization_id == organization_id)
    if assigned_to_id:
        conditions.append(CrmAction.assigned_to_id == assigned_to_id)
    if workstream_id:
        conditions.append(CrmAction.workstream_id == workstream_id)
    if priority:
        conditions.append(CrmAction.priority == priority)
    if completed is True:
        conditions.append(CrmAction.completed_at.is_not(None))
    elif completed is False or overdue:
        conditions.append(CrmAction.completed_at.is_(None))
    if overdue:
        conditions.append(CrmAction.due_date < date.today())
    if due_before:
        conditions.append(CrmAction.due_date <= due_before)
    return action_crud.get_multi(
        db, *conditions, skip=skip, limit=limit, options=ACTION_LOADS,
        order_by=[CrmAction.due_date.asc().nulls_last(), CrmAction.created_at.desc()],
    )


@router.post("/actions", response_model=ActionRead, status_code=status.HTTP_201_CREATED)
def create_action(payload: ActionCreate, db: DbSession, admin: CanCreate) -> CrmAction:
    get_or_404(organization_crud, db, payload.organization_id, "Organization")
    _check_contact(db, payload.contact_id, payload.organization_id)
    _check_action_refs(db, payload.model_dump())
    action = action_crud.create(db, payload.model_dump(), actor_id=admin.id)
    _sync_next_action(db, action.organization_id, admin.id)
    return action


@router.patch("/actions/{action_id}", response_model=ActionRead)
def update_action(action_id: uuid.UUID, payload: ActionUpdate, db: DbSession, admin: CanUpdate) -> CrmAction:
    action = get_or_404(action_crud, db, action_id, "Action")
    data = payload.model_dump(exclude_unset=True)
    _check_contact(db, data.get("contact_id"), action.organization_id)
    _check_action_refs(db, data)
    start = data.get("start_date", action.start_date)
    due = data.get("due_date", action.due_date)
    if start and due and due < start:
        raise conflict("due_date cannot be before start_date")
    action = action_crud.update(db, action, data, actor_id=admin.id)
    _sync_next_action(db, action.organization_id, admin.id)
    return action


@router.post("/actions/{action_id}/complete", response_model=ActionRead)
def complete_action(action_id: uuid.UUID, db: DbSession, admin: CanUpdate) -> CrmAction:
    action = get_or_404(action_crud, db, action_id, "Action")
    if action.completed_at:
        raise conflict("Action is already completed")
    action = action_crud.update(db, action, {"completed_at": datetime.now(UTC)}, actor_id=admin.id)
    _sync_next_action(db, action.organization_id, admin.id)
    return action


@router.post("/actions/{action_id}/reopen", response_model=ActionRead)
def reopen_action(action_id: uuid.UUID, db: DbSession, admin: CanUpdate) -> CrmAction:
    action = get_or_404(action_crud, db, action_id, "Action")
    if not action.completed_at:
        raise conflict("Action is not completed")
    action = action_crud.update(db, action, {"completed_at": None}, actor_id=admin.id)
    _sync_next_action(db, action.organization_id, admin.id)
    return action


@router.delete("/actions/{action_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_action(action_id: uuid.UUID, db: DbSession, admin: CanDelete) -> None:
    action = get_or_404(action_crud, db, action_id, "Action")
    organization_id = action.organization_id
    action_crud.soft_delete(db, action, actor_id=admin.id)
    _sync_next_action(db, organization_id, admin.id)


# ───────────────────────── account owners / assignment holders ─────────────────────────
@router.get("/owners", response_model=list[OwnerRead])
def list_owners(
    db: DbSession, _: CanView,
    skip: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=200),
    q: str | None = None,
) -> list[CrmAccountOwner]:
    conditions = [CrmAccountOwner.full_name.ilike(f"%{q}%")] if q else []
    return account_owner_crud.get_multi(
        db, *conditions, skip=skip, limit=limit, order_by=[CrmAccountOwner.full_name],
    )


@router.post("/owners", response_model=OwnerRead, status_code=status.HTTP_201_CREATED)
def create_owner(payload: OwnerCreate, db: DbSession, admin: CanCreate) -> CrmAccountOwner:
    if _name_taken(db, account_owner_crud, CrmAccountOwner.full_name, payload.full_name):
        raise conflict("An owner with this name already exists")
    return account_owner_crud.create(db, payload.model_dump(), actor_id=admin.id)


@router.patch("/owners/{owner_id}", response_model=OwnerRead)
def update_owner(owner_id: uuid.UUID, payload: OwnerUpdate, db: DbSession, admin: CanUpdate) -> CrmAccountOwner:
    owner = get_or_404(account_owner_crud, db, owner_id, "Owner")
    data = payload.model_dump(exclude_unset=True)
    name = data.get("full_name")
    if name and _name_taken(db, account_owner_crud, CrmAccountOwner.full_name, name, owner_id):
        raise conflict("An owner with this name already exists")
    return account_owner_crud.update(db, owner, data, actor_id=admin.id)


@router.delete("/owners/{owner_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_owner(owner_id: uuid.UUID, db: DbSession, admin: CanDelete) -> None:
    owner = get_or_404(account_owner_crud, db, owner_id, "Owner")
    if organization_crud.count(db, ORG.owner_id == owner_id) or action_crud.count(
        db, CrmAction.assigned_to_id == owner_id
    ):
        raise conflict("Owner is still assigned to organizations or actions; reassign them first")
    account_owner_crud.soft_delete(db, owner, actor_id=admin.id)


# ───────────────────────── workstreams ─────────────────────────
@router.get("/workstreams", response_model=list[WorkstreamRead])
def list_workstreams(
    db: DbSession, _: CanView,
    skip: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=200),
    q: str | None = None,
) -> list[CrmWorkstream]:
    conditions = [CrmWorkstream.name.ilike(f"%{q}%")] if q else []
    return workstream_crud.get_multi(db, *conditions, skip=skip, limit=limit, order_by=[CrmWorkstream.name])


@router.post("/workstreams", response_model=WorkstreamRead, status_code=status.HTTP_201_CREATED)
def create_workstream(payload: WorkstreamCreate, db: DbSession, admin: CanCreate) -> CrmWorkstream:
    if _name_taken(db, workstream_crud, CrmWorkstream.name, payload.name):
        raise conflict("A workstream with this name already exists")
    return workstream_crud.create(db, payload.model_dump(), actor_id=admin.id)


@router.patch("/workstreams/{workstream_id}", response_model=WorkstreamRead)
def update_workstream(
    workstream_id: uuid.UUID, payload: WorkstreamUpdate, db: DbSession, admin: CanUpdate
) -> CrmWorkstream:
    workstream = get_or_404(workstream_crud, db, workstream_id, "Workstream")
    data = payload.model_dump(exclude_unset=True)
    name = data.get("name")
    if name and _name_taken(db, workstream_crud, CrmWorkstream.name, name, workstream_id):
        raise conflict("A workstream with this name already exists")
    return workstream_crud.update(db, workstream, data, actor_id=admin.id)


@router.delete("/workstreams/{workstream_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workstream(workstream_id: uuid.UUID, db: DbSession, admin: CanDelete) -> None:
    workstream = get_or_404(workstream_crud, db, workstream_id, "Workstream")
    if action_crud.count(db, CrmAction.workstream_id == workstream_id):
        raise conflict("Workstream is still used by actions; reassign them first")
    workstream_crud.soft_delete(db, workstream, actor_id=admin.id)


# ───────────────────────── use cases ─────────────────────────
@router.get("/use-cases", response_model=list[UseCaseRead])
def list_use_cases(
    db: DbSession, _: CanView,
    skip: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=200),
    q: str | None = None,
) -> list[CrmUseCase]:
    conditions = [CrmUseCase.name.ilike(f"%{q}%")] if q else []
    return use_case_crud.get_multi(db, *conditions, skip=skip, limit=limit, order_by=[CrmUseCase.name])


@router.post("/use-cases", response_model=UseCaseRead, status_code=status.HTTP_201_CREATED)
def create_use_case(payload: UseCaseCreate, db: DbSession, admin: CanCreate) -> CrmUseCase:
    if _name_taken(db, use_case_crud, CrmUseCase.name, payload.name):
        raise conflict("A use case with this name already exists")
    return use_case_crud.create(db, payload.model_dump(), actor_id=admin.id)


@router.patch("/use-cases/{use_case_id}", response_model=UseCaseRead)
def update_use_case(use_case_id: uuid.UUID, payload: UseCaseUpdate, db: DbSession, admin: CanUpdate) -> CrmUseCase:
    use_case = get_or_404(use_case_crud, db, use_case_id, "Use case")
    data = payload.model_dump(exclude_unset=True)
    name = data.get("name")
    if name and _name_taken(db, use_case_crud, CrmUseCase.name, name, use_case_id):
        raise conflict("A use case with this name already exists")
    return use_case_crud.update(db, use_case, data, actor_id=admin.id)


@router.delete("/use-cases/{use_case_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_use_case(use_case_id: uuid.UUID, db: DbSession, admin: CanDelete) -> None:
    use_case = get_or_404(use_case_crud, db, use_case_id, "Use case")
    if organization_crud.count(db, ORG.use_cases.any(CrmUseCase.id == use_case_id)):
        raise conflict("Use case is still linked to organizations; unlink it first")
    use_case_crud.soft_delete(db, use_case, actor_id=admin.id)


# ───────────────────────── scoring configuration ─────────────────────────
@router.get("/scoring-config", response_model=ScoringConfigRead)
def get_scoring_config(db: DbSession, _: CanView) -> ScoringConfigRead:
    """Weights, tier cut-offs and tier colors. Falls back to the matrix defaults until one is saved."""
    cfg = _current_config(db)
    return ScoringConfigRead.model_validate(cfg) if cfg else ScoringConfigRead.defaults()


@router.put("/scoring-config", response_model=ScoringConfigRead)
def put_scoring_config(
    payload: ScoringConfigUpdate, db: DbSession, admin: CanUpdate,
    recalculate: bool = Query(
        False, description="Also re-score every organization that has all five scores (overwrites their tier)"
    ),
) -> ScoringConfigRead:
    data = payload.model_dump()
    cfg = _current_config(db)
    cfg = (scoring_config_crud.update(db, cfg, data, actor_id=admin.id) if cfg
           else scoring_config_crud.create(db, data, actor_id=admin.id))
    rescored = _rescore_all(db, cfg.to_rules(), admin.id) if recalculate else 0
    return ScoringConfigRead.model_validate(cfg).model_copy(update={"rescored_organizations": rescored})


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
def overview(db: DbSession, _: CanView) -> CrmOverview:
    """One call that feeds every dashboard widget. Split into smaller endpoints later if needed."""
    today = date.today()
    now = datetime.now(UTC)

    pipeline, weighted = db.execute(
        select(
            func.coalesce(func.sum(ORG.annual_value_etb), 0),
            func.coalesce(func.sum(ORG.annual_value_etb * ORG.success_probability / 100), 0),
        ).where(LIVE_ORG, ORG.stage.not_in(CLOSED_STAGES))
    ).one()
    average = db.scalar(select(func.avg(ORG.weighted_score)).where(LIVE_ORG, ORG.weighted_score.is_not(None)))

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
            average_score=Decimal(average).quantize(Decimal("0.01")) if average is not None else None,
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