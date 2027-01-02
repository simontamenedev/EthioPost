
import importlib
import logging
from importlib.util import find_spec

from fastapi import APIRouter

from app.api.routes import (
    account,
    agents,
    analytics,
    audit_logs,
    auth,
    branches,
    commission_rates,
    commission_rules,
    crm,
     crm_audit,
    dashboard,
    districts,
    fsps,
    imports,
    permissions,
    service_type_targets,
    service_types,
    users,
)

logger = logging.getLogger(__name__)
api_router = APIRouter()

# EthioPost
for module in (
    auth,
    users,
    districts,
    branches,
    agents,
    dashboard,
    audit_logs,
    account,
    imports,
    analytics,
    commission_rates,
    fsps,
    service_types,
    commission_rules,
    service_type_targets,
    crm,
     crm_audit,   
    permissions,
):
    api_router.include_router(module.router)

# DFS (NGO funds). A route file that hasn't been copied yet is skipped with a warning;
# a file that exists but has a broken import still raises, so the error isn't hidden.
DFS_ROUTES = (
    "tenants",
    "regions",
    "programs",
    "funds",
    "donors",
    "contributions",
    "allocations",
    "beneficiaries",
    "disbursements",
    "ledger",
)

for name in DFS_ROUTES:
    path = f"app.api.routes.{name}"

    if find_spec(path) is None:
        logger.warning("DFS route not added yet: %s", path)
        continue

    api_router.include_router(importlib.import_module(path).router)
