"""app/models/crm.py: partnership CRM, based on the National Partnership Matrix."""
import enum
import uuid
from dataclasses import dataclass
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import (
    Boolean, CheckConstraint, Column, Date, DateTime, ForeignKey, Integer, Numeric,
    SmallInteger, String, Table, Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.db.base_model import BaseEntity, active_unique_index, enum_column

# Order matters only for display. Revenue = "Revenue Potential / Funding Capacity".
SCORE_FIELDS = ("reach_score", "need_score", "network_fit_score", "ease_score", "revenue_score")


@dataclass(frozen=True)
class ScoringRules:
    """Weights and tier cut-offs. Defaults come from the matrix; the live values are
    read from CrmScoringConfig so the scoring and tiers are configurable."""
    weights: dict
    tier_1_min: Decimal = Decimal("4")      # Tier 1: 4 and above
    tier_2_min: Decimal = Decimal("2.5")    # Tier 2: 2.5 up to 4; Tier 3: below 2.5
    tier_1_color: str = "#22C55E"           # green
    tier_2_color: str = "#F59E0B"           # amber
    tier_3_color: str = "#EF4444"           # red

    def color_for(self, tier: "PriorityTier | None") -> str | None:
        """Hex color for a tier, for badges and row highlighting in the UI."""
        return {
            PriorityTier.TIER_1: self.tier_1_color,
            PriorityTier.TIER_2: self.tier_2_color,
            PriorityTier.TIER_3: self.tier_3_color,
        }.get(tier)


DEFAULT_RULES = ScoringRules(weights={
    "reach_score": Decimal("0.25"), "need_score": Decimal("0.25"),
    "network_fit_score": Decimal("0.10"), "ease_score": Decimal("0.15"),
    "revenue_score": Decimal("0.25"),
})


class OrganizationType(str, enum.Enum):
    HUMANITARIAN_NGO = "humanitarian_ngo"   # Humanitarian/NGO
    BANK = "bank"
    INSURANCE = "insurance"
    MFI = "mfi"
    SACCO = "sacco"
    OTHER_FI = "other_fi"
    GOVERNMENT = "government"               # Government/Public Organization
    MEMBERSHIP = "membership"               # Membership Organization


class CrmStage(str, enum.Enum):
    """Matches the CRM Stage / Status dropdown. All accounts start as PROSPECT."""
    PROSPECT = "prospect"
    INVITATION_SUBMITTED = "invitation_submitted"      # Invitation letter submitted
    PROPOSAL_SUBMITTED = "proposal_submitted"          # Full-fledged proposal submitted
    DISCUSSION_PENDING = "discussion_pending"          # Discussion time being tracked/waiting for partner
    PROPOSAL_PRESENTED = "proposal_presented"          # Proposal presentation/discussion made
    UNDER_REVIEW = "under_review"                      # Partner is reviewing the proposal
    NEGOTIATION = "negotiation"                        # Negotiation underway
    AGREEMENT_PENDING = "agreement_pending"            # Fully aligned, agreement signing remaining
    AGREEMENT_SIGNED = "agreement_signed"
    PILOT_DESIGNED = "pilot_designed"
    PILOT_CONDUCTED = "pilot_conducted"
    OPERATING = "operating"                            # Operation started
    REJECTED = "rejected"                              # Proposal rejected/not accepted
    POSTPONED = "postponed"                            # Another contract exists; bid/EOI after it ends


STAGE_LABELS = {
    CrmStage.PROSPECT: "Prospect",
    CrmStage.INVITATION_SUBMITTED: "Invitation letter submitted",
    CrmStage.PROPOSAL_SUBMITTED: "Full-fledged proposal submitted",
    CrmStage.DISCUSSION_PENDING: "Discussion time being tracked/waiting for partner",
    CrmStage.PROPOSAL_PRESENTED: "Proposal presentation/discussion made",
    CrmStage.UNDER_REVIEW: "Under review: Proposal presentation/discussion made, partner is reviewing the proposal",
    CrmStage.NEGOTIATION: "Negotiation underway",
    CrmStage.AGREEMENT_PENDING: "Fully Aligned-Agreement signing process remaining",
    CrmStage.AGREEMENT_SIGNED: "Agreement signed",
    CrmStage.PILOT_DESIGNED: "Pilot designed",
    CrmStage.PILOT_CONDUCTED: "Pilot conducted",
    CrmStage.OPERATING: "Operation started",
    CrmStage.REJECTED: "Proposal rejected/not accepted",
    CrmStage.POSTPONED: "Postponed: Proposal/discussion made but another contract exists. "
                        "Bid/EOI will be issued once contract is over.",
}


class PriorityTier(str, enum.Enum):
    TIER_1 = "tier_1"
    TIER_2 = "tier_2"
    TIER_3 = "tier_3"


class ActionPriority(str, enum.Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class RiskLevel(str, enum.Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


# Seed data for the configurable lookup tables (from the matrix dropdown lists).
DEFAULT_USE_CASES = [
    "Humanitarian: Cash assistance; identity-linked payments; information; related services",
    "Agent Banking Services (CICO, Bill payment, etc)",
    "Government Related Agency Services (Assisted onboarding, certificate distribution, payment collection, etc)",
    "Insurance Related Services",
    "Information Dissemination Services",
    "International Remittance Services",
    "Other Agency Services",
]

DEFAULT_WORKSTREAMS = [
    "Shared / All Teams", "SIM Card", "Account Opening", "Libam Insurance", "Agent Management",
    "Partnership with Banks", "Partnership with MFI/SACCOs", "Partnership with NGOs",
    "Partnership with Government Partners", "Internal Agent Recruitment",
    "External Agent Recruitment", "SANMP Development and Go-Live",
    "Proposal and/or Strategy Development",
]


def score_and_tier(values: dict, rules: ScoringRules = DEFAULT_RULES):
    """(weighted_score, tier) from the five scores; (None, None) until all five are set.
    The single scoring rule: used by CrmOrganization.recalculate() and by the API."""
    if any(values.get(f) is None for f in SCORE_FIELDS):
        return None, None
    total = sum(values[f] * rules.weights[f] for f in SCORE_FIELDS)
    score = Decimal(total).quantize(Decimal("0.01"), ROUND_HALF_UP)  # tier follows the displayed score
    tier = (PriorityTier.TIER_1 if score >= rules.tier_1_min
            else PriorityTier.TIER_2 if score >= rules.tier_2_min
            else PriorityTier.TIER_3)
    return score, tier


organization_use_cases = Table(
    "crm_organization_use_cases", Base.metadata,
    Column("organization_id", ForeignKey("crm_organizations.id", ondelete="CASCADE"), primary_key=True),
    Column("use_case_id", ForeignKey("crm_use_cases.id", ondelete="CASCADE"), primary_key=True),
)


class CrmUseCase(BaseEntity):
    """Potential last-mile use case (configurable list)."""
    __tablename__ = "crm_use_cases"
    __table_args__ = (active_unique_index("uq_crm_use_cases_name_active", "name"),)

    name: Mapped[str] = mapped_column(String(200))


class CrmWorkstream(BaseEntity):
    """Workstream an action belongs to (configurable list)."""
    __tablename__ = "crm_workstreams"
    __table_args__ = (active_unique_index("uq_crm_workstreams_name_active", "name"),)

    name: Mapped[str] = mapped_column(String(200))


class CrmAccountOwner(BaseEntity):
    """Configurable register of Ethiopost account owners / assignment holders.
    Only a full name is required; people need not be system users (user_id is optional)."""
    __tablename__ = "crm_account_owners"
    __table_args__ = (active_unique_index("uq_crm_account_owners_name_active", "full_name"),)

    full_name: Mapped[str] = mapped_column(String(150))                  # e.g. "Abebe Teshome"
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), index=True)  # optional link


class CrmScoringConfig(BaseEntity):
    """Configurable weights (must total 1.00) and tier cut-offs. The newest active row is used."""
    __tablename__ = "crm_scoring_config"
    __table_args__ = (
        CheckConstraint("reach_weight + need_weight + network_fit_weight + ease_weight + revenue_weight = 1",
                        name="ck_crm_weights_total"),
        CheckConstraint("tier_1_min > tier_2_min", name="ck_crm_tier_order"),
    )

    reach_weight: Mapped[Decimal] = mapped_column(Numeric(4, 3), default=Decimal("0.25"))
    need_weight: Mapped[Decimal] = mapped_column(Numeric(4, 3), default=Decimal("0.25"))
    network_fit_weight: Mapped[Decimal] = mapped_column(Numeric(4, 3), default=Decimal("0.10"))
    ease_weight: Mapped[Decimal] = mapped_column(Numeric(4, 3), default=Decimal("0.15"))
    revenue_weight: Mapped[Decimal] = mapped_column(Numeric(4, 3), default=Decimal("0.25"))
    tier_1_min: Mapped[Decimal] = mapped_column(Numeric(3, 2), default=Decimal("4"))
    tier_2_min: Mapped[Decimal] = mapped_column(Numeric(3, 2), default=Decimal("2.5"))
    # Display colors as hex "#RRGGBB" (validate the format in the schema/service layer).
    tier_1_color: Mapped[str] = mapped_column(String(7), default="#22C55E")   # green
    tier_2_color: Mapped[str] = mapped_column(String(7), default="#F59E0B")   # amber
    tier_3_color: Mapped[str] = mapped_column(String(7), default="#EF4444")   # red

    def to_rules(self) -> ScoringRules:
        return ScoringRules(
            weights={
                "reach_score": self.reach_weight, "need_score": self.need_weight,
                "network_fit_score": self.network_fit_weight, "ease_score": self.ease_weight,
                "revenue_score": self.revenue_weight,
            },
            tier_1_min=self.tier_1_min, tier_2_min=self.tier_2_min,
            tier_1_color=self.tier_1_color, tier_2_color=self.tier_2_color,
            tier_3_color=self.tier_3_color,
        )


class CrmOrganization(BaseEntity):
    __tablename__ = "crm_organizations"
    __table_args__ = (
        active_unique_index("uq_crm_organizations_name_active", "name"),
        *(CheckConstraint(f"{c} BETWEEN 1 AND 5", name=f"ck_crm_{c}") for c in SCORE_FIELDS),
        CheckConstraint("success_probability BETWEEN 0 AND 100", name="ck_crm_probability"),
    )

    ref_no: Mapped[int | None] = mapped_column(Integer, unique=True)   # matrix "ID", assigned by the service
    name: Mapped[str] = mapped_column(String(200))                     # Organization / Platform
    org_type: Mapped[OrganizationType | None] = mapped_column(enum_column(OrganizationType), index=True)
    # Business/Account Owner-Ethiopost (from the configurable CrmAccountOwner register)
    owner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("crm_account_owners.id"), index=True)
    stage: Mapped[CrmStage] = mapped_column(enum_column(CrmStage), default=CrmStage.PROSPECT, index=True)
    tier: Mapped[PriorityTier | None] = mapped_column(enum_column(PriorityTier), index=True)
    status_description: Mapped[str | None] = mapped_column(Text)
    next_action: Mapped[str | None] = mapped_column(Text)              # Next Action expected from Ethiopost
    next_action_date: Mapped[date | None] = mapped_column(Date, index=True)  # Next Action Date
    blocker: Mapped[str | None] = mapped_column(Text)                  # Blocker/Challenges
    annual_value_etb: Mapped[Decimal | None] = mapped_column(Numeric(16, 2))
    success_probability: Mapped[int | None] = mapped_column(SmallInteger)  # percent, 0-100

    reach_score: Mapped[int | None] = mapped_column(SmallInteger)
    need_score: Mapped[int | None] = mapped_column(SmallInteger)
    network_fit_score: Mapped[int | None] = mapped_column(SmallInteger)
    ease_score: Mapped[int | None] = mapped_column(SmallInteger)
    revenue_score: Mapped[int | None] = mapped_column(SmallInteger)    # Revenue Potential / Funding Capacity
    weighted_score: Mapped[Decimal | None] = mapped_column(Numeric(3, 2))

    url: Mapped[str | None] = mapped_column(String(500))               # URL / other references
    notes: Mapped[str | None] = mapped_column(Text)

    owner: Mapped["CrmAccountOwner | None"] = relationship(foreign_keys=[owner_id])
    # Potential Last-Mile Use Cases (many per organization, from the configurable CrmUseCase list)
    use_cases: Mapped[list[CrmUseCase]] = relationship(secondary=organization_use_cases)
    contacts: Mapped[list["CrmContact"]] = relationship(cascade="all, delete-orphan")
    actions: Mapped[list["CrmAction"]] = relationship(cascade="all, delete-orphan")
    stage_history: Mapped[list["CrmStageHistory"]] = relationship(cascade="all, delete-orphan")

    @property
    def owner_name(self) -> str | None:
        return self.owner.full_name if self.owner else None

    @property
    def use_cases_text(self) -> str:
        """Matrix-style text for the use-cases column, e.g. for export."""
        return "; ".join(u.name for u in self.use_cases if u.deleted_at is None)

    @property
    def weighted_value_etb(self) -> Decimal | None:
        """This account's share of the Weighted Pipeline KPI: annual value x probability."""
        if self.annual_value_etb is None or self.success_probability is None:
            return None
        return (self.annual_value_etb * self.success_probability / 100).quantize(Decimal("0.01"))

    def sync_next_action(self) -> None:
        """Copy the earliest open (not completed, not deleted) action into next_action /
        next_action_date so the matrix row shows it. Call after adding, editing, completing
        or deleting an action."""
        open_actions = [a for a in self.actions if a.completed_at is None and a.deleted_at is None]
        if not open_actions:
            self.next_action = None
            self.next_action_date = None
            return
        # Earliest due date first; actions without a date come last.
        nxt = min(open_actions, key=lambda a: (a.due_date is None, a.due_date or date.max))
        self.next_action = nxt.description
        self.next_action_date = nxt.due_date

    def recalculate(self, rules: ScoringRules = DEFAULT_RULES) -> None:
        """Call after changing scores (pass CrmScoringConfig.to_rules()). Until all five
        scores are set, a manually chosen tier is kept."""
        score, tier = score_and_tier({f: getattr(self, f) for f in SCORE_FIELDS}, rules)
        self.weighted_score = score
        if tier is not None:
            self.tier = tier
    @property
    def last_contact_name(self) -> str | None:
        """Full name of the contact flagged as the last contact person."""
        for c in self.contacts:
            if c.deleted_at is None and c.is_last_contact:
                return c.full_name
        return None         


