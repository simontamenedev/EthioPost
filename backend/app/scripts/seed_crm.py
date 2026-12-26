"""Seed the partnership CRM from the Ethiopost DFS National Partnership Matrix (Dec 2026).

Usage:
    python -m scripts.seed_crm             # insert
    python -m scripts.seed_crm --dry-run   # show what would happen, write nothing

What it does (nothing existing is edited or overwritten):
  1. Lookup lists: the 7 use cases, the 13 workstreams, and the named account owners.
  2. The default scoring configuration (weights 25/25/10/15/25, tiers 4 / 2.5, green/amber/red).
  3. One organization per matrix row: stage, tier, scores, URL, value, owner, use cases, the
     stage-history entry, and the contacts / next actions that the matrix records.

Safe to re-run: anything that already exists (matched by name) is skipped.

Check these (the judgement calls):
  * Organization type is blank for almost every row of the matrix, so it is INFERRED from the
    section the row sits in (NGOs, microfinance, SACCOs, cooperatives, banks...). See org_type().
  * Tier is imported exactly as written in the matrix. Seven rows (IDs 10-16) plus ACTED (28) and
    Islamic Relief (29) score exactly 4.00 but are Tier 2, while the rule says Tier 1 is "4 and above".
    The seed keeps the sheet's tier and lists these rows. Re-score with PUT /crm/scoring-config
    ?recalculate=true if the rule should win.
  * ID 35 appears twice in the matrix as "World Vision Ethiopia" (same name as ID 6). The unique
    name rule means the second one is skipped and reported. Caritas Germany (merged under 35),
    IceAddis and Trocaire (merged under 36) have no ID of their own, so they get 160-162.
  * The IRC sentence about its 2-year bid cycle sits in the "Next Action" column of the matrix, but
    it is a status note, so it is saved as the status description.
  * Rows 23 (Hope Enterprises) and 25 (Finish Refugee Council) have reference URLs that look like
    they belong to other organizations (acso.gov.et, worldbank.org). They are imported as written.
  * "$ -" annual values are stored as empty, not 0.
"""
import sys
from decimal import Decimal

from sqlalchemy import func, select

from app.core.audit_context import request_ctx
from app.core.enums import UserRole
from app.db.session import SessionLocal
from app.models import User
from app.models.crm import (
    DEFAULT_RULES, DEFAULT_USE_CASES, DEFAULT_WORKSTREAMS, SCORE_FIELDS, CrmAccountOwner,
    CrmAction, CrmContact, CrmOrganization, CrmScoringConfig, CrmStage, CrmStageHistory,
    CrmUseCase, CrmWorkstream, OrganizationType as T, PriorityTier,
)

OWNERS = ["Sisay", "Mitiku", "Giuliano"]  # named in the matrix; register the rest in the app

