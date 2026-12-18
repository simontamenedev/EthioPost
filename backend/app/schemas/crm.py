import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.crm import (
    DEFAULT_RULES, ActionPriority, CrmStage, OrganizationType, PriorityTier, RiskLevel,
)

Score = Field(None, ge=1, le=5)
HEX_COLOR = r"^#[0-9A-Fa-f]{6}$"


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


# ── Workstreams ──
class WorkstreamCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class WorkstreamUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=200)


class WorkstreamRead(_Read):
    id: uuid.UUID
    name: str


# ── Account owners / assignment holders (full name only; need not be system users) ──
class OwnerCreate(BaseModel):
    full_name: str = Field(min_length=1, max_length=150)
    user_id: uuid.UUID | None = None


class OwnerUpdate(BaseModel):
    full_name: str | None = Field(None, min_length=1, max_length=150)
    user_id: uuid.UUID | None = None


class OwnerRead(_Read):
    id: uuid.UUID
    full_name: str
    user_id: uuid.UUID | None


# ── Scoring configuration (weights, tier cut-offs, tier colors) ──
class ScoringConfigUpdate(BaseModel):
    reach_weight: Decimal = Field(ge=0, le=1)
    need_weight: Decimal = Field(ge=0, le=1)
    network_fit_weight: Decimal = Field(ge=0, le=1)
    ease_weight: Decimal = Field(ge=0, le=1)
    revenue_weight: Decimal = Field(ge=0, le=1)
    tier_1_min: Decimal = Field(ge=0, le=5)
    tier_2_min: Decimal = Field(ge=0, le=5)
    tier_1_color: str = Field(pattern=HEX_COLOR)
    tier_2_color: str = Field(pattern=HEX_COLOR)
    tier_3_color: str = Field(pattern=HEX_COLOR)

    @model_validator(mode="after")
    def _check(self):
        total = (self.reach_weight + self.need_weight + self.network_fit_weight
                 + self.ease_weight + self.revenue_weight)
        if abs(total - 1) > Decimal("0.0001"):
            raise ValueError(f"Weights must total 1.00 (they total {total})")
        if self.tier_1_min <= self.tier_2_min:
            raise ValueError("tier_1_min must be higher than tier_2_min")
        return self


class ScoringConfigRead(ScoringConfigUpdate, _Read):
    id: uuid.UUID | None = None          # None = built-in defaults, nothing saved yet
    rescored_organizations: int = 0      # filled only after PUT ?recalculate=true

    @classmethod
    def defaults(cls) -> "ScoringConfigRead":
        r = DEFAULT_RULES
        return cls(
            reach_weight=r.weights["reach_score"], need_weight=r.weights["need_score"],
            network_fit_weight=r.weights["network_fit_score"], ease_weight=r.weights["ease_score"],
            revenue_weight=r.weights["revenue_score"], tier_1_min=r.tier_1_min, tier_2_min=r.tier_2_min,
            tier_1_color=r.tier_1_color, tier_2_color=r.tier_2_color, tier_3_color=r.tier_3_color,
        )


# ── Contacts ──
class ContactCreate(BaseModel):
    full_name: str = Field(min_length=1, max_length=150)
    position: str | None = Field(None, max_length=150)
    phone: str | None = Field(None, max_length=30)
    email: str | None = Field(None, max_length=254)
    is_last_contact: bool = False   # "Last Contact Person of Partner" (one per organization)


class ContactUpdate(BaseModel):
    full_name: str | None = Field(None, min_length=1, max_length=150)
    position: str | None = Field(None, max_length=150)
    phone: str | None = Field(None, max_length=30)
    email: str | None = Field(None, max_length=254)
    is_last_contact: bool | None = None


class ContactRead(_Read):
    id: uuid.UUID
    organization_id: uuid.UUID
    full_name: str
    position: str | None
    phone: str | None
    email: str | None
    is_last_contact: bool


# ── Actions ──
class ActionCreate(BaseModel):
    organization_id: uuid.UUID
    description: str = Field(min_length=1)          # Next Action expected from Ethiopost
    assigned_to_id: uuid.UUID | None = None         # assignment holder (CrmAccountOwner)
    contact_id: uuid.UUID | None = None
    workstream_id: uuid.UUID | None = None
    priority: ActionPriority | None = None
    risk_level: RiskLevel | None = None
    start_date: date | None = None
    due_date: date | None = None                    # Next Action Date / deadline

    @model_validator(mode="after")
    def _dates(self):
        if self.start_date and self.due_date and self.due_date < self.start_date:
            raise ValueError("due_date cannot be before start_date")
        return self


class ActionUpdate(BaseModel):
    description: str | None = Field(None, min_length=1)
    assigned_to_id: uuid.UUID | None = None
    contact_id: uuid.UUID | None = None
    workstream_id: uuid.UUID | None = None
    priority: ActionPriority | None = None
    risk_level: RiskLevel | None = None
    start_date: date | None = None
    due_date: date | None = None


