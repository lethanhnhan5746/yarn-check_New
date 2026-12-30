(function () {
  "use strict";

  const STORAGE_KEY = "yarn-check-lc-rack-layout:v2";
  const LEGACY_STORAGE_KEY = "yarn-check-lc-rack-layout:v1";
  const CANVAS_WIDTH = 1400;
  const CANVAS_HEIGHT = 820;
  const EDIT_MIN_WIDTH = 1800;
  const EDIT_MIN_HEIGHT = 1100;
  const GRID_SNAP = 10;
  const RACK_GAP = 32;
  const MIN_RACK_WIDTH = 280;
  const MIN_RACK_HEIGHT = 180;
  const MIN_ZOOM = 0.45;
  const MAX_ZOOM = 2.0;
  const LABEL_DRAG_THRESHOLD = 4;

  function getCodePosition(floor, code) {
    if (!floor || !floor.codePositions || typeof floor.codePositions !== "object") return null;
    const pos = floor.codePositions[code];
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return null;
    return { x: pos.x, y: pos.y };
  }

  function setCodePosition(floor, code, pos) {
    if (!floor) return;
    if (!pos) {
      if (floor.codePositions && typeof floor.codePositions === "object") {
        delete floor.codePositions[code];
        if (Object.keys(floor.codePositions).length === 0) {
          delete floor.codePositions;
        }
      }
      return;
    }
    if (!floor.codePositions || typeof floor.codePositions !== "object") {
      floor.codePositions = {};
    }
    floor.codePositions[code] = {
      x: Math.round(pos.x),
      y: Math.round(pos.y)
    };
  }

  function formatShortFloorRef(rack, floor) {
    if (!rack || !floor) return "FLOOR";
    const rMatch = String(rack.number || rack.name || "").match(/(\d+)/);
    const rTag = rMatch ? "R" + rMatch[1] : String(rack.number || rack.name || "R").slice(0, 4);
    const fMatch = String(floor.number || floor.name || "").match(/(\d+)/);
    const fTag = floor.number || (fMatch ? "F" + fMatch[1] : String(floor.name || "F").slice(0, 3));
    return rTag + "·" + fTag;
  }

  function normalizeLayoutLabels(layout) {
    if (!layout || !Array.isArray(layout.racks)) return layout;
    if (!Array.isArray(layout.labels)) {
      layout.labels = [];
    }

    // Track which (rackId, floorId, code) pairs are already represented
    const existingKeys = new Set();
    const validRackMap = new Map();
    layout.racks.forEach(function (rack) {
      const floorSet = new Set();
      (rack.floors || []).forEach(function (fl) { floorSet.add(fl.id); });
      validRackMap.set(rack.id, floorSet);
    });

    layout.labels = layout.labels.filter(function (lbl) {
      if (!lbl || !lbl.code) return false;
      if (!lbl.id) lbl.id = createId("lbl");
      lbl.code = String(lbl.code).trim().toUpperCase();
      lbl.note = lbl.note ? String(lbl.note) : "";
      if (lbl.zone !== "floor" && lbl.rackId && lbl.floorId) {
        const floors = validRackMap.get(lbl.rackId);
        if (floors && floors.has(lbl.floorId)) {
          lbl.zone = "rack";
          existingKeys.add(lbl.rackId + "::" + lbl.floorId + "::" + lbl.code);
          return true;
        }
      }
      // Re-home orphaned labels to the warehouse floor instead of silently deleting them
      lbl.zone = "floor";
      lbl.rackId = null;
      lbl.floorId = null;
      if (!Number.isFinite(lbl.x)) lbl.x = 40;
      if (!Number.isFinite(lbl.y)) lbl.y = 40;
      return true;
    });

    // Backfill any codes present in legacy racks[].floors[].codes
    layout.racks.forEach(function (rack) {
      (rack.floors || []).forEach(function (floor) {
        (floor.codes || []).forEach(function (rawCode) {
          const code = String(rawCode || "").trim().toUpperCase();
          if (!code) return;
          const key = rack.id + "::" + floor.id + "::" + code;
          if (existingKeys.has(key)) return;
          existingKeys.add(key);
          const pos = getCodePosition(floor, rawCode) || getCodePosition(floor, code);
          layout.labels.push({
            id: createId("lbl"),
            code: code,
            note: "",
            rackId: rack.id,
            floorId: floor.id,
            zone: "rack",
            x: pos ? Math.round(pos.x) : null,
            y: pos ? Math.round(pos.y) : null
          });
        });
      });
    });

    return layout;
  }

  function syncFloorCodesFromLabels(layout) {
    if (!layout || !Array.isArray(layout.racks)) return;
    const labels = Array.isArray(layout.labels) ? layout.labels : [];
    const byFloor = new Map();
    labels.forEach(function (lbl) {
      if (lbl.zone !== "rack" || !lbl.rackId || !lbl.floorId || !lbl.code) return;
      const key = lbl.rackId + "::" + lbl.floorId;
      if (!byFloor.has(key)) byFloor.set(key, []);
      const list = byFloor.get(key);
      if (!list.includes(lbl.code)) list.push(lbl.code);
    });
    layout.racks.forEach(function (rack) {
      (rack.floors || []).forEach(function (floor) {
        const key = rack.id + "::" + floor.id;
        floor.codes = byFloor.has(key) ? byFloor.get(key) : [];
      });
    });
  }

  function getLabelsForFloor(layout, rackId, floorId) {
    if (!layout || !Array.isArray(layout.labels)) return [];
    return layout.labels.filter(function (lbl) {
      return lbl.zone === "rack" && lbl.rackId === rackId && lbl.floorId === floorId;
    });
  }

  function getWarehouseFloorLabels(layout) {
    if (!layout || !Array.isArray(layout.labels)) return [];
    return layout.labels.filter(function (lbl) {
      return lbl.zone === "floor";
    });
  }

  function findLabelById(layout, labelId) {
    if (!layout || !Array.isArray(layout.labels) || !labelId) return null;
    return layout.labels.find(function (lbl) { return lbl.id === labelId; }) || null;
  }

  function createId(prefix) {
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  function cloneData(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatTimestamp(isoString) {
    if (!isoString) return "Not saved yet";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return "Not saved yet";
    return (
      d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes())
    );
  }

  function createDefaultFloors(preset) {
    if (preset === "rack-1") {
      return [
        { id: createId("fl"), number: "F3", name: "3rd Floor", codes: ["Y0120020"], attention: false },
        { id: createId("fl"), number: "F2", name: "2nd Floor", codes: ["Y0120010"], attention: false },
        { id: createId("fl"), number: "F1", name: "1st Floor", codes: ["Y0120004"], attention: false }
      ];
    }
    if (preset === "rack-2") {
      return [
        { id: createId("fl"), number: "F3", name: "3rd Floor", codes: [], attention: false },
        { id: createId("fl"), number: "F2", name: "2nd Floor", codes: ["Y010246"], attention: false },
        { id: createId("fl"), number: "F1", name: "1st Floor", codes: ["Y040726"], attention: false }
      ];
    }
    if (preset === "rack-3") {
      return [
        { id: createId("fl"), number: "F3", name: "3rd Floor", codes: ["Y010253"], attention: false },
        { id: createId("fl"), number: "F2", name: "2nd Floor", codes: ["Y020004"], attention: false },
        { id: createId("fl"), number: "F1", name: "1st Floor", codes: [], attention: false }
      ];
    }
    return [
      { id: createId("fl"), number: "F3", name: "3rd Floor", codes: ["Y010208"], attention: false },
      { id: createId("fl"), number: "F2", name: "2nd Floor", codes: [], attention: false },
      { id: createId("fl"), number: "F1", name: "1st Floor", codes: ["Y030352"], attention: false }
    ];
  }

  function createDefaultLayout() {
    return {
      version: 2,
      title: "LOW CONSUMPTION WAREHOUSE",
      location: "Building LC · Yarn Storage Zone",
      updatedAt: new Date().toISOString(),
      racks: [
        {
          id: "rack-04",
          number: "RACK 04",
          name: "North-West Rack",
          description: "Standard low-consumption yarn",
          x: 40,
          y: 44,
          width: 480,
          height: 236,
          floors: createDefaultFloors("rack-4")
        },
        {
          id: "rack-03",
          number: "RACK 03",
          name: "North-East Rack",
          description: "Standard low-consumption yarn",
          x: 600,
          y: 44,
          width: 480,
          height: 236,
          floors: createDefaultFloors("rack-3")
        },
        {
          id: "rack-01",
          number: "RACK 01",
          name: "South-West Rack",
          description: "Near main entrance",
          x: 40,
          y: 326,
          width: 480,
          height: 236,
          floors: createDefaultFloors("rack-1")
        },
        {
          id: "rack-02",
          number: "RACK 02",
          name: "South-East Rack",
          description: "Near main entrance",
          x: 600,
          y: 326,
          width: 480,
          height: 236,
          floors: createDefaultFloors("rack-2")
        }
      ],
      entrance: { x: 492, y: 582, label: "MAIN ENTRANCE" }
    };
  }

  function migrateV1(parsed) {
    return {
      version: 2,
      title: "LOW CONSUMPTION WAREHOUSE",
      location: "Building LC · Yarn Storage Zone",
      updatedAt: new Date().toISOString(),
      racks: (parsed.racks || []).map(function (rack, idx) {
        const rawName = String(rack.name || ("Rack " + (idx + 1)));
        const numMatch = rawName.match(/(\d+)/);
        const rackNum = numMatch ? "RACK " + pad2(parseInt(numMatch[1], 10)) : "RACK " + pad2(idx + 1);
        return {
          id: rack.id || createId("rack"),
          number: rack.number || rackNum,
          name: rack.name || rackNum,
          description: rack.description || "",
          x: Number.isFinite(rack.x) ? rack.x : 40 + (idx % 2) * 560,
          y: Number.isFinite(rack.y) ? rack.y : 44 + Math.floor(idx / 2) * 282,
          width: Math.max(MIN_RACK_WIDTH, Number.isFinite(rack.width) ? rack.width : 480),
          height: Math.max(MIN_RACK_HEIGHT, Number.isFinite(rack.height) ? rack.height : 236),
          floors: (rack.floors || []).map(function (floor, fIdx) {
            return {
              id: floor.id || createId("fl"),
              number: floor.number || ("F" + Math.max(1, (rack.floors.length - fIdx))),
              name: floor.name || ((fIdx + 1) + " Floor"),
              codes: Array.isArray(floor.codes) ? floor.codes.slice() : [],
              attention: Boolean(floor.attention)
            };
          })
        };
      }),
      entrance: { x: 492, y: 582, label: "MAIN ENTRANCE" }
    };
  }

  function loadStoredLayout() {
    try {
      const rawV2 = localStorage.getItem(STORAGE_KEY);
      if (rawV2) {
        const parsed = JSON.parse(rawV2);
        if (parsed && Array.isArray(parsed.racks)) return parsed;
      }
      const rawV1 = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (rawV1) {
        const parsedV1 = JSON.parse(rawV1);
        if (parsedV1 && Array.isArray(parsedV1.racks)) {
          const migrated = migrateV1(parsedV1);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          return migrated;
        }
      }
      return createDefaultLayout();
    } catch (error) {
      return createDefaultLayout();
    }
  }

  function persistLayout(data) {
    try {
      data.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (error) {
      return false;
    }
  }

  function extractMainYarnCode(code) {
    const clean = String(code == null ? "" : code).trim().replace(/[–—]/g, "-");
    if (!clean) return "";
    return clean.split("-")[0].trim().toUpperCase();
  }

  function normalizeText(value) {
    return String(value == null ? "" : value).trim().toUpperCase().replace(/\s+/g, " ");
  }

  function ensureUniqueRackId(racks, candidateId) {
    const used = new Set(racks.map(function (r) { return r.id; }));
    let id = candidateId || createId("rack");
    while (used.has(id)) {
      id = createId("rack");
    }
    return id;
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let savedLayout = normalizeLayoutLabels(loadStoredLayout());
  syncFloorCodesFromLabels(savedLayout);
  let workingLayout = cloneData(savedLayout);
  let editMode = false;
  let hasUnsavedChanges = false;
  let historyPast = [];
  let historyFuture = [];
  let loadedUpdatedAt = savedLayout.updatedAt || null;
  let cloudVersion = Number.isFinite(savedLayout.cloudVersion) ? savedLayout.cloudVersion : 0;
  let lastModifiedBy = savedLayout.updatedBy || "";
  let pendingConflictRow = null;
  let sessionExpiryTimer = null;
  let contextMenuLabelId = null;
  let editingLabelId = null;

  let selectedRackId = null;
  let selectedFloorId = null;
  let activeFilter = null;
  let highlightState = null;
  let floorCodeFilter = "";

  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let activeInteraction = null;

  let codeIndex = new Map();
  let dom = null;

  function activeLayout() {
    return editMode ? workingLayout : savedLayout;
  }

  function rebuildCodeIndex() {
    const index = new Map();
    const rackMap = new Map();
    (savedLayout.racks || []).forEach(function (r) { rackMap.set(r.id, r); });
    const labels = Array.isArray(savedLayout.labels) ? savedLayout.labels : [];

    labels.forEach(function (lbl) {
      const mainCode = extractMainYarnCode(lbl.code);
      if (!mainCode) return;
      if (!index.has(mainCode)) index.set(mainCode, []);
      if (lbl.zone === "floor") {
        index.get(mainCode).push({
          labelId: lbl.id,
          zone: "floor",
          rackId: null,
          rackNumber: "FLOOR",
          rackName: "Warehouse Floor / Temp Storage",
          floorId: null,
          floorNumber: "FLOOR",
          floorName: "Warehouse Floor",
          assignedCode: lbl.code,
          mainCode: mainCode,
          note: lbl.note || "",
          occupied: true,
          attention: false
        });
        return;
      }
      const rack = rackMap.get(lbl.rackId);
      const floor = rack ? (rack.floors || []).find(function (f) { return f.id === lbl.floorId; }) : null;
      if (!rack || !floor) return;
      index.get(mainCode).push({
        labelId: lbl.id,
        zone: "rack",
        rackId: rack.id,
        rackNumber: rack.number || rack.name,
        rackName: rack.name || rack.number,
        floorId: floor.id,
        floorNumber: floor.number || "",
        floorName: floor.name || "",
        assignedCode: lbl.code,
        mainCode: mainCode,
        note: lbl.note || "",
        occupied: true,
        attention: Boolean(floor.attention)
      });
    });
    codeIndex = index;
  }

  rebuildCodeIndex();

  function findLocations(code, useWorkingLayout) {
    const mainCode = extractMainYarnCode(code);
    if (!mainCode) return [];
    if (!useWorkingLayout) {
      return codeIndex.has(mainCode) ? codeIndex.get(mainCode).slice() : [];
    }
    const layout = activeLayout();
    const rackMap = new Map();
    (layout.racks || []).forEach(function (r) { rackMap.set(r.id, r); });
    const results = [];
    (layout.labels || []).forEach(function (lbl) {
      if (extractMainYarnCode(lbl.code) !== mainCode) return;
      if (lbl.zone === "floor") {
        results.push({
          labelId: lbl.id,
          zone: "floor",
          rackId: null,
          rackNumber: "FLOOR",
          rackName: "Warehouse Floor / Temp Storage",
          floorId: null,
          floorNumber: "FLOOR",
          floorName: "Warehouse Floor",
          assignedCode: lbl.code,
          mainCode: mainCode,
          note: lbl.note || "",
          occupied: true,
          attention: false
        });
        return;
      }
      const rack = rackMap.get(lbl.rackId);
      const floor = rack ? (rack.floors || []).find(function (f) { return f.id === lbl.floorId; }) : null;
      if (!rack || !floor) return;
      results.push({
        labelId: lbl.id,
        zone: "rack",
        rackId: rack.id,
        rackNumber: rack.number || rack.name,
        rackName: rack.name || rack.number,
        floorId: floor.id,
        floorNumber: floor.number || "",
        floorName: floor.name || "",
        assignedCode: lbl.code,
        mainCode: mainCode,
        note: lbl.note || "",
        occupied: true,
        attention: Boolean(floor.attention)
      });
    });
    return results;
  }

  function findRackById(rackId) {
    return (activeLayout().racks || []).find(function (r) { return r.id === rackId; }) || null;
  }

  function findFloorById(rack, floorId) {
    if (!rack) return null;
    return (rack.floors || []).find(function (f) { return f.id === floorId; }) || null;
  }

  function getStats() {
    const racks = activeLayout().racks || [];
    let totalFloors = 0;
    let occupiedFloors = 0;
    let availableFloors = 0;
    racks.forEach(function (rack) {
      (rack.floors || []).forEach(function (floor) {
        totalFloors += 1;
        if (Array.isArray(floor.codes) && floor.codes.length > 0) occupiedFloors += 1;
        else availableFloors += 1;
      });
    });
    return {
      totalRacks: racks.length,
      totalFloors: totalFloors,
      occupiedFloors: occupiedFloors,
      availableFloors: availableFloors
    };
  }

  function pushUndoSnapshot() {
    historyPast.push(cloneData(workingLayout));
    if (historyPast.length > 40) historyPast.shift();
    historyFuture = [];
    hasUnsavedChanges = true;
    updateToolbarState();
  }

  function setStatus(message, tone) {
    if (!dom || !dom.statusEl) return;
    dom.statusEl.textContent = message;
    dom.statusEl.classList.remove("wms-status--error", "wms-status--success", "wms-status--warn");
    if (tone === "error") dom.statusEl.classList.add("wms-status--error");
    else if (tone === "success") dom.statusEl.classList.add("wms-status--success");
    else if (tone === "warn") dom.statusEl.classList.add("wms-status--warn");
  }

  function updateSummaryCards() {
    if (!dom) return;
    const stats = getStats();
    dom.statRacks.textContent = String(stats.totalRacks);
    dom.statFloors.textContent = String(stats.totalFloors);
    dom.statOccupied.textContent = String(stats.occupiedFloors);
    dom.statAvailable.textContent = String(stats.availableFloors);
    const updatedLabel = window.YarnI18n
      ? window.YarnI18n.t("wms.lastUpdated", { time: formatTimestamp(savedLayout.updatedAt) })
      : ("Last updated: " + formatTimestamp(savedLayout.updatedAt));
    const metaParts = [updatedLabel];
    if (cloudVersion > 0) metaParts.push("v" + cloudVersion);
    if (lastModifiedBy) metaParts.push("by " + lastModifiedBy);
    dom.updatedAtEl.textContent = metaParts.join(" · ");

    dom.cardRacks.classList.toggle("is-active", activeFilter === null);
    dom.cardOccupied.classList.toggle("is-active", activeFilter === "occupied");
    dom.cardAvailable.classList.toggle("is-active", activeFilter === "available");
  }

  function updateToolbarState() {
    if (!dom) return;
    dom.layoutView.classList.toggle("is-edit-mode", editMode);
    dom.modeViewBtn.classList.toggle("is-active", !editMode);
    dom.modeEditBtn.classList.toggle("is-active", editMode);
    dom.modeViewBtn.setAttribute("aria-pressed", String(!editMode));
    dom.modeEditBtn.setAttribute("aria-pressed", String(editMode));
    dom.editToolbar.hidden = !editMode;

    const hasRack = Boolean(findRackById(selectedRackId));
    dom.duplicateBtn.disabled = !hasRack;
    dom.deleteBtn.disabled = !hasRack;
    dom.undoBtn.disabled = historyPast.length === 0;
    dom.redoBtn.disabled = historyFuture.length === 0;
    dom.saveBtn.disabled = !hasUnsavedChanges;
    dom.saveBtn.classList.toggle("is-dirty", hasUnsavedChanges);
    dom.zoomLevelEl.textContent = Math.round(zoom * 100) + "%";
  }

  function applyTransform() {
    if (!dom || !dom.canvas) return;
    dom.canvas.style.transform = "translate(" + panX + "px, " + panY + "px) scale(" + zoom + ")";
    if (dom.zoomLevelEl) dom.zoomLevelEl.textContent = Math.round(zoom * 100) + "%";
  }

  function snapToGrid(value) {
    return Math.round(value / GRID_SNAP) * GRID_SNAP;
  }

  function rectsOverlap(a, b, gap) {
    const pad = gap || 0;
    return !(
      a.x + a.width + pad <= b.x ||
      b.x + b.width + pad <= a.x ||
      a.y + a.height + pad <= b.y ||
      b.y + b.height + pad <= a.y
    );
  }

  function findOpenSpot(width, height, preferredX, preferredY) {
    const racks = activeLayout().racks || [];
    const startX = snapToGrid(Math.max(40, preferredX || 40));
    const startY = snapToGrid(Math.max(40, preferredY || 40));

    function isFree(x, y) {
      const candidate = { x: x, y: y, width: width, height: height };
      return !racks.some(function (r) {
        return rectsOverlap(candidate, r, RACK_GAP);
      });
    }

    if (isFree(startX, startY)) return { x: startX, y: startY };

    // Try a clean row/column scan across the open floor plan
    const stepX = width + RACK_GAP;
    const stepY = height + RACK_GAP;
    const maxCols = 4;
    for (let row = 0; row < 12; row += 1) {
      for (let col = 0; col < maxCols; col += 1) {
        const cx = snapToGrid(40 + col * stepX);
        const cy = snapToGrid(40 + row * stepY);
        if (isFree(cx, cy)) return { x: cx, y: cy };
      }
    }

    // Fallback: place below all existing racks
    let maxBottom = 40;
    racks.forEach(function (r) {
      maxBottom = Math.max(maxBottom, (r.y || 0) + (r.height || MIN_RACK_HEIGHT) + RACK_GAP);
    });
    return { x: 40, y: snapToGrid(maxBottom) };
  }

  function autoArrangeRacks(mode, count) {
    if (!editMode) return;
    const racks = workingLayout.racks || [];
    if (!racks.length) return;
    const safeCount = Math.max(1, Math.min(20, parseInt(count, 10) || 2));
    pushUndoSnapshot();

    const cols = mode === "rows"
      ? Math.max(1, Math.ceil(racks.length / safeCount))
      : Math.max(1, Math.min(racks.length, safeCount));
    const colGap = 56;
    const rowGap = 48;
    const marginX = 48;
    const marginY = 48;

    let maxW = MIN_RACK_WIDTH;
    racks.forEach(function (r) {
      maxW = Math.max(maxW, r.width || 480);
    });

    const rowHeights = [];
    racks.forEach(function (r, idx) {
      const row = Math.floor(idx / cols);
      rowHeights[row] = Math.max(rowHeights[row] || 0, r.height || 236);
    });

    racks.forEach(function (r, idx) {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      let y = marginY;
      for (let prev = 0; prev < row; prev += 1) {
        y += rowHeights[prev] + rowGap;
      }
      r.x = snapToGrid(marginX + col * (maxW + colGap));
      r.y = snapToGrid(y);
    });

    if (workingLayout.entrance) {
      let maxBottom = 0;
      racks.forEach(function (r) {
        maxBottom = Math.max(maxBottom, r.y + r.height);
      });
      const totalWidth = cols * maxW + (cols - 1) * colGap;
      workingLayout.entrance.x = snapToGrid(marginX + Math.max(0, totalWidth / 2 - 70));
      workingLayout.entrance.y = snapToGrid(maxBottom + 36);
    }

    const totalRows = Math.ceil(racks.length / cols);
    setStatus(
      "Auto-arranged " + racks.length + " racks into " + totalRows + " row(s) × " + cols + " column(s). Click Save Changes to persist.",
      "warn"
    );
    renderAll();
    fitToScreen();
  }

  function openAutoArrangeDialog() {
    if (!editMode || !dom || !dom.arrangeDialog) return;
    const racks = workingLayout.racks || [];
    if (!racks.length) {
      setStatus("No racks to arrange.", "error");
      return;
    }
    const defaultCols = racks.length <= 2 ? racks.length : (racks.length <= 6 ? 2 : 3);
    dom.arrangeCountInput.value = String(defaultCols);
    const colsRadio = dom.arrangeForm.querySelector('input[name="arrange-by"][value="cols"]');
    if (colsRadio) colsRadio.checked = true;
    dom.arrangeCountLabel.textContent = "Number of columns";
    dom.arrangeDialog.showModal();
    dom.arrangeCountInput.focus();
    dom.arrangeCountInput.select();
  }

  function getCanvasBounds() {
    let maxX = editMode ? EDIT_MIN_WIDTH : CANVAS_WIDTH;
    let maxY = editMode ? EDIT_MIN_HEIGHT : CANVAS_HEIGHT;
    const padRight = editMode ? 520 : 80;
    const padBottom = editMode ? 380 : 90;
    (activeLayout().racks || []).forEach(function (rack) {
      maxX = Math.max(maxX, (rack.x || 0) + (rack.width || MIN_RACK_WIDTH) + padRight);
      maxY = Math.max(maxY, (rack.y || 0) + (rack.height || MIN_RACK_HEIGHT) + padBottom);
    });
    (activeLayout().labels || []).forEach(function (lbl) {
      if (Number.isFinite(lbl.x) && Number.isFinite(lbl.y)) {
        maxX = Math.max(maxX, lbl.x + 160);
        maxY = Math.max(maxY, lbl.y + 48);
      }
    });
    const ent = activeLayout().entrance;
    if (ent) {
      maxX = Math.max(maxX, (ent.x || 0) + 220 + (editMode ? 200 : 40));
      maxY = Math.max(maxY, (ent.y || 0) + 80 + (editMode ? 200 : 40));
    }
    return { width: maxX, height: maxY };
  }

  function fitToScreen() {
    if (!dom || !dom.mapViewport) return;
    const vw = dom.mapViewport.clientWidth;
    const vh = dom.mapViewport.clientHeight;
    if (!vw || !vh) return;
    const bounds = getCanvasBounds();
    const scaleX = (vw - 24) / bounds.width;
    const scaleY = (vh - 24) / bounds.height;
    zoom = Math.max(MIN_ZOOM, Math.min(1.15, Math.min(scaleX, scaleY)));
    panX = Math.round((vw - bounds.width * zoom) / 2);
    panY = Math.round((vh - bounds.height * zoom) / 2);
    applyTransform();
  }

  function resetView() {
    zoom = 1;
    panX = 12;
    panY = 12;
    applyTransform();
  }

  function centerOnRack(rackId, targetZoom) {
    if (!dom || !dom.mapViewport) return;
    const rack = findRackById(rackId);
    if (!rack) return;
    const vw = dom.mapViewport.clientWidth;
    const vh = dom.mapViewport.clientHeight;
    if (!vw || !vh) return;
    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom || Math.max(zoom, 1.0)));
    panX = Math.round(vw / 2 - (rack.x + rack.width / 2) * zoom);
    panY = Math.round(vh / 2 - (rack.y + rack.height / 2) * zoom);
    applyTransform();
  }

  function isHighlightedRack(rackId) {
    return Boolean(highlightState && highlightState.matches.some(function (m) { return m.rackId === rackId; }));
  }

  function isHighlightedFloor(rackId, floorId) {
    return Boolean(
      highlightState &&
      highlightState.matches.some(function (m) { return m.rackId === rackId && m.floorId === floorId; })
    );
  }

  function isHighlightedCode(rackId, floorId, code) {
    return Boolean(
      highlightState &&
      highlightState.mainCode &&
      isHighlightedFloor(rackId, floorId) &&
      extractMainYarnCode(code) === highlightState.mainCode
    );
  }

  function floorMatchesFilter(floor) {
    if (!activeFilter) return true;
    const occupied = Array.isArray(floor.codes) && floor.codes.length > 0;
    if (activeFilter === "occupied") return occupied;
    if (activeFilter === "available") return !occupied;
    return true;
  }

  function startRackInteraction(event, rack, mode) {
    if (!editMode) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.stopPropagation();
    event.preventDefault();

    const startX = event.clientX;
    const startY = event.clientY;
    const initX = rack.x;
    const initY = rack.y;
    const initW = rack.width;
    const initH = rack.height;
    const rackEl = event.currentTarget.closest(".wms-rack");
    let snapshotTaken = false;

    selectedRackId = rack.id;
    activeInteraction = { pointerId: event.pointerId, mode: mode };
    if (rackEl) rackEl.classList.add("is-dragging");

    function onMove(ev) {
      if (!activeInteraction || ev.pointerId !== activeInteraction.pointerId) return;
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      if (!snapshotTaken && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
        pushUndoSnapshot();
        snapshotTaken = true;
      }
      if (mode === "move") {
        rack.x = Math.max(12, snapToGrid(initX + dx));
        rack.y = Math.max(12, snapToGrid(initY + dy));
        if (rackEl) {
          rackEl.style.left = rack.x + "px";
          rackEl.style.top = rack.y + "px";
        }
        const bounds = getCanvasBounds();
        dom.canvas.style.width = bounds.width + "px";
        dom.canvas.style.height = bounds.height + "px";
      } else if (mode === "resize") {
        rack.width = Math.max(MIN_RACK_WIDTH, snapToGrid(initW + dx));
        rack.height = Math.max(MIN_RACK_HEIGHT, snapToGrid(initH + dy));
        if (rackEl) {
          rackEl.style.width = rack.width + "px";
          rackEl.style.height = rack.height + "px";
        }
      }
    }

    function onUp(ev) {
      if (!activeInteraction || ev.pointerId !== activeInteraction.pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (rackEl) rackEl.classList.remove("is-dragging");
      activeInteraction = null;
      if (snapshotTaken) {
        setStatus((mode === "move" ? "Moved " : "Resized ") + rack.number + ". Click Save Changes to persist.", "warn");
        renderAll();
      }
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function isHighlightedLabel(label) {
    if (!highlightState || !highlightState.mainCode || !label) return false;
    return extractMainYarnCode(label.code) === highlightState.mainCode;
  }

  function closeLabelMenu() {
    contextMenuLabelId = null;
    if (dom && dom.labelMenu) dom.labelMenu.hidden = true;
  }

  function openLabelMenu(event, label) {
    if (!editMode || !dom || !dom.labelMenu || !label) return;
    event.preventDefault();
    event.stopPropagation();
    contextMenuLabelId = label.id;

    const layout = activeLayout();
    const rack = label.rackId ? findRackById(label.rackId) : null;
    const floor = rack && label.floorId ? findFloorById(rack, label.floorId) : null;
    const locText = label.zone === "floor"
      ? "Warehouse Floor"
      : ((rack ? (rack.number || rack.name) : "Rack") + (floor ? " · " + (floor.name || floor.number) : ""));

    if (dom.labelMenuHeader) {
      dom.labelMenuHeader.textContent = label.code + " — " + locText;
    }

    const resetBtn = dom.labelMenu.querySelector('[data-action="reset-pos"]');
    if (resetBtn) {
      resetBtn.hidden = !(label.zone === "rack" && Number.isFinite(label.x) && Number.isFinite(label.y));
    }

    dom.labelMenu.hidden = false;
    const menuW = dom.labelMenu.offsetWidth || 200;
    const menuH = dom.labelMenu.offsetHeight || 190;
    const x = Math.min(window.innerWidth - menuW - 8, Math.max(8, event.clientX));
    const y = Math.min(window.innerHeight - menuH - 8, Math.max(8, event.clientY));
    dom.labelMenu.style.left = x + "px";
    dom.labelMenu.style.top = y + "px";
  }

  function openLabelDialog(labelId, focusLocation) {
    if (!editMode || !dom || !dom.labelDialog) return;
    const label = findLabelById(workingLayout, labelId);
    if (!label) return;
    editingLabelId = label.id;
    dom.labelCodeInput.value = label.code || "";
    dom.labelNoteInput.value = label.note || "";

    dom.labelLocationSelect.replaceChildren();
    const floorOpt = document.createElement("option");
    floorOpt.value = "floor::";
    floorOpt.textContent = "Warehouse Floor / Temporary Storage";
    dom.labelLocationSelect.appendChild(floorOpt);

    (workingLayout.racks || []).forEach(function (rack) {
      (rack.floors || []).forEach(function (floor) {
        const opt = document.createElement("option");
        opt.value = rack.id + "::" + floor.id;
        opt.textContent = (rack.number || rack.name) + " · " + (floor.name || floor.number);
        dom.labelLocationSelect.appendChild(opt);
      });
    });

    dom.labelLocationSelect.value = label.zone === "floor"
      ? "floor::"
      : (label.rackId + "::" + label.floorId);

    dom.labelTitle.textContent = focusLocation ? "Move / Allocate Yarn Label" : "Edit Yarn Label";
    dom.labelDialog.showModal();
    if (focusLocation) {
      dom.labelLocationSelect.focus();
    } else {
      dom.labelCodeInput.focus();
      dom.labelCodeInput.select();
    }
  }

  function createLabelElement(label, rack, floor, isFloating) {
    const chip = document.createElement("span");
    chip.className = "wms-code-pill" +
      (isFloating ? " is-floating" : "") +
      (label.zone === "floor" ? " is-floor-zone" : "");
    chip.dataset.labelId = label.id;
    chip.dataset.code = label.code;
    if (rack) chip.dataset.rackId = rack.id;
    if (floor) chip.dataset.floorId = floor.id;

    const locDesc = label.zone === "floor"
      ? "Warehouse Floor / Temp Storage"
      : ((rack ? (rack.number || rack.name) : "") + (floor ? " · " + (floor.name || floor.number) : ""));
    chip.title = label.code +
      (locDesc ? " · " + locDesc : "") +
      (label.note ? " · Note: " + label.note : "") +
      (editMode ? " — Drag to move/allocate, click/right-click for actions" : " — View Mode (read-only)");

    const textSpan = document.createElement("span");
    textSpan.className = "wms-code-pill-text";
    textSpan.textContent = label.code;
    chip.appendChild(textSpan);

    if (isFloating || label.zone === "floor") {
      const refSpan = document.createElement("span");
      refSpan.className = "wms-pill-loc";
      refSpan.textContent = label.zone === "floor" ? "FLOOR" : formatShortFloorRef(rack, floor);
      chip.appendChild(refSpan);
    }

    if (isHighlightedLabel(label)) {
      chip.classList.add("is-highlighted");
    }
    if (activeFilter && floor && !floorMatchesFilter(floor)) {
      chip.classList.add("is-dimmed");
    }

    chip.addEventListener("pointerdown", function (event) {
      startLabelDrag(event, label, rack, floor, chip, isFloating);
    });
    chip.addEventListener("contextmenu", function (event) {
      if (!editMode) return;
      openLabelMenu(event, label);
    });
    chip.addEventListener("click", function (event) {
      event.stopPropagation();
    });

    return chip;
  }

  function applyLabelMutation(layoutObj, mutation) {
    if (!layoutObj || !Array.isArray(layoutObj.racks)) return false;
    normalizeLayoutLabels(layoutObj);

    if (mutation.type === "upsert") {
      const next = cloneData(mutation.label);
      const idx = layoutObj.labels.findIndex(function (l) { return l.id === next.id; });
      if (idx >= 0) {
        layoutObj.labels[idx] = next;
      } else {
        layoutObj.labels.push(next);
      }
      syncFloorCodesFromLabels(layoutObj);
      return true;
    }

    if (mutation.type === "delete") {
      layoutObj.labels = layoutObj.labels.filter(function (l) { return l.id !== mutation.labelId; });
      syncFloorCodesFromLabels(layoutObj);
      return true;
    }

    return false;
  }

  async function persistLabelMutation(mutation, successMessage) {
    // Cloud save path with authenticated backend session and targeted conflict merge
    if (window.YarnRackSync && window.YarnRackSync.isConfigured()) {
      setStatus("Saving label change to cloud…", "");
      let baseLayout = cloneData(savedLayout);
      let expectedVer = cloudVersion;
      const maxAttempts = 3;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        applyLabelMutation(baseLayout, mutation);
        const result = await window.YarnRackSync.pushLayout(baseLayout, expectedVer);

        if (result.status === "unauthorized") {
          handleSessionExpired(result.error);
          return false;
        }

        if (result.status === "saved" && result.row) {
          const remoteVersion = Number.isFinite(result.row.version) ? result.row.version : expectedVer + 1;
          const nextSaved = normalizeLayoutLabels(cloneData(result.row.layout_json));
          syncFloorCodesFromLabels(nextSaved);
          nextSaved.updatedAt = result.row.updated_at || new Date().toISOString();
          nextSaved.updatedBy = result.row.updated_by || "";
          nextSaved.cloudVersion = remoteVersion;

          savedLayout = nextSaved;
          loadedUpdatedAt = savedLayout.updatedAt;
          cloudVersion = remoteVersion;
          lastModifiedBy = savedLayout.updatedBy;
          persistLayout(savedLayout);
          rebuildCodeIndex();

          if (!editMode || !hasUnsavedChanges) {
            workingLayout = cloneData(savedLayout);
            pendingConflictRow = null;
            hideConflictBanner();
          } else {
            applyLabelMutation(workingLayout, mutation);
          }

          if (dom && !dom.layoutView.hidden) renderAll();
          setStatus(successMessage + " (v" + cloudVersion + ").", "success");
          return true;
        }

        if (result.status === "conflict" && result.serverRow && result.serverRow.layout_json) {
          baseLayout = cloneData(result.serverRow.layout_json);
          expectedVer = Number.isFinite(result.serverRow.version) ? result.serverRow.version : 0;
          continue;
        }

        if (result.status === "offline") {
          setStatus("Device is offline. Label change could not be saved to the database.", "error");
          return false;
        }

        setStatus("Could not save label change: " + (result.error || "Unknown error"), "error");
        return false;
      }

      setStatus("Could not save label change due to concurrent updates. Please try again.", "error");
      return false;
    }

    // Local-only fallback when cloud sync is not configured
    applyLabelMutation(savedLayout, mutation);
    const ok = persistLayout(savedLayout);
    loadedUpdatedAt = savedLayout.updatedAt;
    rebuildCodeIndex();
    if (!editMode || !hasUnsavedChanges) {
      workingLayout = cloneData(savedLayout);
    } else {
      applyLabelMutation(workingLayout, mutation);
    }
    if (ok) {
      setStatus(successMessage + " locally (connect Cloud Sync for multi-device sync).", "success");
      return true;
    }
    setStatus("Could not save label change (browser storage unavailable).", "error");
    return false;
  }

  function findDropFloorRow(clientX, clientY, ignoreEl) {
    const prevDisplay = ignoreEl ? ignoreEl.style.pointerEvents : "";
    if (ignoreEl) ignoreEl.style.pointerEvents = "none";
    const elUnder = document.elementFromPoint(clientX, clientY);
    if (ignoreEl) ignoreEl.style.pointerEvents = prevDisplay;
    if (!elUnder) return null;
    const floorRow = elUnder.closest(".wms-floor-row");
    if (!floorRow) return null;
    const rackEl = floorRow.closest(".wms-rack");
    if (!rackEl) return null;
    return {
      rackId: rackEl.dataset.rackId,
      floorId: floorRow.dataset.floorId,
      floorEl: floorRow
    };
  }

  function duplicateLabelInstance(labelId) {
    if (!editMode) return;
    const original = findLabelById(workingLayout, labelId);
    if (!original) return;

    pushUndoSnapshot();
    const bounds = getCanvasBounds();
    let baseX = Number.isFinite(original.x) ? original.x : null;
    let baseY = Number.isFinite(original.y) ? original.y : null;

    if (baseX === null || baseY === null) {
      const rack = findRackById(original.rackId);
      if (rack) {
        baseX = rack.x + 120;
        baseY = rack.y + 60;
      } else {
        baseX = 60;
        baseY = 60;
      }
    }

    const offsetX = Math.max(4, Math.min(bounds.width - 140, Math.round(baseX + 26)));
    const offsetY = Math.max(4, Math.min(bounds.height - 40, Math.round(baseY + 26)));

    const copy = {
      id: createId("lbl"),
      code: original.code,
      note: original.note || "",
      rackId: original.rackId,
      floorId: original.floorId,
      zone: original.zone,
      x: original.zone === "floor" || Number.isFinite(original.x) ? offsetX : null,
      y: original.zone === "floor" || Number.isFinite(original.y) ? offsetY : null
    };

    workingLayout.labels.push(copy);
    syncFloorCodesFromLabels(workingLayout);
    renderAll();
    persistLabelMutation({ type: "upsert", label: copy }, "Duplicated label " + copy.code);
  }

  function deleteLabelInstance(labelId) {
    if (!editMode) return;
    const label = findLabelById(workingLayout, labelId);
    if (!label) return;

    const msg =
      'Delete yarn label "' + label.code + '" from the layout?\n\n' +
      "This removes only this label instance and will not affect the Yarn Master record or other labels using the same code.";
    if (!window.confirm(msg)) return;

    pushUndoSnapshot();
    workingLayout.labels = workingLayout.labels.filter(function (l) { return l.id !== labelId; });
    syncFloorCodesFromLabels(workingLayout);
    renderAll();
    persistLabelMutation({ type: "delete", labelId: labelId }, "Deleted label " + label.code);
  }

  function resetLabelToFloorSlot(labelId) {
    if (!editMode) return;
    const label = findLabelById(workingLayout, labelId);
    if (!label || label.zone !== "rack") return;
    pushUndoSnapshot();
    label.x = null;
    label.y = null;
    renderAll();
    persistLabelMutation({ type: "upsert", label: label }, "Reset position for " + label.code);
  }

  function startLabelDrag(event, label, rack, floor, sourceEl, wasFloating) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.stopPropagation();

    // View Mode is strictly read-only: tapping a label only selects its rack/floor
    if (!editMode) {
      if (rack) {
        selectedRackId = rack.id;
        selectedFloorId = floor ? floor.id : null;
        floorCodeFilter = "";
        if (highlightState && floor && !isHighlightedFloor(rack.id, floor.id)) {
          highlightState = null;
        }
        renderAll();
      }
      return;
    }

    event.preventDefault();
    closeLabelMenu();

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const canvasRect = dom.canvas.getBoundingClientRect();
    const sourceRect = sourceEl.getBoundingClientRect();
    const initX = wasFloating && Number.isFinite(label.x)
      ? label.x
      : (sourceRect.left - canvasRect.left) / zoom;
    const initY = wasFloating && Number.isFinite(label.y)
      ? label.y
      : (sourceRect.top - canvasRect.top) / zoom;

    let dragging = false;
    let dragEl = null;
    let currentX = initX;
    let currentY = initY;
    let hoveredDrop = null;
    const pointerId = event.pointerId;
    activeInteraction = { pointerId: pointerId, mode: "drag-label" };

    function clearDropHighlight() {
      if (hoveredDrop && hoveredDrop.floorEl) {
        hoveredDrop.floorEl.classList.remove("is-drop-target");
      }
      hoveredDrop = null;
      if (dom && dom.canvas) dom.canvas.classList.remove("is-label-drag-active");
    }

    function onMove(ev) {
      if (!activeInteraction || ev.pointerId !== activeInteraction.pointerId) return;
      const dxClient = ev.clientX - startClientX;
      const dyClient = ev.clientY - startClientY;

      if (!dragging) {
        if (Math.hypot(dxClient, dyClient) < LABEL_DRAG_THRESHOLD) return;
        dragging = true;
        if (wasFloating) {
          dragEl = sourceEl;
        } else {
          dragEl = createLabelElement(label, rack, floor, true);
          dragEl.style.left = initX + "px";
          dragEl.style.top = initY + "px";
          dom.canvas.appendChild(dragEl);
          sourceEl.classList.add("is-drag-source");
        }
        dragEl.classList.add("is-dragging");
        dom.canvas.classList.add("is-label-drag-active");
      }

      const bounds = getCanvasBounds();
      const labelW = dragEl.offsetWidth || 80;
      const labelH = dragEl.offsetHeight || 24;
      const rawX = initX + dxClient / zoom;
      const rawY = initY + dyClient / zoom;

      currentX = Math.max(4, Math.min(bounds.width - labelW - 4, Math.round(rawX / 4) * 4));
      currentY = Math.max(4, Math.min(bounds.height - labelH - 4, Math.round(rawY / 4) * 4));

      dragEl.style.left = currentX + "px";
      dragEl.style.top = currentY + "px";

      const drop = findDropFloorRow(ev.clientX, ev.clientY, dragEl);
      if (hoveredDrop && hoveredDrop.floorEl && (!drop || drop.floorEl !== hoveredDrop.floorEl)) {
        hoveredDrop.floorEl.classList.remove("is-drop-target");
      }
      if (drop && drop.floorEl) {
        drop.floorEl.classList.add("is-drop-target");
      }
      hoveredDrop = drop;
    }

    function onUp(ev) {
      if (!activeInteraction || ev.pointerId !== activeInteraction.pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      activeInteraction = null;

      if (!dragging) {
        clearDropHighlight();
        if (rack) {
          selectedRackId = rack.id;
          selectedFloorId = floor ? floor.id : null;
          floorCodeFilter = "";
          renderAll();
        }
        // In Edit Mode, clicking a label opens the quick action menu
        openLabelMenu(ev, label);
        return;
      }

      const dropTarget = hoveredDrop;
      clearDropHighlight();
      if (dragEl) dragEl.classList.remove("is-dragging");
      if (!wasFloating && sourceEl) sourceEl.classList.remove("is-drag-source");

      pushUndoSnapshot();
      const targetLabel = findLabelById(workingLayout, label.id);
      if (!targetLabel) return;

      let message = "Moved " + targetLabel.code;
      if (dropTarget && dropTarget.rackId && dropTarget.floorId) {
        const destRack = findRackById(dropTarget.rackId);
        const destFloor = findFloorById(destRack, dropTarget.floorId);
        const changedFloor = targetLabel.zone !== "rack" ||
          targetLabel.rackId !== dropTarget.rackId ||
          targetLabel.floorId !== dropTarget.floorId;

        targetLabel.zone = "rack";
        targetLabel.rackId = dropTarget.rackId;
        targetLabel.floorId = dropTarget.floorId;
        if (changedFloor) {
          // Snap neatly into the target rack floor slot
          targetLabel.x = null;
          targetLabel.y = null;
        } else {
          targetLabel.x = currentX;
          targetLabel.y = currentY;
        }
        selectedRackId = dropTarget.rackId;
        selectedFloorId = dropTarget.floorId;
        message = "Allocated " + targetLabel.code + " to " +
          (destRack ? destRack.number : "rack") + (destFloor ? " · " + destFloor.name : "");
      } else {
        // Dropped onto open warehouse floor / temporary storage area
        targetLabel.zone = "floor";
        targetLabel.rackId = null;
        targetLabel.floorId = null;
        targetLabel.x = currentX;
        targetLabel.y = currentY;
        message = "Placed " + targetLabel.code + " on Warehouse Floor";
      }

      syncFloorCodesFromLabels(workingLayout);
      renderAll();
      persistLabelMutation({ type: "upsert", label: targetLabel }, message);
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function renderCanvas() {
    if (!dom || !dom.canvas) return;
    const bounds = getCanvasBounds();
    dom.canvas.style.width = bounds.width + "px";
    dom.canvas.style.height = bounds.height + "px";
    dom.canvas.replaceChildren();

    const floatingLabels = [];
    const layout = activeLayout();
    (layout.racks || []).forEach(function (rack) {
      const rackEl = document.createElement("div");
      rackEl.className = "wms-rack";
      rackEl.dataset.rackId = rack.id;
      rackEl.style.left = rack.x + "px";
      rackEl.style.top = rack.y + "px";
      rackEl.style.width = rack.width + "px";
      rackEl.style.height = rack.height + "px";

      if (rack.id === selectedRackId) rackEl.classList.add("is-selected");
      if (isHighlightedRack(rack.id)) rackEl.classList.add("is-highlighted");
      if (activeFilter && !(rack.floors || []).some(floorMatchesFilter)) {
        rackEl.classList.add("is-dimmed");
      }

      const header = document.createElement("div");
      header.className = "wms-rack-header";
      header.title = editMode ? "Drag to move rack" : "Click to inspect rack";

      const titleWrap = document.createElement("div");
      titleWrap.className = "wms-rack-title-wrap";
      const numEl = document.createElement("span");
      numEl.className = "wms-rack-number";
      numEl.textContent = rack.number || rack.name;
      const nameEl = document.createElement("span");
      nameEl.className = "wms-rack-name";
      nameEl.textContent = rack.name && rack.name !== rack.number ? rack.name : "";
      titleWrap.append(numEl, nameEl);

      const occCount = (rack.floors || []).filter(function (f) { return f.codes && f.codes.length > 0; }).length;
      const capEl = document.createElement("span");
      capEl.className = "wms-rack-cap";
      capEl.textContent = occCount + "/" + (rack.floors || []).length + " used";
      header.append(titleWrap, capEl);

      if (editMode) {
        header.addEventListener("pointerdown", function (event) {
          startRackInteraction(event, rack, "move");
        });
      }

      const tableHead = document.createElement("div");
      tableHead.className = "wms-floor-head";
      tableHead.innerHTML = "<span>Floor</span><span>Yarn Codes</span><span>Status</span>";

      const floorsWrap = document.createElement("div");
      floorsWrap.className = "wms-rack-floors";

      (rack.floors || []).forEach(function (floor) {
        const occupied = Array.isArray(floor.codes) && floor.codes.length > 0;
        const floorEl = document.createElement("div");
        floorEl.className = "wms-floor-row " + (
          floor.attention ? "is-attention" : (occupied ? "is-occupied" : "is-available")
        );
        floorEl.dataset.floorId = floor.id;

        if (rack.id === selectedRackId && floor.id === selectedFloorId) {
          floorEl.classList.add("is-selected");
        }
        if (isHighlightedFloor(rack.id, floor.id)) {
          floorEl.classList.add("is-highlighted");
        }
        if (activeFilter && !floorMatchesFilter(floor)) {
          floorEl.classList.add("is-dimmed");
        }

        const fLabel = document.createElement("div");
        fLabel.className = "wms-floor-label";
        fLabel.textContent = floor.name || floor.number || "Floor";

        const fCodes = document.createElement("div");
        fCodes.className = "wms-floor-codes";
        const floorLabels = getLabelsForFloor(layout, rack.id, floor.id);
        if (floorLabels.length > 0) {
          let movedCount = 0;
          floorLabels.forEach(function (lbl) {
            if (Number.isFinite(lbl.x) && Number.isFinite(lbl.y)) {
              movedCount += 1;
              floatingLabels.push({ label: lbl, rack: rack, floor: floor });
            } else {
              fCodes.appendChild(createLabelElement(lbl, rack, floor, false));
            }
          });
          if (movedCount > 0 && movedCount === floorLabels.length) {
            const movedNote = document.createElement("span");
            movedNote.className = "wms-code-moved-note";
            movedNote.textContent = movedCount === 1 ? "Label moved" : movedCount + " labels moved";
            fCodes.appendChild(movedNote);
          }
        } else {
          const empty = document.createElement("span");
          empty.className = "wms-code-none";
          empty.textContent = "—";
          fCodes.appendChild(empty);
        }

        const fStatus = document.createElement("div");
        fStatus.className = "wms-floor-status";
        fStatus.textContent = floor.attention ? "⚠ Attention" : (occupied ? "● Occupied" : "✓ Available");

        floorEl.append(fLabel, fCodes, fStatus);
        floorEl.addEventListener("click", function (event) {
          event.stopPropagation();
          selectedRackId = rack.id;
          selectedFloorId = floor.id;
          floorCodeFilter = "";
          if (highlightState && !isHighlightedFloor(rack.id, floor.id)) {
            highlightState = null;
          }
          renderAll();
        });

        floorsWrap.appendChild(floorEl);
      });

      rackEl.addEventListener("click", function (event) {
        event.stopPropagation();
        selectedRackId = rack.id;
        if (!findFloorById(rack, selectedFloorId)) selectedFloorId = null;
        if (highlightState && !isHighlightedRack(rack.id)) {
          highlightState = null;
        }
        renderAll();
      });

      rackEl.append(header, tableHead, floorsWrap);

      if (editMode) {
        const handle = document.createElement("div");
        handle.className = "wms-resize-handle";
        handle.title = "Drag to resize rack";
        handle.setAttribute("aria-label", "Resize " + (rack.number || rack.name));
        handle.addEventListener("pointerdown", function (event) {
          startRackInteraction(event, rack, "resize");
        });
        rackEl.appendChild(handle);
      }

      dom.canvas.appendChild(rackEl);
    });

    if (layout.entrance) {
      const ent = document.createElement("div");
      ent.className = "wms-entrance";
      ent.style.left = (layout.entrance.x || 492) + "px";
      ent.style.top = (layout.entrance.y || 582) + "px";
      if (selectedRackId === "__entrance__") ent.classList.add("is-selected");
      ent.title = editMode ? "Drag to move entrance marker" : "Main entrance";
      ent.innerHTML = '<span class="wms-entrance-arrow" aria-hidden="true">▲</span><span></span>';
      ent.lastElementChild.textContent = layout.entrance.label || "MAIN ENTRANCE";

      if (editMode) {
        ent.addEventListener("pointerdown", function (event) {
          if (event.button !== 0 && event.pointerType === "mouse") return;
          event.stopPropagation();
          event.preventDefault();
          const startX = event.clientX;
          const startY = event.clientY;
          const initX = layout.entrance.x || 492;
          const initY = layout.entrance.y || 582;
          let snapshotTaken = false;
          selectedRackId = "__entrance__";
          selectedFloorId = null;
          ent.classList.add("is-dragging");
          activeInteraction = { pointerId: event.pointerId, mode: "move-entrance" };

          function onMove(ev) {
            if (!activeInteraction || ev.pointerId !== activeInteraction.pointerId) return;
            const dx = (ev.clientX - startX) / zoom;
            const dy = (ev.clientY - startY) / zoom;
            if (!snapshotTaken && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
              pushUndoSnapshot();
              snapshotTaken = true;
            }
            layout.entrance.x = Math.max(12, snapToGrid(initX + dx));
            layout.entrance.y = Math.max(12, snapToGrid(initY + dy));
            ent.style.left = layout.entrance.x + "px";
            ent.style.top = layout.entrance.y + "px";
            const bounds = getCanvasBounds();
            dom.canvas.style.width = bounds.width + "px";
            dom.canvas.style.height = bounds.height + "px";
          }

          function onUp(ev) {
            if (!activeInteraction || ev.pointerId !== activeInteraction.pointerId) return;
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            ent.classList.remove("is-dragging");
            activeInteraction = null;
            if (snapshotTaken) {
              setStatus("Moved entrance marker. Click Save Changes to persist.", "warn");
            }
            renderAll();
          }

          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
          window.addEventListener("pointercancel", onUp);
        });
      }

      ent.addEventListener("click", function (event) {
        event.stopPropagation();
        selectedRackId = "__entrance__";
        selectedFloorId = null;
        renderAll();
      });

      dom.canvas.appendChild(ent);
    }

    floatingLabels.forEach(function (item) {
      const chip = createLabelElement(item.label, item.rack, item.floor, true);
      chip.style.left = item.label.x + "px";
      chip.style.top = item.label.y + "px";
      dom.canvas.appendChild(chip);
    });

    getWarehouseFloorLabels(layout).forEach(function (lbl) {
      const chip = createLabelElement(lbl, null, null, true);
      chip.style.left = (Number.isFinite(lbl.x) ? lbl.x : 40) + "px";
      chip.style.top = (Number.isFinite(lbl.y) ? lbl.y : 40) + "px";
      dom.canvas.appendChild(chip);
    });

    applyTransform();
  }

  function buildMoveSelect(sourceRack, sourceFloor, code) {
    const select = document.createElement("select");
    select.className = "wms-move-select";
    select.setAttribute("aria-label", "Move " + code + " to another floor");
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Move to…";
    select.appendChild(placeholder);

    (activeLayout().racks || []).forEach(function (rack) {
      (rack.floors || []).forEach(function (floor) {
        if (rack.id === sourceRack.id && floor.id === sourceFloor.id) return;
        const opt = document.createElement("option");
        opt.value = rack.id + "::" + floor.id;
        opt.textContent = (rack.number || rack.name) + " · " + floor.name;
        select.appendChild(opt);
      });
    });

    select.addEventListener("change", function () {
      const val = select.value;
      if (!val) return;
      const parts = val.split("::");
      const targetRack = findRackById(parts[0]);
      const targetFloor = findFloorById(targetRack, parts[1]);
      if (!targetRack || !targetFloor) return;
      pushUndoSnapshot();
      sourceFloor.codes = sourceFloor.codes.filter(function (c) { return c !== code; });
      setCodePosition(sourceFloor, code, null);
      if (!targetFloor.codes.some(function (c) { return extractMainYarnCode(c) === extractMainYarnCode(code); })) {
        targetFloor.codes.push(code);
      }
      selectedRackId = targetRack.id;
      selectedFloorId = targetFloor.id;
      setStatus("Moved " + code + " to " + targetRack.number + " · " + targetFloor.name + ". Click Save Changes to persist.", "warn");
      renderAll();
    });
    return select;
  }

  function renderInspector() {
    if (!dom || !dom.inspectorBody) return;
    dom.inspectorBody.replaceChildren();

    if (selectedRackId === "__entrance__" && activeLayout().entrance) {
      const ent = activeLayout().entrance;
      const card = document.createElement("div");
      card.className = "wms-ins-card";
      card.innerHTML = '<div class="wms-ins-card-title">Entrance Marker</div>';
      if (editMode) {
        const lbl = document.createElement("label");
        lbl.className = "wms-field";
        lbl.textContent = "Label";
        const inp = document.createElement("input");
        inp.type = "text";
        inp.value = ent.label || "MAIN ENTRANCE";
        inp.addEventListener("change", function () {
          pushUndoSnapshot();
          ent.label = inp.value.trim() || "MAIN ENTRANCE";
          setStatus("Updated entrance label. Click Save Changes to persist.", "warn");
          renderAll();
        });
        lbl.appendChild(inp);
        card.appendChild(lbl);

        const dims = document.createElement("div");
        dims.className = "wms-dims-grid";
        [{ k: "x", label: "X" }, { k: "y", label: "Y" }].forEach(function (f) {
          const fl = document.createElement("label");
          fl.className = "wms-field";
          fl.textContent = f.label;
          const fi = document.createElement("input");
          fi.type = "number";
          fi.min = "12";
          fi.value = String(Math.round(ent[f.k] || 0));
          fi.addEventListener("change", function () {
            const v = parseInt(fi.value, 10);
            if (!Number.isFinite(v)) return;
            pushUndoSnapshot();
            ent[f.k] = Math.max(12, v);
            setStatus("Moved entrance marker. Click Save Changes to persist.", "warn");
            renderAll();
          });
          fl.appendChild(fi);
          dims.appendChild(fl);
        });
        card.appendChild(dims);
      } else {
        const p = document.createElement("p");
        p.className = "wms-ins-desc";
        p.textContent = "Switch to Edit Layout to drag or rename the entrance marker.";
        card.appendChild(p);
      }
      dom.inspectorBody.appendChild(card);
      return;
    }

    const rack = findRackById(selectedRackId);
    if (!rack) {
      const empty = document.createElement("div");
      empty.className = "wms-inspector-empty";
      empty.innerHTML =
        "<strong>No location selected</strong>" +
        "<p>Click any rack or floor on the warehouse map to inspect assigned yarn codes and occupancy.</p>";
      dom.inspectorBody.appendChild(empty);
      return;
    }

    const totalFloors = (rack.floors || []).length;
    const occupiedFloors = (rack.floors || []).filter(function (f) { return f.codes && f.codes.length > 0; }).length;
    const availableFloors = totalFloors - occupiedFloors;

    const summaryCard = document.createElement("div");
    summaryCard.className = "wms-ins-card";
    summaryCard.innerHTML =
      '<div class="wms-ins-card-title"></div>' +
      '<div class="wms-ins-metrics">' +
        '<div><span>Floors</span><strong>' + totalFloors + "</strong></div>" +
        '<div><span>Occupied</span><strong class="txt-blue">' + occupiedFloors + "</strong></div>" +
        '<div><span>Available</span><strong class="txt-green">' + availableFloors + "</strong></div>" +
      "</div>";
    summaryCard.querySelector(".wms-ins-card-title").textContent =
      (rack.number || rack.name) + (rack.name && rack.name !== rack.number ? " — " + rack.name : "");
    dom.inspectorBody.appendChild(summaryCard);

    if (editMode) {
      const form = document.createElement("div");
      form.className = "wms-ins-section";

      function makeField(labelText, key, type, min) {
        const lbl = document.createElement("label");
        lbl.className = "wms-field";
        lbl.textContent = labelText;
        const inp = document.createElement("input");
        inp.type = type || "text";
        if (min != null) inp.min = String(min);
        inp.value = rack[key] == null ? "" : String(rack[key]);
        inp.addEventListener("change", function () {
          pushUndoSnapshot();
          if (type === "number") {
            const v = parseInt(inp.value, 10);
            if (Number.isFinite(v)) rack[key] = Math.max(min || 0, v);
          } else {
            rack[key] = inp.value.trim();
          }
          setStatus("Updated " + (rack.number || rack.name) + ". Click Save Changes to persist.", "warn");
          renderAll();
        });
        lbl.appendChild(inp);
        return lbl;
      }

      form.append(
        makeField("Rack Number", "number", "text"),
        makeField("Rack Name", "name", "text"),
        makeField("Description", "description", "text")
      );
      const dims = document.createElement("div");
      dims.className = "wms-dims-grid";
      dims.append(
        makeField("X", "x", "number", 12),
        makeField("Y", "y", "number", 12),
        makeField("Width", "width", "number", MIN_RACK_WIDTH),
        makeField("Height", "height", "number", MIN_RACK_HEIGHT)
      );
      form.appendChild(dims);
      dom.inspectorBody.appendChild(form);
    } else if (rack.description) {
      const desc = document.createElement("p");
      desc.className = "wms-ins-desc";
      desc.textContent = rack.description;
      dom.inspectorBody.appendChild(desc);
    }

    const floorsHeader = document.createElement("div");
    floorsHeader.className = "wms-ins-subhead";
    const fhTitle = document.createElement("h4");
    fhTitle.textContent = "Storage Floors";
    floorsHeader.appendChild(fhTitle);

    if (editMode) {
      const addFloorBtn = document.createElement("button");
      addFloorBtn.type = "button";
      addFloorBtn.className = "button wms-mini-btn";
      addFloorBtn.textContent = "+ Add Floor";
      addFloorBtn.addEventListener("click", function () {
        pushUndoSnapshot();
        const nextNum = (rack.floors || []).length + 1;
        const suffix = nextNum === 1 ? "st" : (nextNum === 2 ? "nd" : (nextNum === 3 ? "rd" : "th"));
        const newFloor = {
          id: createId("fl"),
          number: "F" + nextNum,
          name: nextNum + suffix + " Floor",
          codes: [],
          attention: false
        };
        rack.floors.unshift(newFloor);
        selectedFloorId = newFloor.id;
        setStatus("Added " + newFloor.name + " to " + rack.number + ".", "warn");
        renderAll();
      });
      floorsHeader.appendChild(addFloorBtn);
    }
    dom.inspectorBody.appendChild(floorsHeader);

    const floorList = document.createElement("div");
    floorList.className = "wms-ins-floors";

    (rack.floors || []).forEach(function (floor, idx) {
      const occupied = Array.isArray(floor.codes) && floor.codes.length > 0;
      const card = document.createElement("div");
      card.className = "wms-ins-floor";
      if (floor.id === selectedFloorId) card.classList.add("is-selected");
      if (isHighlightedFloor(rack.id, floor.id)) card.classList.add("is-highlighted");

      const top = document.createElement("div");
      top.className = "wms-ins-floor-top";

      if (editMode) {
        const fNameInp = document.createElement("input");
        fNameInp.type = "text";
        fNameInp.className = "wms-floor-name-input";
        fNameInp.value = floor.name || "";
        fNameInp.addEventListener("change", function () {
          pushUndoSnapshot();
          floor.name = fNameInp.value.trim() || floor.name;
          renderAll();
        });

        const upBtn = document.createElement("button");
        upBtn.type = "button";
        upBtn.className = "wms-icon-btn";
        upBtn.textContent = "↑";
        upBtn.title = "Move floor up";
        upBtn.disabled = idx === 0;
        upBtn.addEventListener("click", function () {
          pushUndoSnapshot();
          const tmp = rack.floors[idx - 1];
          rack.floors[idx - 1] = floor;
          rack.floors[idx] = tmp;
          renderAll();
        });

        const dnBtn = document.createElement("button");
        dnBtn.type = "button";
        dnBtn.className = "wms-icon-btn";
        dnBtn.textContent = "↓";
        dnBtn.title = "Move floor down";
        dnBtn.disabled = idx === rack.floors.length - 1;
        dnBtn.addEventListener("click", function () {
          pushUndoSnapshot();
          const tmp = rack.floors[idx + 1];
          rack.floors[idx + 1] = floor;
          rack.floors[idx] = tmp;
          renderAll();
        });

        const attBtn = document.createElement("button");
        attBtn.type = "button";
        attBtn.className = "wms-icon-btn" + (floor.attention ? " is-attention" : "");
        attBtn.textContent = "⚠";
        attBtn.title = "Toggle attention required";
        attBtn.addEventListener("click", function () {
          pushUndoSnapshot();
          floor.attention = !floor.attention;
          renderAll();
        });

        const rmBtn = document.createElement("button");
        rmBtn.type = "button";
        rmBtn.className = "wms-icon-btn wms-icon-btn--danger";
        rmBtn.textContent = "×";
        rmBtn.title = "Remove floor";
        rmBtn.addEventListener("click", function () {
          const msg = occupied
            ? 'Floor "' + floor.name + '" contains ' + floor.codes.length + " yarn code(s). Remove it?"
            : 'Remove "' + floor.name + '"?';
          if (!window.confirm(msg)) return;
          pushUndoSnapshot();
          rack.floors.splice(idx, 1);
          if (selectedFloorId === floor.id) selectedFloorId = null;
          renderAll();
        });

        top.append(fNameInp, upBtn, dnBtn, attBtn, rmBtn);
      } else {
        const title = document.createElement("strong");
        title.textContent = floor.name + (floor.number ? " (" + floor.number + ")" : "");
        const st = document.createElement("span");
        st.className = "wms-status-tag " + (
          floor.attention ? "is-attention" : (occupied ? "is-occupied" : "is-available")
        );
        st.textContent = floor.attention ? "Attention" : (occupied ? "Occupied · " + floor.codes.length : "Available");
        top.append(title, st);
      }

      card.appendChild(top);

      if (occupied) {
        if (floor.codes.length > 3 && floor.id === selectedFloorId) {
          const filterInp = document.createElement("input");
          filterInp.type = "search";
          filterInp.className = "wms-code-filter";
          filterInp.placeholder = "Filter codes on this floor…";
          filterInp.value = floorCodeFilter;
          filterInp.addEventListener("input", function () {
            floorCodeFilter = filterInp.value;
            renderInspector();
          });
          card.appendChild(filterInp);
        }

        const codesList = document.createElement("div");
        codesList.className = "wms-ins-codes";
        getLabelsForFloor(activeLayout(), rack.id, floor.id)
          .filter(function (lbl) {
            if (!floorCodeFilter || floor.id !== selectedFloorId) return true;
            return lbl.code.toUpperCase().includes(floorCodeFilter.trim().toUpperCase());
          })
          .forEach(function (lbl) {
            const row = document.createElement("div");
            row.className = "wms-ins-code-row";
            if (isHighlightedLabel(lbl)) row.classList.add("is-highlighted");
            const codeSpan = document.createElement("span");
            codeSpan.className = "wms-ins-code-text";
            codeSpan.textContent = lbl.code + (lbl.note ? " — " + lbl.note : "");
            row.appendChild(codeSpan);

            const hasCustomPos = Number.isFinite(lbl.x) && Number.isFinite(lbl.y);
            if (editMode) {
              const actions = document.createElement("div");
              actions.className = "wms-ins-code-actions";
              const dupBtn = document.createElement("button");
              dupBtn.type = "button";
              dupBtn.className = "wms-icon-btn";
              dupBtn.textContent = "⧉";
              dupBtn.title = "Duplicate label " + lbl.code;
              dupBtn.addEventListener("click", function () {
                duplicateLabelInstance(lbl.id);
              });
              actions.appendChild(dupBtn);

              const editBtn = document.createElement("button");
              editBtn.type = "button";
              editBtn.className = "wms-icon-btn";
              editBtn.textContent = "✎";
              editBtn.title = "Edit or move label " + lbl.code;
              editBtn.addEventListener("click", function () {
                openLabelDialog(lbl.id, false);
              });
              actions.appendChild(editBtn);

              if (hasCustomPos) {
                const resetPosBtn = document.createElement("button");
                resetPosBtn.type = "button";
                resetPosBtn.className = "wms-icon-btn";
                resetPosBtn.textContent = "↺";
                resetPosBtn.title = "Reset label position to floor";
                resetPosBtn.addEventListener("click", function () {
                  resetLabelToFloorSlot(lbl.id);
                });
                actions.appendChild(resetPosBtn);
              }
              const delBtn = document.createElement("button");
              delBtn.type = "button";
              delBtn.className = "wms-icon-btn wms-icon-btn--danger";
              delBtn.textContent = "×";
              delBtn.title = "Delete label " + lbl.code;
              delBtn.addEventListener("click", function () {
                deleteLabelInstance(lbl.id);
              });
              actions.appendChild(delBtn);
              row.appendChild(actions);
            }
            codesList.appendChild(row);
          });
        card.appendChild(codesList);
      } else {
        const avail = document.createElement("div");
        avail.className = "wms-ins-empty-floor";
        avail.textContent = "Available — no yarn codes assigned";
        card.appendChild(avail);
      }

      if (editMode) {
        const addForm = document.createElement("form");
        addForm.className = "wms-add-code-form";
        const addInput = document.createElement("input");
        addInput.type = "text";
        addInput.placeholder = "Assign yarn code (e.g. Y0120004)";
        const addBtn = document.createElement("button");
        addBtn.type = "submit";
        addBtn.className = "button wms-mini-btn";
        addBtn.textContent = "Assign";
        addForm.append(addInput, addBtn);
        addForm.addEventListener("submit", function (event) {
          event.preventDefault();
          const entry = addInput.value.trim().toUpperCase();
          if (!entry) return;
          const mainCode = extractMainYarnCode(entry);
          if (!mainCode) return;

          // Allow the same yarn code across multiple racks, floors, and label instances.
          pushUndoSnapshot();
          const newLabel = {
            id: createId("lbl"),
            code: entry,
            note: "",
            rackId: rack.id,
            floorId: floor.id,
            zone: "rack",
            x: null,
            y: null
          };
          workingLayout.labels.push(newLabel);
          syncFloorCodesFromLabels(workingLayout);
          addInput.value = "";
          setStatus("Assigned " + entry + " to " + rack.number + " · " + floor.name + ". Click Save Changes.", "warn");
          renderAll();
        });
        card.appendChild(addForm);
      }

      floorList.appendChild(card);
    });

    dom.inspectorBody.appendChild(floorList);
  }

  function renderSearchResult() {
    if (!dom || !dom.searchResult) return;
    if (!highlightState) {
      dom.searchResult.hidden = true;
      dom.searchResult.replaceChildren();
      return;
    }

    dom.searchResult.replaceChildren();
    const wrap = document.createElement("div");
    wrap.className = "wms-search-card" + (highlightState.matches.length ? "" : " is-missing");

    const info = document.createElement("div");
    info.className = "wms-search-info";
    if (!highlightState.matches.length) {
      info.innerHTML =
        "<strong>Rack Not Assigned</strong>" +
        "<span>No rack location matched <b>" + escapeHtml(highlightState.query) + "</b>.</span>";
    } else {
      const m = highlightState.matches[0];
      const more = highlightState.matches.length > 1 ? " (+" + (highlightState.matches.length - 1) + " more)" : "";
      info.innerHTML =
        "<strong>" + escapeHtml(m.rackNumber) + " · " + escapeHtml(m.floorName) + escapeHtml(more) + "</strong>" +
        "<span>Code: <b>" + escapeHtml(highlightState.query) + "</b>" +
        (highlightState.mainCode ? " (Main: " + escapeHtml(highlightState.mainCode) + ")" : "") +
        " · Occupied</span>";
    }

    const actions = document.createElement("div");
    actions.className = "wms-search-actions";
    if (highlightState.matches.length) {
      const showBtn = document.createElement("button");
      showBtn.type = "button";
      showBtn.className = "button wms-btn-primary wms-mini-btn";
      showBtn.textContent = "Show in Rack Layout";
      showBtn.addEventListener("click", function () {
        const m = highlightState.matches[0];
        selectedRackId = m.rackId;
        selectedFloorId = m.floorId;
        centerOnRack(m.rackId, 1.05);
        renderAll();
      });
      actions.appendChild(showBtn);
    }
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "button wms-mini-btn";
    clearBtn.textContent = "Clear";
    clearBtn.addEventListener("click", function () {
      highlightState = null;
      dom.searchInput.value = "";
      renderAll();
    });
    actions.appendChild(clearBtn);

    wrap.append(info, actions);
    dom.searchResult.appendChild(wrap);
    dom.searchResult.hidden = false;
  }

  function renderAll() {
    updateSummaryCards();
    updateToolbarState();
    renderSearchResult();
    renderCanvas();
    renderInspector();
  }

  function clearSessionTimer() {
    if (sessionExpiryTimer) {
      clearTimeout(sessionExpiryTimer);
      sessionExpiryTimer = null;
    }
  }

  function scheduleSessionExpiry(expiresAtIso) {
    clearSessionTimer();
    if (!expiresAtIso) return;
    const ms = new Date(expiresAtIso).getTime() - Date.now();
    if (ms <= 0) {
      handleSessionExpired("Edit session expired. Please re-enter the password.");
      return;
    }
    sessionExpiryTimer = setTimeout(function () {
      handleSessionExpired("Edit session expired. Please re-enter the password to continue editing.");
    }, ms);
  }

  function handleSessionExpired(message) {
    clearSessionTimer();
    if (window.YarnRackSync && typeof window.YarnRackSync.clearEditSession === "function") {
      window.YarnRackSync.clearEditSession();
    }
    closeLabelMenu();
    editMode = false;
    hasUnsavedChanges = false;
    historyPast = [];
    historyFuture = [];
    workingLayout = cloneData(savedLayout);
    setStatus(message || "Edit session expired. Returned to View Mode.", "error");
    renderAll();
  }

  function requestEditMode() {
    if (editMode) return;
    // Backend password protection is enforced when Supabase Cloud Sync is configured
    if (window.YarnRackSync && window.YarnRackSync.isConfigured()) {
      const sess = window.YarnRackSync.getEditSession();
      if (sess) {
        activateEditMode(sess.expiresAt);
        return;
      }
      if (dom && dom.authDialog) {
        dom.authPasswordInput.value = "";
        dom.authPasswordInput.type = "password";
        if (dom.authToggleBtn) {
          dom.authToggleBtn.textContent = "Show";
          dom.authToggleBtn.setAttribute("aria-pressed", "false");
        }
        if (dom.authErrorEl) {
          dom.authErrorEl.textContent = "";
          dom.authErrorEl.hidden = true;
        }
        dom.authDialog.showModal();
        dom.authPasswordInput.focus();
        return;
      }
    }
    // Local Only mode (no backend configured)
    activateEditMode(null);
  }

  function activateEditMode(expiresAtIso) {
    if (editMode) return;
    workingLayout = normalizeLayoutLabels(cloneData(savedLayout));
    syncFloorCodesFromLabels(workingLayout);
    historyPast = [];
    historyFuture = [];
    hasUnsavedChanges = false;
    editMode = true;
    if (expiresAtIso) scheduleSessionExpiry(expiresAtIso);
    setStatus("Edit Mode active — drag labels to allocate to racks or floor, click/right-click a label for actions.", "warn");
    renderAll();
  }

  function leaveEditMode(skipConfirm) {
    if (!editMode) return true;
    if (!skipConfirm && hasUnsavedChanges) {
      if (!window.confirm("You have unsaved layout changes. Discard them and return to View Mode?")) {
        return false;
      }
    }
    closeLabelMenu();
    workingLayout = cloneData(savedLayout);
    historyPast = [];
    historyFuture = [];
    hasUnsavedChanges = false;
    editMode = false;
    setStatus(
      window.YarnI18n
        ? window.YarnI18n.t("wms.status.viewReadOnly")
        : "View Mode active — layout is read-only to prevent accidental changes.",
      ""
    );
    renderAll();
    return true;
  }

  function applyRemoteRow(row, source) {
    if (!row || !row.layout_json || !Array.isArray(row.layout_json.racks)) return;
    const remoteVersion = Number.isFinite(row.version) ? row.version : 0;

    // Ignore stale/duplicate events
    if (remoteVersion > 0 && remoteVersion === cloudVersion && source !== "force") {
      return;
    }

    // Never overwrite unsaved edits in Edit Mode — show conflict banner instead
    if (editMode && hasUnsavedChanges && source !== "force") {
      pendingConflictRow = row;
      showConflictBanner(row);
      setStatus(
        "Another device (" + (row.updated_by || "unknown") + ") saved v" + remoteVersion +
        ". Reload the latest version before saving to avoid overwriting their changes.",
        "error"
      );
      return;
    }

    pendingConflictRow = null;
    hideConflictBanner();
    const nextLayout = normalizeLayoutLabels(cloneData(row.layout_json));
    syncFloorCodesFromLabels(nextLayout);
    nextLayout.updatedAt = row.updated_at || new Date().toISOString();
    nextLayout.updatedBy = row.updated_by || "";
    nextLayout.cloudVersion = remoteVersion;

    savedLayout = nextLayout;
    workingLayout = cloneData(savedLayout);
    loadedUpdatedAt = savedLayout.updatedAt;
    cloudVersion = remoteVersion;
    lastModifiedBy = savedLayout.updatedBy;
    hasUnsavedChanges = false;
    historyPast = [];
    historyFuture = [];
    persistLayout(savedLayout);
    rebuildCodeIndex();

    if (source === "realtime" || source === "poll" || source === "reconnect") {
      setStatus(
        "Synced v" + remoteVersion + (lastModifiedBy ? " from " + lastModifiedBy : "") + ".",
        "success"
      );
    }
    if (dom && !dom.layoutView.hidden) {
      renderAll();
    }
  }

  function showConflictBanner(row) {
    if (!dom || !dom.conflictBanner) return;
    const who = row && row.updated_by ? row.updated_by : "another device";
    const ver = row && row.version ? " (v" + row.version + ")" : "";
    dom.conflictText.textContent = "Conflict detected: " + who + " updated the warehouse layout" + ver + ". Reload before saving.";
    dom.conflictBanner.hidden = false;
  }

  function hideConflictBanner() {
    if (!dom || !dom.conflictBanner) return;
    dom.conflictBanner.hidden = true;
  }

  function renderSyncStatus(syncInfo) {
    if (!dom || !dom.syncBtn || !dom.syncLabel) return;
    const tFn = window.YarnI18n ? window.YarnI18n.t : null;
    const labels = {
      local: tFn ? tFn("wms.sync.local") : "Local Only",
      synced: tFn ? tFn("wms.sync.synced") : "Synced",
      saving: tFn ? tFn("wms.sync.saving") : "Saving…",
      syncing: tFn ? tFn("wms.sync.syncing") : "Syncing…",
      offline: tFn ? tFn("wms.sync.offline") : "Offline",
      error: tFn ? tFn("wms.sync.error") : "Sync Error"
    };
    const st = (syncInfo && syncInfo.state) || "local";
    dom.syncBtn.className = "wms-sync-badge wms-sync-badge--" + st;
    dom.syncLabel.textContent = labels[st] || st;
    if (dom.syncDetail) {
      const parts = ["Status: " + (labels[st] || st)];
      if (syncInfo && syncInfo.lastSyncedAt) {
        parts.push("Last synced: " + formatTimestamp(syncInfo.lastSyncedAt));
      }
      if (syncInfo && syncInfo.lastError) {
        parts.push("Error: " + syncInfo.lastError);
      }
      dom.syncDetail.textContent = parts.join(" · ");
    }
  }

  async function saveChanges() {
    // Cloud save path (centralized database with atomic version conflict prevention)
    if (window.YarnRackSync && window.YarnRackSync.isConfigured()) {
      dom.saveBtn.disabled = true;
      setStatus("Saving changes to cloud database…", "");
      const result = await window.YarnRackSync.pushLayout(workingLayout, cloudVersion);

      if (result.status === "unauthorized") {
        handleSessionExpired(result.error);
        return;
      }

      if (result.status === "conflict") {
        pendingConflictRow = result.serverRow || null;
        showConflictBanner(result.serverRow || {});
        setStatus(
          "Save blocked: another device updated this layout first. Click Reload Latest Version to continue safely.",
          "error"
        );
        updateToolbarState();
        return;
      }

      if (result.status === "offline") {
        setStatus("Device is offline. Changes are kept in your draft — reconnect and click Save Changes to sync.", "error");
        updateToolbarState();
        return;
      }

      if (result.status === "error") {
        setStatus("Cloud save failed: " + (result.error || "Unknown error"), "error");
        updateToolbarState();
        return;
      }

      if (result.status === "saved" && result.row) {
        applyRemoteRow(result.row, "force");
        setStatus("Saved and synced v" + cloudVersion + " to all devices.", "success");
        return;
      }
    }

    // Local-only fallback when no cloud database is configured
    try {
      const latestRaw = localStorage.getItem(STORAGE_KEY);
      if (latestRaw) {
        const latest = JSON.parse(latestRaw);
        if (latest && latest.updatedAt && loadedUpdatedAt && latest.updatedAt !== loadedUpdatedAt) {
          if (!window.confirm("This rack layout was updated in another browser tab. Overwrite with your changes?")) {
            return;
          }
        }
      }
    } catch (error) {
      // Ignore read errors
    }

    const ok = persistLayout(workingLayout);
    if (!ok) {
      setStatus("Could not save changes (browser storage may be unavailable or full).", "error");
      return;
    }
    savedLayout = cloneData(workingLayout);
    loadedUpdatedAt = savedLayout.updatedAt;
    hasUnsavedChanges = false;
    historyPast = [];
    historyFuture = [];
    rebuildCodeIndex();
    setStatus("Saved locally (connect Cloud Sync for multi-device synchronization).", "success");
    renderAll();
  }

  function getNextRackNumber() {
    let maxNum = 0;
    (activeLayout().racks || []).forEach(function (rack) {
      const m = String(rack.number || rack.name || "").match(/(\d+)/);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    });
    return maxNum + 1;
  }

  function addRack() {
    if (!editMode) return;
    pushUndoSnapshot();
    const n = getNextRackNumber();
    const numStr = "RACK " + pad2(n);
    const width = 460;
    const height = 236;
    const spot = findOpenSpot(width, height, 40, 40);
    const rack = {
      id: ensureUniqueRackId(workingLayout.racks, "rack-" + pad2(n)),
      number: numStr,
      name: "New Rack " + pad2(n),
      description: "",
      x: spot.x,
      y: spot.y,
      width: width,
      height: height,
      floors: [
        { id: createId("fl"), number: "F3", name: "3rd Floor", codes: [], attention: false },
        { id: createId("fl"), number: "F2", name: "2nd Floor", codes: [], attention: false },
        { id: createId("fl"), number: "F1", name: "1st Floor", codes: [], attention: false }
      ]
    };
    workingLayout.racks.push(rack);
    selectedRackId = rack.id;
    selectedFloorId = null;
    centerOnRack(rack.id, Math.min(zoom, 0.85));
    setStatus("Added " + rack.number + " in an open space. Click Save Changes to persist.", "warn");
    renderAll();
  }

  function duplicateRack() {
    if (!editMode) return;
    const source = findRackById(selectedRackId);
    if (!source) return;
    pushUndoSnapshot();
    const copy = cloneData(source);
    const n = getNextRackNumber();
    copy.id = ensureUniqueRackId(workingLayout.racks, "rack-" + pad2(n));
    copy.number = "RACK " + pad2(n);
    copy.name = (source.name || source.number) + " Copy";
    const width = source.width || 460;
    const height = source.height || 236;
    const spot = findOpenSpot(
      width,
      height,
      (source.x || 40) + width + RACK_GAP,
      source.y || 40
    );
    copy.x = spot.x;
    copy.y = spot.y;
    copy.floors = (copy.floors || []).map(function (f) {
      return {
        id: createId("fl"),
        number: f.number,
        name: f.name,
        codes: (f.codes || []).slice(),
        attention: Boolean(f.attention)
      };
    });
    workingLayout.racks.push(copy);
    // Create independent label instances on the duplicated rack (without floating positions)
    copy.floors.forEach(function (f) {
      (f.codes || []).forEach(function (code) {
        workingLayout.labels.push({
          id: createId("lbl"),
          code: String(code).trim().toUpperCase(),
          note: "",
          rackId: copy.id,
          floorId: f.id,
          zone: "rack",
          x: null,
          y: null
        });
      });
    });
    syncFloorCodesFromLabels(workingLayout);
    selectedRackId = copy.id;
    selectedFloorId = null;
    centerOnRack(copy.id, Math.min(zoom, 0.85));
    setStatus("Duplicated " + source.number + " as " + copy.number + " in an open space. Click Save Changes to persist.", "warn");
    renderAll();
  }

  function deleteRack() {
    if (!editMode) return;
    const idx = workingLayout.racks.findIndex(function (r) { return r.id === selectedRackId; });
    if (idx < 0) return;
    const rack = workingLayout.racks[idx];
    const codeCount = (rack.floors || []).reduce(function (sum, f) { return sum + (f.codes ? f.codes.length : 0); }, 0);
    const msg = codeCount > 0
      ? rack.number + " contains " + codeCount + " assigned yarn code(s). Delete this rack?"
      : "Delete " + rack.number + " (" + rack.name + ")?";
    if (!window.confirm(msg)) return;
    pushUndoSnapshot();
    workingLayout.racks.splice(idx, 1);
    workingLayout.labels = (workingLayout.labels || []).filter(function (l) { return l.rackId !== rack.id; });
    syncFloorCodesFromLabels(workingLayout);
    selectedRackId = null;
    selectedFloorId = null;
    setStatus("Deleted " + rack.number + ". Click Save Changes to persist.", "warn");
    renderAll();
  }

  function undo() {
    if (!editMode || !historyPast.length) return;
    historyFuture.push(cloneData(workingLayout));
    workingLayout = historyPast.pop();
    hasUnsavedChanges = true;
    setStatus("Undid last layout change.", "");
    renderAll();
  }

  function redo() {
    if (!editMode || !historyFuture.length) return;
    historyPast.push(cloneData(workingLayout));
    workingLayout = historyFuture.pop();
    hasUnsavedChanges = true;
    setStatus("Redid layout change.", "");
    renderAll();
  }

  function performSearch(query) {
    const clean = String(query || "").trim();
    if (!clean) {
      highlightState = null;
      renderAll();
      return;
    }

    const mainCode = extractMainYarnCode(clean);
    const exactCodeMatches = findLocations(clean, editMode);
    if (exactCodeMatches.length) {
      highlightState = { query: clean, mainCode: mainCode, matches: exactCodeMatches };
      selectedRackId = exactCodeMatches[0].rackId;
      selectedFloorId = exactCodeMatches[0].floorId;
      centerOnRack(exactCodeMatches[0].rackId, 1.05);
      renderAll();
      return;
    }

    const normQuery = normalizeText(clean);
    const metaMatches = [];
    (activeLayout().racks || []).forEach(function (rack) {
      const rackHit = normalizeText(rack.number) === normQuery || normalizeText(rack.name) === normQuery;
      (rack.floors || []).forEach(function (floor) {
        const floorHit = normalizeText(floor.name) === normQuery || normalizeText(floor.number) === normQuery;
        if (rackHit || floorHit) {
          metaMatches.push({
            rackId: rack.id,
            rackNumber: rack.number || rack.name,
            rackName: rack.name || rack.number,
            floorId: floor.id,
            floorNumber: floor.number || "",
            floorName: floor.name || "",
            assignedCode: "",
            mainCode: ""
          });
        }
      });
    });

    highlightState = {
      query: clean,
      mainCode: metaMatches.length ? "" : mainCode,
      matches: metaMatches
    };
    if (metaMatches.length) {
      selectedRackId = metaMatches[0].rackId;
      selectedFloorId = metaMatches[0].floorId;
      centerOnRack(metaMatches[0].rackId, 1.0);
    }
    renderAll();
  }

  function openView() {
    if (!dom) return;
    dom.mainView.hidden = true;
    dom.layoutView.hidden = false;
    dom.appShell.classList.add("app--wide");
    dom.openNavBtn.setAttribute("aria-pressed", "true");
    renderAll();
    requestAnimationFrame(function () {
      if (!highlightState) fitToScreen();
      window.scrollTo({ top: 0, behavior: "auto" });
    });
  }

  function closeView() {
    if (!dom) return;
    if (editMode && !leaveEditMode(false)) return;
    dom.layoutView.hidden = true;
    dom.mainView.hidden = false;
    dom.appShell.classList.remove("app--wide");
    dom.openNavBtn.setAttribute("aria-pressed", "false");
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function showCodeInLayout(code) {
    const clean = String(code || "").trim();
    const mainCode = extractMainYarnCode(clean);
    const matches = findLocations(clean, false);
    highlightState = {
      query: clean || mainCode,
      mainCode: mainCode,
      matches: matches
    };
    if (dom && dom.searchInput) dom.searchInput.value = clean;
    if (matches.length) {
      selectedRackId = matches[0].rackId;
      selectedFloorId = matches[0].floorId;
      setStatus("Located " + mainCode + " at " + matches[0].rackNumber + " · " + matches[0].floorName + ".", "success");
    } else {
      setStatus('Yarn code "' + mainCode + '" is not assigned to any rack.', "error");
    }
    openView();
    if (matches.length) {
      requestAnimationFrame(function () {
        centerOnRack(matches[0].rackId, 1.05);
      });
    }
  }

  function bindPanAndWheel() {
    dom.mapViewport.addEventListener("pointerdown", function (event) {
      if (event.target.closest(".wms-rack") || event.target.closest(".wms-entrance") || event.target.closest(".wms-code-pill")) return;
      if (event.button !== 0 && event.pointerType === "mouse") return;
      const startX = event.clientX;
      const startY = event.clientY;
      const initPanX = panX;
      const initPanY = panY;
      dom.mapViewport.classList.add("is-panning");
      activeInteraction = { pointerId: event.pointerId, mode: "pan" };

      function onMove(ev) {
        if (!activeInteraction || ev.pointerId !== activeInteraction.pointerId) return;
        panX = initPanX + (ev.clientX - startX);
        panY = initPanY + (ev.clientY - startY);
        applyTransform();
      }
      function onUp(ev) {
        if (!activeInteraction || ev.pointerId !== activeInteraction.pointerId) return;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        dom.mapViewport.classList.remove("is-panning");
        activeInteraction = null;
      }
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });

    dom.mapViewport.addEventListener("wheel", function (event) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.1 : -0.1;
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round((zoom + delta) * 100) / 100));
      applyTransform();
    }, { passive: false });
  }

  function init() {
    dom = {
      appShell: document.querySelector(".app"),
      mainView: document.getElementById("yarn-check-view"),
      layoutView: document.getElementById("rack-layout-view"),
      openNavBtn: document.getElementById("open-rack-layout"),
      backBtn: document.getElementById("rack-back-btn"),
      updatedAtEl: document.getElementById("wms-updated-at"),
      modeViewBtn: document.getElementById("wms-mode-view"),
      modeEditBtn: document.getElementById("wms-mode-edit"),
      statRacks: document.getElementById("wms-stat-racks"),
      statFloors: document.getElementById("wms-stat-floors"),
      statOccupied: document.getElementById("wms-stat-occupied"),
      statAvailable: document.getElementById("wms-stat-available"),
      cardRacks: document.getElementById("wms-card-racks"),
      cardFloors: document.getElementById("wms-card-floors"),
      cardOccupied: document.getElementById("wms-card-occupied"),
      cardAvailable: document.getElementById("wms-card-available"),
      searchForm: document.getElementById("rack-search-form"),
      searchInput: document.getElementById("rack-search-input"),
      searchResult: document.getElementById("wms-search-result"),
      editToolbar: document.getElementById("wms-edit-toolbar"),
      addBtn: document.getElementById("rack-add-btn"),
      duplicateBtn: document.getElementById("rack-duplicate-btn"),
      deleteBtn: document.getElementById("rack-delete-btn"),
      autoArrangeBtn: document.getElementById("wms-auto-arrange-btn"),
      arrangeDialog: document.getElementById("wms-arrange-dialog"),
      arrangeForm: document.getElementById("wms-arrange-form"),
      arrangeCountLabel: document.getElementById("wms-arrange-count-label"),
      arrangeCountInput: document.getElementById("wms-arrange-count"),
      arrangeCancelBtn: document.getElementById("wms-arrange-cancel"),
      syncBtn: document.getElementById("wms-sync-btn"),
      syncLabel: document.getElementById("wms-sync-label"),
      syncDetail: document.getElementById("wms-sync-detail"),
      syncDialog: document.getElementById("wms-sync-dialog"),
      syncForm: document.getElementById("wms-sync-form"),
      syncUrlInput: document.getElementById("wms-sync-url"),
      syncKeyInput: document.getElementById("wms-sync-key"),
      syncLayoutIdInput: document.getElementById("wms-sync-layout-id"),
      syncUserInput: document.getElementById("wms-sync-user"),
      syncDisconnectBtn: document.getElementById("wms-sync-disconnect"),
      syncNowBtn: document.getElementById("wms-sync-now"),
      syncCancelBtn: document.getElementById("wms-sync-cancel"),
      authDialog: document.getElementById("wms-auth-dialog"),
      authForm: document.getElementById("wms-auth-form"),
      authPasswordInput: document.getElementById("wms-auth-password"),
      authToggleBtn: document.getElementById("wms-auth-toggle"),
      authErrorEl: document.getElementById("wms-auth-error"),
      authCancelBtn: document.getElementById("wms-auth-cancel"),
      authSubmitBtn: document.getElementById("wms-auth-submit"),
      labelDialog: document.getElementById("wms-label-dialog"),
      labelForm: document.getElementById("wms-label-form"),
      labelTitle: document.getElementById("wms-label-title"),
      labelCodeInput: document.getElementById("wms-label-code"),
      labelNoteInput: document.getElementById("wms-label-note"),
      labelLocationSelect: document.getElementById("wms-label-location"),
      labelCancelBtn: document.getElementById("wms-label-cancel"),
      labelMenu: document.getElementById("wms-label-menu"),
      labelMenuHeader: document.getElementById("wms-label-menu-header"),
      conflictBanner: document.getElementById("wms-conflict-banner"),
      conflictText: document.getElementById("wms-conflict-text"),
      conflictReloadBtn: document.getElementById("wms-conflict-reload"),
      conflictDismissBtn: document.getElementById("wms-conflict-dismiss"),
      undoBtn: document.getElementById("wms-undo-btn"),
      redoBtn: document.getElementById("wms-redo-btn"),
      saveBtn: document.getElementById("rack-save-btn"),
      cancelBtn: document.getElementById("wms-cancel-btn"),
      zoomOutBtn: document.getElementById("wms-zoom-out"),
      zoomInBtn: document.getElementById("wms-zoom-in"),
      zoomLevelEl: document.getElementById("wms-zoom-level"),
      fitBtn: document.getElementById("wms-fit-btn"),
      resetViewBtn: document.getElementById("wms-reset-view"),
      statusEl: document.getElementById("rack-status"),
      mapViewport: document.getElementById("wms-map-viewport"),
      canvas: document.getElementById("rack-canvas"),
      inspectorBody: document.getElementById("rack-inspector-body")
    };

    if (!dom.layoutView || !dom.openNavBtn) return;

    dom.openNavBtn.addEventListener("click", openView);
    dom.backBtn.addEventListener("click", closeView);
    dom.modeViewBtn.addEventListener("click", function () { leaveEditMode(false); });
    dom.modeEditBtn.addEventListener("click", requestEditMode);

    if (dom.authToggleBtn && dom.authPasswordInput) {
      dom.authToggleBtn.addEventListener("click", function () {
        const show = dom.authPasswordInput.type === "password";
        dom.authPasswordInput.type = show ? "text" : "password";
        dom.authToggleBtn.textContent = show ? "Hide" : "Show";
        dom.authToggleBtn.setAttribute("aria-pressed", String(show));
        dom.authPasswordInput.focus();
      });
    }
    if (dom.authCancelBtn && dom.authDialog) {
      dom.authCancelBtn.addEventListener("click", function () {
        dom.authPasswordInput.value = "";
        dom.authDialog.close();
      });
    }
    if (dom.authForm && dom.authDialog) {
      dom.authForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        const pw = dom.authPasswordInput.value;
        dom.authSubmitBtn.disabled = true;
        dom.authErrorEl.hidden = true;
        const result = window.YarnRackSync
          ? await window.YarnRackSync.verifyEditPassword(pw)
          : { ok: false, error: "Sync module not available." };
        dom.authSubmitBtn.disabled = false;
        if (!result.ok) {
          dom.authErrorEl.textContent = result.error || "Incorrect password.";
          dom.authErrorEl.hidden = false;
          dom.authPasswordInput.select();
          return;
        }
        dom.authPasswordInput.value = "";
        dom.authDialog.close();
        activateEditMode(result.expiresAt);
      });
    }

    if (dom.labelCancelBtn && dom.labelDialog) {
      dom.labelCancelBtn.addEventListener("click", function () {
        editingLabelId = null;
        dom.labelDialog.close();
      });
    }
    if (dom.labelForm && dom.labelDialog) {
      dom.labelForm.addEventListener("submit", function (event) {
        event.preventDefault();
        if (!editMode || !editingLabelId) {
          dom.labelDialog.close();
          return;
        }
        const label = findLabelById(workingLayout, editingLabelId);
        if (!label) {
          dom.labelDialog.close();
          return;
        }
        const nextCode = dom.labelCodeInput.value.trim().toUpperCase();
        if (!nextCode) return;
        const nextNote = dom.labelNoteInput.value.trim();
        const locVal = dom.labelLocationSelect.value || "floor::";

        pushUndoSnapshot();
        label.code = nextCode;
        label.note = nextNote;

        if (locVal === "floor::") {
          const prevZone = label.zone;
          label.zone = "floor";
          label.rackId = null;
          label.floorId = null;
          if (prevZone !== "floor" || !Number.isFinite(label.x) || !Number.isFinite(label.y)) {
            label.x = 60;
            label.y = 60;
          }
        } else {
          const parts = locVal.split("::");
          const changedFloor = label.zone !== "rack" || label.rackId !== parts[0] || label.floorId !== parts[1];
          label.zone = "rack";
          label.rackId = parts[0];
          label.floorId = parts[1];
          if (changedFloor) {
            label.x = null;
            label.y = null;
          }
          selectedRackId = parts[0];
          selectedFloorId = parts[1];
        }

        syncFloorCodesFromLabels(workingLayout);
        editingLabelId = null;
        dom.labelDialog.close();
        renderAll();
        persistLabelMutation({ type: "upsert", label: label }, "Updated label " + label.code);
      });
    }

    if (dom.labelMenu) {
      dom.labelMenu.addEventListener("click", function (event) {
        const btn = event.target.closest("[data-action]");
        if (!btn) return;
        const action = btn.dataset.action;
        const targetId = contextMenuLabelId;
        closeLabelMenu();
        if (!targetId) return;
        if (action === "duplicate") duplicateLabelInstance(targetId);
        else if (action === "edit") openLabelDialog(targetId, false);
        else if (action === "move") openLabelDialog(targetId, true);
        else if (action === "reset-pos") resetLabelToFloorSlot(targetId);
        else if (action === "delete") deleteLabelInstance(targetId);
      });
      document.addEventListener("click", function (event) {
        if (!dom.labelMenu.hidden && !event.target.closest("#wms-label-menu")) {
          closeLabelMenu();
        }
      });
      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") closeLabelMenu();
      });
    }

    dom.cardRacks.addEventListener("click", function () { activeFilter = null; renderAll(); });
    dom.cardFloors.addEventListener("click", function () { activeFilter = null; renderAll(); });
    dom.cardOccupied.addEventListener("click", function () {
      activeFilter = activeFilter === "occupied" ? null : "occupied";
      renderAll();
    });
    dom.cardAvailable.addEventListener("click", function () {
      activeFilter = activeFilter === "available" ? null : "available";
      renderAll();
    });

    dom.addBtn.addEventListener("click", addRack);
    dom.duplicateBtn.addEventListener("click", duplicateRack);
    dom.deleteBtn.addEventListener("click", deleteRack);
    if (dom.autoArrangeBtn) dom.autoArrangeBtn.addEventListener("click", openAutoArrangeDialog);
    if (dom.arrangeForm) {
      dom.arrangeForm.querySelectorAll('input[name="arrange-by"]').forEach(function (radio) {
        radio.addEventListener("change", function () {
          dom.arrangeCountLabel.textContent =
            radio.value === "rows" ? "Number of rows" : "Number of columns";
        });
      });
      dom.arrangeForm.addEventListener("submit", function (event) {
        event.preventDefault();
        const selected = dom.arrangeForm.querySelector('input[name="arrange-by"]:checked');
        const mode = selected ? selected.value : "cols";
        const count = parseInt(dom.arrangeCountInput.value, 10);
        dom.arrangeDialog.close();
        autoArrangeRacks(mode, count);
      });
    }
    if (dom.arrangeCancelBtn) {
      dom.arrangeCancelBtn.addEventListener("click", function () {
        dom.arrangeDialog.close();
      });
    }

    if (dom.conflictReloadBtn) {
      dom.conflictReloadBtn.addEventListener("click", async function () {
        if (pendingConflictRow) {
          applyRemoteRow(pendingConflictRow, "force");
          setStatus("Reloaded latest warehouse layout (v" + cloudVersion + ").", "success");
          return;
        }
        if (window.YarnRackSync && window.YarnRackSync.isConfigured()) {
          const result = await window.YarnRackSync.fetchRemoteLayout();
          if (result.status === "ok" && result.row) {
            applyRemoteRow(result.row, "force");
            setStatus("Reloaded latest warehouse layout (v" + cloudVersion + ").", "success");
          }
        }
      });
    }
    if (dom.conflictDismissBtn) {
      dom.conflictDismissBtn.addEventListener("click", hideConflictBanner);
    }

    if (dom.syncBtn && dom.syncDialog && window.YarnRackSync) {
      dom.syncBtn.addEventListener("click", function () {
        const s = window.YarnRackSync.getSettings();
        dom.syncUrlInput.value = s.supabaseUrl || "";
        dom.syncKeyInput.value = s.supabaseAnonKey || "";
        dom.syncLayoutIdInput.value = s.layoutId || "lc-warehouse";
        dom.syncUserInput.value = s.userName || "";
        renderSyncStatus(window.YarnRackSync.getState());
        dom.syncDialog.showModal();
      });
      dom.syncCancelBtn.addEventListener("click", function () {
        dom.syncDialog.close();
      });
      dom.syncNowBtn.addEventListener("click", async function () {
        const result = await window.YarnRackSync.fetchRemoteLayout();
        if (result.status === "ok" && result.row) {
          applyRemoteRow(result.row, "poll");
        } else if (result.status === "ok" && !result.row) {
          setStatus("Connected to Supabase. No cloud layout saved yet — click Edit Layout → Save Changes to publish.", "warn");
        }
      });
      dom.syncDisconnectBtn.addEventListener("click", function () {
        const confirmMsg = window.YarnI18n
          ? window.YarnI18n.t("wms.confirm.disconnect")
          : "Disconnect this device from cloud sync and switch to Local Only mode?";
        if (!window.confirm(confirmMsg)) return;
        window.YarnRackSync.disconnect();
        dom.syncDialog.close();
        setStatus(
          window.YarnI18n
            ? window.YarnI18n.t("wms.status.disconnected")
            : "Disconnected from cloud sync (Local Only mode).",
          ""
        );
      });
      dom.syncForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        window.YarnRackSync.configure({
          supabaseUrl: dom.syncUrlInput.value,
          supabaseAnonKey: dom.syncKeyInput.value,
          layoutId: dom.syncLayoutIdInput.value,
          userName: dom.syncUserInput.value
        });
        dom.syncDialog.close();
        const result = await window.YarnRackSync.fetchRemoteLayout();
        if (result.status === "ok" && result.row) {
          applyRemoteRow(result.row, "force");
          setStatus("Connected and synced v" + cloudVersion + ".", "success");
        } else if (result.status === "ok" && !result.row) {
          setStatus("Connected! Click Edit Layout → Save Changes to publish the initial layout to the cloud.", "success");
        }
      });

      window.YarnRackSync.init({
        onStatusChange: renderSyncStatus,
        onRemoteUpdate: applyRemoteRow
      });
    }
    dom.undoBtn.addEventListener("click", undo);
    dom.redoBtn.addEventListener("click", redo);
    dom.saveBtn.addEventListener("click", saveChanges);
    dom.cancelBtn.addEventListener("click", function () { leaveEditMode(false); });

    dom.zoomInBtn.addEventListener("click", function () {
      zoom = Math.min(MAX_ZOOM, Math.round((zoom + 0.15) * 100) / 100);
      applyTransform();
    });
    dom.zoomOutBtn.addEventListener("click", function () {
      zoom = Math.max(MIN_ZOOM, Math.round((zoom - 0.15) * 100) / 100);
      applyTransform();
    });
    dom.fitBtn.addEventListener("click", fitToScreen);
    dom.resetViewBtn.addEventListener("click", resetView);

    dom.searchForm.addEventListener("submit", function (event) {
      event.preventDefault();
      performSearch(dom.searchInput.value);
    });

    dom.canvas.addEventListener("click", function () {
      selectedRackId = null;
      selectedFloorId = null;
      renderAll();
    });

    bindPanAndWheel();

    window.addEventListener("beforeunload", function (event) {
      if (!editMode || !hasUnsavedChanges) return;
      event.preventDefault();
      event.returnValue = "";
    });

    window.addEventListener("storage", function (event) {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        const updated = JSON.parse(event.newValue);
        if (updated && Array.isArray(updated.racks)) {
          savedLayout = updated;
          loadedUpdatedAt = updated.updatedAt || null;
          rebuildCodeIndex();
          if (!editMode) {
            workingLayout = cloneData(savedLayout);
            if (!dom.layoutView.hidden) renderAll();
          }
        }
      } catch (error) {
        // Ignore malformed storage payload
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  if (window.YarnI18n && typeof window.YarnI18n.onChange === "function") {
    window.YarnI18n.onChange(function () {
      if (!dom) return;
      updateSummaryCards();
      if (window.YarnRackSync && typeof window.YarnRackSync.getState === "function") {
        renderSyncStatus(window.YarnRackSync.getState());
      }
      if (!editMode) {
        setStatus(window.YarnI18n.t("wms.status.viewActive"), "");
      }
      if (dom.layoutView && !dom.layoutView.hidden) {
        renderAll();
      }
    });
  }

  window.YarnRackLayout = {
    extractMainYarnCode: extractMainYarnCode,
    findLocations: function (code) { return findLocations(code, false); },
    showCodeInLayout: showCodeInLayout,
    openView: openView,
    closeView: closeView
  };
}());
