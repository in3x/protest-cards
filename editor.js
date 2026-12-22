/* global JSZip */
/**
 * Civic Crafts — Two-Bucket Visual Campaign Editor (Per-File Non-Destructive Exports)
 * 100% client-side JavaScript. Auto-resizes images with HTML5 <canvas>
 * and exports a repo-relative .zip bundle via JSZip.
 */
(function () {
  "use strict";

  const MAX_IMAGE_WIDTH = 1500;
  const JPEG_QUALITY = 0.82;
  const SOFT_CHAR_LIMIT = 420;

  // DOM Elements
  const modeEditBtn = document.getElementById("mode-edit-btn");
  const modeNewBtn = document.getElementById("mode-new-btn");
  const existingPicker = document.getElementById("existing-campaign-picker");
  const existingSelect = document.getElementById("existing-campaign-select");
  const loadStatus = document.getElementById("load-status");

  const titleInput = document.getElementById("campaign-title");
  const slugInput = document.getElementById("campaign-slug");
  const descInput = document.getElementById("campaign-desc");

  const dropzone = document.getElementById("image-dropzone");
  const fileInput = document.getElementById("image-file-input");
  const imageStatus = document.getElementById("image-status");
  const imageGrid = document.getElementById("editor-image-grid");
  const emptyImagesMsg = document.getElementById("empty-images-msg");

  const promptsList = document.getElementById("prompts-list");
  const emptyPromptsMsg = document.getElementById("empty-prompts-msg");
  const addPromptBtn = document.getElementById("add-prompt-btn");

  const downloadBundleBtn = document.getElementById("download-bundle-btn");
  const exportStatus = document.getElementById("export-status");
  const postDownloadBox = document.getElementById("post-download-box");
  const downloadedFilenameEl = document.getElementById("downloaded-filename");

  // Editor State
  let mode = "edit"; // "edit" | "new"
  let slugManuallyEdited = false;
  let campaignIndex = { default: "", campaigns: [] };
  let nextItemId = 1;

  // Bucket 1: [{ uid, filename, caption, blob, previewUrl, sizeBytes, resized, isNew }]
  let images = [];

  // Bucket 2: [{ uid, file, editFilename, isNew, originalLabel, originalText, label, text }]
  let prompts = [];

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */
  function slugify(text) {
    return String(text || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function humanizeFilename(filename) {
    const stem = String(filename || "").replace(/\.[^.]+$/, "");
    return (
      stem
        .split(/[-_\s]+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ") || "Untitled Cartoon"
    );
  }

  function formatKB(bytes) {
    const kb = Math.max(1, Math.round((bytes || 0) / 1024));
    return `${kb} KB`;
  }

  function randomHex4() {
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const arr = new Uint16Array(1);
      window.crypto.getRandomValues(arr);
      return arr[0].toString(16).padStart(4, "0");
    }
    return Math.floor(Math.random() * 0x10000)
      .toString(16)
      .padStart(4, "0");
  }

  function makeNewPromptFilename() {
    const now = new Date();
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const hh = String(now.getHours()).padStart(2, "0");
    const mi = String(now.getMinutes()).padStart(2, "0");
    return `${yyyy}${mm}${dd}-${hh}${mi}-${randomHex4()}.txt`;
  }

  function makeEditPromptFilename(originalFile) {
    const stem = String(originalFile || "prompt").replace(/\.(txt|json)$/i, "");
    return `${stem}--edit-${randomHex4()}.txt`;
  }

  function formatPromptTxt(label, text, replaces) {
    const cleanLabel = String(label || "").replace(/[\r\n]+/g, " ").trim();
    const cleanText = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/^\n+|\n+$/g, "");
    const headerLines = [`label: ${cleanLabel}`];
    if (replaces) {
      const cleanReplaces = String(replaces).trim().replace(/\.json$/i, ".txt");
      headerLines.push(`replaces: ${cleanReplaces}`);
    }
    return `${headerLines.join("\n")}\n\n${cleanText}\n`;
  }

  function isPromptEdited(item) {
    if (item.isNew) return false;
    return item.label.trim() !== item.originalLabel.trim() || item.text.trim() !== item.originalText.trim();
  }

  function createNewPromptItem() {
    return {
      uid: nextItemId++,
      file: makeNewPromptFilename(),
      editFilename: null,
      isNew: true,
      originalLabel: "",
      originalText: "",
      label: "",
      text: "",
    };
  }

  function uniqueJpgFilename(originalName) {
    const stem = String(originalName || "cartoon").replace(/\.[^.]+$/, "");
    const cleanStem = slugify(stem) || "cartoon";
    const existing = new Set(images.map((img) => img.filename.toLowerCase()));
    let candidate = `${cleanStem}.jpg`;
    let counter = 2;
    while (existing.has(candidate.toLowerCase())) {
      candidate = `${cleanStem}-${counter}.jpg`;
      counter += 1;
    }
    return candidate;
  }

  function revokeAllPreviews() {
    images.forEach((item) => {
      if (item.previewUrl && item.previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(item.previewUrl);
      }
    });
  }

  function setStatus(el, text, variant) {
    el.textContent = text || "";
    el.className = "editor-status" + (variant ? " " + variant : "");
  }

  /* ------------------------------------------------------------------ *
   * Mode Switcher
   * ------------------------------------------------------------------ */
  function setMode(nextMode) {
    mode = nextMode;
    const isEdit = mode === "edit";

    modeEditBtn.classList.toggle("is-active", isEdit);
    modeEditBtn.setAttribute("aria-selected", String(isEdit));
    modeNewBtn.classList.toggle("is-active", !isEdit);
    modeNewBtn.setAttribute("aria-selected", String(!isEdit));

    existingPicker.hidden = !isEdit;
    postDownloadBox.hidden = true;
    setStatus(exportStatus, "");
    setStatus(imageStatus, "");

    if (isEdit) {
      slugManuallyEdited = true;
      if (existingSelect.value) {
        loadExistingCampaign(existingSelect.value);
      }
    } else {
      slugManuallyEdited = false;
      revokeAllPreviews();
      images = [];
      prompts = [createNewPromptItem()];
      titleInput.value = "";
      slugInput.value = "";
      descInput.value = "";
      setStatus(loadStatus, "");
      renderImages();
      renderPrompts();
      titleInput.focus();
    }
  }

  /* ------------------------------------------------------------------ *
   * Load Existing Campaigns from campaigns/index.json
   * ------------------------------------------------------------------ */
  async function loadCampaignList() {
    if (window.location.protocol === "file:") {
      existingSelect.innerHTML = '<option value="">Local file mode (use Create New Campaign)</option>';
      setStatus(
        loadStatus,
        "Tip: To load existing campaigns, serve the folder with python3 -m http.server — or switch to Create New Campaign above.",
        "is-warning"
      );
      renderImages();
      renderPrompts();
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

      existingSelect.innerHTML = "";
      if (campaignIndex.campaigns.length === 0) {
        existingSelect.innerHTML = '<option value="">No existing campaigns found</option>';
        setMode("new");
        return;
      }

      campaignIndex.campaigns.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = c.title || c.id;
        existingSelect.appendChild(opt);
      });

      const initialId =
        campaignIndex.default && campaignIndex.campaigns.some((c) => c.id === campaignIndex.default)
          ? campaignIndex.default
          : campaignIndex.campaigns[0].id;

      existingSelect.value = initialId;
      await loadExistingCampaign(initialId);
    } catch (_err) {
      existingSelect.innerHTML = '<option value="">Could not load campaigns</option>';
      setStatus(loadStatus, "Could not load existing campaigns. You can still create a new campaign!", "is-warning");
      renderImages();
      renderPrompts();
    }
  }

  async function loadExistingCampaign(campaignId) {
    const entry = campaignIndex.campaigns.find((c) => c.id === campaignId);
    if (!entry) return;

    setStatus(loadStatus, `Loading "${entry.title}"...`, "is-info");
    postDownloadBox.hidden = true;
    setStatus(exportStatus, "");
    setStatus(imageStatus, "");

    try {
      const res = await fetch(`${entry.path}/campaign.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      titleInput.value = data.title || entry.title || "";
      slugInput.value = data.id || entry.id || "";
      descInput.value = data.description || entry.description || "";
      slugManuallyEdited = true;

      // Merge cards from index.json + cardLabels from campaign.json
      const cardLabels = data.cardLabels || {};
      const indexCards = Array.isArray(entry.cards) ? entry.cards : [];
      const seen = new Set();
      const cardEntries = [];

      indexCards.forEach((c) => {
        if (!c || !c.file || seen.has(c.file)) return;
        seen.add(c.file);
        cardEntries.push({
          file: c.file,
          label: (cardLabels[c.file] && String(cardLabels[c.file]).trim()) || c.label || humanizeFilename(c.file),
        });
      });

      Object.keys(cardLabels).forEach((fname) => {
        if (!seen.has(fname)) {
          seen.add(fname);
          cardEntries.push({
            file: fname,
            label: String(cardLabels[fname] || "").trim() || humanizeFilename(fname),
          });
        }
      });

      // Fetch each existing image into memory as a Blob for preview
      const loadedImages = await Promise.all(
        cardEntries.map(async (card) => {
          const imgUrl = `${entry.path}/images/${card.file}`;
          try {
            const imgRes = await fetch(imgUrl);
            if (!imgRes.ok) return null;
            const blob = await imgRes.blob();
            const previewUrl = URL.createObjectURL(blob);
            return {
              uid: nextItemId++,
              filename: card.file,
              caption: card.label,
              blob,
              previewUrl,
              sizeBytes: blob.size,
              resized: false,
              isNew: false,
            };
          } catch (_e) {
            return null;
          }
        })
      );

      revokeAllPreviews();
      images = loadedImages.filter(Boolean);

      const loadedPrompts = Array.isArray(data.prompts) ? data.prompts : [];
      prompts = loadedPrompts.map((p) => {
        const label = String((p && p.label) || "");
        const text = String((p && p.text) || "");
        const sourceFile = String((p && p.file) || "").trim();
        return {
          uid: nextItemId++,
          file: sourceFile || makeNewPromptFilename(),
          editFilename: null,
          isNew: !sourceFile,
          originalLabel: label,
          originalText: text,
          label,
          text,
        };
      });

      renderImages();
      renderPrompts();
      setStatus(
        loadStatus,
        `Loaded "${titleInput.value}" (${images.length} picture${images.length === 1 ? "" : "s"}, ${prompts.length} starter message${prompts.length === 1 ? "" : "s"}).`,
        "is-success"
      );
    } catch (_err) {
      setStatus(loadStatus, `Could not load "${entry.title}". Please try again.`, "is-error");
    }
  }

  /* ------------------------------------------------------------------ *
   * Bucket 1: Images & Captions + HTML5 Canvas Auto-Resize
   * ------------------------------------------------------------------ */
  function resizeImageToJpegBlob(file) {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);

        let targetW = img.naturalWidth || img.width;
        let targetH = img.naturalHeight || img.height;
        let wasScaled = false;

        if (targetW > MAX_IMAGE_WIDTH) {
          const ratio = MAX_IMAGE_WIDTH / targetW;
          targetW = MAX_IMAGE_WIDTH;
          targetH = Math.max(1, Math.round(targetH * ratio));
          wasScaled = true;
        }

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");

        // Fill white background so transparent PNGs look crisp on white postcard paper
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Could not process image."));
              return;
            }
            resolve({ blob, wasScaled, width: targetW, height: targetH });
          },
          "image/jpeg",
          JPEG_QUALITY
        );
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error(`"${file.name}" does not look like a readable image file.`));
      };

      img.src = objectUrl;
    });
  }

  async function handleAddedFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.type.startsWith("image/"));
    if (files.length === 0) {
      setStatus(imageStatus, "Please choose an image file (JPG, PNG, or WebP).", "is-warning");
      return;
    }

    setStatus(imageStatus, `Preparing ${files.length} picture${files.length === 1 ? "" : "s"} for print...`, "is-info");

    let addedCount = 0;
    const errors = [];

    for (const file of files) {
      try {
        const { blob, wasScaled } = await resizeImageToJpegBlob(file);
        const filename = uniqueJpgFilename(file.name);
        const caption = humanizeFilename(file.name);
        const previewUrl = URL.createObjectURL(blob);

        images.push({
          uid: nextItemId++,
          filename,
          caption,
          blob,
          previewUrl,
          sizeBytes: blob.size,
          resized: wasScaled,
          isNew: true,
        });
        addedCount += 1;
      } catch (err) {
        errors.push(err && err.message ? err.message : `Could not read ${file.name}`);
      }
    }

    renderImages();

    if (errors.length > 0) {
      setStatus(imageStatus, errors.join(" "), "is-warning");
    } else if (addedCount > 0) {
      setStatus(
        imageStatus,
        `Added ${addedCount} picture${addedCount === 1 ? "" : "s"} — ready for print!`,
        "is-success"
      );
    }
  }

  function renderImages() {
    imageGrid.innerHTML = "";
    emptyImagesMsg.hidden = images.length > 0;

    images.forEach((item) => {
      const card = document.createElement("div");
      card.className = "editor-image-card";

      const thumbWrap = document.createElement("div");
      thumbWrap.className = "editor-thumb-wrap";

      const img = document.createElement("img");
      img.src = item.previewUrl;
      img.alt = item.caption || item.filename;
      thumbWrap.appendChild(img);

      const badge = document.createElement("span");
      badge.className = "ready-badge";
      badge.textContent = `Ready for print! (${formatKB(item.sizeBytes)})`;

      const captionLabel = document.createElement("label");
      captionLabel.className = "editor-small-label";
      captionLabel.textContent = "Caption";
      const captionInputId = `caption-${item.uid}`;
      captionLabel.setAttribute("for", captionInputId);

      const captionInput = document.createElement("input");
      captionInput.type = "text";
      captionInput.id = captionInputId;
      captionInput.className = "editor-input editor-caption-input";
      captionInput.value = item.caption;
      captionInput.placeholder = "Describe this picture...";
      captionInput.addEventListener("input", () => {
        item.caption = captionInput.value;
      });

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-remove";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => {
        if (item.previewUrl && item.previewUrl.startsWith("blob:")) {
          URL.revokeObjectURL(item.previewUrl);
        }
        images = images.filter((x) => x.uid !== item.uid);
        renderImages();
      });

      card.append(thumbWrap, badge, captionLabel, captionInput, removeBtn);
      imageGrid.appendChild(card);
    });
  }

  /* ------------------------------------------------------------------ *
   * Bucket 2: Canned Responses (Per-File Tracking & Edit Badges)
   * ------------------------------------------------------------------ */
  function syncPromptBadge(item, badgeEl) {
    if (item.isNew) {
      badgeEl.textContent = "New message";
      badgeEl.className = "prompt-status-badge is-new";
      badgeEl.hidden = false;
      return;
    }

    if (isPromptEdited(item)) {
      if (!item.editFilename) {
        item.editFilename = makeEditPromptFilename(item.file);
      }
      badgeEl.textContent = "Edited copy — original kept safe";
      badgeEl.className = "prompt-status-badge is-edited";
      badgeEl.hidden = false;
    } else {
      item.editFilename = null;
      badgeEl.hidden = true;
    }
  }

  function renderPrompts() {
    promptsList.innerHTML = "";
    emptyPromptsMsg.hidden = prompts.length > 0;

    prompts.forEach((item, index) => {
      const card = document.createElement("div");
      card.className = "prompt-card";

      const topRow = document.createElement("div");
      topRow.className = "prompt-card-top";

      const headingWrap = document.createElement("div");
      headingWrap.className = "prompt-heading-wrap";

      const heading = document.createElement("span");
      heading.className = "prompt-number";
      heading.textContent = `Message #${index + 1}`;

      const statusBadge = document.createElement("span");
      statusBadge.className = "prompt-status-badge";
      syncPromptBadge(item, statusBadge);

      headingWrap.append(heading, statusBadge);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-remove";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => {
        prompts = prompts.filter((p) => p.uid !== item.uid);
        renderPrompts();
      });

      topRow.append(headingWrap, removeBtn);

      const labelGroup = document.createElement("div");
      labelGroup.className = "form-group";

      const labelTitle = document.createElement("label");
      labelTitle.className = "editor-small-label";
      const labelInputId = `prompt-label-${item.uid}`;
      labelTitle.setAttribute("for", labelInputId);
      labelTitle.textContent = "Short Button Label";

      const labelInput = document.createElement("input");
      labelInput.type = "text";
      labelInput.id = labelInputId;
      labelInput.className = "editor-input";
      labelInput.value = item.label;
      labelInput.placeholder = "e.g. Focus on legacy debt";
      labelInput.addEventListener("input", () => {
        item.label = labelInput.value;
        syncPromptBadge(item, statusBadge);
      });

      labelGroup.append(labelTitle, labelInput);

      const textGroup = document.createElement("div");
      textGroup.className = "form-group";

      const textHeader = document.createElement("div");
      textHeader.className = "label-row";

      const textLabel = document.createElement("label");
      textLabel.className = "editor-small-label";
      const textInputId = `prompt-text-${item.uid}`;
      textLabel.setAttribute("for", textInputId);
      textLabel.textContent = "Message Text";

      const counter = document.createElement("span");
      counter.className = "char-counter" + (item.text.length > SOFT_CHAR_LIMIT ? " is-over" : "");
      counter.textContent = `${item.text.length} / ${SOFT_CHAR_LIMIT}`;

      textHeader.append(textLabel, counter);

      const textarea = document.createElement("textarea");
      textarea.id = textInputId;
      textarea.className = "editor-textarea";
      textarea.rows = 4;
      textarea.value = item.text;
      textarea.placeholder = "Write the starter postcard message here...";
      textarea.addEventListener("input", () => {
        item.text = textarea.value;
        counter.textContent = `${item.text.length} / ${SOFT_CHAR_LIMIT}`;
        counter.classList.toggle("is-over", item.text.length > SOFT_CHAR_LIMIT);
        syncPromptBadge(item, statusBadge);
      });

      textGroup.append(textHeader, textarea);

      card.append(topRow, labelGroup, textGroup);
      promptsList.appendChild(card);
    });
  }

  /* ------------------------------------------------------------------ *
   * Export Repo-Relative .zip Bundle (JSZip — Non-Destructive)
   * ------------------------------------------------------------------ */
  async function handleDownloadBundle() {
    setStatus(exportStatus, "");
    postDownloadBox.hidden = true;

    if (typeof JSZip === "undefined") {
      setStatus(
        exportStatus,
        "Zip tool (JSZip) could not be loaded. Please check your internet connection and reload the page.",
        "is-error"
      );
      return;
    }

    const title = titleInput.value.trim();
    const rawSlug = slugInput.value.trim() || slugify(title);
    const slug = slugify(rawSlug);
    const description = descInput.value.trim();

    if (!title) {
      setStatus(exportStatus, "Please enter a Campaign Title at the top of the page before downloading.", "is-error");
      titleInput.focus();
      return;
    }

    if (!slug) {
      setStatus(
        exportStatus,
        "Please enter a simple Folder Name (letters, numbers, or dashes) before downloading.",
        "is-error"
      );
      slugInput.focus();
      return;
    }

    slugInput.value = slug;

    const baseFolder = `campaigns/${slug}`;
    const zip = new JSZip();
    let exportedCount = 0;

    if (mode === "new") {
      // Create New Campaign mode: starter campaign.json + all images + all prompts/*.json
      const cardLabels = {};
      images.forEach((img) => {
        cardLabels[img.filename] = (img.caption || "").trim() || humanizeFilename(img.filename);
      });

      const starterCampaign = {
        id: slug,
        title,
        description,
        cardLabels,
      };
      zip.file(`${baseFolder}/campaign.json`, JSON.stringify(starterCampaign, null, 2) + "\n");
      exportedCount += 1;

      for (const img of images) {
        zip.file(`${baseFolder}/images/${img.filename}`, img.blob);
        exportedCount += 1;
      }

      prompts.forEach((p, idx) => {
        const cleanLabel = (p.label || "").trim();
        const cleanText = (p.text || "").trim();
        if (!cleanLabel && !cleanText) return;

        const filename = (p.file || makeNewPromptFilename()).replace(/\.json$/i, ".txt");
        const content = formatPromptTxt(cleanLabel || `Starter Message ${idx + 1}`, cleanText, "");
        zip.file(`${baseFolder}/prompts/${filename}`, content);
        exportedCount += 1;
      });
    } else {
      // Edit Existing Campaign mode: ONLY new/resized images and new or edited prompts/*.txt
      // Never overwrite campaign.json so unzipping cannot clobber other contributors' work.
      const newImages = images.filter((img) => img.isNew);
      for (const img of newImages) {
        zip.file(`${baseFolder}/images/${img.filename}`, img.blob);
        exportedCount += 1;
      }

      prompts.forEach((p, idx) => {
        const cleanLabel = (p.label || "").trim();
        const cleanText = (p.text || "").trim();
        if (!cleanLabel && !cleanText) return;

        if (p.isNew) {
          const filename = (p.file || makeNewPromptFilename()).replace(/\.json$/i, ".txt");
          const content = formatPromptTxt(cleanLabel || `Starter Message ${idx + 1}`, cleanText, "");
          zip.file(`${baseFolder}/prompts/${filename}`, content);
          exportedCount += 1;
        } else if (isPromptEdited(p)) {
          if (!p.editFilename) {
            p.editFilename = makeEditPromptFilename(p.file);
          }
          const content = formatPromptTxt(cleanLabel || `Starter Message ${idx + 1}`, cleanText, p.file);
          zip.file(`${baseFolder}/prompts/${p.editFilename}`, content);
          exportedCount += 1;
        }
      });

      if (exportedCount === 0) {
        setStatus(
          exportStatus,
          "No new pictures or message changes to export yet! Add a picture, edit a message, or add a new message first.",
          "is-warning"
        );
        return;
      }
    }

    downloadBundleBtn.disabled = true;
    const originalLabel = downloadBundleBtn.textContent;
    downloadBundleBtn.textContent = "Packing your zip bundle...";

    try {
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const bundleFilename = `${slug}-bundle.zip`;

      const downloadUrl = URL.createObjectURL(zipBlob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = bundleFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);

      downloadedFilenameEl.textContent = bundleFilename;
      postDownloadBox.hidden = false;
      setStatus(
        exportStatus,
        `Downloaded ${bundleFilename} (${exportedCount} file${exportedCount === 1 ? "" : "s"} packed)!`,
        "is-success"
      );
    } catch (err) {
      setStatus(
        exportStatus,
        `Could not create zip bundle: ${err && err.message ? err.message : "Unknown error"}`,
        "is-error"
      );
    } finally {
      downloadBundleBtn.disabled = false;
      downloadBundleBtn.textContent = originalLabel;
    }
  }

  /* ------------------------------------------------------------------ *
   * Event Wiring
   * ------------------------------------------------------------------ */
  function init() {
    modeEditBtn.addEventListener("click", () => setMode("edit"));
    modeNewBtn.addEventListener("click", () => setMode("new"));

    existingSelect.addEventListener("change", () => {
      if (existingSelect.value) {
        loadExistingCampaign(existingSelect.value);
      }
    });

    titleInput.addEventListener("input", () => {
      if (mode === "new" && !slugManuallyEdited) {
        slugInput.value = slugify(titleInput.value);
      }
    });

    slugInput.addEventListener("input", () => {
      slugManuallyEdited = true;
    });

    // Dropzone click & keyboard
    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fileInput.click();
      }
    });

    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files.length > 0) {
        handleAddedFiles(fileInput.files);
        fileInput.value = "";
      }
    });

    // Drag-and-drop handlers
    ["dragenter", "dragover"].forEach((evtName) => {
      dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add("is-dragover");
      });
    });

    ["dragleave", "drop"].forEach((evtName) => {
      dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove("is-dragover");
      });
    });

    dropzone.addEventListener("drop", (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleAddedFiles(e.dataTransfer.files);
      }
    });

    addPromptBtn.addEventListener("click", () => {
      const newPrompt = createNewPromptItem();
      prompts.push(newPrompt);
      renderPrompts();
      const inputEl = document.getElementById(`prompt-label-${newPrompt.uid}`);
      if (inputEl) inputEl.focus();
    });

    downloadBundleBtn.addEventListener("click", handleDownloadBundle);

    loadCampaignList();
  }

  init();
})();
