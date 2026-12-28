(function (global) {
  "use strict";

  /**
   * Intelligent OCR validation, candidate ranking, and safe correction suggestions.
   *
   * Safety guarantees:
   *  - Always preserves the exact original OCR text.
   *  - Never silently modifies numbers, codes, or IDs.
   *  - Never invents missing characters or words.
   *  - Ambiguity suggestions are strictly cross-checked against loaded workbook records.
   */

  const CONFUSABLE_MAP = {
    "0": ["O", "D", "Q"],
    "O": ["0"],
    "o": ["0"],
    "1": ["I", "l"],
    "I": ["1", "l"],
    "l": ["1", "I"],
    "i": ["1"],
    "2": ["Z"],
    "Z": ["2"],
    "z": ["2"],
    "5": ["S"],
    "S": ["5"],
    "s": ["5"],
    "6": ["G"],
    "G": ["6"],
    "8": ["B"],
    "B": ["8"]
  };

  function normalize(value) {
    return String(value == null ? "" : value).trim().toLocaleLowerCase();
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
    const source = String(text || "");
    const itemCodes = extractItemCodes(source);
    const rawCandidates = source.match(/[a-z0-9]+(?:[ \t]*[-–—][ \t]*[a-z0-9]+)*/gi) || [];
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

  function uniqueCodeMap(list, filterFn) {
    const map = new Map();
    (list || []).forEach(function (candidate) {
      if (!candidate) return;
      if (filterFn && !filterFn(candidate)) return;
      const key = normalize(candidate);
      if (!map.has(key)) map.set(key, candidate);
    });
    return map;
  }

  function pickPreferredUnmatchedCode(itemCodes, yPrefixedCodes, handwritingCandidates, allCandidates) {
    const itemY = uniqueCodeMap(itemCodes, function (c) { return /^y/i.test(c); });
    if (itemY.size === 1) return itemY.values().next().value;

    const itemAny = uniqueCodeMap(itemCodes);
    if (itemAny.size === 1) return itemAny.values().next().value;

    const yHyphen = uniqueCodeMap(yPrefixedCodes, function (c) { return c.includes("-"); });
    if (yHyphen.size === 1) return yHyphen.values().next().value;

    const hwY = uniqueCodeMap(handwritingCandidates, function (c) { return /^y/i.test(c); });
    if (hwY.size === 1) return hwY.values().next().value;

    const anyHyphen = uniqueCodeMap(allCandidates, function (c) { return /[0-9]/.test(c) && c.includes("-"); });
    if (anyHyphen.size === 1) return anyHyphen.values().next().value;

    const hwAny = uniqueCodeMap(handwritingCandidates);
    if (hwAny.size === 1) return hwAny.values().next().value;

    return "";
  }

  /**
   * Computes bounded Levenshtein edit distance (returns maxDist+1 early if exceeded).
   */
  function editDistance(a, b, maxDist) {
    const s = normalize(a);
    const t = normalize(b);
    if (s === t) return 0;
    const lenDiff = Math.abs(s.length - t.length);
    if (lenDiff > maxDist) return maxDist + 1;

    const prev = new Array(t.length + 1);
    const curr = new Array(t.length + 1);
    for (let j = 0; j <= t.length; j += 1) prev[j] = j;

    for (let i = 1; i <= s.length; i += 1) {
      curr[0] = i;
      let rowMin = curr[0];
      for (let j = 1; j <= t.length; j += 1) {
        const cost = s[i - 1] === t[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        if (curr[j] < rowMin) rowMin = curr[j];
      }
      if (rowMin > maxDist) return maxDist + 1;
      for (let j = 0; j <= t.length; j += 1) prev[j] = curr[j];
    }
    return prev[t.length];
  }

  function isConfusablePair(charA, charB) {
    if (normalize(charA) === normalize(charB)) return true;
    const opts = CONFUSABLE_MAP[charA];
    if (opts && opts.some(function (c) { return normalize(c) === normalize(charB); })) {
      return true;
    }
    const optsUp = CONFUSABLE_MAP[charA.toUpperCase()];
    return Boolean(optsUp && optsUp.some(function (c) { return normalize(c) === normalize(charB); }));
  }

  /**
   * Finds workbook codes that differ from an OCR candidate by only 1-2 visually confusable
   * characters (e.g. O vs 0, I vs 1, S vs 5, B vs 8). Never alters the code automatically.
   */
  function findWorkbookSuggestions(candidates, records, limit) {
    const maxResults = limit || 4;
    if (!records || !records.length) return [];

    const uniqueRecordCodes = new Map();
    records.forEach(function (r) {
      const k = normalize(r.code);
      if (k && !uniqueRecordCodes.has(k)) uniqueRecordCodes.set(k, r.code);
    });

    const seedCodes = Array.from(uniqueCodeMap(candidates, function (c) {
      return c.length >= 4 && /[0-9]/.test(c);
    }).values()).slice(0, 12);

    const suggestions = new Map();

    seedCodes.forEach(function (seed) {
      const seedNorm = normalize(seed);
      uniqueRecordCodes.forEach(function (actualCode, actualKey) {
        if (actualKey === seedNorm) return;
        const maxDist = seedNorm.length >= 8 ? 2 : 1;
        const dist = editDistance(seedNorm, actualKey, maxDist);
        if (dist > maxDist) return;

        // Check if differences are confusable OCR substitutions
        let confusableDiffs = 0;
        if (seedNorm.length === actualKey.length) {
          for (let i = 0; i < seedNorm.length; i += 1) {
            if (seedNorm[i] !== actualKey[i] && isConfusablePair(seed[i], actualCode[i])) {
              confusableDiffs += 1;
            }
          }
        }

        const score = confusableDiffs * 2 + (maxDist + 1 - dist);
        const existing = suggestions.get(actualKey);
        if (!existing || score > existing.score) {
          suggestions.set(actualKey, {
            code: actualCode,
            from: seed,
            distance: dist,
            confusableMatch: seedNorm.length === actualKey.length && confusableDiffs === dist,
            score: score
          });
        }
      });
    });

    return Array.from(suggestions.values())
      .sort(function (a, b) {
        if (b.confusableMatch !== a.confusableMatch) return b.confusableMatch ? 1 : -1;
        if (a.distance !== b.distance) return a.distance - b.distance;
        return b.score - a.score;
      })
      .slice(0, maxResults);
  }

  /**
   * Lists character positions inside a detected code that are commonly confused by OCR.
   */
  function findAmbiguousChars(code) {
    const value = String(code || "");
    const flagged = [];
    for (let i = 0; i < value.length; i += 1) {
      const ch = value[i];
      if (ch === "O" || ch === "o" || ch === "I" || ch === "l" || ch === "S" || ch === "B" || ch === "Z") {
        // Flag letters surrounded by digits (very common OCR misread in yarn codes)
        const prev = i > 0 ? value[i - 1] : "";
        const next = i < value.length - 1 ? value[i + 1] : "";
        if (/[0-9]/.test(prev) || /[0-9]/.test(next)) {
          flagged.push({
            index: i,
            char: ch,
            alternatives: CONFUSABLE_MAP[ch] || CONFUSABLE_MAP[ch.toUpperCase()] || []
          });
        }
      }
    }
    return flagged;
  }

  /**
   * Detects non-obvious recognition issues without silently altering the text.
   */
  function buildWarnings(params) {
    const warnings = [];
    const code = params.code || "";
    const confidence = params.confidence;
    const isMatched = Boolean(params.isMatched);
    const frameMetrics = params.frameMetrics;
    const isHandwritten = Boolean(params.isHandwritten);
    const ambiguous = params.ambiguousChars || [];

    if (frameMetrics) {
      if (frameMetrics.isTooDark) warnings.push("Low lighting detected — shadows may affect accuracy.");
      if (frameMetrics.isOverexposed) warnings.push("Glare or overexposure detected — tilt slightly away from light.");
      if (frameMetrics.isBlurry) warnings.push("Image appears slightly blurry — hold steady for sharper results.");
    }

    if (confidence != null && confidence > 0 && confidence < 65) {
      warnings.push("Low OCR confidence (" + Math.round(confidence) + "%). Please verify against the label.");
    }

    if (isHandwritten && !isMatched) {
      warnings.push("Handwritten text recognized — double-check digits and hyphens carefully.");
    }

    if (code && !isMatched && ambiguous.length) {
      const pairs = ambiguous.slice(0, 3).map(function (a) {
        return "'" + a.char + "' (could be " + a.alternatives.join("/") + ")";
      });
      warnings.push("Potentially confused character(s): " + pairs.join(", ") + ".");
    }

    if (code && !isMatched && /^y[0-9]+$/i.test(code) && code.length >= 6) {
      warnings.push("Code may be missing a suffix or hyphen — check the full label.");
    }

    return warnings;
  }

  function analyzeResult(options) {
    const opts = options || {};
    const originalText = String(opts.originalText || "").trim();
    const code = String(opts.code || "").trim();
    const candidates = opts.candidates || [];
    const records = opts.records || [];
    const isMatched = Boolean(opts.isMatched);
    const confidence = opts.confidence != null ? opts.confidence : null;
    const isHandwritten = Boolean(opts.isHandwritten);
    const frameMetrics = opts.frameMetrics || null;

    const ambiguousChars = findAmbiguousChars(code);
    const suggestions = isMatched
      ? []
      : findWorkbookSuggestions([code].concat(candidates), records, 4);
    const warnings = buildWarnings({
      code: code,
      confidence: confidence,
      isMatched: isMatched,
      frameMetrics: frameMetrics,
      isHandwritten: isHandwritten,
      ambiguousChars: ambiguousChars
    });

    const needsReview = !isMatched || (confidence != null && confidence < 75) || warnings.length > 0;

    return {
      originalText: originalText,
      code: code,
      isMatched: isMatched,
      isHandwritten: isHandwritten,
      confidence: confidence,
      ambiguousChars: ambiguousChars,
      suggestions: suggestions,
      warnings: warnings,
      needsReview: needsReview
    };
  }

  global.YarnOcrValidation = {
    extractItemCodes: extractItemCodes,
    findDetectedCodes: findDetectedCodes,
    pickPreferredUnmatchedCode: pickPreferredUnmatchedCode,
    findWorkbookSuggestions: findWorkbookSuggestions,
    findAmbiguousChars: findAmbiguousChars,
    analyzeResult: analyzeResult,
    editDistance: editDistance
  };
})(window);
