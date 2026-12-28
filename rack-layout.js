(function () {
  "use strict";

  const STORAGE_KEY = "yarn-check-lc-rack-layout:v1";
  const CANVAS_WIDTH = 1140;
  const CANVAS_HEIGHT = 720;
  const MIN_RACK_WIDTH = 220;
  const MIN_RACK_HEIGHT = 120;

  function createId(prefix) {
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  function cloneData(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function createDefaultFloors() {
    return [
      { id: createId("floor"), name: "3rd Floor", codes: ["Y010208", "Y010253"] },
      { id: createId("floor"), name: "2nd Floor", codes: ["Y020004", "Y010246"] },
      { id: createId("floor"), name: "1st Floor", codes: ["Y030352", "Y040726"] }
    ];
  }

  function createDefaultLayout() {
    return {
      version: 1,
      title: "Low Consumption Warehouse",
      racks: [
        {
          id: "rack-4",
          name: "Rack 4",
          description: "",
          x: 24,
          y: 78,
          width: 492,
          height: 248,
          floors: createDefaultFloors()
        },
        {
          id: "rack-3",
          name: "Rack 3",
          description: "",
          x: 618,
          y: 78,
          width: 492,
          height: 248,
          floors: createDefaultFloors()
        },
        {
          id: "rack-1",
          name: "Rack 1",
          description: "",
          x: 24,
          y: 386,
          width: 492,
          height: 248,
          floors: createDefaultFloors()
        },
        {
          id: "rack-2",
          name: "Rack 2",
          description: "",
          x: 618,
          y: 386,
          width: 492,
          height: 248,
          floors: createDefaultFloors()
        }
      ],
      entrance: { x: 492, y: 638, label: "Entrance" }
    };
  }

  function extractMainYarnCode(code) {
    const clean = String(code == null ? "" : code).trim().replace(/[–—]/g, "-");
    if (!clean) return "";
    return clean.split("-")[0].trim().toUpperCase();
  }

  function normalizeCode(code) {
    return extractMainYarnCode(code);
  }

  function loadStoredLayout() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultLayout();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.racks)) return createDefaultLayout();
      return parsed;
    } catch (error) {
      return createDefaultLayout();
    }
  }

  function persistLayout(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (error) {
      return false;
    }
  }

  let layout = loadStoredLayout();
  let clipboardRack = null;
  let selectedRackId = null;
  let selectedFloorId = null;
  let highlightState = null; // { code: string, mainCode: string, matches: [...] }
  let activeDrag = null;
  let hasUnsavedIndicator = false;
  let dom = null;

  function findRackById(rackId) {
    return layout.racks.find(function (rack) { return rack.id === rackId; }) || null;
  }

  function findFloorById(rack, floorId) {
    if (!rack) return null;
    return rack.floors.find(function (floor) { return floor.id === floorId; }) || null;
  }

  function findLocations(code) {
    const mainCode = extractMainYarnCode(code);
    if (!mainCode) return [];
    const results = [];
    layout.racks.forEach(function (rack) {
      (rack.floors || []).forEach(function (floor) {
        (floor.codes || []).forEach(function (assigned) {
          if (normalizeCode(assigned) === mainCode) {
            results.push({
              rackId: rack.id,
              rackName: rack.name,
              floorId: floor.id,
              floorName: floor.name,
              assignedCode: assigned,
              mainCode: mainCode
            });
          }
        });
      });
    });
    return results;
  }

  function setStatus(message, isError) {
    if (!dom || !dom.statusEl) return;
    dom.statusEl.textContent = message;
    dom.statusEl.classList.toggle("rack-status--error", Boolean(isError));
  }

  function markChanged(autoPersist, message) {
    hasUnsavedIndicator = !autoPersist;
    if (autoPersist) {
      persistLayout(layout);
    }
    if (dom && dom.saveBtn) {
      dom.saveBtn.classList.toggle("has-changes", hasUnsavedIndicator);
    }
    if (message) setStatus(message, false);
  }

  function getNextRackNumber() {
    let maxNum = 0;
    layout.racks.forEach(function (rack) {
      const m = String(rack.name || "").match(/rack\s*(\d+)/i);
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    });
    return maxNum + 1;
  }

  function clearHighlight() {
    if (!highlightState) return;
    highlightState = null;
    renderCanvas();
    updateHighlightBanner();
  }

  function updateHighlightBanner() {
    if (!dom || !dom.highlightBanner) return;
    if (!highlightState) {
      dom.highlightBanner.hidden = true;
      dom.highlightText.textContent = "";
      return;
    }
    if (!highlightState.matches.length) {
      dom.highlightText.textContent = 'Yarn code "' + highlightState.mainCode + '" is not assigned to any rack.';
    } else {
      const summary = highlightState.matches.map(function (m) {
        return m.rackName + " · " + m.floorName;
      }).join(" | ");
      dom.highlightText.textContent = "Showing " + highlightState.code + " → " + summary;
    }
    dom.highlightBanner.hidden = false;
  }

  function updateToolbarState() {
    if (!dom) return;
    const hasSelected = Boolean(findRackById(selectedRackId));
    dom.editBtn.disabled = !hasSelected;
    dom.duplicateBtn.disabled = !hasSelected;
    dom.copyBtn.disabled = !hasSelected;
    dom.deleteBtn.disabled = !hasSelected;
    dom.pasteBtn.disabled = !clipboardRack;
  }

  function openView() {
    if (!dom) return;
    dom.mainView.hidden = true;
    dom.layoutView.hidden = false;
    dom.appShell.classList.add("app--wide");
    dom.openNavBtn.setAttribute("aria-pressed", "true");
    renderAll();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function closeView() {
    if (!dom) return;
    dom.layoutView.hidden = true;
    dom.mainView.hidden = false;
    dom.appShell.classList.remove("app--wide");
    dom.openNavBtn.setAttribute("aria-pressed", "false");
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function getCanvasBounds() {
    let maxX = CANVAS_WIDTH;
    let maxY = CANVAS_HEIGHT;
    layout.racks.forEach(function (rack) {
      maxX = Math.max(maxX, rack.x + rack.width + 40);
      maxY = Math.max(maxY, rack.y + rack.height + 40);
    });
    return { width: maxX, height: maxY };
  }

  function isMatchRack(rackId) {
    return Boolean(highlightState && highlightState.matches.some(function (m) { return m.rackId === rackId; }));
  }

  function isMatchFloor(rackId, floorId) {
    return Boolean(
      highlightState &&
      highlightState.matches.some(function (m) { return m.rackId === rackId && m.floorId === floorId; })
    );
  }

  function isMatchCode(rackId, floorId, code) {
    return Boolean(
      highlightState &&
      highlightState.mainCode &&
      isMatchFloor(rackId, floorId) &&
      normalizeCode(code) === highlightState.mainCode
    );
  }

  function startPointerInteraction(event, rack, mode) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const initialX = rack.x;
    const initialY = rack.y;
    const initialW = rack.width;
    const initialH = rack.height;
    const rackEl = event.currentTarget.closest(".rack-box");
    activeDrag = {
      mode: mode,
      rackId: rack.id,
      pointerId: event.pointerId
    };

    if (selectedRackId !== rack.id) {
      selectedRackId = rack.id;
      selectedFloorId = null;
      if (highlightState && !isMatchRack(rack.id)) {
        highlightState = null;
        updateHighlightBanner();
      }
      updateToolbarState();
      renderInspector();
      document.querySelectorAll(".rack-box").forEach(function (el) {
        el.classList.toggle("is-selected", el.dataset.rackId === rack.id);
      });
    }

    function onMove(moveEvent) {
      if (!activeDrag || moveEvent.pointerId !== activeDrag.pointerId) return;
      const dx = Math.round(moveEvent.clientX - startX);
      const dy = Math.round(moveEvent.clientY - startY);
      if (mode === "move") {
        rack.x = Math.max(8, initialX + dx);
        rack.y = Math.max(58, initialY + dy);
        if (rackEl) {
          rackEl.style.left = rack.x + "px";
          rackEl.style.top = rack.y + "px";
        }
      } else if (mode === "resize") {
        rack.width = Math.max(MIN_RACK_WIDTH, initialW + dx);
        rack.height = Math.max(MIN_RACK_HEIGHT, initialH + dy);
        if (rackEl) {
          rackEl.style.width = rack.width + "px";
          rackEl.style.height = rack.height + "px";
        }
      }
    }

    function onUp(upEvent) {
      if (!activeDrag || upEvent.pointerId !== activeDrag.pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      const moved =
        rack.x !== initialX ||
        rack.y !== initialY ||
        rack.width !== initialW ||
        rack.height !== initialH;
      activeDrag = null;
      if (moved) {
        markChanged(true, (mode === "move" ? "Moved " : "Resized ") + rack.name + " (saved).");
        renderCanvas();
        renderInspector();
      }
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

    const titleBadge = document.createElement("div");
    titleBadge.className = "wh-title-badge";
    titleBadge.textContent = layout.title || "Low Consumption Warehouse";
    dom.canvas.appendChild(titleBadge);

    layout.racks.forEach(function (rack) {
      const rackEl = document.createElement("div");
      rackEl.className = "rack-box";
      rackEl.dataset.rackId = rack.id;
      rackEl.style.left = rack.x + "px";
      rackEl.style.top = rack.y + "px";
      rackEl.style.width = rack.width + "px";
      rackEl.style.height = rack.height + "px";

      if (rack.id === selectedRackId) rackEl.classList.add("is-selected");
      if (isMatchRack(rack.id)) rackEl.classList.add("is-highlighted");

      const header = document.createElement("div");
      header.className = "rack-header";
      header.title = "Drag to move rack";
      const nameSpan = document.createElement("span");
      nameSpan.className = "rack-name";
      nameSpan.textContent = rack.name || "Untitled Rack";
      header.appendChild(nameSpan);
      if (rack.description) {
        const descSpan = document.createElement("span");
        descSpan.className = "rack-desc";
        descSpan.textContent = rack.description;
        header.appendChild(descSpan);
      }
      header.addEventListener("pointerdown", function (event) {
        startPointerInteraction(event, rack, "move");
      });

      const floorsWrap = document.createElement("div");
      floorsWrap.className = "rack-floors";

      (rack.floors || []).forEach(function (floor) {
        const floorEl = document.createElement("div");
        floorEl.className = "rack-floor";
        floorEl.dataset.floorId = floor.id;
        if (rack.id === selectedRackId && floor.id === selectedFloorId) {
          floorEl.classList.add("is-selected");
        }
        if (isMatchFloor(rack.id, floor.id)) {
          floorEl.classList.add("is-highlighted");
        }

        const labelEl = document.createElement("div");
        labelEl.className = "rack-floor-label";
        labelEl.textContent = floor.name || "Floor";

        const codesWrap = document.createElement("div");
        codesWrap.className = "rack-floor-codes";

        if (floor.codes && floor.codes.length) {
          floor.codes.forEach(function (code) {
            const chip = document.createElement("div");
            chip.className = "rack-code-chip";
            chip.textContent = code;
            if (isMatchCode(rack.id, floor.id, code)) {
              chip.classList.add("is-highlighted");
            }
            codesWrap.appendChild(chip);
          });
        } else {
          const empty = document.createElement("div");
          empty.className = "rack-code-empty";
          empty.textContent = "Empty";
          codesWrap.appendChild(empty);
        }

        floorEl.addEventListener("click", function (event) {
          event.stopPropagation();
          selectedRackId = rack.id;
          selectedFloorId = floor.id;
          if (highlightState && !isMatchFloor(rack.id, floor.id)) {
            highlightState = null;
            updateHighlightBanner();
          }
          renderAll();
        });

        floorEl.append(labelEl, codesWrap);
        floorsWrap.appendChild(floorEl);
      });

      const resizeHandle = document.createElement("div");
      resizeHandle.className = "rack-resize-handle";
      resizeHandle.title = "Drag to resize rack";
      resizeHandle.setAttribute("aria-label", "Resize " + rack.name);
      resizeHandle.addEventListener("pointerdown", function (event) {
        startPointerInteraction(event, rack, "resize");
      });

      rackEl.addEventListener("click", function (event) {
        event.stopPropagation();
        selectedRackId = rack.id;
        if (!findFloorById(rack, selectedFloorId)) {
          selectedFloorId = null;
        }
        if (highlightState && !isMatchRack(rack.id)) {
          highlightState = null;
          updateHighlightBanner();
        }
        renderAll();
      });

      rackEl.append(header, floorsWrap, resizeHandle);
      dom.canvas.appendChild(rackEl);
    });

    if (layout.entrance) {
      const entrance = document.createElement("div");
      entrance.className = "wh-entrance";
      entrance.style.left = (layout.entrance.x || 492) + "px";
      entrance.style.top = (layout.entrance.y || 638) + "px";
      const arrow = document.createElement("div");
      arrow.className = "wh-entrance-arrow";
      const box = document.createElement("div");
      box.className = "wh-entrance-box";
      box.textContent = layout.entrance.label || "Entrance";
      entrance.append(arrow, box);
      dom.canvas.appendChild(entrance);
    }
  }

  function renderInspector() {
    if (!dom || !dom.inspectorBody) return;
    dom.inspectorBody.replaceChildren();

    const rack = findRackById(selectedRackId);
    if (!rack) {
      const hint = document.createElement("p");
      hint.className = "rack-inspector-empty";
      hint.textContent = "Select a rack or floor on the layout to edit its name, size, floors, and assigned yarn codes. Drag a rack header to move it, or drag the bottom-right corner to resize.";
      dom.inspectorBody.appendChild(hint);
      return;
    }

    const nameLabel = document.createElement("label");
    nameLabel.className = "rack-field";
    nameLabel.textContent = "Rack name / number";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.value = rack.name || "";
    nameInput.placeholder = "e.g. Rack 1";
    nameInput.addEventListener("input", function () {
      rack.name = nameInput.value;
      markChanged(true, "Updated rack name.");
      renderCanvas();
    });
    nameLabel.appendChild(nameInput);

    const descLabel = document.createElement("label");
    descLabel.className = "rack-field";
    descLabel.textContent = "Description / label";
    const descInput = document.createElement("input");
    descInput.type = "text";
    descInput.value = rack.description || "";
    descInput.placeholder = "Optional note";
    descInput.addEventListener("input", function () {
      rack.description = descInput.value;
      markChanged(true, "Updated rack description.");
      renderCanvas();
    });
    descLabel.appendChild(descInput);

    const dimsGrid = document.createElement("div");
    dimsGrid.className = "rack-dims-grid";
    [
      { key: "x", label: "X", min: 0 },
      { key: "y", label: "Y", min: 40 },
      { key: "width", label: "Width", min: MIN_RACK_WIDTH },
      { key: "height", label: "Height", min: MIN_RACK_HEIGHT }
    ].forEach(function (field) {
      const lbl = document.createElement("label");
      lbl.className = "rack-field";
      lbl.textContent = field.label;
      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = String(field.min);
      inp.value = String(Math.round(rack[field.key]));
      inp.addEventListener("change", function () {
        const val = parseInt(inp.value, 10);
        if (!Number.isFinite(val)) return;
        rack[field.key] = Math.max(field.min, val);
        inp.value = String(rack[field.key]);
        markChanged(true, "Updated " + rack.name + " position/size.");
        renderCanvas();
      });
      lbl.appendChild(inp);
      dimsGrid.appendChild(lbl);
    });

    const floorsHeader = document.createElement("div");
    floorsHeader.className = "rack-inspector-subhead";
    const floorsTitle = document.createElement("h4");
    floorsTitle.textContent = "Floors (" + rack.floors.length + ")";
    const addFloorBtn = document.createElement("button");
    addFloorBtn.type = "button";
    addFloorBtn.className = "button rack-mini-btn";
    addFloorBtn.textContent = "+ Add Floor";
    addFloorBtn.addEventListener("click", function () {
      const nextNum = rack.floors.length + 1;
      const suffix = nextNum === 1 ? "st" : (nextNum === 2 ? "nd" : (nextNum === 3 ? "rd" : "th"));
      const newFloor = {
        id: createId("floor"),
        name: nextNum + suffix + " Floor",
        codes: []
      };
      rack.floors.unshift(newFloor);
      selectedFloorId = newFloor.id;
      markChanged(true, "Added " + newFloor.name + " to " + rack.name + ".");
      renderAll();
    });
    floorsHeader.append(floorsTitle, addFloorBtn);

    const floorsList = document.createElement("div");
    floorsList.className = "rack-inspector-floors";

    rack.floors.forEach(function (floor, floorIdx) {
      const card = document.createElement("div");
      card.className = "rack-inspector-floor";
      if (floor.id === selectedFloorId) card.classList.add("is-selected");
      if (isMatchFloor(rack.id, floor.id)) card.classList.add("is-highlighted");

      const topRow = document.createElement("div");
      topRow.className = "rack-inspector-floor-top";

      const floorNameInput = document.createElement("input");
      floorNameInput.type = "text";
      floorNameInput.className = "rack-floor-name-input";
      floorNameInput.value = floor.name || "";
      floorNameInput.addEventListener("focus", function () {
        selectedFloorId = floor.id;
      });
      floorNameInput.addEventListener("input", function () {
        floor.name = floorNameInput.value;
        markChanged(true, "Updated floor name.");
        renderCanvas();
      });

      const moveUpBtn = document.createElement("button");
      moveUpBtn.type = "button";
      moveUpBtn.className = "rack-icon-btn";
      moveUpBtn.textContent = "↑";
      moveUpBtn.title = "Move floor up";
      moveUpBtn.disabled = floorIdx === 0;
      moveUpBtn.addEventListener("click", function () {
        const tmp = rack.floors[floorIdx - 1];
        rack.floors[floorIdx - 1] = floor;
        rack.floors[floorIdx] = tmp;
        markChanged(true, "Reordered floors in " + rack.name + ".");
        renderAll();
      });

      const moveDownBtn = document.createElement("button");
      moveDownBtn.type = "button";
      moveDownBtn.className = "rack-icon-btn";
      moveDownBtn.textContent = "↓";
      moveDownBtn.title = "Move floor down";
      moveDownBtn.disabled = floorIdx === rack.floors.length - 1;
      moveDownBtn.addEventListener("click", function () {
        const tmp = rack.floors[floorIdx + 1];
        rack.floors[floorIdx + 1] = floor;
        rack.floors[floorIdx] = tmp;
        markChanged(true, "Reordered floors in " + rack.name + ".");
        renderAll();
      });

      const removeFloorBtn = document.createElement("button");
      removeFloorBtn.type = "button";
      removeFloorBtn.className = "rack-icon-btn rack-icon-btn--danger";
      removeFloorBtn.textContent = "×";
      removeFloorBtn.title = "Remove floor";
      removeFloorBtn.addEventListener("click", function () {
        if (!window.confirm('Remove "' + floor.name + '" from ' + rack.name + "?")) return;
        rack.floors.splice(floorIdx, 1);
        if (selectedFloorId === floor.id) selectedFloorId = null;
        markChanged(true, "Removed floor from " + rack.name + ".");
        renderAll();
      });

      topRow.append(floorNameInput, moveUpBtn, moveDownBtn, removeFloorBtn);

      const chipsWrap = document.createElement("div");
      chipsWrap.className = "rack-inspector-chips";
      (floor.codes || []).forEach(function (code, codeIdx) {
        const chip = document.createElement("span");
        chip.className = "rack-inspector-chip";
        if (isMatchCode(rack.id, floor.id, code)) chip.classList.add("is-highlighted");
        const text = document.createElement("span");
        text.textContent = code;
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "×";
        del.title = "Remove " + code;
        del.addEventListener("click", function () {
          floor.codes.splice(codeIdx, 1);
          markChanged(true, "Removed " + code + " from " + rack.name + " · " + floor.name + ".");
          renderAll();
        });
        chip.append(text, del);
        chipsWrap.appendChild(chip);
      });

      const addCodeRow = document.createElement("form");
      addCodeRow.className = "rack-add-code-row";
      const codeInput = document.createElement("input");
      codeInput.type = "text";
      codeInput.placeholder = "Add code(s), e.g. Y0120004";
      const addCodeBtn = document.createElement("button");
      addCodeBtn.type = "submit";
      addCodeBtn.className = "button rack-mini-btn";
      addCodeBtn.textContent = "Add";
      addCodeRow.append(codeInput, addCodeBtn);
      addCodeRow.addEventListener("submit", function (event) {
        event.preventDefault();
        const rawList = codeInput.value.split(/[,;\n]+/).map(function (c) { return c.trim().toUpperCase(); }).filter(Boolean);
        if (!rawList.length) return;
        let addedCount = 0;
        rawList.forEach(function (entry) {
          const main = extractMainYarnCode(entry);
          if (!main) return;
          const exists = floor.codes.some(function (existing) {
            return normalizeCode(existing) === main;
          });
          if (!exists) {
            floor.codes.push(entry);
            addedCount += 1;
          }
        });
        codeInput.value = "";
        if (addedCount > 0) {
          markChanged(true, "Added " + addedCount + " yarn code(s) to " + rack.name + " · " + floor.name + ".");
          renderAll();
        } else {
          setStatus("Code(s) already exist on this floor.", true);
        }
      });

      card.append(topRow, chipsWrap, addCodeRow);
      floorsList.appendChild(card);
    });

    dom.inspectorBody.append(nameLabel, descLabel, dimsGrid, floorsHeader, floorsList);
  }

  function renderAll() {
    renderCanvas();
    renderInspector();
    updateToolbarState();
    updateHighlightBanner();
  }

  function addRack() {
    const num = getNextRackNumber();
    const offset = (layout.racks.length % 6) * 28;
    const rack = {
      id: createId("rack"),
      name: "Rack " + num,
      description: "",
      x: 60 + offset,
      y: 100 + offset,
      width: 420,
      height: 220,
      floors: [
        { id: createId("floor"), name: "3rd Floor", codes: [] },
        { id: createId("floor"), name: "2nd Floor", codes: [] },
        { id: createId("floor"), name: "1st Floor", codes: [] }
      ]
    };
    layout.racks.push(rack);
    selectedRackId = rack.id;
    selectedFloorId = null;
    markChanged(true, "Added " + rack.name + " (saved).");
    renderAll();
    scrollToRack(rack.id);
  }

  function cloneRackWithNewIds(sourceRack, nameSuffix, dx, dy) {
    const copy = cloneData(sourceRack);
    copy.id = createId("rack");
    copy.name = sourceRack.name + (nameSuffix || " Copy");
    copy.x = Math.max(8, (sourceRack.x || 40) + (dx || 32));
    copy.y = Math.max(58, (sourceRack.y || 80) + (dy || 32));
    copy.floors = (copy.floors || []).map(function (floor) {
      return {
        id: createId("floor"),
        name: floor.name,
        codes: (floor.codes || []).slice()
      };
    });
    return copy;
  }

  function duplicateSelectedRack() {
    const rack = findRackById(selectedRackId);
    if (!rack) return;
    const copy = cloneRackWithNewIds(rack, " Copy", 34, 34);
    layout.racks.push(copy);
    selectedRackId = copy.id;
    selectedFloorId = null;
    markChanged(true, "Duplicated " + rack.name + " as " + copy.name + " (saved).");
    renderAll();
    scrollToRack(copy.id);
  }

  function copySelectedRack() {
    const rack = findRackById(selectedRackId);
    if (!rack) return;
    clipboardRack = cloneData(rack);
    updateToolbarState();
    setStatus("Copied " + rack.name + " to clipboard. Click Paste to create a copy.", false);
  }

  function pasteRack() {
    if (!clipboardRack) return;
    const copy = cloneRackWithNewIds(clipboardRack, " (Pasted)", 42, 42);
    layout.racks.push(copy);
    selectedRackId = copy.id;
    selectedFloorId = null;
    markChanged(true, "Pasted " + copy.name + " (saved).");
    renderAll();
    scrollToRack(copy.id);
  }

  function deleteSelectedRack() {
    const idx = layout.racks.findIndex(function (r) { return r.id === selectedRackId; });
    if (idx < 0) return;
    const rack = layout.racks[idx];
    if (!window.confirm('Delete "' + rack.name + '" and all of its floors?')) return;
    layout.racks.splice(idx, 1);
    selectedRackId = null;
    selectedFloorId = null;
    if (highlightState) {
      highlightState.matches = findLocations(highlightState.code);
    }
    markChanged(true, "Deleted " + rack.name + " (saved).");
    renderAll();
  }

  function saveLayoutManually() {
    const ok = persistLayout(layout);
    hasUnsavedIndicator = false;
    if (dom && dom.saveBtn) dom.saveBtn.classList.remove("has-changes");
    setStatus(
      ok
        ? "Warehouse layout saved locally."
        : "Could not save layout (browser storage may be disabled or full).",
      !ok
    );
  }

  function resetLayout() {
    if (!window.confirm("Reset the warehouse layout to the original default design? All custom racks, positions, and yarn code assignments will be replaced.")) {
      return;
    }
    layout = createDefaultLayout();
    selectedRackId = null;
    selectedFloorId = null;
    highlightState = null;
    persistLayout(layout);
    setStatus("Reset layout to the default Low Consumption Warehouse design.", false);
    renderAll();
  }

  function scrollToRack(rackId) {
    if (!dom || !dom.canvasScroll) return;
    requestAnimationFrame(function () {
      const rackEl = dom.canvas.querySelector('[data-rack-id="' + rackId + '"]');
      if (rackEl) {
        rackEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      }
    });
  }

  function showCodeInLayout(code) {
    const mainCode = extractMainYarnCode(code);
    const matches = findLocations(code);
    highlightState = {
      code: String(code || mainCode),
      mainCode: mainCode,
      matches: matches
    };
    if (matches.length) {
      selectedRackId = matches[0].rackId;
      selectedFloorId = matches[0].floorId;
      setStatus("Highlighted " + matches[0].rackName + " · " + matches[0].floorName + " for " + mainCode + ".", false);
    } else {
      setStatus('No rack assignment found for "' + mainCode + '".', true);
    }
    openView();
    if (matches.length) {
      scrollToRack(matches[0].rackId);
    }
  }

  function init() {
    dom = {
      appShell: document.querySelector(".app"),
      mainView: document.getElementById("yarn-check-view"),
      layoutView: document.getElementById("rack-layout-view"),
      openNavBtn: document.getElementById("open-rack-layout"),
      backBtn: document.getElementById("rack-back-btn"),
      addBtn: document.getElementById("rack-add-btn"),
      editBtn: document.getElementById("rack-edit-btn"),
      duplicateBtn: document.getElementById("rack-duplicate-btn"),
      copyBtn: document.getElementById("rack-copy-btn"),
      pasteBtn: document.getElementById("rack-paste-btn"),
      deleteBtn: document.getElementById("rack-delete-btn"),
      saveBtn: document.getElementById("rack-save-btn"),
      resetBtn: document.getElementById("rack-reset-btn"),
      searchForm: document.getElementById("rack-search-form"),
      searchInput: document.getElementById("rack-search-input"),
      highlightBanner: document.getElementById("rack-highlight-banner"),
      highlightText: document.getElementById("rack-highlight-text"),
      highlightClearBtn: document.getElementById("rack-highlight-clear"),
      statusEl: document.getElementById("rack-status"),
      canvasScroll: document.getElementById("rack-canvas-scroll"),
      canvas: document.getElementById("rack-canvas"),
      inspector: document.getElementById("rack-inspector"),
      inspectorBody: document.getElementById("rack-inspector-body")
    };

    if (!dom.layoutView || !dom.openNavBtn) return;

    dom.openNavBtn.addEventListener("click", openView);
    dom.backBtn.addEventListener("click", function () {
      clearHighlight();
      closeView();
    });
    dom.addBtn.addEventListener("click", addRack);
    dom.editBtn.addEventListener("click", function () {
      if (!selectedRackId) return;
      const firstInput = dom.inspectorBody.querySelector("input");
      if (firstInput) firstInput.focus();
      dom.inspector.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    dom.duplicateBtn.addEventListener("click", duplicateSelectedRack);
    dom.copyBtn.addEventListener("click", copySelectedRack);
    dom.pasteBtn.addEventListener("click", pasteRack);
    dom.deleteBtn.addEventListener("click", deleteSelectedRack);
    dom.saveBtn.addEventListener("click", saveLayoutManually);
    dom.resetBtn.addEventListener("click", resetLayout);
    dom.highlightClearBtn.addEventListener("click", clearHighlight);

    dom.searchForm.addEventListener("submit", function (event) {
      event.preventDefault();
      const query = dom.searchInput.value.trim();
      if (!query) {
        clearHighlight();
        return;
      }
      showCodeInLayout(query);
    });

    dom.canvas.addEventListener("click", function () {
      selectedRackId = null;
      selectedFloorId = null;
      if (highlightState) {
        highlightState = null;
      }
      renderAll();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.YarnRackLayout = {
    extractMainYarnCode: extractMainYarnCode,
    findLocations: findLocations,
    showCodeInLayout: showCodeInLayout,
    openView: openView,
    closeView: closeView
  };
}());
