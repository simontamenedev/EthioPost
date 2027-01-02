"""app/api/routes/crm_audit.py: read-only activity log for the partnership CRM."""
import uuid
from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

# Adjust these two imports to match your project.
from app.api.deps import get_db, require_admin
from app.core.enums import AuditAction
from app.crud import audit_log_crud
from app.models import AuditLog, CrmAccountOwner, CrmAction, CrmContact, CrmOrganization

router = APIRouter(prefix="/crm", tags=["crm"])

# model_name stored in the log -> label shown to the user
CRM_MODELS = {
    "CrmOrganization": "Organization",
    "CrmContact": "Contact",
    "CrmAction": "Next action",
    "CrmUseCase": "Use case",
    "CrmWorkstream": "Workstream",
    "CrmAccountOwner": "Owner",
    "CrmScoringConfig": "Scoring settings",
}
HIDDEN = {"id", "created_at", "updated_at", "created_by", "updated_by", "deleted_at", "deleted_by"}


class Change(BaseModel):
    field: str
    old: Any = None
    new: Any = None


class Entry(BaseModel):
    id: uuid.UUID
    at: datetime
    user: str
    action: str          # "create" | "update" | "delete"
    kind: str
    record: str
    changes: list[Change]


class Page(BaseModel):
    items: list[Entry]
    total: int


def _by_id(db: Session, model, ids: set) -> dict:
    """One query per model, soft-deleted rows included so deleted records keep their names."""
    if not ids:
        return {}
    return {str(o.id): o for o in db.scalars(select(model).where(model.id.in_(ids)))}


def _uuids(values) -> set:
    out = set()
    for v in values:
        try:
            out.add(uuid.UUID(str(v)))
        except ValueError:
            pass
    return out


@router.get("/audit-logs", response_model=Page, dependencies=[Depends(require_admin)])
def list_crm_audit_logs(
    db: Session = Depends(get_db),
    action: Literal["create", "update", "delete"] | None = None,
    model: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
):
    names = [model] if model in CRM_MODELS else list(CRM_MODELS)
    where = [AuditLog.model_name.in_(names)]
    if action:
        where.append(AuditLog.action == AuditAction[action.upper()].value)

    total = audit_log_crud.count(db, *where)
    logs = audit_log_crud.get_multi(
        db, *where, skip=(page - 1) * page_size, limit=page_size,
        options=(selectinload(AuditLog.user),),
    )

    def ids_of(name: str) -> set:
        return {log.record_id for log in logs if log.model_name == name}

    contacts = _by_id(db, CrmContact, ids_of("CrmContact"))
    actions = _by_id(db, CrmAction, ids_of("CrmAction"))
    org_ids = ids_of("CrmOrganization") | {
        x.organization_id for x in [*contacts.values(), *actions.values()]
    }
    orgs = _by_id(db, CrmOrganization, org_ids)

    owner_values = [
        values.get(key)
        for log in logs
        for values in (log.old_values or {}, log.new_values or {})
        for key in ("owner_id", "assigned_to_id")
    ]
    owner_ids = _uuids(v for v in owner_values if v) | ids_of("CrmAccountOwner")
    owners = _by_id(db, CrmAccountOwner, owner_ids)

    def record_name(log: AuditLog) -> str:
        rid = str(log.record_id)
        values = {**(log.old_values or {}), **(log.new_values or {})}
        if log.model_name == "CrmOrganization":
            return orgs[rid].name if rid in orgs else values.get("name", "Unknown")
        child = contacts.get(rid) or actions.get(rid)
        if child:
            own = getattr(child, "full_name", None) or getattr(child, "description", "")
            org = orgs.get(str(child.organization_id))
            return f"{org.name}: {own}" if org else own
        if rid in owners:
            return owners[rid].full_name
        return values.get("name") or values.get("full_name") or ""

    def changes(log: AuditLog) -> list[Change]:
        if AuditAction(log.action) == AuditAction.DELETE:
            return []
        old, new = log.old_values or {}, log.new_values or {}

        def show(key, v):
            if key in ("owner_id", "assigned_to_id") and str(v) in owners:
                return owners[str(v)].full_name
            return v

        return [
            Change(field=k, old=show(k, old.get(k)), new=show(k, v))
            for k, v in new.items()
            if k not in HIDDEN and (old or v is not None)
        ]

    def who(log: AuditLog) -> str:
        u = log.user
        if u is None:
            return "Deleted user"
        return getattr(u, "full_name", None) or getattr(u, "email", "User")

    return Page(
        items=[
            Entry(
                id=log.id, at=log.created_at, user=who(log),
                action=AuditAction(log.action).name.lower(),
                kind=CRM_MODELS[log.model_name], record=record_name(log),
                changes=changes(log),
            )
            for log in logs
        ],
        total=total,
    )