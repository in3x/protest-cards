# Civic Crafts — Family Postcard Maker & Campaign Editor

A zero-backend, zero-build-step static web app that runs **100% locally in the browser**. Families pick a political cartoon (or a blank sketch frame), look up their U.S. Senators and Representative by ZIP code, write a constituent message, and download a print-ready 2-page US Letter PDF postcard (`6" × 4.25"`, front + back) aligned for duplex cardstock printing or gluing onto thin cardboard (such as an empty cereal box).

**Privacy Guarantee:** No user text, ZIP codes, addresses, or generated PDFs are ever sent to any server.

## Project Structure

- `index.html` — Family-friendly postcard generator (loads campaigns from `campaigns/index.json`, supports `?campaign=<id>`)
- `editor.html` — Simple two-bucket visual campaign editor (exports a repo-relative `.zip` bundle)
- `style.css` — Shared plain responsive CSS (no frameworks or build step)
- `app.js` — Campaign loader, client-side ZIP lookup, and 2-page PDF postcard layout via [jsPDF](https://github.com/parallax/jsPDF)
- `editor.js` — Visual campaign editor with HTML5 `<canvas>` auto-resizing and [JSZip](https://stuk.github.io/jszip/) bundle export
- `build-campaigns.py` — Zero-network Python 3 script that scans `campaigns/*/campaign.json` and rebuilds `campaigns/index.json`
- `build-data.py` — Standalone Python 3 script (network) that refreshes `data/zip-districts.json` and `data/legislators.json`
- `campaigns/index.json` — Generated campaign index
- `campaigns/<id>/campaign.json` — Campaign metadata (`id`, `title`, `description`, `cardLabels`) plus compiled `cards` and `prompts` arrays written by `build-campaigns.py`
- `campaigns/<id>/images/` — Per-campaign cartoon artwork
- `campaigns/<id>/prompts/*.json` — Individual per-file starter prompts (source of truth)
- `data/zip-districts.json` & `data/legislators.json` — Static congressional lookup datasets

## Running Locally

Serve the folder with any static file server so `fetch()` can load `campaigns/*.json`, `data/*.json`, and campaign images:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> (or <http://localhost:8000/editor.html> for the Campaign Editor).

## Managing Campaigns (`build-campaigns.py`)

Whenever you add or edit a campaign under `campaigns/`, run the zero-network compiler (**no network required**, never touches `data/`):

```bash
python3 build-campaigns.py
```

This compiles `campaigns/<id>/prompts/*.json` and `campaigns/<id>/images/` into each campaign's `campaign.json` and rebuilds `campaigns/index.json`.

### Per-File Prompts & Non-Destructive Edits

Each starter message lives in its own JSON file under `campaigns/<id>/prompts/` using a unique timestamped filename (`<YYYYMMDD-HHMM>-<4hex>.json`), so multiple contributors can add prompts at the same time without merge conflicts or overwriting each other's files.

When a contributor edits an existing prompt in `editor.html`:

- It is exported under a **new** filename (`<original-stem>--edit-<4hex>.json`) with a `"replaces": "<original-filename>"` field rather than overwriting the original file.
- Both files remain on disk in `campaigns/<id>/prompts/` until the maintainer reviews them.
- Running `python3 build-campaigns.py` excludes the superseded original from the compiled `campaign.json` (so the website shows no duplicates) and prints a `NOTE:` listing every replacement.
- In **Edit Existing Campaign** mode, `editor.html` exports only new images and new/edited `prompts/*.json` files—never overwriting `campaign.json`.

### Applying a Downloaded Campaign `.zip` Bundle

Contributors can create or edit a campaign visually in `editor.html` and click **Download Campaign Bundle (.zip)**. To publish a received `<campaign-id>-bundle.zip`:

```bash
# 1. Unzip at the repository root (adds new files under campaigns/<campaign-id>/ without clobbering existing prompts)
unzip <campaign-id>-bundle.zip

# 2. (Optional) Inspect any --edit-*.json files under campaigns/<campaign-id>/prompts/

# 3. Compile prompts & rebuild campaigns/index.json (zero network)
python3 build-campaigns.py

# 4. Commit and push
git add campaigns/
git commit -m "Add/update campaign"
git push
```

## Updating Congressional Data (`build-data.py`)

Only needed after elections, special elections, office moves, or redistricting (requires network access; Python 3 standard library only):

```bash
# Default: current 119th Congress ZIP-to-district maps + current legislators
python3 build-data.py

# Optional: switch to 2026 / 120th Congress redistricting maps
python3 build-data.py --2026
```

- **ZIP-to-District Crosswalk (CC0):** [whatdistrictamiin.com](https://whatdistrictamiin.com/zip-code-to-congressional-district/)
- **Legislators & District Offices (CC0):** [`unitedstates/congress-legislators`](https://github.com/unitedstates/congress-legislators)

## Deploying

Deploy the repository directory directly as plain static files to **Cloudflare Pages** or **GitHub Pages**—no build command or Node.js tooling is required (all asset paths are relative).
