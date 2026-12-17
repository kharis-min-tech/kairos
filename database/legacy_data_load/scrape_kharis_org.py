#!/usr/bin/env python3
"""Snapshot public pages of https://kharis.org/ and derive web_data/departments_web.csv.

robots.txt on kharis.org allows crawling. Pages are fetched politely (one request
every 0.5s) and stored as plain text under web_data/raw/ so that the hand-curated
files (branches_web.csv, leaders_web.csv) can be re-verified against the site.
Only standard-library modules are used.
"""

from __future__ import annotations

import csv
import re
import time
import urllib.request
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

BASE = "https://kharis.org/"
OUT = Path(__file__).resolve().parent / "web_data"
PAGES = [
    "leadership", "about-us", "locations", "kp2", "london", "birmingham", "brighton", "bristol",
    "chatham", "chelmsford", "coventry", "croydon", "luton", "manchester", "northampton",
    "nottingham", "orpington", "reading", "accra", "locations/freetown", "get-involved",
    "childrens-department", "kgroup",
]

# website heading -> department_name used in departments.csv
DEPT_MAP = {
    "Administration": "Admin",
    "Children's department": "Children's Ministry",
    "Design": "Design / Graphic Design",
    "Drama": "Drama",
    "Evangelism": "Evangelism",
    "First Aid": "First Aid",
    "Follow Up": "Follow Up",
    "Hospitality": "Hospitality",
    "Host team": "Host Team",
    "Music": "Music",
    "New believers": "New Believers",
    "Production": "Video Production",
    "Sanctuary keepers": "Sanctuary Keepers",
    "Set-up": "Setup",
    "Social Media": "Social Media",
    "Sound": "Sound",
    "Uniform": "Uniform",
    "Ushers": "Usher",
    "Welfare": "Welfare",
}


class TextExtractor(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "nav", "header", "footer"}

    def __init__(self) -> None:
        super().__init__()
        self.depth = 0
        self.parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.depth += 1
        elif tag in {"br", "p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "section"}:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.depth:
            self.depth -= 1
        elif tag in {"p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "section"}:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.depth:
            self.parts.append(data)


def page_text(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (kairos data-load research)"})
    html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")
    parser = TextExtractor()
    parser.feed(html)
    lines = [re.sub(r"\s+", " ", x).strip() for x in "".join(parser.parts).split("\n")]
    lines = list(dict.fromkeys(l for l in lines if l))
    if "Home" in lines[1:]:  # trailing site menu
        lines = lines[: lines.index("Home", 1)]
    return "\n".join(lines)


def parse_departments(text: str) -> list[dict]:
    lines = text.split("\n")
    rows = []
    for i, line in enumerate(lines):
        if line in DEPT_MAP and i + 1 < len(lines):
            rows.append({"department_name": DEPT_MAP[line], "web_heading": line,
                         "description": lines[i + 1], "source_url": BASE + "get-involved/"})
    return rows


def main() -> None:
    raw = OUT / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    texts = {}
    for slug in PAGES:
        texts[slug] = page_text(f"{BASE}{slug}/")
        (raw / (slug.replace("/", "_") + ".txt")).write_text(texts[slug], encoding="utf-8")
        print(f"fetched {slug} ({len(texts[slug])} chars)")
        time.sleep(0.5)

    rows = parse_departments(texts["get-involved"])
    for r in rows:
        r["retrieved_on"] = date.today().isoformat()
    with (OUT / "departments_web.csv").open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["department_name", "web_heading", "description", "source_url", "retrieved_on"])
        w.writeheader()
        w.writerows(rows)
    print(f"departments_web.csv: {len(rows)} rows")


if __name__ == "__main__":
    main()
