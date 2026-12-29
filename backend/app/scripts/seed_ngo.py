"""Sample data for every NGO module:  python -m app.scripts.seed_ngo

Run after `alembic upgrade head` and `seed_regions`. For demo/test databases only:
it creates test logins. Safe to run again (existing rows are skipped).
Set SEED_ADMIN_PASSWORD to choose the test users' password, or type it when asked.
"""
import getpass
import os
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import select

import app.models  # noqa: F401  (register every table)
from app.db.session import SessionLocal
from app.models import (Allocation, Beneficiary, Branch, Contribution, Disbursement, Donor,
                        Fund, LedgerEntry, Program, Region, Tenant, User)
from app.models.enums import ApprovalStatus as S, FundType, LedgerEntryType as L, PaymentMethod as M
from app.scripts import seed_demo
from app.scripts.seed_common import get_or_create
from app.scripts.seed_org_admins import ORG_USERS, add_user

R, U = FundType.RESTRICTED, FundType.UNRESTRICTED

# Everything is keyed by organization slug. Amounts are ETB.
BRANCHES = {
    "hope-ethiopia": [("HE-ADM", "Hope Adama Office", "OR"), ("HE-BDR", "Hope Bahir Dar Office", "AM"),
                      ("HE-JIG", "Hope Jigjiga Office", "SO")],
    "clearwater": [("CW-SEM", "Clearwater Semera Office", "AF")],
}
FUNDS = {
    "hope-ethiopia": [("GEN", "General Fund", U), ("FOOD", "Food Security Fund", R)],
    "clearwater": [("WATER", "Water Access Fund", R)],
}
# (reference, donor, fund, amount, received)
CONTRIBUTIONS = {
    "hope-ethiopia": [
        ("SEED-C001", "Global Relief Foundation", "FOOD", 1_500_000, date(2026, 2, 10)),
        ("SEED-C002", "Ministry of Agriculture", "FOOD", 750_000, date(2026, 5, 4)),
        ("SEED-C003", "Global Relief Foundation", "GEN", 900_000, date(2026, 7, 15)),
        ("SEED-C004", "Tigist Bekele", "GEN", 50_000, date(2026, 11, 20))],
    "clearwater": [("SEED-C005", "Blue Planet Trust", "WATER", 1_200_000, date(2026, 3, 1))],
}
# (fund, program, amount, status)
ALLOCATIONS = {
    "hope-ethiopia": [("FOOD", "FOOD-OR", 1_200_000, S.APPROVED), ("GEN", "WASH-AM", 400_000, S.APPROVED),
                      ("GEN", "LIVE-SO", 300_000, S.APPROVED), ("FOOD", "FOOD-OR", 500_000, S.PENDING),
                      ("GEN", "LIVE-SO", 100_000, S.DRAFT)],
    "clearwater": [("WATER", "BORE-AF", 800_000, S.APPROVED)],
}
# (ref, name, sex, born, region, household)
BENEFICIARIES = {
    "hope-ethiopia": [
        ("HE-0001", "Almaz Worku", "female", date(1984, 3, 12), "Oromia", 6),
        ("HE-0002", "Kebede Alemu", "male", date(1975, 8, 2), "Oromia", 4),
        ("HE-0003", "Fatuma Ali", "female", date(1990, 1, 25), "Somali", 7),
        ("HE-0004", "Yohannes Gebre", "male", date(1968, 11, 9), "Amhara", 5),
        ("HE-0005", "Meseret Tadesse", "female", date(1995, 6, 18), "Amhara", 3)],
    "clearwater": [
        ("CW-0001", "Ahmed Mohammed", "male", date(1980, 4, 7), "Afar", 8),
        ("CW-0002", "Asiya Hussein", "female", date(1992, 9, 30), "Afar", 5)],
}
# (ref, program, beneficiary, branch, amount, method, status)
DISBURSEMENTS = {
    "hope-ethiopia": [
        ("SEED-D001", "FOOD-OR", "HE-0001", "HE-ADM", 6_000, M.MOBILE_MONEY, S.DISBURSED),
        ("SEED-D002", "FOOD-OR", "HE-0002", "HE-ADM", 4_500, M.BANK_TRANSFER, S.DISBURSED),
        ("SEED-D003", "LIVE-SO", "HE-0003", "HE-JIG", 12_000, M.CASH, S.APPROVED),
        ("SEED-D004", "WASH-AM", "HE-0004", "HE-BDR", 3_000, M.VOUCHER, S.PENDING),
        ("SEED-D005", "WASH-AM", "HE-0005", "HE-BDR", 3_000, M.MOBILE_MONEY, S.REJECTED)],
    "clearwater": [
        ("SEED-D006", "BORE-AF", "CW-0001", "CW-SEM", 15_000, M.BANK_TRANSFER, S.DISBURSED),
        ("SEED-D007", "BORE-AF", "CW-0002", "CW-SEM", 9_000, M.MOBILE_MONEY, S.FAILED)],
}


