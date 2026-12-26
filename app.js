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
  const cameraPreview = document.getElementById("camera-preview");
  const capturedPhoto = document.getElementById("captured-photo");
  const lookupForm = document.getElementById("lookup-form");
  const codeInput = document.getElementById("code-input");
  const resultsPanel = document.getElementById("results-panel");
  const resultSummary = document.getElementById("result-summary");
  const resultList = document.getElementById("result-list");

  let workbook = null;
  let records = [];
  let cameraStream = null;
  let cameraStarting = false;
  let handlingCapture = false;
  let ocrWorker = null;
  let photoUrl = null;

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
    { sheet: "Yarn Required New", label: "Required for production", key: "yarnrequirednew", status: "required" },
    { sheet: "Yarn Not Required", label: "Not required for production", key: "yarnnotrequired", status: "not-required" },
    { sheet: "New Yarn Required", label: "New yarn for new production", key: "newyarnrequired", status: "required" }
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
      badge.className = "match-count match-count--" + record.category.status;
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

  function stopCamera() {
    if (!cameraStream) return;
    cameraStream.getTracks().forEach(function (track) { track.stop(); });
    cameraStream = null;
    cameraPreview.srcObject = null;
    reader.classList.remove("active");
    startCameraButton.hidden = false;
    captureCameraButton.hidden = true;
    stopCameraButton.hidden = true;
    setStatus(cameraStatus, "Camera is off.", false);
  }

  function captureFrame() {
    const video = cameraPreview;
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
        if (blob) resolve(blob);
        else reject(new Error("Could not capture the camera image."));
      }, "image/png");
    });
  }

  function clearPhoto() {
    capturedPhoto.hidden = true;
    capturedPhoto.removeAttribute("src");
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
    startCameraButton.textContent = "Start camera";
    setStatus(cameraStatus, "Starting camera…", false);
    reader.classList.add("active");
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      cameraPreview.srcObject = cameraStream;
      await cameraPreview.play();
      startCameraButton.hidden = true;
      captureCameraButton.hidden = false;
      stopCameraButton.hidden = false;
      setStatus(cameraStatus, "Center the printed yarn code, then tap Take photo. Video is not recorded.", false);
    } catch (error) {
      stopCamera();
      reader.classList.remove("active");
      setStatus(cameraStatus, "Could not start the camera. Allow camera access in your browser settings and try again. " + error.message, true);
    } finally {
      cameraStarting = false;
      startCameraButton.disabled = false;
    }
  });

  captureCameraButton.addEventListener("click", async function () {
    if (handlingCapture || !cameraStream) return;
    if (!workbook || !records.length) {
      setStatus(fileStatus, "Load a workbook containing yarn codes before capturing.", true);
      return;
    }
    if (!window.Tesseract) {
      setStatus(cameraStatus, "Text recognition did not load. Check your internet connection and reload the app.", true);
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
      const image = await captureFrame();
      stopCamera();
      photoUrl = URL.createObjectURL(image);
      capturedPhoto.src = photoUrl;
      capturedPhoto.hidden = false;
      cameraPreview.hidden = true;
      reader.classList.add("active");
      startCameraButton.textContent = "Retake photo";
      setStatus(cameraStatus, "Reading text from the photo… The first capture may take longer while text recognition loads.", false);
      if (!ocrWorker) ocrWorker = await Tesseract.createWorker("eng");
      const result = await ocrWorker.recognize(image);
      const candidates = findDetectedCodes(result.data.text);
      const detected = new Set(candidates.map(normalize));
      const matches = new Map();
      records.forEach(function (record) {
        const key = normalize(record.code);
        if (detected.has(key)) matches.set(key, record.code);
      });

      if (matches.size > 1) {
        setStatus(cameraStatus, "More than one workbook code was detected: " + Array.from(matches.values()).join(", ") + ". Retake the photo with one code or enter it manually.", true);
        return;
      }

      const possibleCodes = candidates.filter(function (candidate) {
        return /[0-9]/.test(candidate) && candidate.includes("-");
      });
      const uniquePossibleCodes = Array.from(new Set(possibleCodes.map(normalize)));
      const code = matches.size === 1 ? matches.values().next().value :
        (uniquePossibleCodes.length === 1 ? possibleCodes[0] : "");
      if (!code) {
        setStatus(cameraStatus, "No unique yarn code was found. Move closer, improve lighting, and retake the photo, or enter the code manually.", true);
        return;
      }

      codeInput.value = code;
      lookup(code);
      if (matches.size) {
        setStatus(cameraStatus, "Printed code detected. Check it against the label.", false);
      } else {
        setStatus(cameraStatus, "Detected code not found in the workbook. Check the text and retake the photo or edit it manually.", true);
      }
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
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
}());
