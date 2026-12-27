"""
Centralized permission management.

Stored permissions:
{
    "users": ["view", "create", "update"],
    "funds": ["view", "create"],
    "regions": ["view"]
}

Platform admins have unrestricted access.
Shared reference modules are view-only for non-platform admins,
except "crm", which platform-level CRM users (no tenant) can also change.
"""

from typing import TypeAlias

from app.core.enums import UserRole


ACTIONS = ("view", "create", "update", "delete")

# Shared by all organizations; readable by other roles, changed by platform admins only.
REFERENCE_MODULES = (
    "agents",
    "districts",
    "service_types",
    "service_type_targets",
    "fsps",
    "commission_rates",
    "commission_rules",
    "crm",
)

# Module -> permitted actions
MODULES: dict[str, tuple[str, ...]] = {
    "users": ACTIONS,
    "tenants": ACTIONS,
    "regions": ACTIONS,
    "programs": ACTIONS,
    "donors": ACTIONS,
    "beneficiaries": ACTIONS,
    "contributions": ACTIONS,
    "allocations": ACTIONS,
    "disbursements": ACTIONS,
    "funds": ACTIONS,
    "branches": ACTIONS,
    "tasks": ACTIONS,
    "ledger": ("view",),
    "audit_logs": ("view",),
    "imports": ACTIONS,
    **{module: ACTIONS for module in REFERENCE_MODULES},
}

# Modules introduced after initial deployment
NEW_MODULES = (
    "donors",
    "beneficiaries",
    "contributions",
    "allocations",
    "disbursements",
    "ledger",
    "branches",
    "tasks",
    "imports",
    *REFERENCE_MODULES,
)

# Only platform admins can modify (CRM users are the exception for "crm").
GLOBAL_MODULES = {"tenants", "regions", "branches", "imports", *REFERENCE_MODULES}

# Not even viewable by other roles by default.
PLATFORM_ONLY = {"imports"}

Permissions: TypeAlias = dict[str, list[str]]

_WORK = (
    "programs",
    "donors",
    "beneficiaries",
    "contributions",
    "allocations",
    "disbursements",
    "tasks",
)


def full_permissions() -> Permissions:
    """Return all available permissions."""
    return {module: list(actions) for module, actions in MODULES.items()}


def default_permissions(role: UserRole) -> Permissions:
    """Generate default permissions according to the user's role."""

    if role == UserRole.PLATFORM_ADMIN:
        return full_permissions()

    if role == UserRole.TENANT_ADMIN:
        return {
            module: ["view"] if module in GLOBAL_MODULES else list(actions)
            for module, actions in MODULES.items()
            if module not in PLATFORM_ONLY
        }

    reference = {module: ["view"] for module in REFERENCE_MODULES}

    if role == UserRole.FUND_MANAGER:
        permissions = {module: ["view", "create", "update"] for module in _WORK}
        permissions.update(reference)
        permissions.update({
            "regions": ["view"],
            "branches": ["view"],
            "ledger": ["view"],
        })
        return permissions

    if role == UserRole.AUDITOR:
        return reference | {
            module: ["view"]
            for module in (*_WORK, "regions", "branches", "users", "ledger", "audit_logs")
        }

    if role == UserRole.USER:
        return {
            module: ["view"]
            for module in ("programs", "regions", "branches", "districts", "agents")
        }

    if role == UserRole.CRM_USER:
        return {"crm": list(ACTIONS)}

    if role == UserRole.DISTRICT_SUPERVISOR:
        permissions = {
            module: ["view"]
            for module in (
                "programs",
                "regions",
                "branches",
                "districts",
                "agents",
                "disbursements",
                "beneficiaries",
            )
        }
        permissions["tasks"] = ["view", "create", "update"]
        return permissions

    # FIELD_OFFICER and any unlisted role: least-privilege access
    return {
        "programs": ["view"],
        "regions": ["view"],
        "branches": ["view"],
        "districts": ["view"],
        "agents": ["view"],
        "disbursements": ["view"],
        "tasks": ["view", "update"],
        "beneficiaries": ["view", "create", "update"],
    }


def validate_permissions(value: Permissions) -> Permissions:
    """Reject unknown modules/actions and normalize permission lists."""

    clean: Permissions = {}

    for module, actions in value.items():
        if module not in MODULES:
            raise ValueError(f"Unknown module: {module}")

        if not isinstance(actions, list):
            raise ValueError(f"Actions for {module} must be a list.")

        bad = set(actions) - set(MODULES[module])

        if bad:
            raise ValueError(f"Invalid actions for {module}: {sorted(bad)}")

        if actions:
            clean[module] = [action for action in MODULES[module] if action in actions]

    return clean


def has_permission(user, module: str, action: str) -> bool:
    """Check whether a user can perform an action on a module."""

    if module not in MODULES or action not in MODULES[module]:
        return False

    if user.role == UserRole.PLATFORM_ADMIN:
        return True

    crm_writer = (
        module == "crm"
        and user.role == UserRole.CRM_USER
        and user.tenant_id is None
    )

    if module in GLOBAL_MODULES and action != "view" and not crm_writer:
        return False

    return action in (user.permissions or {}).get(module, [])