# ID|Organization / Platform, in matrix order
ROWS = """
1|UNHCR
2|WFP
3|Norwegian Refugee Council
4|International Rescue Committee
5|Danish Refugee Council
6|World Vision Ethiopia
7|Save the Children Ethiopia
8|Mercy Corps Ethiopia
9|Catholic Relief Services
10|Plan International Ethiopia
11|Action Against Hunger
12|GOAL Ethiopia
13|Concern Worldwide Ethiopia
14|ZOA Ethiopia
15|People in Need Ethiopia
16|HelpAge International Ethiopia
17|Consortium of Christian Relief and Development Associations (CCRDA)
18|ORDA Ethiopia
19|Amref Health Africa in Ethiopia
20|Refugees and Returnees Service
21|CRRSA
22|Ethiopian Health Insurance Agency(EHIA)
23|Hope Enterprises
24|CARE Ethiopia
25|Finish Refugee Council
26|IOM
27|WHO
28|ACTED Ethiopia
29|Islamic Relief Ethiopia
30|Ethiopian Disaster Risk Management Commission
31|Productive Safety Net program (PSNP)
32|FAO
33|ILO
34|UNDP
35|World Vision Ethiopia
160|Caritas Germany
36|Hope Walks Ethiopia
161|IceAddis
162|Trócaire
37|Catholic Caritas Ethiopia (CCE)
38|Ethiopian Red Cross Society
39|St.George Fottball Club Fan Association
40|Ethiopian Buna Sport Club Fan Association
41|KebronHill Microfinance Institution
42|Midre-Geez Microfinance Institution S.C
43|Mefthe Microfinance S.C
44|kefita Microfinance S.C
45|Rama Microfinance S.C
46|Bilale Microfinance S.C
47|Torban Microfinance S.C
48|Semien microfinance S.C
49|Marchiwa Microfinance S.C
50|Awra Amba Microfinance S.C
51|Amal Microfinance S.C
52|yeshewabirhan microfinance S.C
53|Akufada Microfinance S.C
54|Neo Microfinance S.C
55|Elsabi microfinance S.C
56|Tana Microfinance Institutions S.C
57|Binget Microfinance Institution S.C
58|Yegna Microfinance Institution S.C
59|Harar Microfinance Institution S.Co
60|Tirit Microfinance Institutions
61|GOGIBA Microfinance Institution S.C.
62|Liyu Microfinance Institution S.C
63|KAAFI Microfinance Institution S.C.
64|SAHAL Microfinance Institution S.C
65|Grand Microfinance Institution S.C
66|Debo Microfinance Institution S.C.
67|Yemsirach Microfinance Institution S.C.
68|Sheger Microfinance Institution S.C.
69|Kershi Microfinance Institution S.C.
70|Afar Microfinance Institution S.C
71|Rays Microfinance Institution S.C.
72|Adaday Microfinance Institution S.C.
73|Nisir Microfinance Institution S.C.
74|Lideta Microfinance Institution S.C.
75|Dynamic Microfinance S.C.
76|Gambella Microfinancing S.C.
77|Tesfa Microfinance Institution S.C.
78|Lefayeda Credit and Saving S.C.
79|Digaf Micro Credit Provider S.C.
80|ONE Microfinance Institution S.C.
81|Dire Microfinance Institution S.C.
82|Aggar Microfinance S.C.
83|Kendil Microfinance Institution S.C.
84|Meklit Microfinance Institution S.C.
85|Peace Micro Financing S.C.
86|Buusaa Gonofaa MicroFinancing S.C.
87|Africa Village Financial Services S.C.
88|Vision Fund Microfinance Institution S.C.
89|Gasha Micro Financing S.C
90|Dedebit Credit and Saving Institution S.C.
91|Metemamen Microfinancing Institution S.C.
92|Benishangul-Gumuz Microfinancing S.C.
93|Wasasa Microfinance Institution S.C.
94|ESHET Microfinance Institution S.C.
95|Harbu Microfinancing Institution S.C.
96|Amhara Credit and Saving Institution S. Co.
97|Awach Saving and Credit Cooperative
98|Amigos Saving and Credit Cooperative
99|Addis Ababa University Employees SACCO
100|Ethiopian Airlines Employees SACCO
101|Ethiopian Electric Power Employees SACCO
102|Ethiopian Electric Utility Employees SACCO
103|Commercial Bank of Ethiopia Employees SACCO
104|Ethio telecom Employees SACCO
105|Ethiopian Insurance Corporation Employees SACCO
106|Addis Ababa City Administration Employees SACCO
107|Federal Government Employees SACCO
108|Oromia Saving and Credit Cooperative Federation
109|Amhara Saving and Credit Cooperative Federation
110|Sidama Saving and Credit Cooperative Federation
111|South Ethiopia Saving and Credit Cooperative Federation
112|Tigray Saving and Credit Cooperative Federation
113|Lume Adama Farmers Cooperative Union SACCO network
114|Oromia Coffee Farmers Cooperative Union
115|Sidama Coffee Farmers Cooperative Union
116|Yirgacheffe Coffee Farmers Cooperative Union
117|Kaffa Forest Coffee Farmers Cooperative Union
118|Bench Maji Coffee Farmers Cooperative Union
119|Oromia Farmers Cooperative Union
120|Merkeb Farmers Cooperative Union
121|Gozamen Farmers Cooperative Union
122|Damot Farmers Cooperative Union
123|Becho-Woliso Farmers Cooperative Union
124|Ada’a Dairy Cooperative
125|Meki Batu Fruit and Vegetable Growers Cooperative Union
126|Tsehay Farmers Cooperative Union
127|Ahadu Bank
128|Awash Bank
129|Bank of Abysinia
130|CBE
131|Coop Bank
132|Dashen Bank
133|Enat Bank
134|Global Bank
135|Hijra Bank
136|Nib International Bank
137|Oromia Bank
138|Shebele Bank
139|Sinqe Bank
140|Tsedey Bank
141|Wegagen Bank
142|Zemzem Bank
143|Mpesa/Safaricom
144|Ethiotelecom/TeleBirr
145|Goh Bank
146|Omo Bank
147|Sidama Bank
148|Tsehaye Bank
149|Zemen Bank
150|Abay Bank
151|Addis Bank
152|Amhara Bank
153|Anbessa Bank
154|Birhan Bank
155|Bunna Bank
156|Gedda Bank
157|Hibret Bank
158|Ramis Bank
159|Siket Bank
"""

