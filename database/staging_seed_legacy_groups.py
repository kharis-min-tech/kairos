#!/usr/bin/env python3
"""Generate staging SQL from the legacy groups JSON.

This script parses the legacy group data and produces SQL that seeds the STAGING
schema using the same relational structure as the Drizzle public schema (UUID keys).
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Iterable

DEFAULT_JSON_PATH = Path("/Users/kobby/Documents/projects/git/iKharisData/getAllGroups.json")
DEFAULT_OUTPUT_PATH = Path(__file__).resolve().parent / "staging_seed_legacy_groups.sql"

# Legacy ministry categories derived from the actual data patterns
CATEGORY_MAP = {
    "media": "Media",
    "usher": "Usher",
    "choir": "Choir",
    "prayer": "Prayer",
    "children": "Children Ministry",
    "evangelism": "Evangelism",
    "visitation": "Visitation",
    "home visits": "Visitation",
    "welfare": "Welfare",
    "counselling": "Counselling",
    "school": "School Ministry",
    "youth": "Youth",
    "women": "Women",
    "men": "Men",
    "careers": "Careers",
    "team": "Team",
}


def strip_html(value: str | None) -> str:
    return re.sub(r"<.*?>", " ", value or "").replace("\n", " ").replace("\r", " ").strip()


def sane_branch_name(value: str | None, fallback: str = "Unknown") -> str:
    cleaned = (value or fallback).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned or fallback


def category_for(name: str, description: str, text: str) -> tuple[str, str | None]:
    lower = text.lower()

    if "kgroups" in lower or "kgroup" in lower:
        return "fellowship", "Kgroups"

    # Order matters: more specific phrases first
    for key, category in sorted(CATEGORY_MAP.items(), key=lambda kv: len(kv[0]), reverse=True):
        if key in lower:
            return "department", category

    if any(token in lower for token in ["team", "department", "ministry", "committee", "admin", "follow up", "drama", "events"]):
        return "review", None

    return "review", None


def render_sql(groups: Iterable[dict]) -> str:
    lines: list[str] = []
    lines.append("BEGIN;")
    lines.append("")
    lines.append("CREATE SCHEMA IF NOT EXISTS staging;")
    lines.append("")
    regions_marker = len(lines)

    branches = {}
    departments = set()
    fellowships = []
    review_records = []

    for group in groups:
        name = (group.get("name") or "").strip()
        description = strip_html(group.get("description"))
        city = (group.get("meeting_city") or "").strip() or "Unknown"
        country = (group.get("meeting_country") or "United Kingdom").strip() or "United Kingdom"
        text = f"{name} {description}".strip()
        kind, dept_name = category_for(name, description, text)

        branch_name = sane_branch_name(city or name, "Unknown")
        if country != "United Kingdom":
            # Keep countries as a separate region if they appear in source data.
            branches.setdefault(branch_name, {"city": branch_name, "country": country})
        else:
            branches.setdefault(branch_name, {"city": branch_name, "country": "United Kingdom"})

        if kind == "fellowship":
            fellowships.append((branch_name, "Kgroups", description))
        elif kind == "department":
            if dept_name:
                departments.add(dept_name)
            fellowships.append((branch_name, "__DEPT__" + (dept_name or "Department"), description))
        else:
            review_records.append({
                "name": name,
                "branch": branch_name,
                "description": description,
                "country": country,
            })

    # Seed/normalize regions (inserted ahead of the branches that reference them)
    countries = sorted({b["country"] or "United Kingdom" for b in branches.values()} | {"United Kingdom"})
    region_lines = ["-- Seed/normalize regions", "INSERT INTO staging.regions (region_name, country) VALUES"]
    region_lines.append(",\n".join(f"    ('{c.replace(chr(39), chr(39) * 2)}', '{c.replace(chr(39), chr(39) * 2)}')" for c in countries))
    region_lines.append("ON CONFLICT (region_name) DO NOTHING;")
    region_lines.append("")
    lines[regions_marker:regions_marker] = region_lines

    # Seed branches from unique city names
    lines.append("INSERT INTO staging.branches (branch_name, region_id, city, branch_type, address, is_active)")
    branch_rows = []
    for branch_name in sorted(branches):
        country = branches[branch_name]["country"]
        region_name = country if country else "United Kingdom"
        branch_rows.append(
            f"    ('{branch_name.replace("'", "''")}', (SELECT id FROM staging.regions WHERE region_name = '{region_name.replace("'", "''")}'), '{branch_name.replace("'", "''")}', 'Satellite', NULL, TRUE)"
        )
    lines.append("VALUES")
    if branch_rows:
        lines.append(",\n".join(branch_rows))
    else:
        lines.append("    ('Unknown', (SELECT id FROM staging.regions WHERE region_name = 'United Kingdom'), 'Unknown', 'Satellite', NULL, TRUE)")
    lines.append("ON CONFLICT (branch_name, region_id) DO NOTHING;")
    lines.append("")

    # Seed department catalog
    if departments:
        lines.append("INSERT INTO staging.departments (department_name, description, is_active)")
        dept_lines = []
        for dept in sorted(departments):
            dept_lines.append(f"    ('{dept.replace("'", "''")}', 'Migrated from legacy groups data', TRUE)")
        lines.append("VALUES")
        lines.append(",\n".join(dept_lines))
        lines.append("ON CONFLICT (department_name) DO NOTHING;")
        lines.append("")

    # Seed one placeholder member per branch (unusable password hash) so branch_departments can reference a lead member
    lines.append("INSERT INTO staging.members (first_name, last_name, home_branch_id, membership_date, is_active, email, password_hash)")
    member_rows = []
    for branch_name in sorted(branches):
        safe_branch = branch_name.replace("'", "''")
        member_rows.append(
            f"    ('Legacy', 'Branch Lead - {safe_branch}', (SELECT id FROM staging.branches WHERE branch_name = '{safe_branch}' LIMIT 1), CURRENT_DATE, TRUE, 'legacy.{safe_branch.lower().replace(' ', '-').replace('/', '-')}@staging.local', '!staging-placeholder!')"
        )
    lines.append("VALUES")
    if member_rows:
        lines.append(",\n".join(member_rows))
    else:
        lines.append("    ('Legacy', 'Branch Lead - Unknown', (SELECT id FROM staging.branches WHERE branch_name = 'Unknown' LIMIT 1), CURRENT_DATE, TRUE, 'legacy.unknown@staging.local', '!staging-placeholder!')")
    lines.append("ON CONFLICT (email) DO NOTHING;")
    lines.append("")

    # Fellowship insertions
    lines.append("INSERT INTO staging.fellowships (fellowship_name, fellowship_type, branch_id, description, is_active)")
    fellowship_rows = []
    added = set()
    for branch_name, fellowship_name, description in fellowships:
        if fellowship_name.startswith("__DEPT__"):
            continue
        key = (branch_name, fellowship_name)
        if key in added:
            continue
        added.add(key)
        safe_branch = branch_name.replace("'", "''")
        safe_name = fellowship_name.replace("'", "''")
        safe_desc = description.replace("'", "''") if description else "Migrated from legacy groups data"
        fellowship_rows.append(
            f"    ('{safe_name}', 'K-Groups', (SELECT id FROM staging.branches WHERE branch_name = '{safe_branch}' LIMIT 1), '{safe_desc}', TRUE)"
        )
    if fellowship_rows:
        lines.append("VALUES")
        lines.append(",\n".join(fellowship_rows))
        lines.append("ON CONFLICT (fellowship_name, branch_id) DO NOTHING;")
    else:
        lines.append("VALUES ('Legacy Fellowship', 'K-Groups', (SELECT id FROM staging.branches LIMIT 1), 'Default staging fellowship', TRUE)")
        lines.append("ON CONFLICT (fellowship_name, branch_id) DO NOTHING;")
    lines.append("")

    # Branch departments (department instances per branch)
    if departments:
        lines.append("INSERT INTO staging.branch_departments (branch_id, department_id, lead_member_id, deputy_member_id, start_date, is_active)")
        lines.append("SELECT b.id, d.id, m.id, NULL, CURRENT_DATE, TRUE")
        lines.append("FROM staging.branches b")
        lines.append("CROSS JOIN staging.departments d")
        lines.append("JOIN staging.members m ON m.home_branch_id = b.id AND m.is_active = TRUE")
        lines.append("WHERE NOT EXISTS (")
        lines.append("    SELECT 1 FROM staging.branch_departments bd")
        lines.append("    WHERE bd.branch_id = b.id")
        lines.append("      AND bd.department_id = d.id")
        lines.append(")")
        lines.append("AND m.id = (")
        lines.append("    SELECT id FROM staging.members")
        lines.append("    WHERE home_branch_id = b.id AND is_active = TRUE")
        lines.append("    ORDER BY id")
        lines.append("    LIMIT 1")
        lines.append(");")
    lines.append("")

    # Output a review list for non-standard groups that need manual classification later
    if review_records:
        lines.append("-- Legacy review records requiring manual validation before promotion to public")
        lines.append("-- Count: " + str(len(review_records)))
        for record in review_records[:20]:
            lines.append(f"-- {record['name']} | branch={record['branch']} | description={record['description'][:120]}")

    lines.append("")
    lines.append("COMMIT;")
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = __init__()
    args = parser.parse_args()

    json_path = Path(args.json_path)
    with json_path.open("r", encoding="utf-8") as handle:
        payload = json.load(handle)

    groups = payload.get("groups", {}).get("group", [])
    sql = render_sql(groups)

    output_path = Path(args.output_path)
    output_path.write_text(sql, encoding="utf-8")
    print(f"Parsed {len(groups)} legacy groups")
    print(f"Wrote SQL to {output_path}")


def __init__():
    import argparse
    parser = argparse.ArgumentParser(description="Create a staging-seed SQL script from the legacy groups JSON.")
    parser.add_argument("--json-path", default=str(DEFAULT_JSON_PATH), help="Path to the legacy JSON file")
    parser.add_argument("--output-path", default=str(DEFAULT_OUTPUT_PATH), help="Path to the generated SQL output file")
    return parser


if __name__ == "__main__":
    main()
