#!/usr/bin/env python3
"""Validate the Leaders sheet of leaders_and_pastors.xlsx before loading.

Usage: python3 validate_leaders.py [--xlsx PATH] [--export-csv leaders.csv]
Exit code is 1 when problems are found. --export-csv writes the cleaned rows
(only when validation passes).
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
from datetime import date, datetime
from pathlib import Path

from openpyxl import load_workbook

HERE = Path(__file__).resolve().parent
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PERSONAL = ["first_name", "middle_name", "last_name", "gender", "date_of_birth", "email", "phone",
            "home_branch_name", "membership_date", "is_active"]


def lookups(wb) -> dict[str, set[str]]:
    ws = wb["Lookups"]
    out: dict[str, set[str]] = {}
    for col in ws.iter_cols(min_row=1):
        name = col[0].value
        if name:
            out[name] = {str(c.value) for c in col[1:] if c.value not in (None, "")}
    return out


def to_date(value, label: str, errors: list[str], row: int):
    if value in (None, ""):
        return ""
    if isinstance(value, datetime):
        value = value.date()
    if isinstance(value, date):
        d = value
    else:
        try:
            d = datetime.strptime(str(value).strip(), "%Y-%m-%d").date()
        except ValueError:
            errors.append(f"row {row}: {label} '{value}' is not YYYY-MM-DD")
            return ""
    if d > date.today():
        errors.append(f"row {row}: {label} {d} is in the future")
    return d.isoformat()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--xlsx", type=Path, default=HERE / "leaders_and_pastors.xlsx")
    parser.add_argument("--export-csv", type=Path)
    args = parser.parse_args()

    wb = load_workbook(args.xlsx, data_only=True)
    lk = lookups(wb)
    ws = wb["Leaders"]
    header = [c.value for c in ws[1]]
    errors: list[str] = []
    rows: list[dict] = []
    people: dict[str, dict] = {}
    phones: dict[str, str] = {}

    for r, values in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        rec = {h: ("" if v is None else (v if isinstance(v, (date, datetime)) else str(v).strip()))
               for h, v in zip(header, values)}
        if not any(str(v) for v in rec.values()):
            continue

        for field in ("first_name", "last_name", "email", "home_branch_name"):
            if not rec[field]:
                errors.append(f"row {r}: {field} is required")
        email = str(rec["email"]).lower()
        rec["email"] = email
        if email and not EMAIL_RE.match(email):
            errors.append(f"row {r}: invalid email '{email}'")
        if rec["gender"] and rec["gender"] not in lk["genders"]:
            errors.append(f"row {r}: gender must be Male or Female")
        if rec["home_branch_name"] and rec["home_branch_name"] not in lk["branches"]:
            errors.append(f"row {r}: unknown home_branch_name '{rec['home_branch_name']}'")
        if rec["is_active"] and rec["is_active"].upper() not in ("TRUE", "FALSE"):
            errors.append(f"row {r}: is_active must be TRUE or FALSE")
        for f in ("date_of_birth", "membership_date", "start_date"):
            rec[f] = to_date(rec[f], f, errors, r)
        phone = re.sub(r"[\s()-]", "", str(rec["phone"]))
        if phone and not re.fullmatch(r"\+?\d{7,19}", phone):
            errors.append(f"row {r}: phone '{rec['phone']}' should be digits with optional leading +")
        rec["phone"] = phone

        # Same email on several rows must carry identical personal details
        if email:
            first = people.setdefault(email, {k: rec[k] for k in PERSONAL})
            for k in PERSONAL:
                if rec[k] != first[k]:
                    errors.append(f"row {r}: {k} differs from earlier row for {email}")
            if phone:
                if phones.setdefault(phone, email) != email:
                    errors.append(f"row {r}: phone {phone} already used by {phones[phone]}")

        atype = rec["assignment_type"] or "None"
        if atype not in lk["assignment_types"]:
            errors.append(f"row {r}: unknown assignment_type '{atype}'")
        branch, group, role = rec["assignment_branch"], rec["assignment_group"], rec["assignment_role"]
        if atype == "Branch Leadership":
            if role not in lk["branch_leadership_roles"]:
                errors.append(f"row {r}: Branch Leadership role must be Main Pastor or Elder")
            if branch not in lk["branches"]:
                errors.append(f"row {r}: assignment_branch required for Branch Leadership")
        elif atype in ("Fellowship Leader", "Fellowship Co-Leader"):
            if group not in lk["fellowships"]:
                errors.append(f"row {r}: assignment_group must be a fellowship")
        elif atype in ("Department Lead", "Department Deputy"):
            if group not in lk["departments"]:
                errors.append(f"row {r}: assignment_group must be a department")
            if branch not in lk["branches"]:
                errors.append(f"row {r}: assignment_branch required for department roles")
        elif atype == "Member Role":
            if role not in lk["roles"]:
                errors.append(f"row {r}: assignment_role must be a member role")
            if branch not in lk["branches"]:
                errors.append(f"row {r}: assignment_branch required for Member Role")
        rows.append(rec)

    print(f"{len(rows)} data rows, {len(people)} distinct people, {len(errors)} problems")
    for e in errors:
        print("  -", e)
    if errors:
        return 1
    if args.export_csv:
        with args.export_csv.open("w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=header)
            w.writeheader()
            w.writerows(rows)
        print(f"wrote {args.export_csv}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