# ── CRM stage: everything is "Invitation letter submitted" except these ──
S = CrmStage
STAGES = {
    2: S.POSTPONED, 3: S.UNDER_REVIEW, 4: S.POSTPONED, 5: S.PROPOSAL_SUBMITTED,
    9: S.DISCUSSION_PENDING, 20: S.DISCUSSION_PENDING, 21: S.DISCUSSION_PENDING,
    22: S.DISCUSSION_PENDING, 25: S.UNDER_REVIEW, 26: S.DISCUSSION_PENDING,
    28: S.DISCUSSION_PENDING, 36: S.UNDER_REVIEW, 37: S.UNDER_REVIEW, 58: S.UNDER_REVIEW,
    65: S.UNDER_REVIEW, 88: S.AGREEMENT_PENDING, 136: S.AGREEMENT_SIGNED,
    143: S.AGREEMENT_PENDING, 144: S.REJECTED, 160: S.UNDER_REVIEW, 161: S.UNDER_REVIEW,
    162: S.UNDER_REVIEW,
    **{i: S.UNDER_REVIEW for i in (128, 130, 131, 132, 133, 135, 139, 140, 141, 149, 155, 157)},
}

# ── Priority tier as written in the matrix (blank = not chosen yet) ──
TIER_1 = {*range(1, 10), 17, 18, 20, 22, 24, 25, 26, 30, 31, 32, 34, 38, 58,
          71, 73, 79, 81, 86, 88, 90, 93, 96, *range(97, 105), 114}
TIER_2 = {*range(10, 17), 19, 21, 23, 27, 28, 29, 33, 36, 37, 39, 40, 161, 162}
TIER_3 = {160}

# ── Scores: reach, need, network fit, ease, revenue/funding (rows 22 and 35+ are unscored) ──
_4 = (4, 4, 4, 4, 4)
SCORES = {
    1: (5, 5, 5, 4, 5), 2: (5, 5, 5, 4, 5), 3: (5, 5, 5, 4, 4), 4: (5, 5, 5, 4, 4),
    5: (5, 5, 5, 4, 4), 6: (5, 4, 5, 4, 4), 7: (5, 4, 5, 4, 4), 8: (5, 5, 5, 4, 4),
    9: (5, 4, 5, 4, 4), 10: _4, 11: _4, 12: _4, 13: _4, 14: _4, 15: _4, 16: _4,
    17: (5, 4, 5, 4, 4), 18: (5, 4, 5, 4, 4), 19: (4, 3, 4, 4, 4), 20: (5, 5, 5, 4, 5),
    21: (4, 4, 4, 4, 3), 23: (4, 4, 4, 4, 3), 24: (5, 4, 5, 4, 4), 25: (5, 5, 5, 3, 5),
    26: (5, 5, 5, 4, 5), 27: (4, 3, 4, 4, 4), 28: _4, 29: _4, 30: (5, 5, 5, 4, 5),
    31: (5, 5, 5, 3, 5), 32: (5, 5, 5, 4, 5), 33: (4, 3, 4, 4, 4), 34: (5, 4, 5, 4, 5),
}

