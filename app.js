/* global jspdf */
/**
 * Civic Crafts — Local PDF Postcard Generator (Campaign-Driven)
 * 100% client-side JavaScript. Zero network calls to external APIs;
 * all text, ZIP lookups, and PDF rendering stay inside the user's browser.
 */
(function () {
  "use strict";

  const SOFT_CHAR_LIMIT = 420;

  // US Letter (8.5" x 11") & USPS 6" x 4.25" Postcard Geometry (inches)
  const PAGE_W = 8.5;
  const PAGE_H = 11.0;
  const CARD_W = 6.0;
  const CARD_H = 4.25;
  const CARD_X = (PAGE_W - CARD_W) / 2; // 1.25"
  const CARD_Y = (PAGE_H - CARD_H) / 2; // 3.375"
  const BARCODE_CLEAR_H = 0.625; // Bottom 0.625" left blank for USPS sorting

  // DOM Elements
  const form = document.getElementById("postcard-form");
  const campaignSelect = document.getElementById("campaign-select");
  const campaignDescription = document.getElementById("campaign-description");
  const campaignError = document.getElementById("campaign-error");
  const cardGrid = document.getElementById("card-grid");
  const starterBox = document.getElementById("starter-box");
  const starterButtons = document.getElementById("starter-buttons");
  const zipInput = document.getElementById("zip-input");
  const zipBtn = document.getElementById("zip-lookup-btn");
  const zipStatus = document.getElementById("zip-status");
  const repResults = document.getElementById("rep-results");
  const recipientInput = document.getElementById("recipient-address");
  const senderInput = document.getElementById("sender-address");
  const messageInput = document.getElementById("custom-message");
  const charCounter = document.getElementById("char-counter");
  const charWarning = document.getElementById("char-warning");
  const downloadBtn = document.getElementById("download-pdf-btn");
  const pdfStatus = document.getElementById("pdf-status");

  // Active campaign state
  let campaignIndex = { default: "ai-tech-debt", campaigns: [] };
  let activeCampaign = null; // { id, title, description, path, cards, prompts }

  // Cached JSON datasets once loaded
  let lookupCachePromise = null;

  /* ------------------------------------------------------------------ *
   * 1. Campaign Loading & Dynamic Card / Prompt Rendering
   * ------------------------------------------------------------------ */
  function humanizeFilename(filename) {
    const stem = String(filename || "").replace(/\.[^.]+$/, "");
    return (
      stem
        .split(/[-_\s]+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ") || filename
    );
  }

  function getSelectedArtworkRadio() {
    return cardGrid.querySelector('input[name="artwork"]:checked') || cardGrid.querySelector('input[name="artwork"]');
  }

  function syncSelectedCardClasses() {
    const cards = cardGrid.querySelectorAll(".art-card");
    cards.forEach((card) => {
      const radio = card.querySelector('input[name="artwork"]');
      card.classList.toggle("is-selected", Boolean(radio && radio.checked));
    });
  }

  function renderCardGrid(cards, campaignPath) {
    cardGrid.innerHTML = "";

    const list = Array.isArray(cards) ? cards : [];

    list.forEach((card, idx) => {
      const labelEl = document.createElement("label");
      labelEl.className = "art-card" + (idx === 0 ? " is-selected" : "");

      const input = document.createElement("input");
      input.type = "radio";
      input.name = "artwork";
      input.value = card.file;
      input.dataset.title = card.label;
      if (idx === 0) input.checked = true;
      input.addEventListener("change", syncSelectedCardClasses);

      const thumb = document.createElement("div");
      thumb.className = "art-thumb";

      const imgPath = `${campaignPath}/images/${card.file}`;
      const img = document.createElement("img");
      img.src = imgPath;
      img.alt = card.label;
      img.loading = idx === 0 ? "eager" : "lazy";

      const fallback = document.createElement("div");
      fallback.className = "img-fallback";
      fallback.hidden = true;

      const fallbackIcon = document.createElement("span");
      fallbackIcon.className = "fallback-icon";
      fallbackIcon.setAttribute("aria-hidden", "true");
      fallbackIcon.textContent = "\u270E";

      const fallbackTitle = document.createElement("span");
      fallbackTitle.className = "fallback-title";
      fallbackTitle.textContent = card.label;

      const fallbackFile = document.createElement("span");
      fallbackFile.className = "fallback-file";
      fallbackFile.textContent = imgPath;

      fallback.append(fallbackIcon, fallbackTitle, fallbackFile);

      const showFallback = () => {
        img.hidden = true;
        img.dataset.missing = "true";
        fallback.hidden = false;
      };
      img.addEventListener("error", showFallback);

      thumb.append(img, fallback);

      const caption = document.createElement("span");
      caption.className = "art-label";
      caption.textContent = card.label;

      labelEl.append(input, thumb, caption);
      cardGrid.appendChild(labelEl);
    });

    // Always append built-in "Draw Your Own!" blank card at the end
    const blankLabel = document.createElement("label");
    blankLabel.className = "art-card" + (list.length === 0 ? " is-selected" : "");

    const blankInput = document.createElement("input");
    blankInput.type = "radio";
    blankInput.name = "artwork";
    blankInput.value = "blank";
    blankInput.dataset.title = "Blank Template (Draw Your Own!)";
    if (list.length === 0) blankInput.checked = true;
    blankInput.addEventListener("change", syncSelectedCardClasses);

    const blankThumb = document.createElement("div");
    blankThumb.className = "art-thumb blank-thumb";

    const sketchBox = document.createElement("div");
    sketchBox.className = "blank-sketch-box";

    const blankIcon = document.createElement("span");
    blankIcon.className = "blank-icon";
    blankIcon.setAttribute("aria-hidden", "true");
    blankIcon.textContent = "\u270F\uFE0F";

    const blankText = document.createElement("span");
    blankText.textContent = "Draw Your Own!";

    sketchBox.append(blankIcon, blankText);
    blankThumb.appendChild(sketchBox);

    const blankCaption = document.createElement("span");
    blankCaption.className = "art-label";
    blankCaption.textContent = "Blank Template (Draw Your Own!)";

    blankLabel.append(blankInput, blankThumb, blankCaption);
    cardGrid.appendChild(blankLabel);

    syncSelectedCardClasses();
  }

  function renderStarterPrompts(prompts) {
    starterButtons.innerHTML = "";
    const list = Array.isArray(prompts) ? prompts : [];

    if (list.length === 0) {
      starterBox.hidden = true;
      return;
    }

    starterBox.hidden = false;
    list.forEach((prompt) => {
      if (!prompt || !prompt.text) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn";
      btn.textContent = prompt.label || "Starter message";
      btn.addEventListener("click", () => {
        const greetingTarget = currentRecipientGreetingName();
        messageInput.value = String(prompt.text).replace("[Sen./Rep. Name]", greetingTarget);
        updateCharCount();
        messageInput.focus();
      });
      starterButtons.appendChild(btn);
    });
  }

  function mergeCampaignCards(indexEntry, campaignData) {
    const cardLabels = (campaignData && campaignData.cardLabels) || {};
    const indexCards = (indexEntry && Array.isArray(indexEntry.cards) ? indexEntry.cards : []) || [];
    const seen = new Set();
    const merged = [];

    // Start with index.json auto-discovered cards (preserving order), applying latest labels from campaign.json
    indexCards.forEach((entry) => {
      if (!entry || !entry.file || seen.has(entry.file)) return;
      seen.add(entry.file);
      const label = (cardLabels[entry.file] && String(cardLabels[entry.file]).trim()) || entry.label || humanizeFilename(entry.file);
      merged.push({ file: entry.file, label });
    });

    // Also include any files declared in campaign.json cardLabels if index.json didn't have a cards list
    Object.keys(cardLabels).forEach((fname) => {
      if (!seen.has(fname)) {
        seen.add(fname);
        merged.push({
          file: fname,
          label: String(cardLabels[fname] || "").trim() || humanizeFilename(fname),
        });
      }
    });

    return merged;
  }

  function updateUrlCampaignParam(campaignId) {
    if (!campaignId || window.location.protocol === "file:") return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("campaign", campaignId);
      window.history.replaceState({}, "", url.toString());
    } catch (_err) {
      // Ignore history errors in restricted environments
    }
  }

  async function selectCampaign(campaignId, updateUrl) {
    campaignError.hidden = true;
    const entry = campaignIndex.campaigns.find((c) => c.id === campaignId) || campaignIndex.campaigns[0];

    if (!entry) {
      campaignDescription.textContent = "No campaigns found. You can still draw your own blank postcard below!";
      activeCampaign = { id: "blank", title: "Blank", description: "", path: "", cards: [], prompts: [] };
      renderCardGrid([], "");
      renderStarterPrompts([]);
      return;
    }

    campaignSelect.value = entry.id;
    campaignDescription.textContent = entry.description || "";
    if (updateUrl) {
      updateUrlCampaignParam(entry.id);
    }

    try {
      const res = await fetch(`${entry.path}/campaign.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      const cards = mergeCampaignCards(entry, data);
      const prompts = Array.isArray(data.prompts) ? data.prompts : [];
      const description = (data.description && String(data.description).trim()) || entry.description || "";

      activeCampaign = {
        id: data.id || entry.id,
        title: data.title || entry.title,
        description,
        path: entry.path,
        cards,
        prompts,
      };

      campaignDescription.textContent = activeCampaign.description;
      renderCardGrid(activeCampaign.cards, activeCampaign.path);
      renderStarterPrompts(activeCampaign.prompts);
    } catch (_err) {
      campaignError.textContent = `Could not load details for "${entry.title}". You can still use the blank card below.`;
      campaignError.hidden = false;
      activeCampaign = {
        id: entry.id,
        title: entry.title,
        description: entry.description || "",
        path: entry.path,
        cards: entry.cards || [],
        prompts: [],
      };
      renderCardGrid(activeCampaign.cards, activeCampaign.path);
      renderStarterPrompts([]);
    }
  }

  async function loadCampaignIndex() {
    if (window.location.protocol === "file:") {
      campaignSelect.innerHTML = '<option value="blank">Local file mode (Blank Card)</option>';
      campaignDescription.textContent =
        "Run a local server (python3 -m http.server) to browse campaigns, or draw your own blank postcard below!";
      renderCardGrid([], "");
      renderStarterPrompts([]);
      return;
    }

    try {
      const res = await fetch("campaigns/index.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      campaignIndex = {
        default: data.default || "",
        campaigns: Array.isArray(data.campaigns) ? data.campaigns : [],
      };

      campaignSelect.innerHTML = "";
      campaignIndex.campaigns.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = c.title || c.id;
        campaignSelect.appendChild(opt);
      });

      const params = new URLSearchParams(window.location.search);
      const requestedId = params.get("campaign");
      const hasRequested = requestedId && campaignIndex.campaigns.some((c) => c.id === requestedId);
      const initialId = hasRequested
        ? requestedId
        : campaignIndex.default || (campaignIndex.campaigns[0] && campaignIndex.campaigns[0].id);

      await selectCampaign(initialId, false);
    } catch (_err) {
      campaignSelect.innerHTML = '<option value="">Unable to load campaigns</option>';
      campaignDescription.textContent = "Could not load campaigns/index.json. You can still draw your own blank postcard below.";
      renderCardGrid([], "");
      renderStarterPrompts([]);
    }
  }

  /* ------------------------------------------------------------------ *
   * 2. Local ZIP-Code Lookup
   * ------------------------------------------------------------------ */
  function loadLookupData() {
    if (lookupCachePromise) {
      return lookupCachePromise;
    }

    if (window.location.protocol === "file:") {
      return Promise.reject(new Error("FILE_PROTOCOL"));
    }

    lookupCachePromise = Promise.all([
      fetch("data/zip-districts.json").then((res) => {
        if (!res.ok) throw new Error("Failed to load data/zip-districts.json");
        return res.json();
      }),
      fetch("data/legislators.json").then((res) => {
        if (!res.ok) throw new Error("Failed to load data/legislators.json");
        return res.json();
      }),
    ])
      .then(([zipDistricts, legislators]) => ({ zipDistricts, legislators }))
      .catch((err) => {
        lookupCachePromise = null;
        throw err;
      });

    return lookupCachePromise;
  }

  function showZipMessage(html, variant) {
    zipStatus.innerHTML = html;
    zipStatus.className = "zip-status" + (variant ? " " + variant : "");
    zipStatus.hidden = false;
  }

  function renderRepresentativeCard(item, activeButtons) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rep-card";

    const roleSpan = document.createElement("span");
    roleSpan.className = "rep-role";
    roleSpan.textContent = item.roleLabel;

    const nameSpan = document.createElement("span");
    nameSpan.className = "rep-name";
    nameSpan.textContent = item.name;

    const officeSpan = document.createElement("span");
    officeSpan.className = "rep-office";
    officeSpan.textContent = item.office;

    const addrSpan = document.createElement("span");
    addrSpan.className = "rep-addr-preview";
    const addrLines = item.address.split("\n").slice(1).join("\n");
    addrSpan.textContent = addrLines || item.address;

    btn.append(roleSpan, nameSpan, officeSpan, addrSpan);

    btn.addEventListener("click", () => {
      activeButtons.forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      recipientInput.value = item.address;
      if (messageInput.value.includes("[Sen./Rep. Name]")) {
        messageInput.value = messageInput.value.replace("[Sen./Rep. Name]", item.name);
        updateCharCount();
      }
    });

    activeButtons.push(btn);
    return btn;
  }

  async function handleZipLookup() {
    const raw = zipInput.value.trim();
    const match = raw.match(/^(\d{5})(?:-\d{4})?$/);
    repResults.innerHTML = "";
    repResults.hidden = true;

    if (!match) {
      showZipMessage(
        "Please enter a valid 5-digit U.S. ZIP code (for example, <strong>01234</strong> or <strong>90001</strong>).",
        "is-warning"
      );
      return;
    }

    const zip5 = match[1];
    zipBtn.disabled = true;

    try {
      const { zipDistricts, legislators } = await loadLookupData();
      const districts = zipDistricts[zip5];

      if (!districts || districts.length === 0) {
        showZipMessage(
          `No congressional district match found for ZIP <strong>${zip5}</strong>. You can enter an address manually below or look up your member on ` +
            `<a href="https://www.house.gov/representatives/find-your-representative" target="_blank" rel="noopener noreferrer">house.gov</a> ` +
            `or <a href="https://www.senate.gov/senators/senators-contact.htm" target="_blank" rel="noopener noreferrer">senate.gov</a>.`,
          "is-warning"
        );
        return;
      }

      const uniqueStates = Array.from(new Set(districts.map((d) => d.state)));
      const isSplitZip = districts.length > 1 || uniqueStates.length > 1;

      if (isSplitZip) {
        showZipMessage(
          `Your ZIP code overlaps multiple districts — pick yours below, or verify by street address on ` +
            `<a href="https://www.house.gov/representatives/find-your-representative" target="_blank" rel="noopener noreferrer">house.gov</a>.`,
          "is-warning"
        );
      } else {
        const only = districts[0];
        const distLabel = only.district === "AL" ? `${only.state} At-Large` : `${only.state}-${only.district}`;
        showZipMessage(
          `Found representatives for ZIP <strong>${zip5}</strong> (${distLabel}). Click any card to auto-fill their local district office:`,
          "is-info"
        );
      }

      const cardsToRender = [];

      // Collect U.S. Senators for each matched state
      uniqueStates.forEach((stateCode) => {
        const stateSenators = (legislators.senators && legislators.senators[stateCode]) || [];
        stateSenators.forEach((sen) => {
          cardsToRender.push({
            roleLabel: `U.S. Senator (${stateCode})`,
            name: sen.name,
            office: sen.office,
            address: sen.address,
          });
        });
      });

      // Collect U.S. Representative(s) for each matched district
      districts.forEach(({ state, district }) => {
        const distKey = `${state}-${district}`;
        const altZeroKey = district === "AL" ? `${state}-00` : distKey;
        const rep =
          (legislators.representatives &&
            (legislators.representatives[distKey] || legislators.representatives[altZeroKey])) ||
          null;
        const badgeLabel = district === "AL" ? `${state} At-Large` : distKey;

        if (rep) {
          cardsToRender.push({
            roleLabel: `U.S. Representative (${badgeLabel})`,
            name: rep.name,
            office: rep.office,
            address: rep.address,
          });
        } else {
          cardsToRender.push({
            roleLabel: `U.S. Representative (${badgeLabel})`,
            name: `Office of the Representative (${badgeLabel})`,
            office: "Seat Vacant / Check house.gov",
            address: `Office of the Representative (${badgeLabel})\n[Seat vacant or unlisted — check house.gov for local office]`,
          });
        }
      });

      const activeButtons = [];
      cardsToRender.forEach((item) => {
        repResults.appendChild(renderRepresentativeCard(item, activeButtons));
      });
      repResults.hidden = cardsToRender.length === 0;
    } catch (err) {
      const isFileProtocol = err && err.message === "FILE_PROTOCOL";
      const hint = isFileProtocol
        ? "ZIP lookup JSON files require a local web server (e.g. <code>python3 -m http.server</code>) or hosted site."
        : "Could not load local representative data files.";
      showZipMessage(
        `${hint} You can still enter any address manually below, or look up local district offices at ` +
          `<a href="https://www.house.gov/representatives/find-your-representative" target="_blank" rel="noopener noreferrer">house.gov</a> ` +
          `and <a href="https://www.senate.gov/senators/senators-contact.htm" target="_blank" rel="noopener noreferrer">senate.gov</a>.`,
        "is-warning"
      );
    } finally {
      zipBtn.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * 3. Live Character Counter
   * ------------------------------------------------------------------ */
  function updateCharCount() {
    const count = messageInput.value.length;
    charCounter.textContent = `${count} / ${SOFT_CHAR_LIMIT} chars`;
    const isOver = count > SOFT_CHAR_LIMIT;
    charCounter.classList.toggle("is-over", isOver);
    charWarning.hidden = !isOver;
  }

  function currentRecipientGreetingName() {
    const firstLine = (recipientInput.value.split("\n")[0] || "").trim();
    if (/^(Sen\.|Rep\.|Senator|Representative|Del\.)\s+\S+/i.test(firstLine)) {
      return firstLine;
    }
    return "[Sen./Rep. Name]";
  }

  /* ------------------------------------------------------------------ *
   * 4. Client-Side PDF Generation (jsPDF)
   * ------------------------------------------------------------------ */
  function sanitizePdfText(str) {
    if (!str) return "";
    return String(str)
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/\u00A0/g, " ")
      .replace(/[\u2018\u2019\u2032]/g, "'")
      .replace(/[\u201C\u201D\u2033]/g, '"')
      .replace(/\u2026/g, "...")
      .replace(/\u2212/g, "-")
      .replace(/\u2014/g, "--")
      .replace(/\u2013/g, "-");
  }

  function imageFormatFromFilename(filename) {
    const ext = String(filename || "").split(".").pop().toLowerCase();
    if (ext === "png") return "PNG";
    if (ext === "webp") return "WEBP";
    return "JPEG";
  }

  /**
   * Load selected image data and intrinsic dimensions for jsPDF.
   * Returns { data, format, width, height } or null if image file is missing/unavailable.
   */
  async function loadArtworkForPdf(filename) {
    const campaignPath = activeCampaign && activeCampaign.path ? activeCampaign.path : "campaigns/ai-tech-debt";
    const path = `${campaignPath}/images/${filename}`;
    const format = imageFormatFromFilename(filename);

    const radios = Array.from(cardGrid.querySelectorAll('input[name="artwork"]'));
    const cardRadio = radios.find((r) => r.value === filename);
    const cardLabel = cardRadio ? cardRadio.closest(".art-card") : null;
    const domImg = cardLabel ? cardLabel.querySelector(".art-thumb img") : null;

    if (domImg && domImg.dataset.missing === "true") {
      return null;
    }

    const getDimensions = () =>
      new Promise((resolve) => {
        if (domImg && domImg.complete && domImg.naturalWidth > 0) {
          resolve({ width: domImg.naturalWidth, height: domImg.naturalHeight });
          return;
        }
        const probe = new Image();
        probe.onload = () => resolve({ width: probe.naturalWidth, height: probe.naturalHeight });
        probe.onerror = () => resolve(null);
        probe.src = path;
      });

    const dims = await getDimensions();
    if (!dims) return null;

    // Over http/https, fetch original image bytes directly (sharpest embedding, no canvas re-encode)
    if (window.location.protocol !== "file:") {
      try {
        const res = await fetch(path);
        if (res.ok) {
          const buf = await res.arrayBuffer();
          return { data: new Uint8Array(buf), format, width: dims.width, height: dims.height };
        }
      } catch (_e) {
        // Fall through to HTMLImageElement fallback
      }
    }

    if (domImg && domImg.complete && domImg.naturalWidth > 0) {
      return { data: domImg, format, width: dims.width, height: dims.height };
    }
    return null;
  }

  /**
   * Draw centered 6.0" x 4.25" light-gray dashed cut border and corner trim ticks.
   */
  function drawCardCropMarks(doc) {
    const pt05 = 0.5 / 72; // 0.5pt in inches
    doc.setLineWidth(pt05);

    // Outer dashed 6" x 4.25" postcard boundary
    doc.setDrawColor(175, 175, 175);
    doc.setLineDashPattern([0.08, 0.06], 0);
    doc.rect(CARD_X, CARD_Y, CARD_W, CARD_H, "S");
    doc.setLineDashPattern([], 0);

    // Subtle corner trim/scissor ticks outside the 6" x 4.25" box
    const gap = 0.06;
    const tick = 0.2;
    const left = CARD_X;
    const right = CARD_X + CARD_W;
    const top = CARD_Y;
    const bottom = CARD_Y + CARD_H;

    doc.setDrawColor(150, 150, 150);
    // Top-left
    doc.line(left - gap - tick, top, left - gap, top);
    doc.line(left, top - gap - tick, left, top - gap);
    // Top-right
    doc.line(right + gap, top, right + gap + tick, top);
    doc.line(right, top - gap - tick, right, top - gap);
    // Bottom-left
    doc.line(left - gap - tick, bottom, left - gap, bottom);
    doc.line(left, bottom + gap, left, bottom + gap + tick);
    // Bottom-right
    doc.line(right + gap, bottom, right + gap + tick, bottom);
    doc.line(right, bottom + gap, right, bottom + gap + tick);
  }

  function drawMarginNote(doc, noteText) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(115, 115, 115);
    doc.text(noteText, PAGE_W / 2, CARD_Y - 0.35, { align: "center" });

    doc.setFontSize(7.5);
    doc.setTextColor(145, 145, 145);
    doc.text('Trim along dashed 6" x 4.25" border', PAGE_W / 2, CARD_Y + CARD_H + 0.35, {
      align: "center",
    });
  }

  async function renderFrontPage(doc, selectedValue, selectedTitle) {
    drawCardCropMarks(doc);
    drawMarginNote(
      doc,
      "PAGE 1 OF 2 — FRONT. Print at 100% / Actual Size (do NOT 'Fit to Page')."
    );

    const maxW = 5.8;
    const maxH = 4.05;
    const centerX = CARD_X + CARD_W / 2; // 4.25"
    const centerY = CARD_Y + CARD_H / 2; // 5.5"

    if (selectedValue === "blank") {
      const inset = 0.22;
      const frameX = CARD_X + inset;
      const frameY = CARD_Y + inset;
      const frameW = CARD_W - inset * 2;
      const frameH = CARD_H - inset * 2;

      doc.setLineWidth(0.75 / 72);
      doc.setDrawColor(185, 185, 185);
      doc.setLineDashPattern([0.07, 0.05], 0);
      doc.rect(frameX, frameY, frameW, frameH, "S");
      doc.setLineDashPattern([], 0);

      doc.setFont("helvetica", "italic");
      doc.setFontSize(9);
      doc.setTextColor(140, 140, 140);
      doc.text("Draw your own message or cartoon here!", centerX, frameY + frameH - 0.16, {
        align: "center",
      });
      return;
    }

    const art = await loadArtworkForPdf(selectedValue);
    if (art) {
      const scale = Math.min(maxW / art.width, maxH / art.height);
      const drawW = art.width * scale;
      const drawH = art.height * scale;
      const drawX = centerX - drawW / 2;
      const drawY = centerY - drawH / 2;

      try {
        doc.addImage(art.data, art.format, drawX, drawY, drawW, drawH);
        return;
      } catch (_err) {
        // Fall back cleanly to framed placeholder below if browser blocks image read
      }
    }

    // Graceful missing-image placeholder so testing without images/ never crashes
    const boxX = CARD_X + 0.2;
    const boxY = CARD_Y + 0.2;
    const boxW = CARD_W - 0.4;
    const boxH = CARD_H - 0.4;

    doc.setLineWidth(0.75 / 72);
    doc.setDrawColor(170, 170, 170);
    doc.setLineDashPattern([0.08, 0.05], 0);
    doc.rect(boxX, boxY, boxW, boxH, "S");
    doc.setLineDashPattern([], 0);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(90, 90, 90);
    doc.text(sanitizePdfText(selectedTitle || selectedValue), centerX, centerY - 0.08, {
      align: "center",
      maxWidth: boxW - 0.5,
    });

    const campaignPath = activeCampaign && activeCampaign.path ? activeCampaign.path : "campaigns";
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(135, 135, 135);
    doc.text(`[Artwork placeholder: ${campaignPath}/images/${selectedValue}]`, centerX, centerY + 0.22, {
      align: "center",
    });
  }

  function renderBackPage(doc, senderRaw, messageRaw, recipientRaw) {
    doc.addPage("letter", "portrait");

    drawCardCropMarks(doc);
    drawMarginNote(
      doc,
      "PAGE 2 OF 2 — BACK. If printing double-sided, flip on LONG edge. If gluing, print both pages on plain paper."
    );

    const dividerX = CARD_X + CARD_W / 2; // 4.25"
    const contentTop = CARD_Y + 0.24; // 3.615"
    const safeBottom = CARD_Y + CARD_H - BARCODE_CLEAR_H; // 7.0" (leaves bottom 0.625" completely blank)

    // Center vertical divider line (stops above bottom 0.625" USPS barcode strip)
    doc.setLineWidth(0.6 / 72);
    doc.setDrawColor(130, 130, 130);
    doc.setLineDashPattern([], 0);
    doc.line(dividerX, contentTop, dividerX, safeBottom);

    /* ---- Left Half: Sender Return Address + Custom Message ---- */
    const leftPad = 0.22;
    const leftX = CARD_X + leftPad; // 1.47"
    const leftMaxW = CARD_W / 2 - leftPad * 2; // 2.56"
    let cursorY = CARD_Y + 0.32;

    const senderText = sanitizePdfText(senderRaw).trim();
    if (senderText) {
      const returnFontPt = 7.5;
      const returnLineH = (returnFontPt * 1.32) / 72;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(returnFontPt);
      doc.setTextColor(75, 75, 75);

      const returnLines = doc.splitTextToSize(senderText, leftMaxW).slice(0, 5);
      returnLines.forEach((line) => {
        doc.text(line, leftX, cursorY);
        cursorY += returnLineH;
      });

      // Subtle short divider beneath return address
      doc.setLineWidth(0.4 / 72);
      doc.setDrawColor(200, 200, 200);
      doc.line(leftX, cursorY + 0.02, leftX + 1.15, cursorY + 0.02);
      cursorY += 0.2;
    } else {
      cursorY += 0.06;
    }

    const messageText = sanitizePdfText(messageRaw).trim();
    if (messageText) {
      const availableH = safeBottom - 0.04 - cursorY;
      // Pick cleanest font size that fits inside the left column
      const candidateSizes = [10, 9.5, 9, 8.5, 8, 7.5];
      let chosenSize = 7.5;
      let wrappedLines = [];
      let chosenLineH = (7.5 * 1.35) / 72;

      for (const pt of candidateSizes) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(pt);
        const lines = doc.splitTextToSize(messageText, leftMaxW);
        const lh = (pt * 1.36) / 72;
        if (lines.length * lh <= availableH) {
          chosenSize = pt;
          wrappedLines = lines;
          chosenLineH = lh;
          break;
        }
        wrappedLines = lines;
        chosenLineH = lh;
      }

      const maxLines = Math.max(1, Math.floor(availableH / chosenLineH));
      if (wrappedLines.length > maxLines) {
        wrappedLines = wrappedLines.slice(0, maxLines);
        const last = wrappedLines[maxLines - 1];
        wrappedLines[maxLines - 1] = last.replace(/\s*\S*$/, "") + "...";
      }

      doc.setFont("helvetica", "normal");
      doc.setFontSize(chosenSize);
      doc.setTextColor(25, 25, 25);

      wrappedLines.forEach((line) => {
        doc.text(line, leftX, cursorY);
        cursorY += chosenLineH;
      });
    }

    /* ---- Right Half: STAMP Box + Recipient Address + Blank 0.625" Strip ---- */
    const stampW = 0.78;
    const stampH = 0.88;
    const stampX = CARD_X + CARD_W - 0.22 - stampW;
    const stampY = CARD_Y + 0.22;

    doc.setLineWidth(0.5 / 72);
    doc.setDrawColor(160, 160, 160);
    doc.setLineDashPattern([0.05, 0.04], 0);
    doc.rect(stampX, stampY, stampW, stampH, "S");
    doc.setLineDashPattern([], 0);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(135, 135, 135);
    doc.text("STAMP", stampX + stampW / 2, stampY + stampH / 2 + 0.03, { align: "center" });

    // Recipient / District Office Address in the middle of right half
    const addrX = dividerX + 0.28; // 4.53"
    const addrMaxW = CARD_W / 2 - 0.5; // 2.50"
    const addrZoneTop = stampY + stampH + 0.25; // ~4.725"
    const addrZoneBottom = safeBottom - 0.12; // ~6.88"

    const recipientText = sanitizePdfText(recipientRaw).trim();
    if (recipientText) {
      const rawParagraphs = recipientText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

      let addrPt = 10.5;
      let addrLineH = 0.21;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(addrPt);

      let expandedLines = [];
      rawParagraphs.forEach((para, idx) => {
        doc.setFont("helvetica", idx === 0 ? "bold" : "normal");
        const pieces = doc.splitTextToSize(para, addrMaxW);
        pieces.forEach((p) => expandedLines.push({ text: p, bold: idx === 0 }));
      });

      if (expandedLines.length > 6) {
        addrPt = 9.2;
        addrLineH = 0.18;
      }

      const blockH = expandedLines.length * addrLineH;
      let addrY = addrZoneTop + Math.max(0.15, (addrZoneBottom - addrZoneTop - blockH) / 2);

      doc.setFontSize(addrPt);
      doc.setTextColor(20, 20, 20);
      expandedLines.forEach((entry) => {
        if (addrY <= safeBottom - 0.04) {
          doc.setFont("helvetica", entry.bold ? "bold" : "normal");
          doc.text(entry.text, addrX, addrY);
          addrY += addrLineH;
        }
      });
    } else {
      // Neat handwriting guide lines when printed blank
      doc.setLineWidth(0.4 / 72);
      doc.setDrawColor(210, 210, 210);
      for (let i = 0; i < 4; i++) {
        const lineY = 5.2 + i * 0.36;
        doc.line(addrX, lineY, addrX + addrMaxW, lineY);
      }
    }
  }

  async function handleDownloadPdf() {
    pdfStatus.textContent = "";
    pdfStatus.classList.remove("is-error");

    if (!window.jspdf || !window.jspdf.jsPDF) {
      pdfStatus.textContent =
        "PDF library (jsPDF) could not be loaded. Check your internet connection and reload the page.";
      pdfStatus.classList.add("is-error");
      return;
    }

    const selectedRadio = getSelectedArtworkRadio();
    const selectedValue = selectedRadio ? selectedRadio.value : "blank";
    const selectedTitle = selectedRadio ? selectedRadio.dataset.title : "";

    downloadBtn.disabled = true;
    const originalBtnLabel = downloadBtn.textContent;
    downloadBtn.textContent = "Generating PDF...";

    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({
        orientation: "portrait",
        unit: "in",
        format: "letter",
        compress: true,
      });

      await renderFrontPage(doc, selectedValue, selectedTitle);
      renderBackPage(doc, senderInput.value, messageInput.value, recipientInput.value);

      doc.save("civic-postcard.pdf");
      pdfStatus.textContent = "Downloaded civic-postcard.pdf — remember to print at 100% / Actual Size!";
    } catch (err) {
      pdfStatus.textContent = `Could not generate PDF: ${err && err.message ? err.message : "Unknown error"}`;
      pdfStatus.classList.add("is-error");
    } finally {
      downloadBtn.disabled = false;
      downloadBtn.textContent = originalBtnLabel;
    }
  }

  /* ------------------------------------------------------------------ *
   * 5. Event Wiring
   * ------------------------------------------------------------------ */
  function init() {
    if (form) {
      form.addEventListener("submit", (e) => e.preventDefault());
    }

    campaignSelect.addEventListener("change", () => {
      if (campaignSelect.value) {
        selectCampaign(campaignSelect.value, true);
      }
    });

    messageInput.addEventListener("input", updateCharCount);
    updateCharCount();

    zipBtn.addEventListener("click", handleZipLookup);
    zipInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleZipLookup();
      }
    });

    downloadBtn.addEventListener("click", handleDownloadPdf);

    loadCampaignIndex();
  }

  init();
})();
