#!/usr/bin/env python3
"""
build-campaigns.py — Zero-network campaign compiler for Civic Crafts.

Scans campaigns/*/campaign.json, auto-discovers images in campaigns/<id>/images/,
compiles per-file plain-text prompts from campaigns/<id>/prompts/*.txt (handling
non-destructive --edit-<hex>.txt replacements), updates each campaign's compiled
campaign.json, and rebuilds campaigns/index.json. Never touches data/ or makes
network calls.
"""

import json
import re
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
CAMPAIGNS_DIR = ROOT_DIR / "campaigns"
INDEX_PATH = CAMPAIGNS_DIR / "index.json"
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_RECOMMENDED_BYTES = 1_048_576  # 1 MiB
PREFERRED_DEFAULT = "ai-tech-debt"
HEADER_LINE_RE = re.compile(r"^([a-zA-Z0-9_-]+)\s*:\s*(.*)$")


def humanize_filename(filename: str) -> str:
    stem = Path(filename).stem
    words = re.split(r"[-_\s]+", stem.strip())
    return " ".join(w.capitalize() for w in words if w) or filename


def parse_prompt_txt(prompt_file: Path) -> dict:
    """
    Parse a plain-text prompt file:
      label: Short button label
      replaces: optional-original.txt

      Message body (everything after the first blank line).

    Falls back to a humanized filename for label and the whole file as text
    if no header block is present.
    """
    raw = prompt_file.read_text(encoding="utf-8").replace("\r\n", "\n").replace("\r", "\n")

    headers = {}
    body = raw

    if "\n\n" in raw:
        header_block, rest = raw.split("\n\n", 1)
        header_lines = [line.strip() for line in header_block.split("\n") if line.strip()]
        parsed = {}
        all_header_lines = bool(header_lines)
        for line in header_lines:
            match = HEADER_LINE_RE.match(line)
            if not match:
                all_header_lines = False
                break
            parsed[match.group(1).lower()] = match.group(2).strip()

        if all_header_lines and ("label" in parsed or "replaces" in parsed):
            headers = parsed
            body = rest

    label = headers.get("label", "").strip() or humanize_filename(prompt_file.name)
    replaces = headers.get("replaces", "").strip()
    text = body.strip("\n")

    entry = {
        "file": prompt_file.name,
        "label": label,
        "text": text,
    }
    if replaces:
        entry["replaces"] = replaces
    return entry


def compile_prompts(folder: Path, replacement_notes: list) -> tuple[list[dict], int]:
    """
    Read campaigns/<id>/prompts/*.txt, detect replaces: links, exclude superseded
    originals from the compiled output while keeping all files on disk, and report
    both individual replacements and competing edits targeting the same original.
    """
    prompts_dir = folder / "prompts"
    if not prompts_dir.is_dir():
        return [], 0

    loaded = []
    files_present = set()

    for prompt_file in sorted(prompts_dir.glob("*.txt"), key=lambda p: p.name.lower()):
        if not prompt_file.is_file():
            continue
        try:
            entry = parse_prompt_txt(prompt_file)
        except OSError as exc:
            print(f"WARNING: Skipping unreadable prompt file {prompt_file.relative_to(ROOT_DIR)}: {exc}")
            continue

        loaded.append(entry)
        files_present.add(prompt_file.name)

    superseded = set()
    replacement_count = 0
    editors_by_target: dict[str, list[str]] = {}

    for entry in loaded:
        target = entry.get("replaces")
        if target and target != entry["file"]:
            editors_by_target.setdefault(target, []).append(entry["file"])
            if target in files_present:
                superseded.add(target)
                replacement_count += 1
                replacement_notes.append(f"NOTE: {entry['file']} replaces {target}")

    for target, editors in sorted(editors_by_target.items()):
        if len(editors) > 1:
            replacement_notes.append(
                f"NOTE: Competing edits for {target}: {', '.join(editors)}"
            )

    active_prompts = [entry for entry in loaded if entry["file"] not in superseded]
    return active_prompts, replacement_count


