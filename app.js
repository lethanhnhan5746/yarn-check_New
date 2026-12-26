(function () {
  "use strict";

  const fileInput = document.getElementById("workbook-file");
  const fileStatus = document.getElementById("file-status");
  const workbookOptions = document.getElementById("workbook-options");
  const workbookSummary = document.getElementById("workbook-summary");
  const exportWorkbookButton = document.getElementById("export-workbook");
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
  let fileHandle = null;
  let autoSaveTimer = null;
  let isSavingFile = false;
  let pendingSave = false;
  let records = [];
  let modifiedRecords = new Set();
  let hasUnexportedChanges = false;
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
      const buffer = XLSX.write(currentWorkbook, { bookType: "xlsx", type: "array" });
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
      if (record.headerRow < range.s.r) range.s.r = record.headerRow;
      if (record.headerRow > range.e.r) range.e.r = record.headerRow;
      if (record.stockCol < range.s.c) range.s.c = record.stockCol;
      if (record.stockCol > range.e.c) range.e.c = record.stockCol;
    }

    const cellAddr = XLSX.utils.encode_cell({ r: record.stockRow, c: record.stockCol });
    sheet[cellAddr] = { t: "s", v: displayValue };

    if (record.stockRow < range.s.r) range.s.r = record.stockRow;
    if (record.stockRow > range.e.r) range.e.r = record.stockRow;
    if (record.stockCol < range.s.c) range.s.c = record.stockCol;
    if (record.stockCol > range.e.c) range.e.c = record.stockCol;
    sheet["!ref"] = XLSX.utils.encode_range(range);

    modifiedRecords.add(record);
    hasUnexportedChanges = true;
    if (!skipPersist) {
      saveDraft(workbook.name, record, displayValue);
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
    exportWorkbookButton.addEventListener("click", function () {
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
        XLSX.writeFile(workbook, fileName);
        const count = modifiedRecords.size;
        hasUnexportedChanges = false;
        clearDraft(workbook.name);
        setStatus(
          fileStatus,
          count > 0
            ? "Exported " + fileName + " (" + count + " updated)."
            : "Exported " + fileName + ".",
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
    const hint = document.createElement("span");
    hint.className = "stock-editor-badge";
    hint.textContent = record.details["Kanban/Low Consumption"];
    header.append(title, hint);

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
    valueInput.value = formatStockNumber(currentValue);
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
    }

    function commit() {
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
      currentValue = Math.max(0, parsedVal);
      const display = formatStockNumber(currentValue) + " " + currentUnit;
      applyValue(display);
    });

    valueInput.addEventListener("blur", function () {
      if (String(valueInput.value).trim() === "") {
        valueInput.value = formatStockNumber(currentValue);
      } else {
        commit();
      }
    });

    unitSelect.addEventListener("change", function () {
      currentUnit = unitSelect.value;
      commit();
    });

    minusBtn.addEventListener("click", function () {
      currentValue = Math.max(0, currentValue - getStep());
      commit();
    });

    plusBtn.addEventListener("click", function () {
      currentValue = Math.max(0, currentValue + getStep());
      commit();
    });

    editor.append(header, scopeNote, inputRow, stepRow);
    editor.syncFromExternal = function (newValue, newUnit) {
      currentValue = newValue;
      currentUnit = newUnit;
      valueInput.value = formatStockNumber(newValue);
      if (Array.from(unitSelect.options).some(function (opt) { return opt.value === newUnit; })) {
        unitSelect.value = newUnit;
      }
    };
    return editor;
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
          record.details["Actual Stock Check"] = savedValue;
          writeStockCell(record, savedValue, true);
          restoredCount += 1;
        }
        rowsRead += 1;
      });
    });

    workbookOptions.hidden = foundCategories.length === 0;
    if (!foundCategories.length) {
      setStatus(fileStatus, 'This workbook does not contain the expected "Yarn Required New", "Yarn Not Required", or "New Yarn Required" worksheets.', true);
      return;
    }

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
      fileHandle = null;
      records = [];
      modifiedRecords = new Set();
      hasUnexportedChanges = false;
      updateExportButton();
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
    const size = Math.floor(Math.min(preview.width, preview.height) * 0.8);
    if (size <= 0) return;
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
    canvas.height = Math.max(1, Math.round(photo.height * 0.35));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the handwriting image.");
    context.drawImage(photo, 0, Math.round(photo.height * 0.325), photo.width, canvas.height,
      0, 0, canvas.width, canvas.height);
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

  function findDetectedCodes(text) {
    const candidates = text.match(/[a-z0-9]+(?:[ \t]*[-–—][ \t]*[a-z0-9]+)*/gi) || [];
    return candidates.map(function (candidate) {
      return candidate.replace(/[ \t]*[-–—][ \t]*/g, "-");
    });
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
      const errors = [];
      const handwritingCandidates = [];
      function addText(text, joinCharacters) {
        candidates.push.apply(candidates, findDetectedCodes(text));
        if (joinCharacters) {
          const joined = text.trim().replace(/\s+/g, "").replace(/[–—]/g, "-");
          if (/^[a-z0-9-]+$/i.test(joined) && /[0-9]/.test(joined)) {
            handwritingCandidates.push(joined);
            candidates.push(joined);
          }
        }
      }
      function workbookMatches() {
        const detected = new Set(candidates.map(normalize));
        const matches = new Map();
        records.forEach(function (record) {
          const key = normalize(record.code);
          if (detected.has(key)) matches.set(key, record.code);
        });
        return matches;
      }

      setStatus(cameraStatus, "Reading text from the photo…", false);
      try {
        if (!window.Tesseract) throw new Error("Printed text recognition did not load.");
        if (!ocrWorker) ocrWorker = await Tesseract.createWorker("eng");
        const result = await ocrWorker.recognize(image);
        addText(result.data.text, false);
      } catch (error) {
        errors.push("Printed text recognition failed: " + (error && error.message ? error.message : String(error)));
      }

      let matches = workbookMatches();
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
          matches = workbookMatches();
          if (!matches.size) {
            setStatus(cameraStatus, "Checking handwriting with improved contrast…", false);
            enhanceContrast(line);
            const enhancedOutput = await handwritingReader(await canvasToBlob(line), { max_new_tokens: 64 });
            addText(enhancedOutput[0].generated_text, true);
            matches = workbookMatches();
          }
        } catch (error) {
          errors.push("Handwriting recognition failed: " + (error && error.message ? error.message : String(error)));
        }
      }

      if (matches.size > 1) {
        setStatus(cameraStatus, "More than one workbook code was detected: " + Array.from(matches.values()).join(", ") + ". Retake the photo with one code or enter it manually.", true);
        return;
      }

      const possibleCodes = new Map();
      candidates.forEach(function (candidate) {
        if (/[0-9]/.test(candidate) && candidate.includes("-")) {
          possibleCodes.set(normalize(candidate), candidate);
        }
      });
      handwritingCandidates.forEach(function (candidate) {
        possibleCodes.set(normalize(candidate), candidate);
      });
      const code = matches.size === 1 ? matches.values().next().value :
        (possibleCodes.size === 1 ? possibleCodes.values().next().value : "");
      if (!code) {
        setStatus(cameraStatus, (errors.length ? errors.join(" ") + " Check your internet connection. " : "") + "No unique yarn code was found. Move closer, improve lighting, and retake the photo, or enter the code manually.", true);
        return;
      }

      codeInput.value = code;
      lookup(code);
      if (matches.size) {
        setStatus(cameraStatus, (errors.length ? errors.join(" ") + " " : "") + "Code detected. Check it against the label.", errors.length > 0);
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