URLS = {
    1: "https://ethiopia.un.org/en/about/un-entities-in-country",
    2: "https://www.wfp.org/countries/ethiopia",
    3: "https://www.nrc.no/countries/africa/ethiopia/",
    4: "https://www.rescue.org/country/ethiopia",
    5: "https://drc.ngo/where-we-work/east-africa-great-lakes/ethiopia/",
    6: "https://www.wvi.org/ethiopia",
    7: "https://ethiopia.savethechildren.net/",
    8: "https://www.mercycorps.org/where-we-work/ethiopia",
    9: "https://www.crs.org/our-work-overseas/where-we-work/ethiopia",
    10: "https://plan-international.org/ethiopia/",
    11: "https://www.actionagainsthunger.org/location/africa/ethiopia/",
    12: "https://www.goalglobal.org/countries/ethiopia/",
    13: "https://www.concern.net/where-we-work/ethiopia",
    14: "https://www.zoa-international.com/country/ethiopia",
    15: "https://www.peopleinneed.net/where-we-work/ethiopia",
    16: "https://www.helpage.org/where-we-work/africa/ethiopia/",
    17: "https://www.crdaethiopia.org/",
    18: "https://ordaethiopia.org/",
    19: "https://amref.org/ethiopia/",
    20: "https://rrs.gov.et/",
    21: "https://aacrrsa.gov.et/",
    23: "https://www.acso.gov.et/",
    24: "https://www.care.org/our-work/where-we-work/ethiopia/",
    25: "https://www.worldbank.org/en/country/ethiopia",
    26: "https://ethiopia.iom.int/",
    27: "https://www.afro.who.int/countries/ethiopia",
    28: "https://www.acted.org/en/countries/ethiopia/",
    29: "https://www.islamic-relief.org/where-we-work/ethiopia/",
    30: "https://edrmc.gov.et/",
    31: "https://www.worldbank.org/en/country/ethiopia",
    32: "https://www.fao.org/ethiopia/en/",
    33: "https://www.ilo.org/africa/countries-covered/ethiopia/lang--en/index.htm",
    34: "https://www.undp.org/ethiopia",
}

VALUES = {2: Decimal("25000000"), 21: Decimal("1000000")}   # ETB; "$ -" rows are left empty
OWNER_BY_REF = {1: "Sisay"}
HUMANITARIAN_USE_CASE_REFS = {1, 2}   # the only rows with a use case filled in
STATUS_NOTES = {
    4: ("Had discussion with IRC and later received email that confirms they follow a bid procedure "
        "by which Ethiopost will be invited when the time comes. The bid is conducted every 2 years."),
}
CONTACTS = {   # the "Last Contact Person of Partner" column
    2: dict(full_name="Ashenafi", email="Ashenafi.gebremedhin@wfp.org", phone="0911898728"),
    4: dict(full_name="Nafkot"),
    21: dict(full_name="Mr. Yosef", position="Director", phone="0911013231"),
}
ACTIONS = {    # the "Next Action expected from Ethiopost" column
    2: "Reminder: phone 0911898728 / email Ashenafi.gebremedhin@wfp.org",
    21: "Reminder: phone 0911013231 (Yosef, Director)",
}


def org_type(ref: int) -> T:
    """Inferred from the matrix section (the Type column is blank for almost every row)."""
    if ref in (20, 21, 22, 30, 31):
        return T.GOVERNMENT
    if ref in (39, 40) or 114 <= ref <= 126:
        return T.MEMBERSHIP
    if ref in (143, 144):
        return T.OTHER_FI
    if ref == 23 or 41 <= ref <= 96:
        return T.MFI
    if 97 <= ref <= 113:
        return T.SACCO
    if 127 <= ref <= 159:
        return T.BANK
    return T.HUMANITARIAN_NGO


def tier_of(ref: int) -> PriorityTier | None:
    return (PriorityTier.TIER_1 if ref in TIER_1 else PriorityTier.TIER_2 if ref in TIER_2
            else PriorityTier.TIER_3 if ref in TIER_3 else None)


def get_or_create(db, model, column, value: str, audit: dict):
    row = db.scalars(
        select(model).where(func.lower(column) == value.lower(), model.deleted_at.is_(None))
    ).first()
    if row:
        return row, False
    row = model(**{column.key: value}, **audit)
    db.add(row)
    db.flush()
    return row, True


