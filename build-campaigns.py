#!/usr/bin/env python3
"""
build-campaigns.py — Zero-network campaign index builder for Civic Crafts.

Scans campaigns/*/campaign.json and auto-discovers images in campaigns/<id>/images/,
then writes campaigns/index.json. Never touches data/ or makes network calls.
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


def humanize_filename(filename: str) -> str:
    stem = Path(filename).stem
    words = re.split(r"[-_\s]+", stem.strip())
    return " ".join(w.capitalize() for w in words if w) or filename


def build_campaigns() -> None:
    if not CAMPAIGNS_DIR.is_dir():
        raise SystemExit(f"Campaigns directory not found: {CAMPAIGNS_DIR}")

    campaign_files = sorted(CAMPAIGNS_DIR.glob("*/campaign.json"))
    campaigns_out = []
    total_cards = 0
    total_prompts = 0
    size_warnings = []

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
        prompts = data.get("prompts") or []
        if not isinstance(prompts, list):
            prompts = []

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

        total_cards += len(cards)
        total_prompts += len(prompts)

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

    for warning in size_warnings:
        print(warning)

    print(
        f"Built {INDEX_PATH.relative_to(ROOT_DIR)}: "
        f"{len(campaigns_out)} campaign(s), {total_cards} card(s), {total_prompts} prompt(s), "
        f"{len(size_warnings)} size warning(s)."
    )


if __name__ == "__main__":
    build_campaigns()