# Approximate town centres (latitude, longitude). The dashboard map skips branches without them.
COORDS = {"HE-ADM": (8.541, 39.269), "HE-BDR": (11.594, 37.391),
          "HE-JIG": (9.350, 42.795), "CW-SEM": (11.792, 41.008)}


def run() -> None:
    password = os.getenv("SEED_ADMIN_PASSWORD") or getpass.getpass("Password for test users: ")
    if not 8 <= len(password) <= 64:
        raise SystemExit("Password must be 8 to 64 characters.")
    os.environ["SEED_ADMIN_PASSWORD"] = password

    with SessionLocal() as db:
        regions = {r.code: r for r in db.scalars(select(Region).where(Region.deleted_at.is_(None)))}
    if not {"OR", "AM", "SO", "AF"} <= regions.keys():
        raise SystemExit("Regions are missing. Run `python -m app.scripts.seed_regions` first.")

    seed_demo.run()  # organizations, programs, donors, first beneficiaries

    with SessionLocal() as db:
        for slug in FUNDS:
            tenant = db.scalars(select(Tenant).where(Tenant.slug == slug, Tenant.deleted_at.is_(None))).one()
            t = tenant.id
            for suffix, title, role in ORG_USERS:
                add_user(db, password, f"{slug}-{suffix}", f"{tenant.name} {title}", role, tenant_id=t)
            db.flush()
            user = lambda suffix: db.scalars(select(User.id).where(
                User.username == f"{slug}-{suffix}", User.deleted_at.is_(None))).one()
            maker, approver = user("fund"), user("admin1")  # never approve your own entry
            now = datetime.now(UTC)

            def row(model, key: dict, **extra):
                return get_or_create(db, model, {"tenant_id": t, **key}, created_by=maker, **extra)

            def post(kind, amount, **link):
                """One ledger entry per source record."""
                source = {k: v for k, v in link.items() if k.endswith(("contribution_id", "allocation_id", "disbursement_id"))}
                get_or_create(db, LedgerEntry, {"tenant_id": t, "entry_type": kind, **source},
                              amount=Decimal(amount), currency="ETB", created_by=approver,
                              **{k: v for k, v in link.items() if k not in source})

            branches = {c: row(Branch, {"code": c}, name=n, region_id=regions[r].id)
                        for c, n, r in BRANCHES[slug]}
            for code, branch in branches.items():  # also fills rows from an earlier run
                if branch.latitude is None and branch.longitude is None:
                    branch.latitude, branch.longitude = COORDS[code]
            funds = {c: row(Fund, {"code": c}, name=n, fund_type=k, currency="ETB") for c, n, k in FUNDS[slug]}
            programs = {p.code: p for p in db.scalars(select(Program).where(
                Program.tenant_id == t, Program.deleted_at.is_(None)))}
            donors = {d.name: d for d in db.scalars(select(Donor).where(
                Donor.tenant_id == t, Donor.deleted_at.is_(None)))}

            for ref, donor, fund, amount, day in CONTRIBUTIONS[slug]:
                c = row(Contribution, {"reference": ref}, donor_id=donors[donor].id, fund_id=funds[fund].id,
                        amount=Decimal(amount), currency="ETB", received_on=day)
                post(L.CONTRIBUTION, amount, fund_id=c.fund_id, contribution_id=c.id)

            for fund, program, amount, state in ALLOCATIONS[slug]:
                done = state == S.APPROVED
                a = row(Allocation, {"fund_id": funds[fund].id, "program_id": programs[program].id,
                                     "amount": Decimal(amount)},
                        approval_status=state, approved_by=approver if done else None,
                        approved_at=now if done else None)
                if a.approval_status == S.APPROVED:
                    post(L.ALLOCATION, amount, fund_id=a.fund_id, program_id=a.program_id, allocation_id=a.id)

            people = {}
            for ref, name, sex, born, region, size in BENEFICIARIES[slug]:
                person = row(Beneficiary, {"external_ref": ref}, full_name=name, region=region,
                             household_size=size)
                person.sex = person.sex or sex
                person.date_of_birth = person.date_of_birth or born
                people[ref] = person

            for ref, program, person, branch, amount, method, state in DISBURSEMENTS[slug]:
                decided = state in (S.APPROVED, S.DISBURSED, S.FAILED)
                d = row(Disbursement, {"payment_reference": ref}, program_id=programs[program].id,
                        beneficiary_id=people[person].id, branch_id=branches[branch].id,
                        amount=Decimal(amount), currency="ETB", method=method, approval_status=state,
                        scheduled_for=date(2026, 12, 15), approved_by=approver if decided else None,
                        approved_at=now if decided else None,
                        disbursed_at=now if state == S.DISBURSED else None,
                        failure_reason="Sample: account not reachable" if state == S.FAILED else None)
                if d.approval_status == S.DISBURSED:
                    post(L.DISBURSEMENT, amount, program_id=d.program_id, disbursement_id=d.id)
        db.commit()
    print("NGO sample data is ready.")


if __name__ == "__main__":
    run()