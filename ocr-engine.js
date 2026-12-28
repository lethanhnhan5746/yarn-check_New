(function (global) {
  "use strict";

  /**
   * Modular OCR engine manager with pluggable backends:
   *  1. Local Printed OCR: Tesseract.js v5 (English fast mode + Vietnamese eng+vie mode)
   *  2. Local Handwriting AI: Hugging Face TrOCR (smart line detection + multi-variant preprocessing)
   *  3. Optional Cloud Proxy OCR: Google Cloud Vision / Azure AI Vision / PaddleOCR / AI Vision
   *     (API keys remain strictly on the backend proxy — NEVER in browser code.)
   */

  const OCR_CONFIG_STORAGE_KEY = "yarn-check-ocr-config";
  const tesseractWorkers = new Map();
  let handwritingPipelines = new Map();

  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error("Could not convert canvas to image blob."));
      }, type || "image/png", quality);
    });
  }

  function canvasToDataUrl(canvas, type, quality) {
    return canvas.toDataURL(type || "image/jpeg", quality || 0.9);
  }

  function normalize(value) {
    return String(value == null ? "" : value).trim().toLocaleLowerCase();
  }

  function getStoredConfig() {
    let saved = {};
    try {
      const raw = localStorage.getItem(OCR_CONFIG_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw) || {};
    } catch (e) {
      saved = {};
    }
    const cloudCfg = (global.YARN_CHECK_CLOUD_CONFIG && global.YARN_CHECK_CLOUD_CONFIG.ocr) || {};
    return {
      mode: saved.mode || cloudCfg.mode || "auto",
      lang: saved.lang || cloudCfg.lang || "eng",
      autoCapture: saved.autoCapture != null ? Boolean(saved.autoCapture) : true,
      handwritingModel: saved.handwritingModel || cloudCfg.handwritingModel || "Xenova/trocr-small-handwritten",
      cloudProxyUrl: saved.cloudProxyUrl || cloudCfg.proxyUrl || "",
      cloudProvider: saved.cloudProvider || cloudCfg.provider || "google-vision",
      cloudTimeoutMs: Number(saved.cloudTimeoutMs || cloudCfg.timeoutMs || 15000)
    };
  }

  function saveConfig(partial) {
    const next = Object.assign({}, getStoredConfig(), partial || {});
    try {
      localStorage.setItem(OCR_CONFIG_STORAGE_KEY, JSON.stringify(next));
    } catch (e) {
      // Ignore storage quota errors
    }
    return next;
  }

  async function getTesseractWorker(lang) {
    if (!global.Tesseract) {
      throw new Error("Tesseract OCR library did not load.");
    }
    const targetLang = lang === "eng+vie" ? "eng+vie" : "eng";
    if (tesseractWorkers.has(targetLang)) {
      return tesseractWorkers.get(targetLang);
    }
    const worker = await global.Tesseract.createWorker(targetLang);
    tesseractWorkers.set(targetLang, worker);
    return worker;
  }

  async function runTesseract(canvas, options) {
    const opts = options || {};
    const lang = opts.lang || "eng";
    const psm = opts.psm || "6"; // 6 = uniform block, 11 = sparse text, 7 = single line
    const started = performance.now();
    const worker = await getTesseractWorker(lang);

    try {
      if (typeof worker.setParameters === "function") {
        await worker.setParameters({
          tessedit_pageseg_mode: String(psm),
          preserve_interword_spaces: "1"
        });
      }
    } catch (e) {
      // Ignore optional parameter failures on older workers
    }

    const result = await worker.recognize(canvas);
    const data = result && result.data ? result.data : {};
    const words = Array.isArray(data.words)
      ? data.words
          .filter(function (w) { return w && w.text && w.text.trim(); })
          .map(function (w) {
            return {
              text: w.text.trim(),
              confidence: Number(w.confidence || 0),
              bbox: w.bbox || null
            };
          })
      : [];

    const avgConf = data.confidence != null
      ? Number(data.confidence)
      : (words.length
          ? words.reduce(function (s, w) { return s + w.confidence; }, 0) / words.length
          : 0);

    return {
      engine: "tesseract",
      engineLabel: lang === "eng+vie" ? "Tesseract (EN+VI)" : "Tesseract (EN)",
      sourceType: "printed",
      text: String(data.text || "").trim(),
      confidence: Math.round(avgConf),
      words: words,
      durationMs: Math.round(performance.now() - started)
    };
  }

  async function getHandwritingPipeline(modelId, onStatus) {
    const targetModel = modelId || "Xenova/trocr-small-handwritten";
    if (handwritingPipelines.has(targetModel)) {
      return handwritingPipelines.get(targetModel);
    }
    if (onStatus) {
      const sizeHint = targetModel.includes("base") ? "~120 MB" : "~64 MB";
      onStatus("Loading handwriting AI model (" + sizeHint + ", first use only)…");
    }
    const transformers = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1");
    const pipe = await transformers.pipeline("image-to-text", targetModel, { dtype: "q8" });
    handwritingPipelines.set(targetModel, pipe);
    return pipe;
  }

  async function runHandwritingOnCanvas(canvas, options) {
    const opts = options || {};
    const modelId = opts.modelId || "Xenova/trocr-small-handwritten";
    const started = performance.now();
    const pipe = await getHandwritingPipeline(modelId, opts.onStatus);
    const blob = await canvasToBlob(canvas, "image/png");
    const output = await pipe(blob, { max_new_tokens: opts.maxNewTokens || 64 });
    const text = output && output[0] && output[0].generated_text ? String(output[0].generated_text).trim() : "";
    return {
      engine: "trocr",
      engineLabel: modelId.includes("base") ? "TrOCR Base (Handwriting)" : "TrOCR Small (Handwriting)",
      sourceType: "handwritten",
      text: text,
      confidence: null,
      words: [],
      durationMs: Math.round(performance.now() - started)
    };
  }

  /**
   * Calls an optional backend proxy for cloud OCR/handwriting AI (e.g., Google Cloud Vision,
   * Azure AI Vision, PaddleOCR, or Gemini/OpenAI Vision).
   * Expected JSON response from proxy:
   *  { text: "...", confidence: 0-100, sourceType: "printed"|"handwritten"|"mixed", provider: "...", words?: [...] }
   */
  async function runCloudProxy(canvas, options) {
    const opts = options || {};
    const cfg = getStoredConfig();
    const proxyUrl = opts.proxyUrl || cfg.cloudProxyUrl;
    if (!proxyUrl) {
      throw new Error("Cloud OCR proxy URL is not configured.");
    }
    if (!/^https?:\/\//i.test(proxyUrl) && !proxyUrl.startsWith("/")) {
      throw new Error("Cloud OCR proxy URL must start with http(s):// or /.");
    }

    const started = performance.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(function () {
      controller.abort();
    }, opts.timeoutMs || cfg.cloudTimeoutMs || 15000);

    try {
      const response = await fetch(proxyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          image: canvasToDataUrl(canvas, "image/jpeg", 0.9),
          provider: opts.provider || cfg.cloudProvider || "google-vision",
          language: opts.lang || cfg.lang || "eng",
          mode: opts.mode || "auto"
        })
      });
      if (!response.ok) {
        let errText = "";
        try {
          errText = await response.text();
        } catch (e) {
          errText = "";
        }
        throw new Error("Cloud OCR HTTP " + response.status + (errText ? ": " + errText.slice(0, 140) : ""));
      }
      const payload = await response.json();
      const text = String(payload && payload.text != null ? payload.text : "").trim();
      return {
        engine: "cloud",
        engineLabel: "Cloud AI (" + (payload.provider || opts.provider || cfg.cloudProvider || "proxy") + ")",
        sourceType: payload.sourceType || "mixed",
        text: text,
        confidence: payload.confidence != null ? Math.round(Number(payload.confidence)) : null,
        words: Array.isArray(payload.words) ? payload.words : [],
        durationMs: Math.round(performance.now() - started)
      };
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw new Error("Cloud OCR timed out. Check network connection or try local scan.");
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Smart orchestration pipeline combining preprocessing, orientation recovery,
   * printed OCR, optional cloud AI, and multi-variant handwriting AI.
   */
  async function recognize(photoCanvas, options) {
    const opts = options || {};
    const prep = global.YarnOcrPreprocess;
    const val = global.YarnOcrValidation;
    if (!prep || !val) {
      throw new Error("OCR helper modules are missing.");
    }

    const cfg = getStoredConfig();
    const mode = opts.mode || cfg.mode || "auto";
    const lang = opts.lang || cfg.lang || "eng";
    const records = opts.records || [];
    const onStatus = typeof opts.onStatus === "function" ? opts.onStatus : function () {};
    const totalStart = performance.now();

    const candidates = [];
    const itemCandidates = [];
    const yPrefixedCandidates = [];
    const handwritingCandidates = [];
    const rawRuns = [];
    const errors = [];
    let bestConfidence = null;
    let winningEngineLabel = "";
    let winningSourceType = "printed";
    let usedOrientation = 0;
    let correctedCanvas = null;

    function addText(text, joinCharacters, runMeta) {
      if (runMeta) rawRuns.push(runMeta);
      const safeText = String(text || "");
      const extracted = val.findDetectedCodes(safeText);
      itemCandidates.push.apply(itemCandidates, extracted.itemCodes);
      yPrefixedCandidates.push.apply(yPrefixedCandidates, extracted.yPrefixed);
      candidates.push.apply(candidates, extracted.all);
      if (joinCharacters) {
        const joined = safeText.trim().replace(/\s+/g, "").replace(/[–—]/g, "-");
        if (/^[a-z0-9-]+$/i.test(joined) && /[0-9]/.test(joined)) {
          handwritingCandidates.push(joined);
          candidates.push(joined);
          if (/^y/i.test(joined)) yPrefixedCandidates.push(joined);
        }
      }
      if (runMeta && runMeta.confidence != null) {
        if (bestConfidence == null || runMeta.confidence > bestConfidence) {
          bestConfidence = runMeta.confidence;
        }
      }
    }

    function workbookMatches(sourceList) {
      const list = sourceList || candidates;
      const detected = new Set(list.map(normalize));
      const found = new Map();
      records.forEach(function (record) {
        const key = normalize(record.code);
        if (detected.has(key)) found.set(key, record.code);
      });
      return found;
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

    function markWinner(run, orientation, rotatedSource) {
      winningEngineLabel = run.engineLabel;
      winningSourceType = run.sourceType;
      usedOrientation = orientation || 0;
      if (orientation && rotatedSource) correctedCanvas = rotatedSource;
    }

    // 1. Measure frame quality & apply gentle deskew if tilted
    const frameMetrics = prep.computeFrameMetrics(photoCanvas);
    let workingPhoto = photoCanvas;
    try {
      const skew = prep.estimateSkewAngle(photoCanvas);
      if (Math.abs(skew) >= 1.5) {
        workingPhoto = prep.deskewCanvas(photoCanvas, -skew);
      }
    } catch (e) {
      // Keep original frame if skew estimation fails
    }

    let matches = new Map();
    let rotated180 = null;

    // 2. Cloud AI OCR (when explicitly requested or configured in auto mode as handwriting/high-accuracy boost)
    const shouldTryCloudFirst = (mode === "cloud") && Boolean(cfg.cloudProxyUrl);
    if (shouldTryCloudFirst) {
      onStatus("Analyzing image with Cloud AI OCR…");
      try {
        const cloudRun = await runCloudProxy(workingPhoto, {
          provider: cfg.cloudProvider,
          lang: lang,
          mode: mode
        });
        addText(cloudRun.text, cloudRun.sourceType === "handwritten", cloudRun);
        matches = findPriorityMatches();
        markWinner(cloudRun, 0, null);
      } catch (error) {
        errors.push("Cloud OCR failed: " + (error && error.message ? error.message : String(error)));
      }
    }

    // 3. Local Printed OCR (Tesseract) — skipped only when user explicitly picked handwriting-only
    if (!matches.size && mode !== "handwriting") {
      try {
        onStatus(lang === "eng+vie" ? "Reading printed text (EN+VI)…" : "Reading printed text…");
        const printedPreset = lang === "eng+vie" ? "vietnamese" : "printed-fast";
        const normalPrepared = prep.preprocessForOcr(workingPhoto, printedPreset);
        const normalRun = await runTesseract(normalPrepared, { lang: lang, psm: "6" });
        addText(normalRun.text, false, normalRun);
        matches = findPriorityMatches();
        if (matches.size) {
          markWinner(normalRun, 0, null);
        }

        // High-contrast adaptive threshold pass for glare/shadows/faint print
        if (!matches.size) {
          onStatus("Retrying with adaptive contrast…");
          const threshPrepared = prep.preprocessForOcr(workingPhoto, "printed-threshold");
          const threshRun = await runTesseract(threshPrepared, { lang: lang, psm: "11" });
          addText(threshRun.text, false, threshRun);
          matches = findPriorityMatches();
          if (matches.size) {
            markWinner(threshRun, 0, null);
          }
        }

        // Orientation recovery: 180 deg reversed label fallback
        if (!matches.size) {
          onStatus("Checking reversed label orientation (180°)…");
          rotated180 = prep.rotateCanvas180(workingPhoto);
          const revPrepared = prep.preprocessForOcr(rotated180, printedPreset);
          const revRun = await runTesseract(revPrepared, { lang: lang, psm: "6" });
          addText(revRun.text, false, revRun);
          matches = findPriorityMatches();
          if (matches.size) {
            markWinner(revRun, 180, rotated180);
          }
        }

        // Sideways check (90 deg / 270 deg) only if still unmatched
        if (!matches.size && mode === "auto") {
          const angles = [90, 270];
          for (let i = 0; i < angles.length; i += 1) {
            const angle = angles[i];
            onStatus("Checking rotated label (" + angle + "°)…");
            const rotated = prep.rotateCanvas(workingPhoto, angle);
            const rotPrepared = prep.preprocessForOcr(rotated, "printed-fast");
            const rotRun = await runTesseract(rotPrepared, { lang: lang, psm: "6" });
            addText(rotRun.text, false, rotRun);
            matches = findPriorityMatches();
            if (matches.size) {
              markWinner(rotRun, angle, rotated);
              break;
            }
          }
        }
      } catch (error) {
        errors.push("Printed OCR failed: " + (error && error.message ? error.message : String(error)));
      }
    }

    // 4. Optional Cloud AI fallback in auto/handwriting mode when local printed didn't match
    if (!matches.size && mode !== "printed" && mode !== "cloud" && cfg.cloudProxyUrl) {
      onStatus("Trying Cloud AI for difficult/handwritten text…");
      try {
        const cloudFallback = await runCloudProxy(workingPhoto, {
          provider: cfg.cloudProvider,
          lang: lang,
          mode: mode === "handwriting" ? "handwriting" : "auto"
        });
        addText(cloudFallback.text, true, cloudFallback);
        matches = findPriorityMatches();
        if (matches.size || !winningEngineLabel) {
          markWinner(cloudFallback, 0, null);
        }
      } catch (error) {
        errors.push("Cloud fallback failed: " + (error && error.message ? error.message : String(error)));
      }
    }

    // 5. Local Handwriting AI (TrOCR) with smart ink-line detection & multi-variant preprocessing
    if (!matches.size && mode !== "printed") {
      try {
        const lineBoxes = prep.detectTextLines(workingPhoto, 2);
        const crops = lineBoxes.map(function (box) {
          return prep.cropCanvas(workingPhoto, box);
        });
        // Always include center strip fallback if line detector missed or returned 1 box
        if (!crops.length) {
          crops.push(prep.centerLineCrop(workingPhoto));
        }

        const hwVariants = ["handwriting", "handwriting-bold"];
        for (let c = 0; c < crops.length && !matches.size; c += 1) {
          for (let v = 0; v < hwVariants.length && !matches.size; v += 1) {
            const variant = hwVariants[v];
            onStatus(
              v === 0
                ? "Recognizing handwriting (line " + (c + 1) + "/" + crops.length + ")…"
                : "Retrying handwriting with enhanced ink contrast…"
            );
            const preparedLine = prep.preprocessForOcr(crops[c], variant);
            const hwRun = await runHandwritingOnCanvas(preparedLine, {
              modelId: cfg.handwritingModel,
              onStatus: onStatus
            });
            addText(hwRun.text, true, hwRun);
            matches = findPriorityMatches();
            if (matches.size || (!winningEngineLabel && hwRun.text)) {
              markWinner(hwRun, 0, null);
            }
          }
        }

        // Reversed (180 deg) handwriting fallback
        if (!matches.size) {
          onStatus("Checking reversed handwriting orientation…");
          if (!rotated180) rotated180 = prep.rotateCanvas180(workingPhoto);
          const revLines = prep.detectTextLines(rotated180, 1);
          const revCrop = revLines.length ? prep.cropCanvas(rotated180, revLines[0]) : prep.centerLineCrop(rotated180);
          const revPrep = prep.preprocessForOcr(revCrop, "handwriting");
          const revHwRun = await runHandwritingOnCanvas(revPrep, {
            modelId: cfg.handwritingModel,
            onStatus: onStatus
          });
          addText(revHwRun.text, true, revHwRun);
          matches = findPriorityMatches();
          if (matches.size) {
            markWinner(revHwRun, 180, rotated180);
          }
        }
      } catch (error) {
        errors.push("Handwriting recognition failed: " + (error && error.message ? error.message : String(error)));
      }
    }

    const totalDurationMs = Math.round(performance.now() - totalStart);
    const originalText = rawRuns
      .map(function (r) { return r.text; })
      .filter(Boolean)
      .filter(function (value, idx, arr) { return arr.indexOf(value) === idx; })
      .join(" | ");

    const bestCode = matches.size === 1
      ? matches.values().next().value
      : val.pickPreferredUnmatchedCode(itemCandidates, yPrefixedCandidates, handwritingCandidates, candidates);

    const analysis = val.analyzeResult({
      originalText: originalText,
      code: bestCode,
      candidates: candidates,
      records: records,
      isMatched: matches.size === 1,
      confidence: winningSourceType === "handwritten" ? null : bestConfidence,
      isHandwritten: winningSourceType === "handwritten",
      frameMetrics: frameMetrics
    });

    return {
      code: bestCode,
      matches: matches,
      errors: errors,
      engineLabel: winningEngineLabel || "No match",
      sourceType: winningSourceType,
      orientation: usedOrientation,
      correctedCanvas: correctedCanvas,
      durationMs: totalDurationMs,
      frameMetrics: frameMetrics,
      rawRuns: rawRuns,
      analysis: analysis
    };
  }

  global.YarnOcrEngine = {
    getConfig: getStoredConfig,
    saveConfig: saveConfig,
    runTesseract: runTesseract,
    runHandwritingOnCanvas: runHandwritingOnCanvas,
    runCloudProxy: runCloudProxy,
    recognize: recognize
  };
})(window);
