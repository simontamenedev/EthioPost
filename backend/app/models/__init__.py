# app/models/__init__.py

# Existing models
from app.models.agent import Agent
from app.models.branch import Branch
from app.models.district import District
from app.models.user import User
from app.models.audit_log import AuditLog
from app.models.password_reset_token import PasswordResetToken
from app.models.agent_data import (
    AgentTransaction,
    CustomerRegistration,
    CustomerUpgrade,
)
from app.models.import_batch import ImportBatch
from app.models.commission_rate import CommissionRate
from app.models.financial_service_provider import FinancialServiceProvider
from app.models.service_type import ServiceType
from app.models.commission_rule import CommissionRule
from app.models.service_target import (
    DistrictTarget,
    DistrictTargetMonth,
    ServiceTypeTarget,
    ServiceTypeTargetItem,
)
from app.models.service_target_period import ServiceTypeTargetPeriod

# CRM models
from app.models.crm import (
    CrmAccountOwner,
    CrmAction,
    CrmContact,
    CrmOrganization,
    CrmScoringConfig,
    CrmStageHistory,
    CrmUseCase,
    CrmWorkstream,
)

# NGO / Fund Management models
from app.models.allocation import Allocation
from app.models.beneficiary import Beneficiary
from app.models.contribution import Contribution
from app.models.disbursement import Disbursement
from app.models.donor import Donor
from app.models.fund import Fund
from app.models.ledger import LedgerEntry
from app.models.program import Program
from app.models.region import Region
from app.models.task import Task
from app.models.user_branch import UserBranch
from app.models.tenant import Tenant
# Enums
from app.core.enums import (
    Status,
    UserRole,
)

__all__ = [
    # Existing models
    "Agent",
    "Branch",
    "District",
    "User",
    "Status",
    "UserRole",
    "AuditLog",
    "PasswordResetToken",
    "AgentTransaction",
    "CustomerRegistration",
    "CustomerUpgrade",
    "ImportBatch",
    "CommissionRate",
    "FinancialServiceProvider",
    "ServiceType",
    "CommissionRule",
    "ServiceTypeTarget",
    "ServiceTypeTargetItem",
    "DistrictTarget",
    "DistrictTargetMonth",
    "ServiceTypeTargetPeriod",

    # CRM
    "CrmAccountOwner",
    "CrmAction",
    "CrmContact",
    "CrmOrganization",
    "CrmScoringConfig",
    "CrmStageHistory",
    "CrmUseCase",
    "CrmWorkstream",

    # NGO / Fund Management
    "Tenant",
    "Allocation",
    "Beneficiary",
    "Contribution",
    "Disbursement",
    "Donor",
    "Fund",
    "LedgerEntry",
    "Program",
    "Region",
    "Task",
    "UserBranch",
]