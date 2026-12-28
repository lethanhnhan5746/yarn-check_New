(function () {
  "use strict";

  const fileInput = document.getElementById("workbook-file");
  const fileStatus = document.getElementById("file-status");
  const workbookOptions = document.getElementById("workbook-options");
  const workbookSummary = document.getElementById("workbook-summary");
  const exportWorkbookButton = document.getElementById("export-workbook");
  const quickViewSection = document.getElementById("quick-view-section");
  const qvNotRequiredBtn = document.getElementById("qv-not-required-btn");
  const qvNewRequiredBtn = document.getElementById("qv-new-required-btn");
  const qvPendingBtn = document.getElementById("qv-pending-btn");
  const qvNotRequiredCount = document.getElementById("qv-not-required-count");
  const qvNewRequiredCount = document.getElementById("qv-new-required-count");
  const qvPendingCount = document.getElementById("qv-pending-count");
  const quickViewPanel = document.getElementById("quick-view-panel");
  const quickViewTitle = document.getElementById("quick-view-title");
  const quickViewSubtitle = document.getElementById("quick-view-subtitle");
  const quickViewList = document.getElementById("quick-view-list");
  const quickViewClose = document.getElementById("quick-view-close");
  const startCameraButton = document.getElementById("start-camera");
  const captureCameraButton = document.getElementById("capture-camera");
  const stopCameraButton = document.getElementById("stop-camera");
  const cameraStatus = document.getElementById("camera-status");
  const cameraLiveStatus = document.getElementById("camera-live-status");
  const cameraWindow = document.getElementById("camera-window");
  const reader = document.getElementById("reader");
  const photoReader = document.getElementById("photo-reader");
  const cameraPreview = document.getElementById("camera-preview");
  const capturedPhoto = document.getElementById("captured-photo");
  const handwritingGuide = document.getElementById("handwriting-guide");
  const lookupForm = document.getElementById("lookup-form");
  const codeInput = document.getElementById("code-input");
  const resultsPanel = document.getElementById("results-panel");
  const resultSummary = document.getElementById("result-summary");
  const resultList = document.getElementById("result-list");

  let workbook = null;
  let originalFileBuffer = null;
  let fileHandle = null;
  let autoSaveTimer = null;
  let isSavingFile = false;
  let pendingSave = false;
  let records = [];
  let modifiedRecords = new Set();
  let hasUnexportedChanges = false;
  let activeQuickView = null;
  let cameraStream = null;
  let cameraStarting = false;
  let handlingCapture = false;
  let ocrWorker = null;
  let handwritingReader = null;
  let photoUrl = null;

  function setStatus(element, message, isError) {
    element.textContent = message;
    element.classList.toggle("no-match", Boolean(isError));
    if (element === cameraStatus) {
      cameraLiveStatus.textContent = message;
      cameraLiveStatus.classList.toggle("no-match", Boolean(isError));
    }
  }

  function normalize(value) {
    return String(value == null ? "" : value).trim().toLocaleLowerCase();
  }

  function normalizeHeader(value) {
    return normalize(value).replace(/[^a-z0-9]/g, "");
  }

  function isStockEditable(record) {
    const raw = normalize(record.details["Kanban/Low Consumption"])
      .replace(/→/g, "->")
      .replace(/\s+/g, "");
    return raw === "lc" || raw === "lc->k";
  }

  function parseStockValue(text) {
    const raw = String(text == null ? "" : text).trim();
    if (!raw || raw === "—") {
      return { value: 0, unit: "kg" };
    }
    const match = raw.match(/^(-?\d+(?:[.,]\d+)?)\s*(.*)$/);
    if (!match) {
      return { value: 0, unit: "kg" };
    }
    const num = parseFloat(match[1].replace(",", "."));
    const unitText = match[2].trim();
    const lowerUnit = unitText.toLocaleLowerCase();
    let unit = "kg";
    if (lowerUnit.includes("cone") || lowerUnit.includes("cuộn") || lowerUnit.includes("cuon")) {
      unit = "cones";
    } else if (lowerUnit.includes("kg")) {
      unit = "kg";
    } else if (unitText) {
      unit = unitText;
    }
    return { value: Number.isFinite(num) ? Math.max(0, num) : 0, unit: unit };
  }

  function formatStockNumber(value) {
    const rounded = Math.round(Math.max(0, value) * 1000) / 1000;
    return String(rounded);
  }

  function getDraftKey(workbookName) {
    return "yarn-check-draft:" + normalize(workbookName);
  }

  function loadDraft(workbookName) {
    try {
      const raw = localStorage.getItem(getDraftKey(workbookName));
      return raw ? JSON.parse(raw) : {};
    } catch (error) {
      return {};
    }
  }

  function saveDraft(workbookName, record, displayValue) {
    try {
      const key = getDraftKey(workbookName);
      const draft = loadDraft(workbookName);
      const recordKey = record.sheetName + "::" + normalize(record.code) + "::" + record.stockRow;
      draft[recordKey] = displayValue;
      localStorage.setItem(key, JSON.stringify(draft));
    } catch (error) {
      // Ignore storage quota / privacy mode errors
    }
  }

  function clearDraft(workbookName) {
    try {
      localStorage.removeItem(getDraftKey(workbookName));
    } catch (error) {
      // Ignore storage errors
    }
  }

  function updateExportButton() {
    if (!exportWorkbookButton) return;
    const count = modifiedRecords.size;
    exportWorkbookButton.textContent = count > 0
      ? "Export Excel (" + count + " updated)"
      : "Export Excel";
    exportWorkbookButton.classList.toggle("has-changes", count > 0);
  }

  function supportsDirectFileWrite() {
    return typeof window.showOpenFilePicker === "function";
  }

  function isDirectWritableName(fileName) {
    return /\.xlsx$/i.test(String(fileName || ""));
  }

  function isPreservableWorkbookName(fileName) {
    return /\.(xlsx|xlsm)$/i.test(String(fileName || ""));
  }

  function canPreserveXlsxFormat() {
    return Boolean(
      workbook &&
      originalFileBuffer &&
      window.JSZip &&
      isPreservableWorkbookName(workbook.name)
    );
  }

  function colIndexToLetter(colIndex) {
    let n = colIndex + 1;
    let letters = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return letters;
  }

  function cellRefToColIndex(ref) {
    const match = String(ref || "").match(/^([A-Z]+)/i);
    if (!match) return -1;
    const letters = match[1].toUpperCase();
    let index = 0;
    for (let i = 0; i < letters.length; i += 1) {
      index = index * 26 + (letters.charCodeAt(i) - 64);
    }
    return index - 1;
  }

  function normalizeZipPath(target) {
    const clean = String(target || "").replace(/\\/g, "/");
    if (clean.startsWith("/")) return clean.replace(/^\/+/, "");
    if (clean.startsWith("xl/")) return clean;
    const parts = ("xl/" + clean).split("/");
    const resolved = [];
    parts.forEach(function (part) {
      if (!part || part === ".") return;
      if (part === "..") resolved.pop();
      else resolved.push(part);
    });
    return resolved.join("/");
  }

  async function resolveWorksheetZipPaths(zip) {
    const map = new Map();
    const workbookEntry = zip.file("xl/workbook.xml");
    const relsEntry = zip.file("xl/_rels/workbook.xml.rels");
    if (!workbookEntry || !relsEntry) return map;

    const parser = new DOMParser();
    const workbookDoc = parser.parseFromString(await workbookEntry.async("string"), "application/xml");
    const relsDoc = parser.parseFromString(await relsEntry.async("string"), "application/xml");

    const relTargets = new Map();
    const relNodes = relsDoc.getElementsByTagName("Relationship");
    for (let i = 0; i < relNodes.length; i += 1) {
      const rel = relNodes[i];
      const id = rel.getAttribute("Id");
      const target = rel.getAttribute("Target");
      if (id && target) relTargets.set(id, normalizeZipPath(target));
    }

    const sheetNodes = workbookDoc.getElementsByTagName("sheet");
    for (let i = 0; i < sheetNodes.length; i += 1) {
      const sheet = sheetNodes[i];
      const name = sheet.getAttribute("name");
      const rId =
        sheet.getAttribute("r:id") ||
        sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      if (name && rId && relTargets.has(rId)) {
        map.set(name, relTargets.get(rId));
      }
    }
    return map;
  }

  function ensureRowElement(doc, sheetData, rowNumber, ns) {
    const rows = sheetData.childNodes;
    let insertBefore = null;
    for (let i = 0; i < rows.length; i += 1) {
      const node = rows[i];
      if (node.nodeType !== 1 || node.localName !== "row") continue;
      const rAttr = parseInt(node.getAttribute("r"), 10);
      if (rAttr === rowNumber) return node;
      if (rAttr > rowNumber) {
        insertBefore = node;
        break;
      }
    }
    const rowEl = ns ? doc.createElementNS(ns, "row") : doc.createElement("row");
    rowEl.setAttribute("r", String(rowNumber));
    sheetData.insertBefore(rowEl, insertBefore);
    return rowEl;
  }

  function ensureCellElement(doc, rowEl, rowNumber, colIndex, ns) {
    const targetRef = colIndexToLetter(colIndex) + String(rowNumber);
    const cells = rowEl.childNodes;
    let insertBefore = null;
    for (let i = 0; i < cells.length; i += 1) {
      const node = cells[i];
      if (node.nodeType !== 1 || node.localName !== "c") continue;
      const ref = node.getAttribute("r");
      if (ref && ref.toUpperCase() === targetRef) return node;
      const cIdx = cellRefToColIndex(ref);
      if (cIdx > colIndex) {
        insertBefore = node;
        break;
      }
    }
    const cellEl = ns ? doc.createElementNS(ns, "c") : doc.createElement("c");
    cellEl.setAttribute("r", targetRef);
    rowEl.insertBefore(cellEl, insertBefore);
    return cellEl;
  }

  function setInlineStringCell(doc, cellEl, textValue, ns) {
    // Preserve cell style (s) and ref (r) attributes while replacing or clearing content
    while (cellEl.firstChild) {
      cellEl.removeChild(cellEl.firstChild);
    }
    if (textValue === "" || textValue == null) {
      cellEl.removeAttribute("t");
      return;
    }
    cellEl.setAttribute("t", "inlineStr");
    const isEl = ns ? doc.createElementNS(ns, "is") : doc.createElement("is");
    const tEl = ns ? doc.createElementNS(ns, "t") : doc.createElement("t");
    tEl.setAttribute("xml:space", "preserve");
    tEl.textContent = String(textValue);
    isEl.appendChild(tEl);
    cellEl.appendChild(isEl);
  }

  function updateSheetDimension(doc, maxRow0Based, maxCol0Based) {
    const dimNodes = doc.getElementsByTagName("dimension");
    if (!dimNodes.length) return;
    const dim = dimNodes[0];
    const ref = dim.getAttribute("ref");
    if (!ref) return;
    const range = XLSX.utils.decode_range(ref);
    let changed = false;
    if (maxRow0Based > range.e.r) {
      range.e.r = maxRow0Based;
      changed = true;
    }
    if (maxCol0Based > range.e.c) {
      range.e.c = maxCol0Based;
      changed = true;
    }
    if (changed) {
      dim.setAttribute("ref", XLSX.utils.encode_range(range));
    }
  }

  function patchWorksheetXml(xmlText, updates) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "application/xml");
    const parseError = doc.getElementsByTagName("parsererror");
    if (parseError.length) {
      throw new Error("Could not parse worksheet XML.");
    }
    const root = doc.documentElement;
    const ns = root.namespaceURI || "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const sheetDataNodes = doc.getElementsByTagName("sheetData");
    if (!sheetDataNodes.length) {
      throw new Error("Worksheet XML is missing sheetData.");
    }
    const sheetData = sheetDataNodes[0];
    let maxRow0 = 0;
    let maxCol0 = 0;

    updates.forEach(function (update) {
      const rowNum = update.row + 1;
      const rowEl = ensureRowElement(doc, sheetData, rowNum, ns);
      const cellEl = ensureCellElement(doc, rowEl, rowNum, update.col, ns);
      setInlineStringCell(doc, cellEl, update.value, ns);
      if (update.row > maxRow0) maxRow0 = update.row;
      if (update.col > maxCol0) maxCol0 = update.col;
    });

    updateSheetDimension(doc, maxRow0, maxCol0);
    return new XMLSerializer().serializeToString(doc);
  }

  async function buildPreservedXlsxBuffer() {
    const zip = await JSZip.loadAsync(originalFileBuffer.slice(0));
    const sheetPaths = await resolveWorksheetZipPaths(zip);
    const updatesBySheet = new Map();

    modifiedRecords.forEach(function (record) {
      if (!record.sheetName) return;
      if (!updatesBySheet.has(record.sheetName)) {
        updatesBySheet.set(record.sheetName, []);
      }
      const list = updatesBySheet.get(record.sheetName);
      if (record.wroteStockHeader) {
        list.push({
          row: record.headerRow,
          col: record.stockCol,
          value: "Actual Stock Check"
        });
      }
      list.push({
        row: record.stockRow,
        col: record.stockCol,
        value: isStockEmpty(record) ? "" : record.details["Actual Stock Check"]
      });
    });

    for (const [sheetName, updates] of updatesBySheet.entries()) {
      const path = sheetPaths.get(sheetName);
      if (!path) {
        throw new Error('Could not locate XML for worksheet "' + sheetName + '".');
      }
      const entry = zip.file(path);
      if (!entry) {
        throw new Error('Missing worksheet entry "' + path + '" in workbook.');
      }
      const xml = await entry.async("string");
      const patched = patchWorksheetXml(xml, updates);
      zip.file(path, patched);
    }

    return zip.generateAsync({
      type: "arraybuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 }
    });
  }

  function downloadArrayBuffer(buffer, fileName) {
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function formatClockTime(date) {
    return pad2(date.getHours()) + ":" + pad2(date.getMinutes()) + ":" + pad2(date.getSeconds());
  }

  async function ensureWritePermission(handle) {
    if (!handle || typeof handle.queryPermission !== "function") return false;
    try {
      const status = await handle.queryPermission({ mode: "readwrite" });
      if (status === "granted") return true;
      if (typeof handle.requestPermission === "function") {
        const requested = await handle.requestPermission({ mode: "readwrite" });
        return requested === "granted";
      }
      return false;
    } catch (error) {
      return false;
    }
  }

  async function saveToOriginalFile() {
    if (!workbook || !fileHandle || !window.XLSX) return;
    if (isSavingFile) {
      pendingSave = true;
      return;
    }
    isSavingFile = true;
    pendingSave = false;
    const currentWorkbook = workbook;
    const currentHandle = fileHandle;
    try {
      const granted = await ensureWritePermission(currentHandle);
      if (!granted) {
        setStatus(fileStatus, "Write permission denied. Use Export Excel to save your changes.", true);
        return;
      }
      setStatus(fileStatus, "Saving directly to " + currentWorkbook.name + "…", false);
      const buffer = canPreserveXlsxFormat()
        ? await buildPreservedXlsxBuffer()
        : XLSX.write(currentWorkbook, { bookType: "xlsx", type: "array" });
      const writable = await currentHandle.createWritable();
      await writable.write(buffer);
      await writable.close();
      if (workbook === currentWorkbook && fileHandle === currentHandle) {
        if (!pendingSave) {
          hasUnexportedChanges = false;
          clearDraft(currentWorkbook.name);
        }
        setStatus(
          fileStatus,
          "Saved directly to " + currentWorkbook.name + " at " + formatClockTime(new Date()) + ".",
          false
        );
      }
    } catch (error) {
      setStatus(
        fileStatus,
        "Auto-save failed (" + (error && error.message ? error.message : String(error)) + "). Use Export Excel to save.",
        true
      );
    } finally {
      isSavingFile = false;
      if (pendingSave && workbook && fileHandle) {
        pendingSave = false;
        saveToOriginalFile();
      }
    }
  }

  function scheduleAutoSave() {
    if (!fileHandle) return;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(function () {
      autoSaveTimer = null;
      saveToOriginalFile();
    }, 400);
  }

  function writeStockCell(record, displayValue, skipPersist) {
    if (!workbook || !record.sheetName || !workbook.Sheets[record.sheetName]) return;
    const sheet = workbook.Sheets[record.sheetName];
    const range = sheet["!ref"]
      ? XLSX.utils.decode_range(sheet["!ref"])
      : { s: { r: 0, c: 0 }, e: { r: record.stockRow, c: record.stockCol } };

    if (record.stockHeaderMissing) {
      const headerAddr = XLSX.utils.encode_cell({ r: record.headerRow, c: record.stockCol });
      sheet[headerAddr] = { t: "s", v: "Actual Stock Check" };
      record.stockHeaderMissing = false;
      record.wroteStockHeader = true;
      if (record.headerRow < range.s.r) range.s.r = record.headerRow;
      if (record.headerRow > range.e.r) range.e.r = record.headerRow;
      if (record.stockCol < range.s.c) range.s.c = record.stockCol;
      if (record.stockCol > range.e.c) range.e.c = record.stockCol;
    }

    const cellAddr = XLSX.utils.encode_cell({ r: record.stockRow, c: record.stockCol });
    if (displayValue === "" || displayValue == null) {
      delete sheet[cellAddr];
    } else {
      sheet[cellAddr] = { t: "s", v: displayValue };
    }

    if (record.stockRow < range.s.r) range.s.r = record.stockRow;
    if (record.stockRow > range.e.r) range.e.r = record.stockRow;
    if (record.stockCol < range.s.c) range.s.c = record.stockCol;
    if (record.stockCol > range.e.c) range.e.c = record.stockCol;
    sheet["!ref"] = XLSX.utils.encode_range(range);

    modifiedRecords.add(record);
    hasUnexportedChanges = true;
    if (!skipPersist) {
      saveDraft(workbook.name, record, displayValue == null ? "" : displayValue);
      if (fileHandle) {
        scheduleAutoSave();
      }
    }
    updateExportButton();
  }

  function pad2(num) {
    return String(num).padStart(2, "0");
  }

  function buildExportFileName(originalName) {
    const clean = String(originalName || "yarn-check.xlsx").replace(/\.[^.]+$/, "");
    const now = new Date();
    const stamp =
      pad2(now.getDate()) +
      pad2(now.getMonth() + 1) +
      now.getFullYear() +
      "_" +
      pad2(now.getHours()) +
      pad2(now.getMinutes()) +
      pad2(now.getSeconds());
    return clean + "_" + stamp + ".xlsx";
  }

  if (exportWorkbookButton) {
    exportWorkbookButton.addEventListener("click", async function () {
      if (!workbook) {
        setStatus(fileStatus, "Load an Excel workbook before exporting.", true);
        return;
      }
      if (!window.XLSX) {
        setStatus(fileStatus, "Excel support did not load. Check your internet connection and reload the app.", true);
        return;
      }
      try {
        const fileName = buildExportFileName(workbook.name);
        const count = modifiedRecords.size;
        let preserved = false;
        if (canPreserveXlsxFormat()) {
          setStatus(fileStatus, "Exporting " + fileName + " with original formatting…", false);
          const buffer = await buildPreservedXlsxBuffer();
          downloadArrayBuffer(buffer, fileName);
          preserved = true;
        } else {
          XLSX.writeFile(workbook, fileName);
        }
        hasUnexportedChanges = false;
        clearDraft(workbook.name);
        const formatNote = preserved
          ? " (original formatting preserved)"
          : (isPreservableWorkbookName(workbook.name) ? "" : " (legacy format re-saved)");
        setStatus(
          fileStatus,
          count > 0
            ? "Exported " + fileName + " (" + count + " updated)" + formatNote + "."
            : "Exported " + fileName + formatNote + ".",
          false
        );
      } catch (error) {
        setStatus(fileStatus, "Could not export Excel file. " + error.message, true);
      }
    });
  }

  window.addEventListener("beforeunload", function (event) {
    if (!hasUnexportedChanges) return;
    event.preventDefault();
    event.returnValue = "";
  });

  function getStockSyncTargets(sourceRecord) {
    if (sourceRecord.category.status === "required") {
      const codeKey = normalize(sourceRecord.code);
      return records.filter(function (candidate) {
        return candidate.category.status === "required" && normalize(candidate.code) === codeKey;
      });
    }
    return [sourceRecord];
  }

  function createStockEditor(record, stockValueElement, onStockUpdated) {
    let isEmpty = isStockEmpty(record);
    const parsed = parseStockValue(record.details["Actual Stock Check"]);
    let currentValue = parsed.value;
    let currentUnit = parsed.unit;

    const targets = getStockSyncTargets(record);
    const targetSheetNames = Array.from(new Set(targets.map(function (t) {
      return t.category.sheet;
    })));

    const editor = document.createElement("div");
    editor.className = "stock-editor";

    const header = document.createElement("div");
    header.className = "stock-editor-header";
    const title = document.createElement("span");
    title.className = "stock-editor-title";
    title.textContent = "Update Actual Stock Check";
    const headerRight = document.createElement("div");
    headerRight.className = "stock-editor-header-right";
    const hint = document.createElement("span");
    hint.className = "stock-editor-badge";
    hint.textContent = record.details["Kanban/Low Consumption"];
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "button stock-clear-btn";
    clearBtn.textContent = "Clear";
    clearBtn.setAttribute("aria-label", "Clear Actual Stock Check value");
    headerRight.append(hint, clearBtn);
    header.append(title, headerRight);

    const scopeNote = document.createElement("p");
    scopeNote.className = "stock-editor-scope";
    scopeNote.textContent = "Updates: " + targetSheetNames.join(" & ");

    const inputRow = document.createElement("div");
    inputRow.className = "stock-editor-row";

    const valueInput = document.createElement("input");
    valueInput.type = "number";
    valueInput.inputMode = "decimal";
    valueInput.step = "any";
    valueInput.min = "0";
    valueInput.className = "stock-value-input";
    valueInput.placeholder = "Empty";
    valueInput.value = isEmpty ? "" : formatStockNumber(currentValue);
    valueInput.setAttribute("aria-label", "Actual Stock Check value");

    const unitSelect = document.createElement("select");
    unitSelect.className = "stock-unit-select";
    unitSelect.setAttribute("aria-label", "Unit");
    const unitOptions = [
      { value: "kg", label: "Kg" },
      { value: "cones", label: "Cones (cuộn)" }
    ];
    if (!unitOptions.some(function (opt) { return opt.value === currentUnit; })) {
      unitOptions.push({ value: currentUnit, label: currentUnit });
    }
    unitOptions.forEach(function (opt) {
      const option = document.createElement("option");
      option.value = opt.value;
      option.textContent = opt.label;
      if (opt.value === currentUnit) option.selected = true;
      unitSelect.appendChild(option);
    });

    inputRow.append(valueInput, unitSelect);

    const stepRow = document.createElement("div");
    stepRow.className = "stock-editor-step-row";

    const minusBtn = document.createElement("button");
    minusBtn.type = "button";
    minusBtn.className = "button stock-step-btn";
    minusBtn.textContent = "−";
    minusBtn.setAttribute("aria-label", "Decrease stock");

    const stepWrap = document.createElement("label");
    stepWrap.className = "stock-factor-wrap";
    const stepLabel = document.createElement("span");
    stepLabel.textContent = "Step (±)";
    const stepInput = document.createElement("input");
    stepInput.type = "number";
    stepInput.inputMode = "decimal";
    stepInput.step = "any";
    stepInput.min = "0.001";
    stepInput.value = "1";
    stepInput.className = "stock-factor-input";
    stepInput.setAttribute("aria-label", "Increment/decrement step");
    stepWrap.append(stepLabel, stepInput);

    const plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "button stock-step-btn";
    plusBtn.textContent = "+";
    plusBtn.setAttribute("aria-label", "Increase stock");

    stepRow.append(minusBtn, stepWrap, plusBtn);

    function applyValue(display) {
      targets.forEach(function (target) {
        target.details["Actual Stock Check"] = display;
        writeStockCell(target, display);
      });
      if (typeof onStockUpdated === "function") {
        onStockUpdated(targets, display, currentValue, currentUnit, record);
      } else {
        stockValueElement.textContent = display;
      }
      updateQuickViewCounts();
      if (activeQuickView) renderQuickView();
    }

    function clearValue() {
      isEmpty = true;
      currentValue = 0;
      valueInput.value = "";
      targets.forEach(function (target) {
        target.details["Actual Stock Check"] = "—";
        writeStockCell(target, "");
      });
      if (typeof onStockUpdated === "function") {
        onStockUpdated(targets, "—", null, currentUnit, record);
      } else {
        stockValueElement.textContent = "—";
      }
      updateQuickViewCounts();
      if (activeQuickView) renderQuickView();
      valueInput.focus();
    }

    function commit() {
      isEmpty = false;
      const display = formatStockNumber(currentValue) + " " + currentUnit;
      valueInput.value = formatStockNumber(currentValue);
      applyValue(display);
    }

    function getStep() {
      const parsedStep = parseFloat(String(stepInput.value).replace(",", "."));
      return Number.isFinite(parsedStep) && parsedStep > 0 ? parsedStep : 1;
    }

    valueInput.addEventListener("input", function () {
      const raw = String(valueInput.value).trim();
      if (raw === "") return;
      const parsedVal = parseFloat(raw.replace(",", "."));
      if (!Number.isFinite(parsedVal)) return;
      isEmpty = false;
      currentValue = Math.max(0, parsedVal);
      const display = formatStockNumber(currentValue) + " " + currentUnit;
      applyValue(display);
    });

    valueInput.addEventListener("blur", function () {
      if (String(valueInput.value).trim() === "") {
        if (!isEmpty) {
          valueInput.value = formatStockNumber(currentValue);
        }
      } else {
        commit();
      }
    });

    unitSelect.addEventListener("change", function () {
      currentUnit = unitSelect.value;
      if (!isEmpty) {
        commit();
      }
    });

    minusBtn.addEventListener("click", function () {
      currentValue = isEmpty ? 0 : Math.max(0, currentValue - getStep());
      commit();
    });

    plusBtn.addEventListener("click", function () {
      currentValue = isEmpty ? getStep() : Math.max(0, currentValue + getStep());
      commit();
    });

    clearBtn.addEventListener("click", clearValue);

    editor.append(header, scopeNote, inputRow, stepRow);
    editor.syncFromExternal = function (newValue, newUnit) {
      if (newValue == null) {
        isEmpty = true;
        currentValue = 0;
        valueInput.value = "";
      } else {
        isEmpty = false;
        currentValue = newValue;
        valueInput.value = formatStockNumber(newValue);
      }
      currentUnit = newUnit;
      if (Array.from(unitSelect.options).some(function (opt) { return opt.value === newUnit; })) {
        unitSelect.value = newUnit;
      }
    };
    return editor;
  }

  function isStockEmpty(record) {
    const raw = String(record.details["Actual Stock Check"] == null ? "" : record.details["Actual Stock Check"]).trim();
    return !raw || raw === "—";
  }

  function getQuickViewRecords(mode) {
    if (mode === "not-required") {
      return records.filter(function (record) {
        return record.category.key === "yarnnotrequired";
      });
    }
    if (mode === "new-required") {
      return records.filter(function (record) {
        return record.category.key === "newyarnrequired";
      });
    }
    if (mode === "pending") {
      return records.filter(function (record) {
        return record.category.key === "yarnrequirednew" && isStockEmpty(record);
      });
    }
    return [];
  }

  function clearQuickViewActiveButtons() {
    [qvNotRequiredBtn, qvNewRequiredBtn, qvPendingBtn].forEach(function (btn) {
      if (!btn) return;
      btn.classList.remove("active");
      btn.setAttribute("aria-selected", "false");
    });
  }

  function updateQuickViewCounts() {
    if (!quickViewSection) return;
    const hasWorkbook = Boolean(workbook && records.length);
    quickViewSection.hidden = !hasWorkbook;
    if (!hasWorkbook) {
      activeQuickView = null;
      quickViewPanel.hidden = true;
      qvNotRequiredCount.textContent = "0";
      if (qvNewRequiredCount) qvNewRequiredCount.textContent = "0";
      qvPendingCount.textContent = "0";
      clearQuickViewActiveButtons();
      return;
    }
    qvNotRequiredCount.textContent = String(getQuickViewRecords("not-required").length);
    if (qvNewRequiredCount) qvNewRequiredCount.textContent = String(getQuickViewRecords("new-required").length);
    qvPendingCount.textContent = String(getQuickViewRecords("pending").length);
  }

  function renderQuickView() {
    if (!quickViewPanel || !activeQuickView) {
      if (quickViewPanel) quickViewPanel.hidden = true;
      return;
    }

    const items = getQuickViewRecords(activeQuickView);
    const metaByMode = {
      "not-required": {
        btn: qvNotRequiredBtn,
        title: "Yarn Not Required (" + items.length + ")",
        subtitle: "All items from \"Yarn Not Required\".",
        empty: "No items found in \"Yarn Not Required\"."
      },
      "new-required": {
        btn: qvNewRequiredBtn,
        title: "New Yarn Required (" + items.length + ")",
        subtitle: "All items from \"New Yarn Required\".",
        empty: "No items found in \"New Yarn Required\"."
      },
      "pending": {
        btn: qvPendingBtn,
        title: "Yarn Required – Stock Check Pending (" + items.length + ")",
        subtitle: "Items from \"Yarn Required New\" with empty or missing \"Actual Stock Check\".",
        empty: "All items in \"Yarn Required New\" already have an Actual Stock Check value."
      }
    };
    const config = metaByMode[activeQuickView];
    if (!config) return;

    clearQuickViewActiveButtons();
    if (config.btn) {
      config.btn.classList.add("active");
      config.btn.setAttribute("aria-selected", "true");
    }

    quickViewTitle.textContent = config.title;
    quickViewSubtitle.textContent = config.subtitle;

    quickViewList.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "quick-view-empty";
      empty.textContent = config.empty;
      quickViewList.appendChild(empty);
      quickViewPanel.hidden = false;
      return;
    }

    const fragment = document.createDocumentFragment();
    items.forEach(function (record) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quick-view-item";

      const top = document.createElement("div");
      top.className = "quick-view-item-top";

      const codeEl = document.createElement("span");
      codeEl.className = "quick-view-code";
      codeEl.textContent = record.code;

      const sheetBadge = document.createElement("span");
      let badgeClass = "quick-view-sheet--pending";
      if (record.category.key === "yarnnotrequired") badgeClass = "quick-view-sheet--not-required";
      else if (record.category.key === "newyarnrequired") badgeClass = "quick-view-sheet--new-required";
      sheetBadge.className = "quick-view-sheet " + badgeClass;
      sheetBadge.textContent = record.category.sheet;

      top.append(codeEl, sheetBadge);

      const meta = document.createElement("span");
      meta.className = "quick-view-meta";
      const parts = [];
      if (record.details["Yarn name"] && record.details["Yarn name"] !== "—") {
        parts.push(record.details["Yarn name"]);
      }
      if (record.details["Color"] && record.details["Color"] !== "—") {
        parts.push(record.details["Color"]);
      }
      if (record.details["Kanban/Low Consumption"] && record.details["Kanban/Low Consumption"] !== "—") {
        parts.push(record.details["Kanban/Low Consumption"]);
      }
      if (record.details["Yarn Needed"] && record.details["Yarn Needed"] !== "—") {
        parts.push("Needed: " + record.details["Yarn Needed"]);
      }
      if (!isStockEmpty(record)) {
        parts.push("Stock: " + record.details["Actual Stock Check"]);
      }
      meta.textContent = parts.length ? parts.join(" · ") : "Tap to view details";

      btn.append(top, meta);
      btn.addEventListener("click", function () {
        codeInput.value = record.code;
        lookup(record.code);
        resultsPanel.scrollIntoView({ block: "start", behavior: "smooth" });
      });
      fragment.appendChild(btn);
    });

    quickViewList.appendChild(fragment);
    quickViewPanel.hidden = false;
  }

  function toggleQuickView(mode) {
    if (activeQuickView === mode) {
      activeQuickView = null;
      clearQuickViewActiveButtons();
      quickViewPanel.hidden = true;
      return;
    }
    activeQuickView = mode;
    renderQuickView();
  }

  if (qvNotRequiredBtn) {
    qvNotRequiredBtn.addEventListener("click", function () {
      toggleQuickView("not-required");
    });
  }
  if (qvNewRequiredBtn) {
    qvNewRequiredBtn.addEventListener("click", function () {
      toggleQuickView("new-required");
    });
  }
  if (qvPendingBtn) {
    qvPendingBtn.addEventListener("click", function () {
      toggleQuickView("pending");
    });
  }
  if (quickViewClose) {
    quickViewClose.addEventListener("click", function () {
      activeQuickView = null;
      clearQuickViewActiveButtons();
      quickViewPanel.hidden = true;
    });
  }

  const categories = [
    { sheet: "Yarn Required New", label: "Required - New", key: "yarnrequirednew", status: "required" },
    { sheet: "Yarn Not Required", label: "Not required", key: "yarnnotrequired", status: "not-required" },
    { sheet: "New Yarn Required", label: "Required - New", key: "newyarnrequired", status: "required" }
  ];

  const displayFields = [
    { label: "Yarn name", header: "yarnname" },
    { label: "Color", header: "color" },
    { label: "Kanban/Low Consumption", header: "kanbanlowconsumption" },
    { label: "Yarn Needed", header: "yarnneeded" },
    { label: "Actual Stock Check", header: "actualstockcheck" },
    { label: "Active Cones", header: "actconescnt" },
    { label: "New Cones", header: "newconescnt" }
  ];

  function loadWorkbookData() {
    records = [];
    modifiedRecords = new Set();
    hasUnexportedChanges = false;
    updateExportButton();
    const sheetNames = workbook.SheetNames;
    const foundCategories = [];
    const draft = loadDraft(workbook.name);
    let restoredCount = 0;
    let rowsRead = 0;

    categories.forEach(function (category) {
      const sheetName = sheetNames.find(function (name) {
        return normalizeHeader(name) === category.key;
      });
      if (!sheetName) return;

      foundCategories.push(category.sheet);
      const sheet = workbook.Sheets[sheetName];
      const range = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };
      const table = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        raw: false,
        defval: ""
      });
      if (!table.length) return;

      const headers = table[0].map(normalizeHeader);
      const codeIndex = headers.indexOf("yarncode");
      if (codeIndex < 0) {
        throw new Error('Worksheet "' + sheetName + '" is missing the "Yarn Code" column.');
      }

      const fieldIndexes = displayFields.map(function (field) {
        return headers.indexOf(field.header);
      });
      const stockFieldIndex = displayFields.findIndex(function (field) {
        return field.header === "actualstockcheck";
      });
      const rawStockCol = stockFieldIndex >= 0 ? fieldIndexes[stockFieldIndex] : -1;
      const stockHeaderMissing = rawStockCol < 0;
      const stockCol = range.s.c + (stockHeaderMissing ? table[0].length : rawStockCol);

      table.slice(1).forEach(function (values, offset) {
        const code = String(values[codeIndex] == null ? "" : values[codeIndex]).trim();
        if (!code) return;
        const details = {};
        displayFields.forEach(function (field, index) {
          const value = fieldIndexes[index] < 0 ? "" : values[fieldIndexes[index]];
          details[field.label] = value == null || String(value).trim() === "" ? "—" : String(value).trim();
        });
        const record = {
          code: code,
          category: category,
          details: details,
          sheetName: sheetName,
          headerRow: range.s.r,
          stockRow: range.s.r + 1 + offset,
          stockCol: stockCol,
          stockHeaderMissing: stockHeaderMissing
        };
        records.push(record);
        const draftKey = sheetName + "::" + normalize(code) + "::" + record.stockRow;
        if (Object.prototype.hasOwnProperty.call(draft, draftKey)) {
          const savedValue = draft[draftKey];
          record.details["Actual Stock Check"] = savedValue === "" || savedValue == null ? "—" : savedValue;
          writeStockCell(record, savedValue === "" || savedValue == null ? "" : savedValue, true);
          restoredCount += 1;
        }
        rowsRead += 1;
      });
    });

    workbookOptions.hidden = foundCategories.length === 0;
    if (!foundCategories.length) {
      updateQuickViewCounts();
      setStatus(fileStatus, 'This workbook does not contain the expected "Yarn Required New", "Yarn Not Required", or "New Yarn Required" worksheets.', true);
      return;
    }

    updateQuickViewCounts();
    if (activeQuickView) renderQuickView();

    workbookSummary.textContent = foundCategories.join(" · ") + " · " + rowsRead + " yarn codes";
    const modeNote = fileHandle ? " (auto-save enabled)" : " (use Export Excel to save)";
    setStatus(
      fileStatus,
      restoredCount > 0
        ? workbook.name + " loaded — restored " + restoredCount + " unsaved edit(s)" + modeNote + "."
        : workbook.name + " loaded" + modeNote + ".",
      false
    );
    if (restoredCount > 0 && fileHandle) {
      scheduleAutoSave();
    }
  }

  async function processSelectedFile(file, handle) {
    if (!file) return;
    if (!window.XLSX) {
      setStatus(fileStatus, "Excel support did not load. Check your internet connection and reload the app.", true);
      return;
    }

    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    setStatus(fileStatus, "Reading " + file.name + "…", false);
    resultsPanel.hidden = true;
    try {
      const data = await file.arrayBuffer();
      originalFileBuffer = isPreservableWorkbookName(file.name) ? data.slice(0) : null;
      workbook = XLSX.read(data, { type: "array", cellText: true });
      if (!workbook.SheetNames.length) {
        throw new Error("The workbook does not contain any worksheets.");
      }
      workbook.name = file.name;
      fileHandle = handle && isDirectWritableName(file.name) ? handle : null;
      loadWorkbookData();
      codeInput.focus();
    } catch (error) {
      workbook = null;
      originalFileBuffer = null;
      fileHandle = null;
      records = [];
      modifiedRecords = new Set();
      hasUnexportedChanges = false;
      updateExportButton();
      updateQuickViewCounts();
      workbookOptions.hidden = true;
      setStatus(fileStatus, "Could not read this Excel file. " + error.message, true);
    }
  }

  fileInput.addEventListener("click", async function (event) {
    if (!supportsDirectFileWrite()) return;
    event.preventDefault();
    try {
      const handles = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: "Excel workbooks",
            accept: {
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
              "application/vnd.ms-excel": [".xls"],
              "application/vnd.ms-excel.sheet.macroEnabled.12": [".xlsm"],
              "application/vnd.ms-excel.sheet.binary.macroEnabled.12": [".xlsb"]
            }
          }
        ]
      });
      const handle = handles && handles[0];
      if (!handle) return;
      const file = await handle.getFile();
      if (isDirectWritableName(file.name)) {
        await ensureWritePermission(handle);
      }
      await processSelectedFile(file, handle);
    } catch (error) {
      if (error && error.name === "AbortError") return;
      setStatus(fileStatus, "Could not open file for direct saving. " + error.message, true);
    }
  });

  fileInput.addEventListener("change", function () {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    processSelectedFile(file, null);
  });

  function lookup(code) {
    const searchedCode = String(code == null ? "" : code).trim();
    if (!searchedCode) {
      setStatus(cameraStatus, "Enter or scan a yarn code first.", true);
      codeInput.focus();
      return;
    }
    if (!workbook) {
      resultsPanel.hidden = true;
      setStatus(fileStatus, "Load an Excel workbook before checking codes.", true);
      return;
    }

    let matches = records.filter(function (record) {
      return normalize(record.code) === normalize(searchedCode);
    });
    if (matches.some(function (record) { return record.category.status === "not-required"; })) {
      matches = matches.filter(function (record) { return record.category.status === "not-required"; });
    }

    resultList.replaceChildren();
    resultSummary.textContent = "Code: " + searchedCode;
    resultsPanel.hidden = false;
    resultSummary.classList.remove("no-match");
    if (!matches.length) {
      resultSummary.textContent = "Yarn code not available";
      resultSummary.classList.add("no-match");
      if (window.YarnRackLayout) {
        const fallbackLocations = window.YarnRackLayout.findLocations(searchedCode);
        if (fallbackLocations.length) {
          const card = document.createElement("article");
          card.className = "result-card";
          const details = document.createElement("dl");
          const codeTerm = document.createElement("dt");
          codeTerm.textContent = "Yarn Code";
          const codeValue = document.createElement("dd");
          codeValue.textContent = searchedCode;
          const mainCodeTerm = document.createElement("dt");
          mainCodeTerm.textContent = "Main Yarn Code";
          const mainCodeValue = document.createElement("dd");
          mainCodeValue.textContent = window.YarnRackLayout.extractMainYarnCode(searchedCode) || "—";
          const rackTerm = document.createElement("dt");
          rackTerm.textContent = "Rack Number";
          const rackValue = document.createElement("dd");
          rackValue.textContent = Array.from(new Set(fallbackLocations.map(function (loc) { return loc.rackNumber || loc.rackName; }))).join(", ");
          const floorTerm = document.createElement("dt");
          floorTerm.textContent = "Floor";
          const floorValue = document.createElement("dd");
          floorValue.textContent = fallbackLocations.map(function (loc) {
            const rLabel = loc.rackNumber || loc.rackName;
            return fallbackLocations.length > 1 ? rLabel + ": " + loc.floorName : loc.floorName;
          }).join(" · ");
          details.append(codeTerm, codeValue, mainCodeTerm, mainCodeValue, rackTerm, rackValue, floorTerm, floorValue);
          const showRackBtn = document.createElement("button");
          showRackBtn.type = "button";
          showRackBtn.className = "button button-secondary show-rack-btn";
          showRackBtn.textContent = "Show It in the Rack Layout";
          showRackBtn.addEventListener("click", function () {
            window.YarnRackLayout.showCodeInLayout(searchedCode);
          });
          card.append(details, showRackBtn);
          resultList.appendChild(card);
        }
      }
      return;
    }
    resultSummary.classList.remove("no-match");

    const renderedViews = [];
    function handleStockUpdated(targets, display, newValue, newUnit, sourceRecord) {
      const targetSet = new Set(targets);
      renderedViews.forEach(function (view) {
        if (!targetSet.has(view.record)) return;
        view.stockValueElement.textContent = display;
        if (view.editor && view.record !== sourceRecord && typeof view.editor.syncFromExternal === "function") {
          view.editor.syncFromExternal(newValue, newUnit);
        }
      });
    }

    matches.forEach(function (record) {
      const card = document.createElement("article");
      card.className = "result-card";
      const badge = document.createElement("span");
      badge.className = "match-count match-count--" + record.category.status;
      badge.textContent = record.category.label;
      const details = document.createElement("dl");
      const codeTerm = document.createElement("dt");
      codeTerm.textContent = "Yarn Code";
      const codeValue = document.createElement("dd");
      codeValue.textContent = record.code;
      details.append(codeTerm, codeValue);
      const sheetTerm = document.createElement("dt");
      sheetTerm.textContent = "Worksheet";
      const sheetValue = document.createElement("dd");
      sheetValue.textContent = record.category.sheet;
      details.append(sheetTerm, sheetValue);
      const rackLocations = window.YarnRackLayout
        ? window.YarnRackLayout.findLocations(record.code)
        : [];
      const mainCodeValue = window.YarnRackLayout
        ? window.YarnRackLayout.extractMainYarnCode(record.code)
        : "";
      const mainCodeTerm = document.createElement("dt");
      mainCodeTerm.textContent = "Main Yarn Code";
      const mainCodeDd = document.createElement("dd");
      mainCodeDd.textContent = mainCodeValue || "—";
      const rackTerm = document.createElement("dt");
      rackTerm.textContent = "Rack Number";
      const rackValue = document.createElement("dd");
      const floorTerm = document.createElement("dt");
      floorTerm.textContent = "Floor";
      const floorValue = document.createElement("dd");
      if (rackLocations.length) {
        rackValue.textContent = Array.from(new Set(rackLocations.map(function (loc) { return loc.rackNumber || loc.rackName; }))).join(", ");
        floorValue.textContent = rackLocations.map(function (loc) {
          const rLabel = loc.rackNumber || loc.rackName;
          return rackLocations.length > 1 ? rLabel + ": " + loc.floorName : loc.floorName;
        }).join(" · ");
      } else {
        rackValue.textContent = "Rack Not Assigned";
        rackValue.className = "rack-not-assigned";
        floorValue.textContent = "—";
      }
      details.append(mainCodeTerm, mainCodeDd, rackTerm, rackValue, floorTerm, floorValue);
      let stockValueElement = null;
      displayFields.forEach(function (field) {
        const term = document.createElement("dt");
        term.textContent = field.label;
        const value = document.createElement("dd");
        value.textContent = record.details[field.label];
        if (field.header === "actualstockcheck") {
          stockValueElement = value;
        }
        details.append(term, value);
      });
      card.append(badge, details);
      if (window.YarnRackLayout) {
        const showRackBtn = document.createElement("button");
        showRackBtn.type = "button";
        showRackBtn.className = "button button-secondary show-rack-btn";
        showRackBtn.textContent = "Show It in the Rack Layout";
        showRackBtn.addEventListener("click", function () {
          window.YarnRackLayout.showCodeInLayout(record.code);
        });
        card.appendChild(showRackBtn);
      }
      let editor = null;
      if (stockValueElement && isStockEditable(record)) {
        editor = createStockEditor(record, stockValueElement, handleStockUpdated);
        card.appendChild(editor);
      }
      if (stockValueElement) {
        renderedViews.push({ record: record, stockValueElement: stockValueElement, editor: editor });
      }
      resultList.appendChild(card);
    });
  }

  lookupForm.addEventListener("submit", function (event) {
    event.preventDefault();
    lookup(codeInput.value);
  });

  function stopCamera() {
    if (cameraStream) cameraStream.getTracks().forEach(function (track) { track.stop(); });
    cameraStream = null;
    cameraPreview.srcObject = null;
    handwritingGuide.hidden = true;
    reader.classList.remove("active");
    cameraPreview.hidden = false;
    startCameraButton.hidden = false;
    captureCameraButton.hidden = true;
    stopCameraButton.hidden = true;
    if (cameraWindow.open) cameraWindow.close();
    setStatus(cameraStatus, "Camera is off.", false);
    if (!cameraStarting && !handlingCapture) startCameraButton.focus();
  }

  function updateGuide() {
    if (!cameraStream) return;
    const preview = cameraPreview.getBoundingClientRect();
    const minSide = Math.min(preview.width, preview.height);
    if (minSide <= 0) return;
    const size = Math.min(Math.floor(minSide), Math.max(150, Math.floor(minSide * 0.56)));
    handwritingGuide.style.width = size + "px";
    handwritingGuide.style.height = size + "px";
  }

  cameraPreview.setAttribute("playsinline", "");
  cameraPreview.setAttribute("webkit-playsinline", "");
  cameraPreview.playsInline = true;
  cameraPreview.muted = true;
  cameraPreview.controls = false;
  cameraPreview.addEventListener("webkitbeginfullscreen", function () {
    setStatus(cameraStatus, "This in-app browser opened video mode. Please open this page in Safari or Chrome for live scanning.", true);
  });
  cameraPreview.addEventListener("pause", function () {
    if (cameraStream && !handlingCapture && !cameraStarting) {
      cameraPreview.play().catch(function () {
        setStatus(cameraStatus, "Camera preview paused. Open this page in Safari or Chrome for live scanning.", true);
      });
    }
  });
  cameraPreview.addEventListener("loadedmetadata", updateGuide);
  cameraPreview.addEventListener("resize", updateGuide);
  window.addEventListener("resize", updateGuide);

  function canvasToBlob(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error("Could not capture the camera image."));
      }, "image/png");
    });
  }

  function captureFrame() {
    const video = cameraPreview;
    if (!video || !video.videoWidth || !video.videoHeight) {
      throw new Error("The camera image is not ready yet.");
    }

    const preview = video.getBoundingClientRect();
    const guide = handwritingGuide.getBoundingClientRect();
    if (!preview.width || !preview.height || !guide.width || !guide.height) {
      throw new Error("The camera guide is not ready yet.");
    }
    const scaleX = video.videoWidth / preview.width;
    const scaleY = video.videoHeight / preview.height;
    const x = Math.max(0, Math.round((guide.left - preview.left) * scaleX));
    const y = Math.max(0, Math.round((guide.top - preview.top) * scaleY));
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(video.videoWidth - x, Math.round(guide.width * scaleX));
    canvas.height = Math.min(video.videoHeight - y, Math.round(guide.height * scaleY));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not capture the camera image.");
    context.drawImage(video, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function handwritingLine(photo) {
    const canvas = document.createElement("canvas");
    canvas.width = photo.width;
    canvas.height = Math.max(1, Math.round(photo.height * 0.44));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the handwriting image.");
    context.drawImage(photo, 0, Math.round(photo.height * 0.28), photo.width, canvas.height,
      0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function rotateCanvas180(source) {
    const canvas = document.createElement("canvas");
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not rotate the captured image.");
    context.translate(canvas.width, canvas.height);
    context.rotate(Math.PI);
    context.drawImage(source, 0, 0);
    return canvas;
  }

  function prepareOcrCanvas(source, minWidth) {
    const targetMin = minWidth || 900;
    const scale = source.width < targetMin ? Math.min(3, targetMin / Math.max(1, source.width)) : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the OCR image.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function enhanceContrast(canvas) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not enhance the handwriting image.");
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const histogram = new Uint32Array(256);
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const gray = Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
      histogram[gray] += 1;
    }
    const cutoff = Math.floor(canvas.width * canvas.height * 0.02);
    let low = 0;
    let high = 255;
    let count = 0;
    while (low < 255 && count + histogram[low] <= cutoff) count += histogram[low++];
    count = 0;
    while (high > low && count + histogram[high] <= cutoff) count += histogram[high--];
    if (high <= low) return;
    for (let i = 0; i < pixels.length; i += 4) {
      const gray = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
      const adjusted = Math.max(0, Math.min(255, Math.round((gray - low) * 255 / (high - low))));
      pixels[i] = adjusted;
      pixels[i + 1] = adjusted;
      pixels[i + 2] = adjusted;
    }
    context.putImageData(image, 0, 0);
  }

  function clearPhoto() {
    capturedPhoto.hidden = true;
    capturedPhoto.removeAttribute("src");
    photoReader.classList.remove("active");
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = null;
  }

  function extractItemCodes(text) {
    const itemCodes = [];
    const pattern = /\b[il1]t[ae]m\s*[:;.,]?\s*([a-z0-9]+(?:[ \t]*[-–—][ \t]*[a-z0-9]+)*)/gi;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const cleaned = match[1].replace(/[ \t]*[-–—][ \t]*/g, "-").trim();
      if (cleaned && /[0-9]/.test(cleaned)) {
        itemCodes.push(cleaned);
      }
    }
    return itemCodes;
  }

  function findDetectedCodes(text) {
    const itemCodes = extractItemCodes(text);
    const rawCandidates = text.match(/[a-z0-9]+(?:[ \t]*[-–—][ \t]*[a-z0-9]+)*/gi) || [];
    const normalizedCandidates = rawCandidates.map(function (candidate) {
      return candidate.replace(/[ \t]*[-–—][ \t]*/g, "-");
    });
    const yPrefixed = normalizedCandidates.filter(function (candidate) {
      return /^y[a-z0-9-]*[0-9][a-z0-9-]*$/i.test(candidate);
    });
    return {
      itemCodes: itemCodes,
      yPrefixed: yPrefixed,
      all: itemCodes.concat(yPrefixed, normalizedCandidates)
    };
  }

  function pickPreferredUnmatchedCode(itemCodes, yPrefixedCodes, handwritingCandidates, allCandidates) {
    function uniqueMap(list, filterFn) {
      const map = new Map();
      list.forEach(function (candidate) {
        if (filterFn && !filterFn(candidate)) return;
        const key = normalize(candidate);
        if (!map.has(key)) map.set(key, candidate);
      });
      return map;
    }

    const itemY = uniqueMap(itemCodes, function (c) { return /^y/i.test(c); });
    if (itemY.size === 1) return itemY.values().next().value;

    const itemAny = uniqueMap(itemCodes);
    if (itemAny.size === 1) return itemAny.values().next().value;

    const yHyphen = uniqueMap(yPrefixedCodes, function (c) { return c.includes("-"); });
    if (yHyphen.size === 1) return yHyphen.values().next().value;

    const hwY = uniqueMap(handwritingCandidates, function (c) { return /^y/i.test(c); });
    if (hwY.size === 1) return hwY.values().next().value;

    const anyHyphen = uniqueMap(allCandidates, function (c) { return /[0-9]/.test(c) && c.includes("-"); });
    if (anyHyphen.size === 1) return anyHyphen.values().next().value;

    const hwAny = uniqueMap(handwritingCandidates);
    if (hwAny.size === 1) return hwAny.values().next().value;

    return "";
  }

  startCameraButton.addEventListener("click", async function () {
    if (cameraStarting || cameraStream || handlingCapture) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus(cameraStatus, "Camera access requires HTTPS and a supported mobile browser. You can still type the code.", true);
      return;
    }

    cameraStarting = true;
    startCameraButton.disabled = true;
    clearPhoto();
    cameraPreview.hidden = false;
    startCameraButton.textContent = "Scan yarn code";
    setStatus(cameraStatus, "Starting camera…", false);
    try {
      cameraWindow.showModal();
      reader.classList.add("active");
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      });
      cameraPreview.srcObject = cameraStream;
      await cameraPreview.play();
      startCameraButton.hidden = true;
      captureCameraButton.hidden = false;
      stopCameraButton.hidden = false;
      handwritingGuide.hidden = false;
      updateGuide();
      requestAnimationFrame(updateGuide);
      setStatus(cameraStatus, "Fit the yarn code inside the box, then tap the red button.", false);
      captureCameraButton.focus();
    } catch (error) {
      stopCamera();
      reader.classList.remove("active");
      setStatus(cameraStatus, "Could not start the camera. Allow camera access in your browser settings and try again. " + error.message, true);
    } finally {
      cameraStarting = false;
      startCameraButton.disabled = false;
      if (!cameraStream) startCameraButton.focus();
    }
  });

  captureCameraButton.addEventListener("click", async function () {
    if (handlingCapture || !cameraStream) return;
    if (!workbook || !records.length) {
      setStatus(fileStatus, "Load a workbook containing yarn codes before capturing.", true);
      setStatus(cameraStatus, "Stop the camera and load a workbook containing yarn codes before capturing.", true);
      return;
    }
    handlingCapture = true;
    startCameraButton.disabled = true;
    captureCameraButton.disabled = true;
    stopCameraButton.disabled = true;
    fileInput.disabled = true;
    resultsPanel.hidden = true;
    codeInput.value = "";
    setStatus(cameraStatus, "Taking photo…", false);
    try {
      const photo = captureFrame();
      const image = await canvasToBlob(photo);
      stopCamera();
      photoUrl = URL.createObjectURL(image);
      capturedPhoto.src = photoUrl;
      capturedPhoto.hidden = false;
      cameraPreview.hidden = true;
      photoReader.classList.add("active");
      startCameraButton.textContent = "Retake photo";
      const candidates = [];
      const itemCandidates = [];
      const yPrefixedCandidates = [];
      const errors = [];
      const handwritingCandidates = [];
      let usedReversedOrientation = false;

      function addText(text, joinCharacters) {
        const extracted = findDetectedCodes(text);
        itemCandidates.push.apply(itemCandidates, extracted.itemCodes);
        yPrefixedCandidates.push.apply(yPrefixedCandidates, extracted.yPrefixed);
        candidates.push.apply(candidates, extracted.all);
        if (joinCharacters) {
          const joined = text.trim().replace(/\s+/g, "").replace(/[–—]/g, "-");
          if (/^[a-z0-9-]+$/i.test(joined) && /[0-9]/.test(joined)) {
            handwritingCandidates.push(joined);
            candidates.push(joined);
            if (/^y/i.test(joined)) yPrefixedCandidates.push(joined);
          }
        }
      }
      function workbookMatches(sourceList) {
        const list = sourceList || candidates;
        const detected = new Set(list.map(normalize));
        const matches = new Map();
        records.forEach(function (record) {
          const key = normalize(record.code);
          if (detected.has(key)) matches.set(key, record.code);
        });
        return matches;
      }
      function findPriorityMatches() {
        const itemYMatches = workbookMatches(itemCandidates.filter(function (c) { return /^y/i.test(c); }));
        if (itemYMatches.size === 1) return itemYMatches;
        const itemMatches = workbookMatches(itemCandidates);
        if (itemMatches.size === 1) return itemMatches;
        const yMatches = workbookMatches(yPrefixedCandidates);
        if (yMatches.size === 1) return yMatches;
        return workbookMatches(candidates);
      }

      async function runPrintedOcr(sourceCanvas) {
        if (!window.Tesseract) throw new Error("Printed text recognition did not load.");
        if (!ocrWorker) {
          ocrWorker = await Tesseract.createWorker("eng");
        }
        const ocrCanvas = prepareOcrCanvas(sourceCanvas, 900);
        const result = await ocrWorker.recognize(ocrCanvas);
        return result && result.data ? result.data.text || "" : "";
      }

      async function showCorrectedPhoto(sourceCanvas) {
        const correctedBlob = await canvasToBlob(sourceCanvas);
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        photoUrl = URL.createObjectURL(correctedBlob);
        capturedPhoto.src = photoUrl;
      }

      setStatus(cameraStatus, "Reading text from the photo…", false);
      let rotatedPhoto = null;
      let matches = new Map();
      try {
        // Fast path: normal orientation (0 deg)
        const normalText = await runPrintedOcr(photo);
        addText(normalText, false);
        matches = findPriorityMatches();

        // Reversed fallback: only try 180 deg when normal orientation yields no match
        if (!matches.size) {
          setStatus(cameraStatus, "Checking reversed label orientation…", false);
          rotatedPhoto = rotateCanvas180(photo);
          const reversedText = await runPrintedOcr(rotatedPhoto);
          addText(reversedText, false);
          const reversedMatches = findPriorityMatches();
          if (reversedMatches.size) {
            matches = reversedMatches;
            usedReversedOrientation = true;
            await showCorrectedPhoto(rotatedPhoto);
          }
        }
      } catch (error) {
        errors.push("Printed text recognition failed: " + (error && error.message ? error.message : String(error)));
      }

      if (!matches.size) {
        setStatus(cameraStatus, "Checking handwriting… The first use may download a model of about 64 MB and take several minutes.", false);
        try {
          if (!handwritingReader) {
            const transformers = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1");
            handwritingReader = await transformers.pipeline("image-to-text", "Xenova/trocr-small-handwritten", { dtype: "q8" });
          }
          const line = handwritingLine(photo);
          const output = await handwritingReader(await canvasToBlob(line), { max_new_tokens: 64 });
          addText(output[0].generated_text, true);
          matches = findPriorityMatches();
          if (!matches.size) {
            setStatus(cameraStatus, "Checking handwriting with improved contrast…", false);
            enhanceContrast(line);
            const enhancedOutput = await handwritingReader(await canvasToBlob(line), { max_new_tokens: 64 });
            addText(enhancedOutput[0].generated_text, true);
            matches = findPriorityMatches();
          }
          if (!matches.size) {
            setStatus(cameraStatus, "Checking reversed handwriting orientation…", false);
            if (!rotatedPhoto) rotatedPhoto = rotateCanvas180(photo);
            const reversedLine = handwritingLine(rotatedPhoto);
            const revOutput = await handwritingReader(await canvasToBlob(reversedLine), { max_new_tokens: 64 });
            addText(revOutput[0].generated_text, true);
            matches = findPriorityMatches();
            if (matches.size) {
              usedReversedOrientation = true;
              await showCorrectedPhoto(rotatedPhoto);
            } else {
              enhanceContrast(reversedLine);
              const revEnhancedOutput = await handwritingReader(await canvasToBlob(reversedLine), { max_new_tokens: 64 });
              addText(revEnhancedOutput[0].generated_text, true);
              matches = findPriorityMatches();
              if (matches.size) {
                usedReversedOrientation = true;
                await showCorrectedPhoto(rotatedPhoto);
              }
            }
          }
        } catch (error) {
          errors.push("Handwriting recognition failed: " + (error && error.message ? error.message : String(error)));
        }
      }

      if (matches.size > 1) {
        setStatus(cameraStatus, "More than one workbook code was detected: " + Array.from(matches.values()).join(", ") + ". Retake the photo with one code or enter it manually.", true);
        return;
      }

      const code = matches.size === 1
        ? matches.values().next().value
        : pickPreferredUnmatchedCode(itemCandidates, yPrefixedCandidates, handwritingCandidates, candidates);
      if (!code) {
        setStatus(cameraStatus, (errors.length ? errors.join(" ") + " Check your internet connection. " : "") + "No unique yarn code was found. Move closer, improve lighting, and retake the photo, or enter the code manually.", true);
        return;
      }

      codeInput.value = code;
      lookup(code);
      if (matches.size) {
        const orientationNote = usedReversedOrientation ? " (reversed label auto-rotated)" : "";
        setStatus(cameraStatus, (errors.length ? errors.join(" ") + " " : "") + "Code detected" + orientationNote + ". Check it against the label.", errors.length > 0);
      } else {
        setStatus(cameraStatus, (errors.length ? errors.join(" ") + " Check your internet connection. " : "") + "Detected code not found in the workbook. Check the text and retake the photo or edit it manually.", true);
      }
      if (!errors.length) resultsPanel.scrollIntoView({ block: "start", behavior: "auto" });
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      stopCamera();
      setStatus(cameraStatus, "Could not read the label text. " + message + " Retake the photo or enter the code manually.", true);
    } finally {
      handlingCapture = false;
      startCameraButton.disabled = false;
      captureCameraButton.disabled = false;
      stopCameraButton.disabled = false;
      fileInput.disabled = false;
    }
  });

  stopCameraButton.addEventListener("click", function () {
    stopCamera();
  });

  cameraWindow.addEventListener("cancel", function (event) {
    event.preventDefault();
    if (!cameraStarting && !handlingCapture) stopCamera();
  });
}());