class ActionRead(_Read):
    id: uuid.UUID
    organization_id: uuid.UUID
    assigned_to_id: uuid.UUID | None
    assigned_to: OwnerRead | None = None
    contact_id: uuid.UUID | None
    workstream_id: uuid.UUID | None
    workstream: WorkstreamRead | None = None
    description: str
    priority: ActionPriority | None
    risk_level: RiskLevel | None
    start_date: date | None
    due_date: date | None
    completed_at: datetime | None


# ── Stage history ──
class StageChange(BaseModel):
    to_stage: CrmStage
    note: str | None = None


class StageHistoryRead(_Read):
    id: uuid.UUID
    organization_id: uuid.UUID
    from_stage: CrmStage | None
    to_stage: CrmStage
    note: str | None = None
    created_by: uuid.UUID | None = None
    created_at: datetime


# ── Organizations ──
class _OwnerByName(BaseModel):
    """Pick the account owner by id, or by full name. A name that is not registered yet is
    created on the spot (full name only; the person need not be a system user)."""
    owner_name: str | None = Field(None, max_length=150)

    @field_validator("owner_name")
    @classmethod
    def _clean_owner_name(cls, v: str | None) -> str | None:
        return " ".join(v.split()) or None if v else None

    @model_validator(mode="after")
    def _owner_id_or_name(self):
        if getattr(self, "owner_id", None) and self.owner_name:
            raise ValueError("Send either owner_id or owner_name, not both")
        return self

class _Workflow(_OwnerByName):
    """Next action and last contact person. They are not columns the client sets directly:
    the next action is saved as an open action, the last contact as a contact."""
    next_action: str | None = None
    next_action_date: date | None = None
    last_contact_name: str | None = Field(None, max_length=150)

    @field_validator("next_action")
    @classmethod
    def _clean_next_action(cls, v: str | None) -> str | None:
        return (v.strip() or None) if v else None

    @field_validator("last_contact_name")
    @classmethod
    def _clean_contact(cls, v: str | None) -> str | None:
        return (" ".join(v.split()) or None) if v else None   
class OrganizationCreate(_Workflow):
    """ref_no, next_action and next_action_date are not accepted: the ID is assigned and the
    next action comes from the organization's open actions (POST /crm/actions)."""
    name: str = Field(min_length=1, max_length=200)
    org_type: OrganizationType | None = None
    owner_id: uuid.UUID | None = None   # CrmAccountOwner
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
    @model_validator(mode="after")
    def _date_needs_action(self):
        if self.next_action_date and not self.next_action:
            raise ValueError("next_action is required when next_action_date is set")
        return self


class OrganizationUpdate(_Workflow):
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
    ref_no: int | None
    name: str
    org_type: OrganizationType | None
    owner_id: uuid.UUID | None
    owner: OwnerRead | None = None
    stage: CrmStage
    tier: PriorityTier | None
    status_description: str | None
    next_action: str | None
    next_action_date: date | None
    blocker: str | None
    annual_value_etb: Decimal | None
    success_probability: int | None
    weighted_value_etb: Decimal | None = None
    reach_score: int | None
    need_score: int | None
    network_fit_score: int | None
    ease_score: int | None
    revenue_score: int | None
    weighted_score: Decimal | None
    url: str | None
    notes: str | None
    use_cases: list[UseCaseRead] = []
    use_cases_text: str = ""
    last_contact_name: str | None = None


class OrganizationDetail(OrganizationRead):
    contacts: list[ContactRead] = []
    open_action_count: int = 0
    overdue_action_count: int = 0
    audit: dict | None = None  # whatever build_stamp returns; tighten to your AuditStamp schema


# ── Bulk create / update (Excel-style: many organizations in one request, all or nothing) ──
class BulkOrganizationCreate(BaseModel):
    items: list[OrganizationCreate] = Field(min_length=1, max_length=500)


class OrganizationBulkUpdateItem(OrganizationUpdate):
    """Only the fields that are sent are changed. `stage` is allowed here (unlike the single
    PATCH) and writes a stage-history row, with `stage_note` as its note."""
    id: uuid.UUID
    stage: CrmStage | None = None
    stage_note: str | None = None


class BulkOrganizationUpdate(BaseModel):
    items: list[OrganizationBulkUpdateItem] = Field(min_length=1, max_length=500)


class BulkOrganizationResult(BaseModel):
    organizations: list[OrganizationRead]
    created_owners: list[OwnerRead] = []   # owners that did not exist and were registered by this request


# ── Dashboard overview ──
class Bucket(BaseModel):
    key: str | None
    count: int
    value_etb: Decimal


class OverviewTotals(BaseModel):
    organizations: int
    pipeline_value_etb: Decimal
    weighted_pipeline_etb: Decimal  # sum(annual_value * success_probability / 100)
    average_score: Decimal | None   # mean weighted score of scored organizations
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
    by_tier: list[Bucket]    # colors: GET /crm/scoring-config
    by_type: list[Bucket]
    actions: OverviewActions
    top_organizations: list[TopOrganization]
    recent_stage_changes: list[RecentStageChange]

