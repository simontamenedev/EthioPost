"""app/models/crm.py: partnership CRM, based on the National Partnership Matrix."""
import enum
import uuid
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import (
    CheckConstraint, Column, Date, DateTime, ForeignKey, Numeric, SmallInteger, String, Table, Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.db.base_model import BaseEntity, active_unique_index, enum_column

WEIGHTS = {
    "reach_score": Decimal("0.25"), "need_score": Decimal("0.25"),
    "network_fit_score": Decimal("0.10"), "ease_score": Decimal("0.15"),
    "revenue_score": Decimal("0.25"),
}


class OrganizationType(str, enum.Enum):
    HUMANITARIAN_NGO = "humanitarian_ngo"
    BANK = "bank"
    INSURANCE = "insurance"
    MFI = "mfi"
    SACCO = "sacco"
    OTHER_FI = "other_fi"
    GOVERNMENT = "government"
    MEMBERSHIP = "membership"


class CrmStage(str, enum.Enum):
    PROSPECT = "prospect"
    INVITATION_SUBMITTED = "invitation_submitted"
    DISCUSSION_PENDING = "discussion_pending"
    PROPOSAL_SUBMITTED = "proposal_submitted"
    UNDER_REVIEW = "under_review"
    NEGOTIATION = "negotiation"
    AGREEMENT_PENDING = "agreement_pending"
    AGREEMENT_SIGNED = "agreement_signed"
    PILOT_DESIGNED = "pilot_designed"
    PILOT_CONDUCTED = "pilot_conducted"
    OPERATING = "operating"
    POSTPONED = "postponed"
    REJECTED = "rejected"


class PriorityTier(str, enum.Enum):
    TIER_1 = "tier_1"
    TIER_2 = "tier_2"
    TIER_3 = "tier_3"


organization_use_cases = Table(
    "crm_organization_use_cases", Base.metadata,
    Column("organization_id", ForeignKey("crm_organizations.id", ondelete="CASCADE"), primary_key=True),
    Column("use_case_id", ForeignKey("crm_use_cases.id", ondelete="CASCADE"), primary_key=True),
)


class CrmUseCase(BaseEntity):
    __tablename__ = "crm_use_cases"
    __table_args__ = (active_unique_index("uq_crm_use_cases_name_active", "name"),)

    name: Mapped[str] = mapped_column(String(200))


class CrmOrganization(BaseEntity):
    __tablename__ = "crm_organizations"
    __table_args__ = (
        active_unique_index("uq_crm_organizations_name_active", "name"),
        *(CheckConstraint(f"{c} BETWEEN 1 AND 5", name=f"ck_crm_{c}") for c in WEIGHTS),
        CheckConstraint("success_probability BETWEEN 0 AND 100", name="ck_crm_probability"),
    )

    name: Mapped[str] = mapped_column(String(200))
    org_type: Mapped[OrganizationType | None] = mapped_column(enum_column(OrganizationType), index=True)
    owner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), index=True)
    stage: Mapped[CrmStage] = mapped_column(enum_column(CrmStage), default=CrmStage.PROSPECT, index=True)
    tier: Mapped[PriorityTier | None] = mapped_column(enum_column(PriorityTier), index=True)
    status_description: Mapped[str | None] = mapped_column(Text)
    blocker: Mapped[str | None] = mapped_column(Text)
    annual_value_etb: Mapped[Decimal | None] = mapped_column(Numeric(16, 2))
    success_probability: Mapped[int | None] = mapped_column(SmallInteger)

    reach_score: Mapped[int | None] = mapped_column(SmallInteger)
    need_score: Mapped[int | None] = mapped_column(SmallInteger)
    network_fit_score: Mapped[int | None] = mapped_column(SmallInteger)
    ease_score: Mapped[int | None] = mapped_column(SmallInteger)
    revenue_score: Mapped[int | None] = mapped_column(SmallInteger)
    weighted_score: Mapped[Decimal | None] = mapped_column(Numeric(3, 2))

    url: Mapped[str | None] = mapped_column(String(500))
    notes: Mapped[str | None] = mapped_column(Text)

    use_cases: Mapped[list[CrmUseCase]] = relationship(secondary=organization_use_cases)
    contacts: Mapped[list["CrmContact"]] = relationship(cascade="all, delete-orphan")
    actions: Mapped[list["CrmAction"]] = relationship(cascade="all, delete-orphan")
    stage_history: Mapped[list["CrmStageHistory"]] = relationship(cascade="all, delete-orphan")

    def recalculate(self) -> None:
        """Call after changing scores. Until all five are set, a manually chosen tier is kept."""
        if any(getattr(self, f) is None for f in WEIGHTS):
            self.weighted_score = None
            return
        total = sum(getattr(self, f) * w for f, w in WEIGHTS.items())
        self.weighted_score = total.quantize(Decimal("0.01"), ROUND_HALF_UP)
        self.tier = (PriorityTier.TIER_1 if total >= 4
                     else PriorityTier.TIER_2 if total >= Decimal("2.5")
                     else PriorityTier.TIER_3)


class CrmContact(BaseEntity):
    __tablename__ = "crm_contacts"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crm_organizations.id", ondelete="CASCADE"), index=True)
    full_name: Mapped[str] = mapped_column(String(150))
    position: Mapped[str | None] = mapped_column(String(150))
    phone: Mapped[str | None] = mapped_column(String(30))
    email: Mapped[str | None] = mapped_column(String(254))


class CrmAction(BaseEntity):
    """A next step expected from Ethiopost; completed ones form the activity log."""
    __tablename__ = "crm_actions"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crm_organizations.id", ondelete="CASCADE"), index=True)
    assigned_to_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("crm_contacts.id", ondelete="SET NULL"))
    description: Mapped[str] = mapped_column(Text)
    due_date: Mapped[date | None] = mapped_column(Date, index=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CrmStageHistory(BaseEntity):
    """created_by and created_at record who changed the stage and when."""

    __tablename__ = "crm_stage_history"

    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crm_organizations.id", ondelete="CASCADE"), index=True)
    from_stage: Mapped[CrmStage | None] = mapped_column(enum_column(CrmStage))
    to_stage: Mapped[CrmStage] = mapped_column(enum_column(CrmStage))
