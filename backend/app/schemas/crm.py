import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from app.models.crm import CrmStage, OrganizationType, PriorityTier

Score = Field(None, ge=1, le=5)


class _Read(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ── Use cases ──
class UseCaseCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class UseCaseUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)


class UseCaseRead(_Read):
    id: uuid.UUID
    name: str


# ── Contacts ──
class ContactCreate(BaseModel):
    full_name: str = Field(min_length=1, max_length=150)
    position: str | None = Field(None, max_length=150)
    phone: str | None = Field(None, max_length=30)
    email: str | None = Field(None, max_length=254)


class ContactUpdate(BaseModel):
    full_name: str | None = Field(None, min_length=1, max_length=150)
    position: str | None = Field(None, max_length=150)
    phone: str | None = Field(None, max_length=30)
    email: str | None = Field(None, max_length=254)


class ContactRead(_Read):
    id: uuid.UUID
    organization_id: uuid.UUID
    full_name: str
    position: str | None
    phone: str | None
    email: str | None


# ── Actions ──
class ActionCreate(BaseModel):
    organization_id: uuid.UUID
    description: str = Field(min_length=1)
    assigned_to_id: uuid.UUID | None = None
    contact_id: uuid.UUID | None = None
    due_date: date | None = None


class ActionUpdate(BaseModel):
    description: str | None = Field(None, min_length=1)
    assigned_to_id: uuid.UUID | None = None
    contact_id: uuid.UUID | None = None
    due_date: date | None = None


class ActionRead(_Read):
    id: uuid.UUID
    organization_id: uuid.UUID
    assigned_to_id: uuid.UUID | None
    contact_id: uuid.UUID | None
    description: str
    due_date: date | None
    completed_at: datetime | None


# ── Stage history ──
class StageChange(BaseModel):
    to_stage: CrmStage


class StageHistoryRead(_Read):
    id: uuid.UUID
    organization_id: uuid.UUID
    from_stage: CrmStage | None
    to_stage: CrmStage
    created_by: uuid.UUID | None = None
    created_at: datetime


# ── Organizations ──
class OrganizationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    org_type: OrganizationType | None = None
    owner_id: uuid.UUID | None = None
    stage: CrmStage = CrmStage.PROSPECT
    tier: PriorityTier | None = None  # overwritten once all five scores are set
    status_description: str | None = None
    blocker: str | None = None
    annual_value_etb: Decimal | None = Field(None, ge=0)
    success_probability: int | None = Field(None, ge=0, le=100)
    reach_score: int | None = Score
    need_score: int | None = Score
    network_fit_score: int | None = Score
    ease_score: int | None = Score
    revenue_score: int | None = Score
    url: str | None = Field(None, max_length=500)
    notes: str | None = None
    use_case_ids: list[uuid.UUID] = []


class OrganizationUpdate(BaseModel):
    """No `stage` here: use POST /organizations/{id}/stage so history is recorded."""
    name: str | None = Field(None, min_length=1, max_length=200)
    org_type: OrganizationType | None = None
    owner_id: uuid.UUID | None = None
    tier: PriorityTier | None = None
    status_description: str | None = None
    blocker: str | None = None
    annual_value_etb: Decimal | None = Field(None, ge=0)
    success_probability: int | None = Field(None, ge=0, le=100)
    reach_score: int | None = Score
    need_score: int | None = Score
    network_fit_score: int | None = Score
    ease_score: int | None = Score
    revenue_score: int | None = Score
    url: str | None = Field(None, max_length=500)
    notes: str | None = None
    use_case_ids: list[uuid.UUID] | None = None


class OrganizationRead(_Read):
    id: uuid.UUID
    name: str
    org_type: OrganizationType | None
    owner_id: uuid.UUID | None
    stage: CrmStage
    tier: PriorityTier | None
    status_description: str | None
    blocker: str | None
    annual_value_etb: Decimal | None
    success_probability: int | None
    reach_score: int | None
    need_score: int | None
    network_fit_score: int | None
    ease_score: int | None
    revenue_score: int | None
    weighted_score: Decimal | None
    url: str | None
    notes: str | None
    use_cases: list[UseCaseRead] = []


class OrganizationDetail(OrganizationRead):
    contacts: list[ContactRead] = []
    open_action_count: int = 0
    overdue_action_count: int = 0
    audit: dict | None = None  # whatever build_stamp returns; tighten to your AuditStamp schema


# ── Dashboard overview ──
class Bucket(BaseModel):
    key: str | None
    count: int
    value_etb: Decimal


class OverviewTotals(BaseModel):
    organizations: int
    pipeline_value_etb: Decimal
    weighted_pipeline_etb: Decimal  # sum(annual_value * success_probability / 100)
    operating: int
    agreements_signed: int


class OverviewActions(BaseModel):
    open: int
    overdue: int
    due_next_7_days: int
    completed_last_30_days: int


class TopOrganization(_Read):
    id: uuid.UUID
    name: str
    stage: CrmStage
    tier: PriorityTier | None
    weighted_score: Decimal | None
    annual_value_etb: Decimal | None


class RecentStageChange(BaseModel):
    organization_id: uuid.UUID
    organization_name: str
    from_stage: CrmStage | None
    to_stage: CrmStage
    changed_at: datetime


class CrmOverview(BaseModel):
    totals: OverviewTotals
    by_stage: list[Bucket]   # every stage, funnel order, zeros included
    by_tier: list[Bucket]
    by_type: list[Bucket]
    actions: OverviewActions
    top_organizations: list[TopOrganization]
    recent_stage_changes: list[RecentStageChange]