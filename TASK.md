# Project: Civic Crafts — Per-File Prompts & Non-Destructive Bundles

## Goal
Upgrade the existing campaign architecture so multiple contributors can add or edit canned responses **without overwriting each other's files** when bundles are unzipped into the repository.

Each canned response becomes its own small JSON file under `campaigns/<id>/prompts/`. When someone edits an existing prompt in `editor.html`, it is saved under a new unique filename with an `--edit-<hex>` suffix and a `"replaces"` field pointing to the original file—so both versions remain visible on disk until the maintainer reviews them.

No user data, addresses, ZIP codes, or generated PDFs may ever be sent to a server.

## Guardrails (Do Not Break What Already Works)
- **Do NOT modify or re-run `build-data.py` or overwrite `data/*.json`.**
- **No build step / no npm / no framework:** Plain HTML, CSS, vanilla JS, and Python 3 standard library only.
- **Relative paths only** so GitHub Pages (`/protest-cards/`) continues to work out of the box.
- **Keep all existing `index.html` PDF generation and family-friendly copy working identically.**

## Target Campaign Layout (Per-File Prompts)
For each campaign folder under `campaigns/<id>/`:
- `campaign.json` — Campaign metadata (`id`, `title`, `description`, `cardLabels`) **plus** the compiled `cards` and `prompts` arrays written by `build-campaigns.py` so the browser continues to read a single fast JSON file.
- `images/` — Cartoon JPGs (unchanged).
- `prompts/` — Individual canned response files (source of truth for prompts):
  - New prompt filename format: `<YYYYMMDD-HHMM>-<4hex>.json` (e.g., `20261222-0340-a3f9.json`)
  - Edited prompt filename format: `<original-stem>--edit-<4hex>.json` (e.g., `20261222-0340-a3f9--edit-7b2e.json`)

Each file in `prompts/*.json` contains:
- `"label"` — Short button label string.
- `"text"` — Full canned message text string.
- `"replaces"` (optional, only on edits) — Filename of the original prompt being edited (e.g., `"20261222-0340-a3f9.json"`).

## Step 1: Migrate Existing Prompts into `campaigns/<id>/prompts/`
1. For `campaigns/ai-tech-debt/` (and any other existing campaign under `campaigns/`):
   - Create `campaigns/<id>/prompts/`.
   - Move each entry currently in `campaign.json`'s `prompts` array into its own JSON file under `campaigns/<id>/prompts/` using unique timestamped filenames (e.g., `20261222-0001-a1b2.json`, `20261222-0002-c3d4.json`, etc.).
   - Verify each prompt file has clean `"label"` and `"text"` fields.

## Step 2: Update `build-campaigns.py` (Zero-Network Compiler)
Python 3 standard library only (`json`, `pathlib`). **Zero network calls.**
- Scan `campaigns/*/campaign.json`.
- For each campaign:
  - Keep `id`, `title`, `description`, and `cardLabels`.
  - Auto-discover images in `campaigns/<id>/images/` and compile the `cards` array as before (still warning if any image exceeds `1 MiB`).
  - Scan `campaigns/<id>/prompts/*.json`:
    - Load every valid prompt JSON file and track its filename (`file`).
    - Detect any prompt with a `"replaces"` field pointing to another filename in `prompts/`.
    - **Non-destructive compile behavior:** Exclude the superseded original from the compiled `prompts` array so the UI doesn't show duplicates, while keeping **both** files on disk in `prompts/`.
    - Print a clear one-line notice for every replacement detected (e.g., `NOTE: 20261222-0001-a1b2--edit-7b2e.json replaces 20261222-0001-a1b2.json`).
  - Compile the active `prompts` array (preserving `"file"`, `"label"`, `"text"`, and `"replaces"` if present) back into `campaigns/<id>/campaign.json` so `index.html` and `editor.html` both know which filename each prompt came from.
- Rebuild `campaigns/index.json` as before.
- Print a concise summary (campaigns, total cards, active prompts, pending edits/replacements, and any image size warnings).

## Step 3: Update `editor.html` & `editor.js` (Non-Destructive Exports)
Keep the warm, mom-friendly two-bucket UI intact while switching exports from overwriting a monolithic `campaign.json` to **per-file non-destructive bundles**:

1. **Track Original Filename per Prompt:**
   - When loading an existing campaign, store each prompt's source `file` (e.g., `20261222-0001-a1b2.json`) and its original `label` + `text`.
2. **Adding a New Prompt:**
   - Assigns a new unique filename `<YYYYMMDD-HHMM>-<4hex>.json`.
   - Marks it as **new** so it will be included in the exported `.zip`.
3. **Editing an Existing Prompt:**
   - Does **not** overwrite the original filename.
   - Generates a new unique filename `<original-stem>--edit-<4hex>.json`.
   - Sets `"replaces": "<original-filename>"` in its JSON.
   - Show a subtle visual badge on the prompt card in the UI (e.g., *"Edited copy — original kept safe"*).
4. **Export Bundle (`.zip`) Behavior:**
   - **Edit Existing Campaign mode:** Export **only** the new/resized images and the new or edited `prompts/*.json` files under `campaigns/<campaign-id>/`. Do **not** overwrite `campaign.json` in Edit mode so unzipping never clobbers another contributor's work.
   - **Create New Campaign mode:** Include a starter `campaigns/<campaign-id>/campaign.json` (with `id`, `title`, `description`, `cardLabels`) plus all `images/*` and `prompts/*.json`.
   - Update the post-download confirmation note to remind the maintainer: unzip at repo root, inspect any `--edit-*.json` files if desired, and run `python3 build-campaigns.py`.

## Step 4: Verify `index.html` & `app.js`
- Confirm `index.html` continues to load campaigns and render all starter prompt buttons cleanly from the compiled `campaign.json`.
- No UI changes required on `index.html` beyond ensuring it works seamlessly with the newly compiled `prompts` array.

## Step 5: Update `README.md`
Add a short section documenting:
- How `campaigns/<id>/prompts/*.json` prevents contributor merge conflicts.
- How `--edit-<hex>.json` + `"replaces"` keeps both old and edited prompts visible on disk until reviewed.
- How to apply a downloaded bundle (`unzip <file>.zip` at repo root → `python3 build-campaigns.py`).

## Acceptance Criteria
1. Existing prompts for `ai-tech-debt` live as individual files under `campaigns/ai-tech-debt/prompts/`.
2. `python3 build-campaigns.py` runs offline in < 1 second, compiles `prompts/` into `campaign.json`, rebuilds `campaigns/index.json`, and prints a notice when a prompt has a `"replaces"` field.
3. Dropping a second contributor's bundle `.zip` containing a new prompt file and/or an `--edit-<hex>.json` file at the repo root and unzipping it does **not** overwrite any existing prompt files.
4. `editor.html` marks edited prompts with a new `--edit-<hex>.json` filename and `"replaces"` field, and in Edit mode exports only the new/changed files (no monolithic `campaign.json` overwrite).
5. `index.html` loads cleanly with zero console errors and displays the active prompts properly.