class CrmContact(BaseEntity):
    __tablename__ = "crm_contacts"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crm_organizations.id", ondelete="CASCADE"), index=True)
    full_name: Mapped[str] = mapped_column(String(150))
    position: Mapped[str | None] = mapped_column(String(150))
    phone: Mapped[str | None] = mapped_column(String(30))
    email: Mapped[str | None] = mapped_column(String(254))
    is_last_contact: Mapped[bool] = mapped_column(Boolean, default=False)  # "Last Contact Person of Partner"


class CrmAction(BaseEntity):
    """A next step expected from Ethiopost; completed ones form the activity log."""
    __tablename__ = "crm_actions"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crm_organizations.id", ondelete="CASCADE"), index=True)
    # Assignment holder (same configurable register as account owners; need not be a system user)
    assigned_to_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("crm_account_owners.id"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("crm_contacts.id", ondelete="SET NULL"))
    workstream_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("crm_workstreams.id"), index=True)
    description: Mapped[str] = mapped_column(Text)
    priority: Mapped[ActionPriority | None] = mapped_column(enum_column(ActionPriority))
    risk_level: Mapped[RiskLevel | None] = mapped_column(enum_column(RiskLevel))
    start_date: Mapped[date | None] = mapped_column(Date)
    due_date: Mapped[date | None] = mapped_column(Date, index=True)   # Next Action Date / deadline
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    workstream: Mapped[CrmWorkstream | None] = relationship()
    assigned_to: Mapped[CrmAccountOwner | None] = relationship(foreign_keys=[assigned_to_id])


class CrmStageHistory(BaseEntity):
    """created_by and created_at record who changed the stage and when."""

    __tablename__ = "crm_stage_history"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crm_organizations.id", ondelete="CASCADE"), index=True)
    from_stage: Mapped[CrmStage | None] = mapped_column(enum_column(CrmStage))
    to_stage: Mapped[CrmStage] = mapped_column(enum_column(CrmStage))
    note: Mapped[str | None] = mapped_column(Text)