def build_campaigns() -> None:
    if not CAMPAIGNS_DIR.is_dir():
        raise SystemExit(f"Campaigns directory not found: {CAMPAIGNS_DIR}")

    campaign_files = sorted(CAMPAIGNS_DIR.glob("*/campaign.json"))
    campaigns_out = []
    total_cards = 0
    total_active_prompts = 0
    total_replacements = 0
    size_warnings = []
    replacement_notes = []

    for campaign_file in campaign_files:
        folder = campaign_file.parent
        with campaign_file.open("r", encoding="utf-8") as fh:
            data = json.load(fh)

        cid = str(data.get("id") or folder.name).strip()
        title = str(data.get("title") or humanize_filename(cid)).strip()
        description = str(data.get("description") or "").strip()
        card_labels = data.get("cardLabels") or {}
        if not isinstance(card_labels, dict):
            card_labels = {}

        images_dir = folder / "images"
        discovered_by_name = {}
        if images_dir.is_dir():
            for entry in sorted(images_dir.iterdir(), key=lambda p: p.name.lower()):
                if entry.is_file() and entry.suffix.lower() in IMAGE_EXTENSIONS:
                    discovered_by_name[entry.name] = entry
                    file_size = entry.stat().st_size
                    if file_size > MAX_RECOMMENDED_BYTES:
                        size_mb = file_size / MAX_RECOMMENDED_BYTES
                        size_warnings.append(
                            f"WARNING: campaigns/{folder.name}/images/{entry.name} "
                            f"is {size_mb:.2f} MiB (> 1 MiB recommended)"
                        )

        # Keep cardLabels order first for files that exist, then any extra auto-discovered images
        ordered_names = []
        for fname in card_labels.keys():
            if fname in discovered_by_name and fname not in ordered_names:
                ordered_names.append(fname)
        for fname in sorted(discovered_by_name.keys(), key=str.lower):
            if fname not in ordered_names:
                ordered_names.append(fname)

        cards = [
            {
                "file": fname,
                "label": str(card_labels.get(fname) or "").strip() or humanize_filename(fname),
            }
            for fname in ordered_names
        ]

        active_prompts, replacements = compile_prompts(folder, replacement_notes)

        # Write compiled cards & prompts back into campaigns/<id>/campaign.json
        compiled_campaign = {
            "id": cid,
            "title": title,
            "description": description,
            "cardLabels": card_labels,
            "cards": cards,
            "prompts": active_prompts,
        }
        with campaign_file.open("w", encoding="utf-8") as fh:
            json.dump(compiled_campaign, fh, indent=2, ensure_ascii=False)
            fh.write("\n")

        total_cards += len(cards)
        total_active_prompts += len(active_prompts)
        total_replacements += replacements

        campaigns_out.append(
            {
                "id": cid,
                "title": title,
                "description": description,
                "path": f"campaigns/{folder.name}",
                "cards": cards,
            }
        )

    campaign_ids = [c["id"] for c in campaigns_out]
    if PREFERRED_DEFAULT in campaign_ids:
        default_id = PREFERRED_DEFAULT
    elif campaign_ids:
        default_id = campaign_ids[0]
    else:
        default_id = PREFERRED_DEFAULT

    index_payload = {
        "default": default_id,
        "campaigns": campaigns_out,
    }

    with INDEX_PATH.open("w", encoding="utf-8") as fh:
        json.dump(index_payload, fh, indent=2, ensure_ascii=False)
        fh.write("\n")

    for note in replacement_notes:
        print(note)
    for warning in size_warnings:
        print(warning)

    print(
        f"Built {INDEX_PATH.relative_to(ROOT_DIR)}: "
        f"{len(campaigns_out)} campaign(s), {total_cards} card(s), "
        f"{total_active_prompts} active prompt(s), "
        f"{total_replacements} pending edit/replacement(s), "
        f"{len(size_warnings)} size warning(s)."
    )


if __name__ == "__main__":
    build_campaigns()
