#!/usr/bin/env python3
"""
build-data.py — Download public-domain (CC0) congressional datasets and build
static JSON lookup files for Civic Crafts:
  - data/zip-districts.json
  - data/legislators.json

Uses Python 3 standard library only (no pip dependencies).
"""

import argparse
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ZIP_URL_119 = "https://whatdistrictamiin.com/data/zip-to-congressional-district.json"
ZIP_URL_120 = "https://whatdistrictamiin.com/data/zip-to-congressional-district-2026.json"
LEGISLATORS_URL = "https://unitedstates.github.io/congress-legislators/legislators-current.json"
DISTRICT_OFFICES_URL = "https://unitedstates.github.io/congress-legislators/legislators-district-offices.json"

USER_AGENT = "CivicCraftsDataBuilder/1.0 (+https://whatdistrictamiin.com; CC0 static build)"

SUITE_WORD_RE = re.compile(
    r"\b(suite|ste\.?|room|rm\.?|floor|fl\.?|unit|bldg\.?|building|box|dept\.?|level|penthouse|ph|lobby|lower|upper|mezzanine)\b",
    re.IGNORECASE,
)


def fetch_json(url: str):
    """Download and parse JSON from a URL with clear error reporting."""
    print(f"Downloading {url} ...")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw)
    except urllib.error.HTTPError as exc:
        sys.exit(f"ERROR: HTTP {exc.code} while fetching {url}: {exc.reason}")
    except urllib.error.URLError as exc:
        sys.exit(f"ERROR: Network error while fetching {url}: {exc.reason}")
    except json.JSONDecodeError as exc:
        sys.exit(f"ERROR: Invalid JSON received from {url}: {exc}")


def normalize_district_code(raw_district) -> str:
    """Normalize district numbers to 2-digit strings ('03') or 'AL' for at-large."""
    val = str(raw_district).strip().upper()
    if val in ("AL", "0", "00", "AT-LARGE", "AT LARGE"):
        return "AL"
    if val.isdigit():
        num = int(val)
        return "AL" if num == 0 else f"{num:02d}"
    return val


def parse_zip_entry(item) -> dict:
    """Convert an upstream district item ('MA-3' or {'state': 'MA', 'district': 3}) to {'state', 'district'}."""
    if isinstance(item, dict):
        state = str(item.get("state", "")).strip().upper()
        district = normalize_district_code(item.get("district", "AL"))
        return {"state": state, "district": district}

    token = str(item).strip().upper()
    if "-" in token:
        state, dist = token.split("-", 1)
        return {"state": state.strip(), "district": normalize_district_code(dist)}

    raise ValueError(f"Unrecognized district format: {item!r}")


def build_zip_districts(raw_zip_payload) -> dict:
    """Normalize upstream ZIP crosswalk into {'01852': [{'state': 'MA', 'district': '03'}, ...]}."""
    source_map = (
        raw_zip_payload.get("data", raw_zip_payload)
        if isinstance(raw_zip_payload, dict)
        else {}
    )
    if not isinstance(source_map, dict) or not source_map:
        sys.exit("ERROR: Unexpected structure in ZIP-to-district dataset.")

    normalized = {}
    for raw_zip, raw_list in sorted(source_map.items()):
        zip5 = str(raw_zip).strip().zfill(5)
        if len(zip5) != 5 or not zip5.isdigit():
            continue
        seen = set()
        entries = []
        for item in raw_list:
            parsed = parse_zip_entry(item)
            key = (parsed["state"], parsed["district"])
            if parsed["state"] and key not in seen:
                seen.add(key)
                entries.append(parsed)
        entries.sort(key=lambda x: (x["state"], x["district"]))
        if entries:
            normalized[zip5] = entries

    return normalized


def format_suite(raw_suite) -> str:
    """Format a suite/room identifier cleanly."""
    if raw_suite is None:
        return ""
    suite_str = str(raw_suite).strip()
    if not suite_str:
        return ""
    if SUITE_WORD_RE.search(suite_str) or suite_str.startswith("#"):
        return suite_str
    return f"Suite {suite_str}"


def format_district_office_address(titled_name: str, office: dict) -> str:
    """Format a USPS-friendly multi-line local district office address."""
    street = str(office.get("address", "")).strip()
    suite = format_suite(office.get("suite"))
    building = str(office.get("building", "")).strip()
    city = str(office.get("city", "")).strip()
    state = str(office.get("state", "")).strip().upper()
    zipcode = str(office.get("zip", "")).strip()

    street_line = f"{street}, {suite}" if suite and suite.lower() not in street.lower() else street

    lines = [titled_name]
    # Only include building name if street doesn't already include it and street looks incomplete without it
    if building and building.lower() not in street_line.lower() and not street[:1].isdigit():
        lines.append(building)
    lines.append(street_line)
    lines.append(f"{city}, {state} {zipcode}")
    return "\n".join(lines)


def pick_complete_office(offices: list):
    """Return the first office entry that has street address, city, state, and ZIP."""
    for office in offices:
        if not isinstance(office, dict):
            continue
        if (
            str(office.get("address", "")).strip()
            and str(office.get("city", "")).strip()
            and str(office.get("state", "")).strip()
            and str(office.get("zip", "")).strip()
        ):
            return office
    return None


