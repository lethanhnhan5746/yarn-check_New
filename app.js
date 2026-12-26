(function () {
  "use strict";

  const fileInput = document.getElementById("workbook-file");
  const fileStatus = document.getElementById("file-status");
  const workbookOptions = document.getElementById("workbook-options");
  const workbookSummary = document.getElementById("workbook-summary");
  const startCameraButton = document.getElementById("start-camera");
  const captureCameraButton = document.getElementById("capture-camera");
  const stopCameraButton = document.getElementById("stop-camera");
  const cameraStatus = document.getElementById("camera-status");
  const reader = document.getElementById("reader");
  const lookupForm = document.getElementById("lookup-form");
  const codeInput = document.getElementById("code-input");
  const resultsPanel = document.getElementById("results-panel");
  const resultSummary = document.getElementById("result-summary");
  const resultList = document.getElementById("result-list");

  let workbook = null;
  let records = [];
  let scanner = null;
  let cameraStarting = false;
  let handlingScan = false;

  function setStatus(element, message, isError) {
    element.textContent = message;
    element.classList.toggle("no-match", Boolean(isError));
  }

  function normalize(value) {
    return String(value == null ? "" : value).trim().toLocaleLowerCase();
  }

  function normalizeHeader(value) {
    return normalize(value).replace(/[^a-z0-9]/g, "");
  }

  const categories = [
    { sheet: "Yarn Required New", label: "Required for production", key: "yarnrequirednew" },
    { sheet: "Yarn Not Required", label: "Not required for production", key: "yarnnotrequired" },
    { sheet: "New Yarn Required", label: "New yarn for new production", key: "newyarnrequired" }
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
    const sheetNames = workbook.SheetNames;
    const foundCategories = [];
    let rowsRead = 0;

    categories.forEach(function (category) {
      const sheetName = sheetNames.find(function (name) {
        return normalizeHeader(name) === category.key;
      });
      if (!sheetName) return;

      foundCategories.push(category.sheet);
      const table = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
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
      table.slice(1).forEach(function (values) {
        const code = String(values[codeIndex] == null ? "" : values[codeIndex]).trim();
        if (!code) return;
        const details = {};
        displayFields.forEach(function (field, index) {
          const value = fieldIndexes[index] < 0 ? "" : values[fieldIndexes[index]];
          details[field.label] = value == null || String(value).trim() === "" ? "—" : String(value).trim();
        });
        records.push({ code: code, category: category, details: details });
        rowsRead += 1;
      });
    });

    workbookOptions.hidden = foundCategories.length === 0;
    if (!foundCategories.length) {
      setStatus(fileStatus, 'This workbook does not contain the expected "Yarn Required New", "Yarn Not Required", or "New Yarn Required" worksheets.', true);
      return;
    }

    workbookSummary.textContent = foundCategories.join(" · ") + " · " + rowsRead + " yarn codes";
    setStatus(fileStatus, workbook.name + " loaded", false);
  }

  fileInput.addEventListener("change", async function () {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (!window.XLSX) {
      setStatus(fileStatus, "Excel support did not load. Check your internet connection and reload the app.", true);
      return;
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
      loadWorkbookData();
      codeInput.focus();
    } catch (error) {
      workbook = null;
      records = [];
      workbookOptions.hidden = true;
      setStatus(fileStatus, "Could not read this Excel file. " + error.message, true);
    }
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

    const matches = records.filter(function (record) {
      return normalize(record.code) === normalize(searchedCode);
    });

    resultList.replaceChildren();
    resultSummary.textContent = "Code: " + searchedCode;
    resultsPanel.hidden = false;
    resultSummary.classList.remove("no-match");
    if (!matches.length) {
      resultSummary.textContent = "No exact match for " + searchedCode;
      resultSummary.classList.add("no-match");
      return;
    }
    resultSummary.classList.remove("no-match");

    matches.forEach(function (record) {
      const card = document.createElement("article");
      card.className = "result-card";
      const badge = document.createElement("span");
      badge.className = "match-count";
      badge.textContent = record.category.label;
      const details = document.createElement("dl");
      const codeTerm = document.createElement("dt");
      codeTerm.textContent = "Yarn Code";
      const codeValue = document.createElement("dd");
      codeValue.textContent = record.code;
      details.append(codeTerm, codeValue);
      displayFields.forEach(function (field) {
        const term = document.createElement("dt");
        term.textContent = field.label;
        const value = document.createElement("dd");
        value.textContent = record.details[field.label];
        details.append(term, value);
      });
      card.append(badge, details);
      resultList.appendChild(card);
    });
  }

  lookupForm.addEventListener("submit", function (event) {
    event.preventDefault();
    lookup(codeInput.value);
  });

  function scannerFormats() {
    const formats = window.Html5QrcodeSupportedFormats;
    return [
      formats.QR_CODE,
      formats.CODE_128,
      formats.CODE_39,
      formats.CODE_93,
      formats.EAN_13,
      formats.EAN_8,
      formats.UPC_A,
      formats.UPC_E,
      formats.ITF,
      formats.CODABAR,
      formats.DATA_MATRIX,
      formats.PDF_417,
      formats.AZTEC
    ];
  }

  async function stopCamera() {
    if (!scanner || !scanner.isScanning) return;
    await scanner.stop();
    scanner.clear();
    scanner = null;
    reader.classList.remove("active");
    startCameraButton.hidden = false;
    captureCameraButton.hidden = true;
    stopCameraButton.hidden = true;
    setStatus(cameraStatus, "Camera is off.", false);
  }

  function captureFrame() {
    const video = reader.querySelector("video");
    if (!video || !video.videoWidth || !video.videoHeight) {
      return Promise.reject(new Error("The camera image is not ready yet."));
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return Promise.reject(new Error("Could not capture the camera image."));
    context.drawImage(video, 0, 0);
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(new File([blob], "yarn-code.jpg", { type: "image/jpeg" }));
        else reject(new Error("Could not capture the camera image."));
      }, "image/jpeg", 0.95);
    });
  }

  startCameraButton.addEventListener("click", async function () {
    if (cameraStarting || (scanner && scanner.isScanning)) return;
    if (!window.Html5Qrcode) {
      setStatus(cameraStatus, "Scanner support did not load. Check your internet connection and reload the app.", true);
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus(cameraStatus, "Camera access requires HTTPS and a supported mobile browser. You can still type the code.", true);
      return;
    }

    cameraStarting = true;
    startCameraButton.disabled = true;
    setStatus(cameraStatus, "Starting camera…", false);
    reader.classList.add("active");
    try {
      scanner = new Html5Qrcode("reader", { formatsToSupport: scannerFormats(), verbose: false });
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: function (width, height) {
          return {
            width: Math.min(290, Math.floor(width * 0.86)),
            height: Math.min(170, Math.floor(height * 0.55))
          };
        } },
        async function (decodedText) {
          if (handlingScan) return;
          handlingScan = true;
          codeInput.value = decodedText;
          lookup(decodedText);
          setStatus(cameraStatus, "Code scanned. Camera stopped.", false);
          try {
            await stopCamera();
            setStatus(cameraStatus, "Code scanned. Camera stopped.", false);
          } catch (error) {
            setStatus(cameraStatus, "Code scanned, but the camera could not be stopped: " + error.message, true);
          } finally {
            handlingScan = false;
          }
        },
        function () {}
      );
      startCameraButton.hidden = true;
      captureCameraButton.hidden = false;
      stopCameraButton.hidden = false;
      setStatus(cameraStatus, "Camera is ready. Center the barcode or QR code, then capture it or wait for automatic scanning.", false);
    } catch (error) {
      if (scanner) {
        try { scanner.clear(); } catch (_clearError) {}
        scanner = null;
      }
      reader.classList.remove("active");
      setStatus(cameraStatus, "Could not start the camera. Allow camera access in your browser settings and try again. " + error.message, true);
    } finally {
      cameraStarting = false;
      startCameraButton.disabled = false;
    }
  });

  captureCameraButton.addEventListener("click", async function () {
    if (handlingScan || !scanner || !scanner.isScanning) return;
    handlingScan = true;
    captureCameraButton.disabled = true;
    stopCameraButton.disabled = true;
    setStatus(cameraStatus, "Capturing code…", false);
    try {
      const image = await captureFrame();
      await stopCamera();
      const imageScanner = new Html5Qrcode("reader", { formatsToSupport: scannerFormats(), verbose: false });
      let decodedText;
      try {
        decodedText = await imageScanner.scanFile(image, false);
      } finally {
        imageScanner.clear();
      }
      codeInput.value = decodedText;
      lookup(decodedText);
      setStatus(cameraStatus, "Code captured. Camera stopped.", false);
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      setStatus(cameraStatus, "Could not capture a barcode or QR code. " + message + " Try again or enter the code manually.", true);
    } finally {
      handlingScan = false;
      captureCameraButton.disabled = false;
      stopCameraButton.disabled = false;
    }
  });

  stopCameraButton.addEventListener("click", function () {
    stopCamera().catch(function (error) {
      setStatus(cameraStatus, "Could not stop the camera: " + error.message, true);
    });
  });
}());
