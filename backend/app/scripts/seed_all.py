"""Run every seed in dependency order:  python -m app.scripts.seed_all

    --demo        also load the demo NGO data and test users
    --backfill    stamp old rows that have no commission yet
    --only NAME   run one step (repeatable), e.g. --only seed_crm

Run `alembic upgrade head` first. Each step skips what already exists, so it is
safe to run again after fixing a failure.
"""
import argparse
import importlib
import sys
from pathlib import Path

from sqlalchemy import event, select
from sqlalchemy.orm import Session

import app.models  # noqa: F401  (register every table)
from app.core.enums import UserRole
from app.db.session import SessionLocal
from app.models import Tenant, User
from app.scripts.seed_common import get_or_create

# (module, function). The order matters.
STEPS = [
    ("seed_regions", "run"),
    ("seed_branches", "run"),             # needs regions
    ("seed_districts", "main"),
    ("create_admin", "main"),             # later steps need an admin
    ("seed_commission_rules", "main"),    # providers and service types
    ("seed_commission_rates", "main"),
    ("seed_service_targets", "main"),
    ("seed_digital_wallet_opening", "main"),  # needs rules and targets
    ("seed_crm", "main"),
    # ("seed_demo", "run"),                 # only with --demo; needs regions
    # ("seed_org_admins", "run"),           # only with --demo; needs tenants and branches
]


DEMO_STEPS = {"seed_demo", "seed_org_admins"}


def admin_exists() -> bool:
    with SessionLocal() as db:
        return db.scalars(
            select(User.id).where(User.role == UserRole.PLATFORM_ADMIN, User.deleted_at.is_(None))
        ).first() is not None


def use_default_tenant() -> None:
    """Give the EthioPost tenant to every new row that requires a tenant_id."""
    with SessionLocal() as db:
        tenant_id = get_or_create(db, Tenant, {"slug": "ethiopost"}, name="EthioPost").id
        db.commit()

    def fill(session, flush_context, instances) -> None:
        for obj in session.new:
            column = obj.__table__.columns.get("tenant_id")
            if column is not None and not column.nullable and obj.tenant_id is None:
                obj.tenant_id = tenant_id

    event.listen(Session, "before_flush", fill)


def main() -> None:
    names = [name for name, _ in STEPS]
    parser = argparse.ArgumentParser(description="Run the seed scripts in order.")
    parser.add_argument("--demo", action="store_true")
    parser.add_argument("--backfill", action="store_true")
    parser.add_argument("--only", action="append", choices=names)
    args = parser.parse_args()

    steps = [
        (name, func) for name, func in STEPS
        if (name in args.only if args.only else args.demo or name not in DEMO_STEPS)
    ]

    if any(name == "seed_branches" for name, _ in steps):
        data = Path(__file__).parent / "data" / "postfinance_branches.json"
        if not data.exists():
            raise SystemExit(f"Missing branch data: {data}")

    # Import everything first, so a bad import fails before anything is written.
    loaded = [(name, getattr(importlib.import_module(f"{__package__}.{name}"), func)) for name, func in steps]

    use_default_tenant()

    for name, run_step in loaded:
        print(f"\n=== {name} ===")
        if name == "create_admin" and admin_exists():
            print("Platform admin already exists, skipped.")
            continue
        # Some steps read sys.argv themselves, so give each one only its own flags.
        sys.argv = [name] + (["--backfill"] if args.backfill and name == "seed_commission_rates" else [])
        try:
            run_step()
        except BaseException:
            print(f"\nStopped at {name}.", file=sys.stderr)
            raise

    print("\nAll seeds finished.")


if __name__ == "__main__":
    main()