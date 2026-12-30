import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.audit import build_stamp, is_admin
from app.api.audit_ctx import bind_audit_context
from app.api.deps import DbSession
from app.api.perm import require_permission
from app.api.utils import bad_request, get_or_404
from app.crud import agent_crud, branch_crud, district_crud
from app.models import Agent, Branch, District, User
from app.schemas.agent import AgentCreate, AgentDetail, AgentRead, AgentUpdate
from app.services.search import SearchQuery, SearchSpec, _order, apply_filters

router = APIRouter(prefix="/agents", tags=["agents"], dependencies=[Depends(bind_audit_context)])

CanView = Annotated[User, Depends(require_permission("agents", "view"))]
CanCreate = Annotated[User, Depends(require_permission("agents", "create"))]
CanUpdate = Annotated[User, Depends(require_permission("agents", "update"))]
CanDelete = Annotated[User, Depends(require_permission("agents", "delete"))]

SPEC = SearchSpec(
    pk=Agent.id,
    fields={
        "agent_name": Agent.agent_name,
        "agent_shortcode": Agent.agent_shortcode,
        "parent_shortcode": Agent.parent_shortcode,
        "company_service_number": Agent.company_service_number,
        "branch_name": Branch.name,
        "district_name": District.name,
        "status": Agent.status,
        "created_at": Agent.created_at,
    },
    text=[Agent.agent_name, Agent.agent_shortcode],
)


def _validate_location(db: Session, branch_id: uuid.UUID, district_id: uuid.UUID) -> None:
    """Branch and district must exist, and the branch must belong to that district."""
    get_or_404(district_crud, db, district_id, "District")
    branch = get_or_404(branch_crud, db, branch_id, "Branch")
    if branch.district_id != district_id:
        raise bad_request("Branch does not belong to the given district")


@router.get("", response_model=list[AgentRead])
def list_agents(
    db: DbSession,
    _: CanView,
    # handles q, sort, and field filters such as status and parent_shortcode
    sq: Annotated[SearchQuery, Depends()],
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    branch_id: uuid.UUID | None = None,
    district_id: uuid.UUID | None = None,
) -> list[Agent]:
    stmt = (
        select(Agent)
        .outerjoin(Branch, Branch.id == Agent.branch_id)
        .outerjoin(District, District.id == Agent.district_id)
        .where(Agent.deleted_at.is_(None))
    )
    if branch_id:
        stmt = stmt.where(Agent.branch_id == branch_id)
    if district_id:
        stmt = stmt.where(Agent.district_id == district_id)

    stmt = apply_filters(stmt, SPEC, sq).order_by(*_order(SPEC, sq.sort))
    return list(db.scalars(stmt.offset(skip).limit(limit)).all())


@router.get("/{agent_id}", response_model=AgentDetail)
def get_agent(agent_id: uuid.UUID, db: DbSession, user: CanView) -> AgentDetail:
    agent = get_or_404(agent_crud, db, agent_id, "Agent")
    return AgentDetail.model_validate(agent).model_copy(
        update={"audit": build_stamp(db, agent) if is_admin(user) else None}
    )


@router.post("", response_model=AgentRead, status_code=status.HTTP_201_CREATED)
def create_agent(payload: AgentCreate, db: DbSession, admin: CanCreate) -> Agent:
    _validate_location(db, payload.branch_id, payload.district_id)
    return agent_crud.create(db, payload.model_dump(), actor_id=admin.id)


@router.patch("/{agent_id}", response_model=AgentRead)
def update_agent(agent_id: uuid.UUID, payload: AgentUpdate, db: DbSession, admin: CanUpdate) -> Agent:
    agent = get_or_404(agent_crud, db, agent_id, "Agent")
    data = payload.model_dump(exclude_unset=True)
    if "branch_id" in data or "district_id" in data:
        _validate_location(
            db,
            data.get("branch_id") or agent.branch_id,
            data.get("district_id") or agent.district_id,
        )
    return agent_crud.update(db, agent, data, actor_id=admin.id)


@router.delete("/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_agent(agent_id: uuid.UUID, db: DbSession, admin: CanDelete) -> None:
    agent = get_or_404(agent_crud, db, agent_id, "Agent")
    agent_crud.soft_delete(db, agent, actor_id=admin.id)