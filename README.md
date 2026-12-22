# Civic Crafts — Local PDF Postcard Generator

A zero-backend, zero-build-step static web app that runs **100% locally in the browser**. Users pick a political cartoon (or a blank sketch frame), look up their U.S. Senators and Representative by ZIP code, write a constituent message, and download a print-ready 2-page US Letter PDF postcard (`6" × 4.25"`, front + back) aligned for duplex cardstock printing or gluing onto thin cardboard (such as an empty cereal box).

**Privacy Guarantee:** No user text, ZIP codes, addresses, or generated PDFs are ever sent to any server.

## Project Structure

- `index.html` — Static single-page builder and on-page craft/printing instructions
- `style.css` — Plain responsive CSS (no frameworks or build step)
- `app.js` — Client-side ZIP lookup and 2-page PDF postcard layout via [jsPDF](https://github.com/parallax/jsPDF)
- `build-data.py` — Standalone Python 3 helper script (standard library only) that builds the static lookup JSON files
- `data/zip-districts.json` — Generated 5-digit ZIP-to-congressional-district crosswalk
- `data/legislators.json` — Generated current U.S. Senators & Representatives with local district office addresses
- `images/` — Front postcard cartoon artwork (`barn-door.jpg`, `woodpecker.jpg`, `xray.jpg`, `termite.jpg`, `rug.jpg`)

## Running Locally

Serve the folder with any static file server so `fetch()` can load `data/*.json` and `images/*.jpg`:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> in your browser.

*(Opening `index.html` directly via `file://` also works for manual address entry and blank/image PDF generation, though browsers restrict `fetch()` for local JSON files over `file://`.)*

## Deploying

Deploy the repository directory directly as plain static files to **Cloudflare Pages** or **GitHub Pages**—no build command or Node.js tooling is required (all asset paths are relative).

## Updating Congressional Data (`build-data.py`)

After elections, special elections, office moves, or congressional redistricting, re-run `build-data.py` (requires only Python 3 standard library):

```bash
# Default: current 119th Congress ZIP-to-district maps + current legislators
python3 build-data.py

# Optional: switch to 2026 / 120th Congress redistricting maps
python3 build-data.py --2026
```

The script automatically creates `data/` if needed, downloads the latest public-domain (CC0) datasets, writes `data/zip-districts.json` and `data/legislators.json`, and prints a summary of ZIP codes, Senators, Representatives, and any members without a listed local district office:

- **ZIP-to-District Crosswalk (CC0):** [whatdistrictamiin.com](https://whatdistrictamiin.com/zip-code-to-congressional-district/) (derived from U.S. Census Bureau Block Equivalency Files)
- **Legislators & District Offices (CC0):** [`unitedstates/congress-legislators`](https://github.com/unitedstates/congress-legislators)