def main() -> None:
    dry_run = "--dry-run" in sys.argv
    request_ctx.set({"ip_address": None, "user_agent": "seed_crm"})

    with SessionLocal() as db:
        admin = db.scalars(
            select(User).where(User.role == UserRole.PLATFORM_ADMIN, User.deleted_at.is_(None)).order_by(User.created_at)
        ).first()
        if admin is None:
            raise SystemExit("No admin user found. Run `python -m scripts.create_admin` first.")
        audit = {"created_by": admin.id, "updated_by": admin.id}

        # 1. lookup lists
        use_cases = {}
        for name in DEFAULT_USE_CASES:
            use_cases[name], _ = get_or_create(db, CrmUseCase, CrmUseCase.name, name, audit)
        for name in DEFAULT_WORKSTREAMS:
            get_or_create(db, CrmWorkstream, CrmWorkstream.name, name, audit)
        owners = {}
        for name in OWNERS:
            owners[name], _ = get_or_create(db, CrmAccountOwner, CrmAccountOwner.full_name, name, audit)
        print(f"Lookups: {len(DEFAULT_USE_CASES)} use cases, {len(DEFAULT_WORKSTREAMS)} workstreams, "
              f"{len(OWNERS)} owners (existing ones reused).")

        # 2. scoring configuration
        config = db.scalars(select(CrmScoringConfig).where(CrmScoringConfig.deleted_at.is_(None))).first()
        if config is None:
            config = CrmScoringConfig(**audit)  # model defaults = the matrix rules
            db.add(config)
            db.flush()
            print("Created the default scoring configuration.")
        rules = config.to_rules()
        humanitarian = use_cases[DEFAULT_USE_CASES[0]]

        # 3. organizations
        taken = {n.lower() for n in db.scalars(select(CrmOrganization.name).where(CrmOrganization.deleted_at.is_(None)))}
        used_refs = set(db.scalars(select(CrmOrganization.ref_no).where(CrmOrganization.ref_no.is_not(None))))
        added = 0
        skipped: list[str] = []
        tier_conflicts: list[str] = []
        by_tier: dict[str, int] = {}

        for line in ROWS.strip().splitlines():
            ref_text, name = line.split("|", 1)
            ref, name = int(ref_text), name.strip()
            if name.lower() in taken:
                skipped.append(f"ID {ref} {name}")
                continue
            if ref in used_refs:
                skipped.append(f"ID {ref} {name} (ID already used)")
                continue

            stage = STAGES.get(ref, CrmStage.INVITATION_SUBMITTED)
            org = CrmOrganization(
                ref_no=ref, name=name, org_type=org_type(ref), stage=stage, tier=tier_of(ref),
                owner_id=owners[OWNER_BY_REF[ref]].id if ref in OWNER_BY_REF else None,
                annual_value_etb=VALUES.get(ref), url=URLS.get(ref), status_description=STATUS_NOTES.get(ref),
                **dict(zip(SCORE_FIELDS, SCORES.get(ref, (None,) * 5))),
                **audit,
            )
            sheet_tier = org.tier
            org.recalculate(rules)
            if ref in SCORES and org.tier != sheet_tier:
                tier_conflicts.append(f"ID {ref} {name}: score {org.weighted_score}, sheet {sheet_tier.value}, "
                                      f"rule {org.tier.value}")
            org.tier = sheet_tier   # the sheet's tier is kept (None stays None)

            if ref in HUMANITARIAN_USE_CASE_REFS:
                org.use_cases = [humanitarian]
            org.stage_history.append(CrmStageHistory(from_stage=None, to_stage=stage, **audit))
            if ref in CONTACTS:
                org.contacts.append(CrmContact(is_last_contact=True, **CONTACTS[ref], **audit))
            db.add(org)
            db.flush()   # gives the contact an id

            if ref in ACTIONS:
                contact = org.contacts[0] if org.contacts else None
                org.actions.append(CrmAction(
                    description=ACTIONS[ref], contact_id=contact.id if contact else None, **audit,
                ))
                org.sync_next_action()

            taken.add(name.lower())
            used_refs.add(ref)
            added += 1
            key = org.tier.value if org.tier else "none"
            by_tier[key] = by_tier.get(key, 0) + 1

        print(f"Organizations: {added} added, {len(skipped)} skipped. Tiers added: {by_tier}")
        for s in skipped:
            print(f"  skipped: {s}")
        if tier_conflicts:
            print(f"Tier differs from the scoring rule on {len(tier_conflicts)} rows (sheet tier kept):")
            for c in tier_conflicts:
                print(f"  {c}")

        if dry_run:
            db.rollback()
            print("[dry run] nothing was written.")
        else:
            db.commit()


if __name__ == "__main__":
    main()