def get_display_name(legislator: dict, title_prefix: str) -> str:
    """Build 'Sen. First Last' or 'Rep. First Last' from legislator name block."""
    name_obj = legislator.get("name", {})
    official = str(name_obj.get("official_full", "")).strip()
    if not official:
        first = str(name_obj.get("first", "")).strip()
        middle = str(name_obj.get("middle", "")).strip()
        last = str(name_obj.get("last", "")).strip()
        suffix = str(name_obj.get("suffix", "")).strip()
        parts = [p for p in (first, middle if len(first) <= 2 else "", last, suffix) if p]
        official = " ".join(parts)
    return f"{title_prefix} {official}".strip()


def build_legislators(raw_legislators: list, raw_offices: list):
    """Join current legislators with their first complete local district office."""
    office_by_bioguide = {}
    for entry in raw_offices:
        bioguide = entry.get("id", {}).get("bioguide")
        if bioguide:
            office_by_bioguide[bioguide] = entry.get("offices", [])

    senators = {}
    representatives = {}
    missing_offices = []

    for leg in raw_legislators:
        terms = leg.get("terms") or []
        if not terms:
            continue
        current_term = terms[-1]
        term_type = current_term.get("type")
        state = str(current_term.get("state", "")).strip().upper()
        if not state or term_type not in ("sen", "rep"):
            continue

        is_senator = term_type == "sen"
        title_prefix = "Sen." if is_senator else "Rep."
        titled_name = get_display_name(leg, title_prefix)

        bioguide = leg.get("id", {}).get("bioguide", "")
        office = pick_complete_office(office_by_bioguide.get(bioguide, []))

        if office:
            city = str(office.get("city", "")).strip()
            office_label = f"District Office ({city})" if city else "District Office"
            address_text = format_district_office_address(titled_name, office)
        else:
            lookup_site = "senate.gov" if is_senator else "house.gov"
            office_label = f"Local Office Not Listed (check {lookup_site})"
            address_text = (
                f"{titled_name}\n"
                f"[Local district office not yet listed — look up at {lookup_site}]"
            )
            seat_desc = state if is_senator else f"{state}-{normalize_district_code(current_term.get('district', 'AL'))}"
            missing_offices.append(f"{titled_name} ({seat_desc})")

        record = {
            "name": titled_name,
            "office": office_label,
            "address": address_text,
        }

        if is_senator:
            senators.setdefault(state, []).append(record)
        else:
            dist_code = normalize_district_code(current_term.get("district", "AL"))
            rep_key = f"{state}-{dist_code}"
            representatives[rep_key] = record

    # Sort keys deterministically
    sorted_senators = {
        st: sorted(sens, key=lambda s: s["name"])
        for st, sens in sorted(senators.items())
    }
    sorted_representatives = dict(sorted(representatives.items()))

    return (
        {
            "senators": sorted_senators,
            "representatives": sorted_representatives,
        },
        missing_offices,
    )


def main():
    parser = argparse.ArgumentParser(
        description="Download public-domain congressional data and build data/zip-districts.json & data/legislators.json."
    )
    parser.add_argument(
        "--2026",
        dest="use_2026",
        action="store_true",
        help="Use 2026 / 120th Congress ZIP-to-district maps instead of current 119th Congress maps.",
    )
    args = parser.parse_args()

    base_dir = Path(__file__).resolve().parent
    data_dir = base_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    zip_url = ZIP_URL_120 if args.use_2026 else ZIP_URL_119

    raw_zips = fetch_json(zip_url)
    raw_legislators = fetch_json(LEGISLATORS_URL)
    raw_offices = fetch_json(DISTRICT_OFFICES_URL)

    zip_districts = build_zip_districts(raw_zips)
    legislators_data, missing_offices = build_legislators(raw_legislators, raw_offices)

    zip_out_path = data_dir / "zip-districts.json"
    leg_out_path = data_dir / "legislators.json"

    with zip_out_path.open("w", encoding="utf-8") as f:
        json.dump(zip_districts, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")

    with leg_out_path.open("w", encoding="utf-8") as f:
        json.dump(legislators_data, f, ensure_ascii=False, indent=2)
        f.write("\n")

    senator_count = sum(len(v) for v in legislators_data["senators"].values())
    rep_count = len(legislators_data["representatives"])
    zip_size_kb = zip_out_path.stat().st_size / 1024
    leg_size_kb = leg_out_path.stat().st_size / 1024

    print("\n--- Build Summary ---")
    print(f"ZIP codes written:        {len(zip_districts):,} ({zip_out_path.relative_to(base_dir)}, {zip_size_kb:.1f} KB)")
    print(f"U.S. Senators written:    {senator_count:,}")
    print(f"U.S. Representatives:     {rep_count:,} ({leg_out_path.relative_to(base_dir)}, {leg_size_kb:.1f} KB)")
    print(f"Missing district offices: {len(missing_offices)}")
    if missing_offices:
        for member in missing_offices:
            print(f"  - {member}")
    print("Done.")


if __name__ == "__main__":
    main()
