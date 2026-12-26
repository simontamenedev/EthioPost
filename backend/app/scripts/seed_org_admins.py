"""Create test users for every role:  python -m app.scripts.seed_org_admins

Per organization: two organization admins, one fund manager and one auditor.
Without an organization: one field officer and one district supervisor, on one branch.
For demo and testing. Existing usernames are skipped, so it is safe to run again.
Set SEED_ADMIN_PASSWORD, or type the password when asked.
"""
import getpass
import os

from sqlalchemy import select

import app.models  # noqa: F401  (register every table)
from app.core.permissions import default_permissions
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import Branch, Tenant, User, UserBranch
from app.models.enums import BranchScope, UserRole

# (username suffix, title, role)
ORG_USERS = [
    ("admin1", "Admin 1", UserRole.TENANT_ADMIN),
    ("admin2", "Admin 2", UserRole.TENANT_ADMIN),
    ("fund", "Fund Manager", UserRole.FUND_MANAGER),
    ("auditor", "Auditor", UserRole.AUDITOR),
]
# (username, name, role)
BRANCH_USERS = [
    ("field-officer1", "Field Officer 1", UserRole.FIELD_OFFICER),
    ("district-supervisor1", "District Supervisor 1", UserRole.DISTRICT_SUPERVISOR),
]


def add_user(db, password: str, username: str, name: str, role: UserRole, **extra) -> None:
    email = f"{username}@example.com"
    exists = db.scalars(
        select(User.id).where(
            (User.username == username) | (User.email == email),
            User.deleted_at.is_(None),
        )
    ).first()
    if exists:
        print(f"{username}: already exists, skipped")
        return
    db.add(User(
        name=name[:150],
        username=username,
        email=email,
        role=role,
        hashed_password=hash_password(password),
        permissions=default_permissions(role),
        **extra,
    ))
    print(f"{username}: created")


def run() -> None:
    password = os.getenv("SEED_ADMIN_PASSWORD") or getpass.getpass("Password for test users: ")
    if not 8 <= len(password) <= 64:
        raise SystemExit("Password must be 8 to 64 characters.")

    with SessionLocal() as db:
        for tenant in db.scalars(select(Tenant).where(Tenant.deleted_at.is_(None))).all():
            for suffix, title, role in ORG_USERS:
                add_user(db, password, f"{tenant.slug[:40]}-{suffix}".lower(),
                         f"{tenant.name} {title}", role, tenant_id=tenant.id)

        branch = db.scalars(
            select(Branch).where(Branch.deleted_at.is_(None)).order_by(Branch.code).limit(1)
        ).first()
        if branch is None:
            print("No branches found, so no field officer or district supervisor. Run seed_branches first.")
        else:
            for username, name, role in BRANCH_USERS:
                link = UserBranch(tenant_id=getattr(branch, "tenant_id", None), branch_id=branch.id)
                add_user(db, password, username, name, role, tenant_id=None,
                         branch_scope=BranchScope.SELECTED, branch_links=[link])
        db.commit()


if __name__ == "__main__":
    run()
