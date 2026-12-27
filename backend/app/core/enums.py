import enum


class Status(str, enum.Enum):
    ACTIVE = "active"
    INACTIVE = "inactive"


class UserRole(str, enum.Enum):
    ADMIN = "platform_admin"                    # existing: full access
    USER = "user"                      # existing: read-only
    PLATFORM_ADMIN = "platform_admin"  # cross-tenant, tenant_id is NULL
    TENANT_ADMIN = "tenant_admin"
    FUND_MANAGER = "fund_manager"
    FIELD_OFFICER = "field_officer"
    AUDITOR = "auditor"                # read-only
    DISTRICT_SUPERVISOR = "district_supervisor"
    CRM_USER = "crm_user"


class BranchScope(str, enum.Enum):
    ALL = "all"
    REGION = "region"
    SELECTED = "selected"


class AuditAction(str, enum.Enum):
    CREATE = "CREATE"
    UPDATE = "UPDATE"
    DELETE = "DELETE"


class CommissionType(str, enum.Enum):
    FLAT = "flat"        # fixed ETB amount (e.g. 18 Birr, 1 Birr per txn)
    PERCENT = "percent"  # percentage of `basis` (e.g. 15% of sold amount)


class CommissionBasis(str, enum.Enum):
    """What a PERCENT rate is applied to (ignored for FLAT)."""
    TXN_AMOUNT = "txn_amount"        # the transaction / sold amount
    FEE_COLLECTED = "fee_collected"  # charges collected from customers
    REVENUE = "revenue"              # revenue generated