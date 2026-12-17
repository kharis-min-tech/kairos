#!/usr/bin/env python3
"""Build load-ready files from the legacy (Elvanto) JSON exports.

Outputs (all written next to this script):
  groups/branches.csv            -> dev.branches (legacy groups merged with web_data/branches_web.csv)
  groups/fellowships.csv         -> dev.fellowships
  groups/departments.csv         -> dev.departments
  groups/branch_departments.csv  -> dev.branch_departments
  groups/groups_classification.csv  one row per legacy group (audit / review)
  leaders_and_pastors.xlsx       -> dev.members, dev.branch_leadership, dev.member_roles,
                                    fellowship leaders and department leads
                                    (Leaders sheet pre-seeded from web_data/leaders_web.csv)
  groups/branch_service_schedule.csv  reference only (recurring service times/venues)

web_data/*.csv are produced by scrape_kharis_org.py / curated from https://kharis.org/.

Columns starting with "_" are informational and must be ignored by loaders.
Re-running overwrites the generated CSVs and the xlsx, so hand-edit the
generated files only after you stop re-running this script.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
from collections import OrderedDict
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table, TableStyleInfo

HERE = Path(__file__).resolve().parent
DEFAULT_DATA_DIR = HERE.parents[2] / "iKharisData"

REGION = "United Kingdom"

# branch_name -> (city, branch_type, note)
BRANCHES = OrderedDict(
    [
        ("London", ("London", "Main", "Assumed headquarters; confirm branch_type and whether this maps to 'Kharis London Central' in seed data")),
        ("Kharis Phase 2 London", ("London", "Campus", "Legacy 'KP2' groups; kharis.org/kp2 lists this as the KP2 London branch (youth/students church)")),
        ("Birmingham", ("Birmingham", "Satellite", "")),
        ("Brighton", ("Brighton", "Satellite", "")),
        ("Bristol", ("Bristol", "Satellite", "")),
        ("Chatham", ("Chatham", "Satellite", "")),
        ("Chelmsford", ("Chelmsford", "Satellite", "")),
        ("Coventry", ("Coventry", "Satellite", "")),
        ("Croydon", ("Croydon", "Satellite", "Also the name of a London Kgroup")),
        ("Luton", ("Luton", "Satellite", "")),
        ("Northampton", ("Northampton", "Satellite", "")),
        ("Nottingham", ("Nottingham", "Satellite", "")),
        ("Orpington", ("Orpington", "Satellite", "Also the name of a London Kgroup")),
        ("Reading", ("Reading", "Satellite", "")),
    ]
)

# Longest first so "Kharis Phase 2 London" wins over "London".
BRANCH_SUFFIXES = sorted(BRANCHES, key=len, reverse=True)

TEST_GROUPS = {"demo kgroup", "test group"}

# Coventry areas without a "Kgroups" description in the legacy data
COVENTRY_FELLOWSHIPS = {"foleshill", "earlsdon", "willenhall"}

DEPT_NAME_FIXES = {
    "children's ministry": "Children's Ministry",
    "design/ graphic design": "Design / Graphic Design",
    "home visits/visitation": "Home Visits / Visitation",
    "k-dancers": "K-Dancers",
    "welcome team": "Welcome Team",
    "host team": "Host Team",
    "new believers": "New Believers",
    "follow up": "Follow Up",
    "audio messages department": "Audio Messages",
    "careers department": "Careers",
    "hr": "HR",
    "kgroup admin": "Kgroup Admin",
}

# Groups whose name does not follow "<Department> <Branch>" - explicit overrides:
# legacy name (lower) -> (department_name, branch_name | None)
OVERRIDES = {
    "kp2 media": ("Media", "Kharis Phase 2 London"),
    "kp2 spoken word": ("Spoken Word", "Kharis Phase 2 London"),
    "kp2 new believers-anagkazo": ("New Believers - Anagkazo", "Kharis Phase 2 London"),
    "kp2 new believers-disciplers": ("New Believers - Disciplers", "Kharis Phase 2 London"),
    "kp2 new believers-sub specie aeternitatis": ("New Believers - Sub Specie Aeternitatis", "Kharis Phase 2 London"),
    "kp2 uk ldn mentees": ("Mentees", "Kharis Phase 2 London"),
    "kp2 uk london contacts": ("Contacts", "Kharis Phase 2 London"),
    "kcuk london contacts": ("Contacts", "London"),
    "kcuk london mentees": ("Mentees", "London"),
    "kharis london baptism": ("Baptism", "London"),
    "kharis london guest relations": ("Guest Relations", "London"),
    "london departmental heads": ("Departmental Heads", "London"),
    "london workers": ("Workers", "London"),
    "kgroup admin": ("Kgroup Admin", None),
}

REVIEW_REASONS = {
    "kp2 uk ldn mentees": "KP2/KCUK prefixes interpreted; confirm mapping",
    "kp2 uk london contacts": "KP2/KCUK prefixes interpreted; confirm mapping",
    "kcuk london contacts": "KP2/KCUK prefixes interpreted; confirm mapping",
    "kcuk london mentees": "KP2/KCUK prefixes interpreted; confirm mapping",
    "london departmental heads": "May be a leadership body rather than a department",
    "london workers": "May be a leadership body rather than a department",
    "kgroup admin": "Church-wide; no branch",
}


def strip_html(value: str | None) -> str:
    text = re.sub(r"<.*?>", " ", value or "")
    return re.sub(r"\s+", " ", text).strip()


def title_dept(raw: str) -> str:
    key = raw.strip().lower()
    return DEPT_NAME_FIXES.get(key, raw.strip())


def split_dept_branch(name: str) -> tuple[str, str | None]:
    lower = name.strip().lower()
    if lower in OVERRIDES:
        return OVERRIDES[lower]
    for branch in BRANCH_SUFFIXES:
        if lower.endswith(" " + branch.lower()):
            return title_dept(name[: -(len(branch) + 1)]), branch
    # "Admin Bristol" style: department is the prefix
    for branch in BRANCH_SUFFIXES:
        if lower.endswith(branch.lower()) and lower != branch.lower():
            return title_dept(name[: -len(branch)]), branch
    return title_dept(name), None


def classify(group: dict) -> dict:
    name = re.sub(r"\s+", " ", group["name"]).strip()
    lower = name.lower()
    desc = strip_html(group.get("description"))
    row = {
        "legacy_group_id": group["id"],
        "legacy_name": name,
        "target": "",
        "target_name": "",
        "branch_name": "",
        "review_note": "",
    }

    if lower in TEST_GROUPS:
        row.update(target="excluded", review_note="Demo/test group")
        return row

    if "kgroups" in desc.lower():
        row.update(target="fellowship", target_name=name, branch_name="London")
        return row

    if lower in COVENTRY_FELLOWSHIPS:
        row.update(
            target="fellowship",
            target_name=name,
            branch_name="Coventry",
            review_note="Inferred Coventry area Kgroup (no description in legacy data)",
        )
        return row

    dept, branch = split_dept_branch(name)
    row.update(target="department", target_name=dept, branch_name=branch or "")
    note = REVIEW_REASONS.get(lower, "")
    if desc and not note:
        note = f"Description: {desc}"
    if not branch and not note:
        note = "Church-wide; no branch in name"
    row["review_note"] = note
    return row


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def write_csv(path: Path, header: list[str], rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=header, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def build_groups(data_dir: Path, out_dir: Path, web_dir: Path) -> dict:
    groups = json.loads((data_dir / "getAllGroups.json").read_text())["groups"]["group"]
    classified = [classify(g) for g in groups]
    by_id = {g["id"]: g for g in groups}

    write_csv(
        out_dir / "groups_classification.csv",
        ["legacy_group_id", "legacy_name", "target", "target_name", "branch_name", "review_note"],
        sorted(classified, key=lambda r: (r["target"], r["legacy_name"].lower())),
    )

    web = {r["branch_name"]: r for r in read_csv(web_dir / "branches_web.csv")}
    branch_rows = []
    for name in list(BRANCHES) + [n for n in web if n not in BRANCHES]:
        city, btype, note = BRANCHES.get(name, ("", "Satellite", ""))
        w = web.get(name, {})
        notes = [n for n in (note, w.get("review_note", "")) if n]
        if name not in web:
            notes.append("Not found on kharis.org; address details missing")
        if name not in BRANCHES:
            notes.append("From kharis.org only; no legacy groups")
        in_uk = w.get("country", REGION) == REGION
        branch_rows.append(
            {
                "branch_name": name,
                "region_name": w.get("region_name") or REGION,
                "language_code": "en" if in_uk else "",
                "branch_type": w.get("branch_type") or btype,
                "address": w.get("address", ""),
                "city": w.get("city") or city,
                "postal_code": w.get("postal_code", ""),
                "phone": "",
                "email": "",
                "established_date": "",
                "is_active": "TRUE",
                "_established_year": w.get("established_year", ""),
                "_phone_listed": w.get("phone_listed", ""),
                "_source_url": w.get("source_url", ""),
                "_review_note": "; ".join(notes),
            }
        )
    write_csv(
        out_dir / "branches.csv",
        [
            "branch_name", "region_name", "language_code", "branch_type", "address", "city",
            "postal_code", "phone", "email", "established_date", "is_active",
            "_established_year", "_phone_listed", "_source_url", "_review_note",
        ],
        branch_rows,
    )
    write_csv(
        out_dir / "branch_service_schedule.csv",
        ["branch_name", "sunday_service", "midweek_service", "other_service", "source_url"],
        [
            {"branch_name": n, "sunday_service": w["sunday_service"], "midweek_service": w["midweek_service"],
             "other_service": w["other_service"], "source_url": w["source_url"]}
            for n, w in web.items()
        ],
    )

    # Fellowships: unique on (name, branch); merge duplicates from the legacy export
    fellowships: "OrderedDict[tuple[str, str], dict]" = OrderedDict()
    for row in sorted(classified, key=lambda r: r["legacy_name"].lower()):
        if row["target"] != "fellowship":
            continue
        g = by_id[row["legacy_group_id"]]
        key = (row["target_name"].lower(), row["branch_name"])
        schedule = " ".join(
            p for p in (g["meeting_day"], g["meeting_time"], g["meeting_frequency"]) if p
        ).strip()
        if schedule.startswith("12:00 AM"):
            schedule = ""
        address = ", ".join(p for p in (g["meeting_address"], g["meeting_city"], g["meeting_postcode"]) if p)
        if key in fellowships:
            cur = fellowships[key]
            cur["_legacy_group_ids"] += "|" + g["id"]
            cur["_review_note"] = "Duplicate legacy groups merged"
            cur["meeting_schedule"] = cur["meeting_schedule"] or schedule
            cur["_meeting_address"] = cur["_meeting_address"] or address
            continue
        fellowships[key] = {
            "fellowship_name": row["target_name"],
            "branch_name": row["branch_name"],
            "description": "Kgroup (Kgroups in London)" if row["branch_name"] == "London" else "Kgroup",
            "leader_email": "",
            "co_leader_email": "",
            "meeting_schedule": schedule,
            "is_active": "TRUE",
            "_meeting_address": address,
            "_legacy_group_ids": g["id"],
            "_review_note": row["review_note"],
        }
    write_csv(
        out_dir / "fellowships.csv",
        [
            "fellowship_name", "branch_name", "description", "leader_email", "co_leader_email",
            "meeting_schedule", "is_active", "_meeting_address", "_legacy_group_ids", "_review_note",
        ],
        list(fellowships.values()),
    )

    dept_desc = {r["department_name"]: r["description"] for r in read_csv(web_dir / "departments_web.csv")}
    dept_names = sorted({r["target_name"] for r in classified if r["target"] == "department"}, key=str.lower)
    write_csv(
        out_dir / "departments.csv",
        ["department_name", "description", "is_active"],
        [
            {"department_name": d, "description": dept_desc.get(d, ""), "is_active": "TRUE"}
            for d in dept_names
        ],
    )

    branch_depts: "OrderedDict[tuple[str, str], dict]" = OrderedDict()
    for row in sorted(classified, key=lambda r: (r["branch_name"], r["target_name"].lower())):
        if row["target"] != "department" or not row["branch_name"]:
            continue
        key = (row["branch_name"], row["target_name"])
        if key in branch_depts:
            branch_depts[key]["_legacy_group_ids"] += "|" + row["legacy_group_id"]
            continue
        branch_depts[key] = {
            "branch_name": row["branch_name"],
            "department_name": row["target_name"],
            "lead_member_email": "",
            "deputy_member_email": "",
            "start_date": "",
            "is_active": "TRUE",
            "_legacy_group_ids": row["legacy_group_id"],
            "_review_note": row["review_note"],
        }
    write_csv(
        out_dir / "branch_departments.csv",
        [
            "branch_name", "department_name", "lead_member_email", "deputy_member_email",
            "start_date", "is_active", "_legacy_group_ids", "_review_note",
        ],
        list(branch_depts.values()),
    )

    return {
        "legacy_groups": len(groups),
        "branches": len(branch_rows),
        "branch_names": [r["branch_name"] for r in branch_rows],
        "departments_with_description": sum(1 for d in dept_names if d in dept_desc),
        "fellowships": len(fellowships),
        "departments": len(dept_names),
        "branch_departments": len(branch_depts),
        "excluded": sum(r["target"] == "excluded" for r in classified),
        "church_wide_departments": sum(
            1 for r in classified if r["target"] == "department" and not r["branch_name"]
        ),
        "fellowship_names": sorted({f["fellowship_name"] for f in fellowships.values()}, key=str.lower),
        "dept_names": dept_names,
    }


# ----------------------------------------------------------------------------
# Leaders spreadsheet
# ----------------------------------------------------------------------------
LEADER_COLUMNS = [
    ("legacy_person_id", 38, "Elvanto id from People_Reference (optional but recommended)"),
    ("first_name", 16, "Required"),
    ("middle_name", 14, ""),
    ("last_name", 18, "Required"),
    ("gender", 10, "Male / Female"),
    ("date_of_birth", 14, "YYYY-MM-DD"),
    ("email", 30, "Natural key for loading; unique per person"),
    ("phone", 18, "Digits with country code, e.g. +447398612509"),
    ("home_branch_name", 24, "Required; pick from Lookups"),
    ("membership_date", 15, "YYYY-MM-DD; blank = date of load"),
    ("is_active", 10, "TRUE / FALSE"),
    ("title", 18, "Pastor, Elder, Deacon, ..."),
    ("assignment_type", 22, "What this row assigns the person to"),
    ("assignment_role", 24, "Main Pastor/Elder (branch leadership) or a role name (member role)"),
    ("assignment_branch", 24, "Branch the assignment applies to"),
    ("assignment_group", 30, "Fellowship or department name (leave blank for branch leadership)"),
    ("start_date", 14, "YYYY-MM-DD; blank = date of load"),
    ("notes", 40, ""),
]

ASSIGNMENT_TYPES = [
    "Branch Leadership",
    "Fellowship Leader",
    "Fellowship Co-Leader",
    "Department Lead",
    "Department Deputy",
    "Member Role",
    "None",
]
TITLES = ["Pastor", "Elder", "Deacon", "Deaconess", "Department Head", "Fellowship Leader", "Other"]
BRANCH_LEADERSHIP_ROLES = ["Main Pastor", "Elder"]
SEED_ROLES = [
    "Choir Member", "Usher", "Sunday School Teacher", "Youth Leader", "Worship Leader", "Deacon",
    "Deaconess", "Prayer Team", "Media Team", "Hospitality Team", "Evangelism Team", "Counselor",
    "Treasurer", "Secretary", "Children Ministry",
]

HEADER_FILL = PatternFill("solid", fgColor="1F3864")
HEADER_FONT = Font(bold=True, color="FFFFFF")
REQUIRED_FILL = PatternFill("solid", fgColor="C00000")
MAX_ROWS = 500


def build_workbook(data_dir: Path, out_path: Path, summary: dict, web_dir: Path) -> int:
    people = json.loads((data_dir / "getAllPeople.json").read_text())["people"]["person"]
    wb = Workbook()

    # --- README ---
    ws = wb.active
    ws.title = "README"
    lines = [
        "Leaders & Pastors load sheet",
        "",
        "Purpose: staging sheet for pastors and leaders only. Common members are intentionally excluded for now.",
        "Pre-seeded rows come from the public kharis.org site (see notes column). They still need email, gender etc. before they validate.",
        "",
        "How to use",
        "1. Find the person in People_Reference (filter/search) and copy their details into the Leaders sheet, or type a new person.",
        "2. One row per ASSIGNMENT. A person with two assignments gets two rows with the SAME email and personal details.",
        "3. Use the dropdowns for gender, home_branch_name, title, assignment_type, assignment_role, assignment_branch, assignment_group.",
        "4. Leaders sheet: required = first_name, last_name, email, home_branch_name. Rows are loaded top to bottom.",
        "5. Run validate_leaders.py before loading; fix anything it reports.",
        "",
        "assignment_type guide",
        "  Branch Leadership   -> dev.branch_leadership; assignment_role = Main Pastor or Elder; assignment_branch required",
        "  Fellowship Leader / Fellowship Co-Leader -> dev.fellowships.leader_id / co_leader_id; assignment_group = fellowship",
        "  Department Lead / Department Deputy -> dev.branch_departments.lead_member_id / deputy_member_id;",
        "                         assignment_branch + assignment_group (department) required",
        "  Member Role         -> dev.member_roles; assignment_role = a role name from Lookups",
        "  None                -> just create the member record",
        "",
        "Rules enforced by the database",
        "  - members.email and (active) members.phone must be unique; gender must be Male or Female.",
        "  - branch_leadership.role must be 'Main Pastor' or 'Elder'; only one current Main Pastor per branch.",
        "  - membership_date and start_date cannot be in the future.",
        "",
        "Sheets: Leaders (fill this), Examples (do NOT load), Lookups (reference lists), People_Reference (1,000 legacy people, read-only).",
    ]
    for i, line in enumerate(lines, 1):
        ws.cell(row=i, column=1, value=line)
    ws["A1"].font = Font(bold=True, size=14)
    ws.column_dimensions["A"].width = 130

    # --- Lookups ---
    lk = wb.create_sheet("Lookups")
    branches = summary["branch_names"]
    groups_all = sorted(set(summary["fellowship_names"]) | set(summary["dept_names"]), key=str.lower)
    lists = OrderedDict(
        [
            ("branches", branches),
            ("genders", ["Male", "Female"]),
            ("titles", TITLES),
            ("assignment_types", ASSIGNMENT_TYPES),
            ("branch_leadership_roles", BRANCH_LEADERSHIP_ROLES),
            ("roles", SEED_ROLES),
            ("fellowships", summary["fellowship_names"]),
            ("departments", summary["dept_names"]),
            ("booleans", ["TRUE", "FALSE"]),
            ("assignment_roles", BRANCH_LEADERSHIP_ROLES + SEED_ROLES),
            ("assignment_groups", groups_all),
        ]
    )
    refs = {}
    for col, (name, values) in enumerate(lists.items(), 1):
        lk.cell(row=1, column=col, value=name).font = Font(bold=True)
        for r, v in enumerate(values, 2):
            lk.cell(row=r, column=col, value=v)
        letter = get_column_letter(col)
        refs[name] = f"Lookups!${letter}$2:${letter}${len(values) + 1}"
        lk.column_dimensions[letter].width = 30

    # --- Leaders (+ Examples) ---
    def write_header(sheet):
        for c, (col, width, hint) in enumerate(LEADER_COLUMNS, 1):
            cell = sheet.cell(row=1, column=c, value=col)
            cell.font = HEADER_FONT
            cell.fill = REQUIRED_FILL if col in ("first_name", "last_name", "email", "home_branch_name") else HEADER_FILL
            cell.alignment = Alignment(horizontal="center")
            sheet.column_dimensions[get_column_letter(c)].width = width
        sheet.freeze_panes = "A2"

    leaders = wb.create_sheet("Leaders", 1)
    write_header(leaders)
    for c, (col, _, _) in enumerate(LEADER_COLUMNS, 1):
        if col in ("date_of_birth", "membership_date", "start_date"):
            for r in range(2, MAX_ROWS + 2):
                leaders.cell(row=r, column=c).number_format = "yyyy-mm-dd"
        if col in ("phone", "legacy_person_id"):
            for r in range(2, MAX_ROWS + 2):
                leaders.cell(row=r, column=c).number_format = "@"
    tbl = Table(displayName="LeadersTable", ref=f"A1:{get_column_letter(len(LEADER_COLUMNS))}{MAX_ROWS + 1}")
    tbl.tableStyleInfo = TableStyleInfo(name="TableStyleLight9", showRowStripes=True)
    leaders.add_table(tbl)

    col_idx = {name: i for i, (name, _, _) in enumerate(LEADER_COLUMNS, 1)}

    def add_list(column, ref):
        dv = DataValidation(type="list", formula1=f"={ref}", allow_blank=True, showErrorMessage=True,
                            errorTitle="Invalid value", error="Pick a value from the list (see Lookups).")
        letter = get_column_letter(col_idx[column])
        dv.add(f"{letter}2:{letter}{MAX_ROWS + 1}")
        leaders.add_data_validation(dv)

    add_list("gender", refs["genders"])
    add_list("home_branch_name", refs["branches"])
    add_list("is_active", refs["booleans"])
    add_list("title", refs["titles"])
    add_list("assignment_type", refs["assignment_types"])
    add_list("assignment_role", refs["assignment_roles"])
    add_list("assignment_branch", refs["branches"])
    add_list("assignment_group", refs["assignment_groups"])

    date_dv = DataValidation(type="date", operator="between", formula1="DATE(1900,1,1)", formula2="TODAY()",
                             allow_blank=True, showErrorMessage=True, errorTitle="Invalid date",
                             error="Enter a valid date (YYYY-MM-DD) that is not in the future.")
    for column in ("date_of_birth", "membership_date", "start_date"):
        letter = get_column_letter(col_idx[column])
        date_dv.add(f"{letter}2:{letter}{MAX_ROWS + 1}")
    leaders.add_data_validation(date_dv)

    # Pre-seed pastors published on kharis.org
    for r, p in enumerate(read_csv(web_dir / "leaders_web.csv"), 2):
        values = {
            "first_name": p["first_name"], "last_name": p["last_name"], "home_branch_name": p["home_branch_name"],
            "is_active": "TRUE", "title": p["title"], "assignment_type": p["assignment_type"],
            "assignment_role": p["assignment_role"], "assignment_branch": p["assignment_branch"],
            "notes": "; ".join(x for x in (f"Source: {p['source_url']}", p["review_note"]) if x),
        }
        for column, v in values.items():
            leaders.cell(row=r, column=col_idx[column], value=v)

    examples = wb.create_sheet("Examples")
    write_header(examples)
    sample = [
        ["", "Jane", "", "Doe", "Female", "", "jane.doe@example.com", "+447700900001", "London", "", "TRUE",
         "Pastor", "Branch Leadership", "Main Pastor", "London", "", "", "EXAMPLE ONLY - do not load"],
        ["", "John", "K", "Smith", "Male", "", "john.smith@example.com", "+447700900002", "Croydon", "", "TRUE",
         "Department Head", "Department Lead", "", "Croydon", "Choir", "", "EXAMPLE ONLY - do not load"],
        ["", "John", "K", "Smith", "Male", "", "john.smith@example.com", "+447700900002", "Croydon", "", "TRUE",
         "Department Head", "Fellowship Leader", "", "London", "Croydon", "", "Second row for the same person"],
    ]
    for r, row in enumerate(sample, 2):
        for c, v in enumerate(row, 1):
            examples.cell(row=r, column=c, value=v)

    # --- People reference ---
    ref = wb.create_sheet("People_Reference")
    headers = ["legacy_person_id", "first_name", "middle_name", "last_name", "email", "mobile", "phone",
               "status", "archived", "contact", "family_relationship", "date_added"]
    for c, h in enumerate(headers, 1):
        cell = ref.cell(row=1, column=c, value=h)
        cell.font = HEADER_FONT
        cell.fill = HEADER_FILL
        ref.column_dimensions[get_column_letter(c)].width = 22 if c != 1 else 38
    for r, p in enumerate(sorted(people, key=lambda p: (p["lastname"].lower(), p["firstname"].lower())), 2):
        vals = [p["id"], p["firstname"].strip(), p["middle_name"].strip(), p["lastname"].strip(),
                p["email"].strip().lower(), p["mobile"], p["phone"], p["status"], p["archived"],
                p["contact"], p["family_relationship"], p["date_added"][:10]]
        for c, v in enumerate(vals, 1):
            cell = ref.cell(row=r, column=c, value=v)
            if c in (6, 7):
                cell.number_format = "@"
    ref.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{len(people) + 1}"
    ref.freeze_panes = "A2"

    wb.save(out_path)
    return len(people)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--out-dir", type=Path, default=HERE)
    args = parser.parse_args()

    web_dir = args.out_dir / "web_data"
    summary = build_groups(args.data_dir, args.out_dir / "groups", web_dir)
    people = build_workbook(args.data_dir, args.out_dir / "leaders_and_pastors.xlsx", summary, web_dir)
    for key, value in summary.items():
        if not isinstance(value, list):
            print(f"{key}: {value}")
    print(f"people in reference sheet: {people}")


if __name__ == "__main__":
    main()
