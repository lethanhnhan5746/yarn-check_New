(function (global) {
  "use strict";

  /**
   * Image preprocessing, document detection, and frame quality analysis for OCR.
   * Pure browser Canvas 2D implementation (zero external dependencies, fast on mobile).
   */

  function createCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    return canvas;
  }

  function cloneCanvas(source) {
    const canvas = createCanvas(source.width, source.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create 2D canvas context.");
    ctx.drawImage(source, 0, 0);
    return canvas;
  }

  function scaleCanvas(source, options) {
    const opts = options || {};
    const minWidth = opts.minWidth || 0;
    const maxWidth = opts.maxWidth || 1800;
    const maxScale = opts.maxScale || 3;
    let scale = 1;
    if (minWidth > 0 && source.width < minWidth) {
      scale = Math.min(maxScale, minWidth / Math.max(1, source.width));
    }
    if (source.width * scale > maxWidth) {
      scale = maxWidth / Math.max(1, source.width);
    }
    const targetW = Math.max(1, Math.round(source.width * scale));
    const targetH = Math.max(1, Math.round(source.height * scale));
    const canvas = createCanvas(targetW, targetH);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare scaled canvas.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, targetW, targetH);
    return canvas;
  }

  function rotateCanvas(source, degrees) {
    const norm = ((degrees % 360) + 360) % 360;
    if (norm === 0) return cloneCanvas(source);
    const swap = norm === 90 || norm === 270;
    const canvas = createCanvas(swap ? source.height : source.width, swap ? source.width : source.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not rotate image.");
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((norm * Math.PI) / 180);
    ctx.drawImage(source, -source.width / 2, -source.height / 2);
    return canvas;
  }

  function rotateCanvas180(source) {
    return rotateCanvas(source, 180);
  }

  function toGrayscaleArray(imageData) {
    const pixels = imageData.data;
    const len = imageData.width * imageData.height;
    const gray = new Uint8Array(len);
    for (let i = 0, p = 0; i < len; i += 1, p += 4) {
      gray[i] = Math.round(0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]);
    }
    return gray;
  }

  function writeGrayscaleToImageData(gray, imageData) {
    const pixels = imageData.data;
    const len = gray.length;
    for (let i = 0, p = 0; i < len; i += 1, p += 4) {
      const v = gray[i];
      pixels[p] = v;
      pixels[p + 1] = v;
      pixels[p + 2] = v;
      pixels[p + 3] = 255;
    }
  }

  function buildIntegralImage(gray, width, height) {
    const stride = width + 1;
    const integral = new Float64Array(stride * (height + 1));
    for (let y = 0; y < height; y += 1) {
      let rowSum = 0;
      const rowOffset = y * width;
      const iRow = (y + 1) * stride;
      const iPrev = y * stride;
      for (let x = 0; x < width; x += 1) {
        rowSum += gray[rowOffset + x];
        integral[iRow + x + 1] = integral[iPrev + x + 1] + rowSum;
      }
    }
    return integral;
  }

  function rectSum(integral, stride, x0, y0, x1, y1) {
    return (
      integral[(y1 + 1) * stride + (x1 + 1)] -
      integral[y0 * stride + (x1 + 1)] -
      integral[(y1 + 1) * stride + x0] +
      integral[y0 * stride + x0]
    );
  }

  /**
   * Divides grayscale image by a wide local mean to neutralize uneven warehouse lighting,
   * shadows, and glare gradients while keeping ink crisp.
   */
  function flattenIllumination(gray, width, height, radiusRatio) {
    const radius = Math.max(8, Math.round(Math.min(width, height) * (radiusRatio || 0.08)));
    const integral = buildIntegralImage(gray, width, height);
    const stride = width + 1;
    const out = new Uint8Array(gray.length);

    for (let y = 0; y < height; y += 1) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      const rowOffset = y * width;
      for (let x = 0; x < width; x += 1) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(width - 1, x + radius);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const localMean = rectSum(integral, stride, x0, y0, x1, y1) / area;
        const normalized = localMean > 8 ? (gray[rowOffset + x] / localMean) * 215 : gray[rowOffset + x];
        out[rowOffset + x] = Math.max(0, Math.min(255, Math.round(normalized)));
      }
    }
    return out;
  }

  function stretchContrast(gray, lowClipRatio, highClipRatio) {
    const hist = new Uint32Array(256);
    const len = gray.length;
    for (let i = 0; i < len; i += 1) hist[gray[i]] += 1;

    const lowCut = Math.floor(len * (lowClipRatio != null ? lowClipRatio : 0.02));
    const highCut = Math.floor(len * (highClipRatio != null ? highClipRatio : 0.02));
    let low = 0;
    let high = 255;
    let acc = 0;
    while (low < 255 && acc + hist[low] <= lowCut) {
      acc += hist[low];
      low += 1;
    }
    acc = 0;
    while (high > low && acc + hist[high] <= highCut) {
      acc += hist[high];
      high -= 1;
    }
    if (high <= low + 5) return gray.slice();

    const out = new Uint8Array(len);
    const scale = 255 / (high - low);
    for (let i = 0; i < len; i += 1) {
      out[i] = Math.max(0, Math.min(255, Math.round((gray[i] - low) * scale)));
    }
    return out;
  }

  /**
   * 3x3 median filter to suppress camera grain and faint paper texture without blurring strokes.
   */
  function medianDenoise3x3(gray, width, height) {
    const out = new Uint8Array(gray.length);
    const windowBuf = new Uint8Array(9);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
          out[y * width + x] = gray[y * width + x];
          continue;
        }
        let k = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          const row = (y + dy) * width;
          for (let dx = -1; dx <= 1; dx += 1) {
            windowBuf[k] = gray[row + x + dx];
            k += 1;
          }
        }
        // Partial insertion sort for median (index 4)
        for (let i = 1; i < 9; i += 1) {
          const val = windowBuf[i];
          let j = i - 1;
          while (j >= 0 && windowBuf[j] > val) {
            windowBuf[j + 1] = windowBuf[j];
            j -= 1;
          }
          windowBuf[j + 1] = val;
        }
        out[y * width + x] = windowBuf[4];
      }
    }
    return out;
  }

  /**
   * Fast unsharp mask using 3x3 box blur approximation.
   */
  function unsharpMask(gray, width, height, amount) {
    const strength = amount != null ? amount : 0.7;
    const out = new Uint8Array(gray.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = y * width + x;
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
          out[idx] = gray[idx];
          continue;
        }
        const blur =
          (gray[idx - width - 1] + gray[idx - width] + gray[idx - width + 1] +
            gray[idx - 1] + gray[idx] + gray[idx + 1] +
            gray[idx + width - 1] + gray[idx + width] + gray[idx + width + 1]) / 9;
        const val = gray[idx] + strength * (gray[idx] - blur);
        out[idx] = Math.max(0, Math.min(255, Math.round(val)));
      }
    }
    return out;
  }

  /**
   * Bradley integral-image adaptive thresholding.
   * Performs well on both printed labels and faint pen/pencil handwriting under shadows.
   */
  function adaptiveThreshold(gray, width, height, windowRatio, biasPercent) {
    const radius = Math.max(7, Math.round(Math.min(width, height) * (windowRatio || 0.045)));
    const t = (biasPercent != null ? biasPercent : 14) / 100;
    const integral = buildIntegralImage(gray, width, height);
    const stride = width + 1;
    const out = new Uint8Array(gray.length);

    for (let y = 0; y < height; y += 1) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      const rowOffset = y * width;
      for (let x = 0; x < width; x += 1) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(width - 1, x + radius);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum = rectSum(integral, stride, x0, y0, x1, y1);
        const val = gray[rowOffset + x] * area < sum * (1 - t) ? 0 : 255;
        out[rowOffset + x] = val;
      }
    }
    return out;
  }

  /**
   * Slightly thickens dark ink strokes (3x3 erosion on white-background text).
   * Helps faint pencil/pen handwriting survive downsampling for TrOCR.
   */
  function thickenInk(binaryGray, width, height) {
    const out = new Uint8Array(binaryGray.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let minVal = binaryGray[y * width + x];
        if (x > 0 && y > 0 && x < width - 1 && y < height - 1) {
          minVal = Math.min(
            minVal,
            binaryGray[(y - 1) * width + x],
            binaryGray[(y + 1) * width + x],
            binaryGray[y * width + (x - 1)],
            binaryGray[y * width + (x + 1)]
          );
        }
        out[y * width + x] = minVal;
      }
    }
    return out;
  }

  /**
   * Adds a clean white quiet border around the image (improves Tesseract & TrOCR accuracy).
   */
  function addBorder(source, padRatio, color) {
    const pad = Math.max(10, Math.round(Math.min(source.width, source.height) * (padRatio || 0.04)));
    const canvas = createCanvas(source.width + pad * 2, source.height + pad * 2);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = color || "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, pad, pad);
    return canvas;
  }

  /**
   * Fast horizontal projection analysis to estimate dominant skew angle in [-12, +12] degrees.
   * Returns 0 if the image is too sparse or already level.
   */
  function estimateSkewAngle(source) {
    const work = scaleCanvas(source, { maxWidth: 260 });
    const ctx = work.getContext("2d");
    const img = ctx.getImageData(0, 0, work.width, work.height);
    const gray = adaptiveThreshold(toGrayscaleArray(img), work.width, work.height, 0.06, 15);
    const w = work.width;
    const h = work.height;

    const points = [];
    for (let y = 0; y < h; y += 2) {
      const row = y * w;
      for (let x = 0; x < w; x += 2) {
        if (gray[row + x] === 0) points.push(x - w / 2, y - h / 2);
      }
    }
    if (points.length < 120) return 0;

    let bestAngle = 0;
    let bestScore = -1;
    const bins = new Float32Array(h + 60);

    for (let deg = -12; deg <= 12; deg += 1.5) {
      const rad = (deg * Math.PI) / 180;
      const sin = Math.sin(rad);
      const cos = Math.cos(rad);
      bins.fill(0);
      for (let i = 0; i < points.length; i += 2) {
        const py = Math.round(points[i] * sin + points[i + 1] * cos + h / 2 + 30);
        if (py >= 0 && py < bins.length) bins[py] += 1;
      }
      let score = 0;
      for (let b = 1; b < bins.length; b += 1) {
        const diff = bins[b] - bins[b - 1];
        score += diff * diff;
      }
      if (score > bestScore) {
        bestScore = score;
        bestAngle = deg;
      }
    }
    return Math.abs(bestAngle) >= 1.5 ? bestAngle : 0;
  }

  function deskewCanvas(source, angleDeg) {
    if (!angleDeg || Math.abs(angleDeg) < 1) return cloneCanvas(source);
    const rad = (angleDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const newW = Math.ceil(source.width * cos + source.height * sin);
    const newH = Math.ceil(source.width * sin + source.height * cos);
    const canvas = createCanvas(newW, newH);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, newW, newH);
    ctx.translate(newW / 2, newH / 2);
    ctx.rotate(rad);
    ctx.drawImage(source, -source.width / 2, -source.height / 2);
    return canvas;
  }

  /**
   * Detects active horizontal text bands using adaptive ink projection.
   * Much more accurate than blindly cropping y=0.28..0.72!
   */
  function detectTextLines(source, maxLines) {
    const limit = maxLines || 4;
    const work = scaleCanvas(source, { maxWidth: 400 });
    const w = work.width;
    const h = work.height;
    const ctx = work.getContext("2d");
    const img = ctx.getImageData(0, 0, w, h);
    const gray = flattenIllumination(toGrayscaleArray(img), w, h, 0.08);
    const bin = adaptiveThreshold(gray, w, h, 0.05, 16);

    const rowCounts = new Float32Array(h);
    let maxRow = 0;
    for (let y = 0; y < h; y += 1) {
      let count = 0;
      const rowOffset = y * w;
      for (let x = 0; x < w; x += 1) {
        if (bin[rowOffset + x] === 0) count += 1;
      }
      rowCounts[y] = count / w;
      if (rowCounts[y] > maxRow) maxRow = rowCounts[y];
    }

    if (maxRow < 0.015) return [];

    // Smooth row density slightly to bridge small gaps inside letters
    const smooth = new Float32Array(h);
    for (let y = 0; y < h; y += 1) {
      let s = 0;
      let n = 0;
      for (let dy = -2; dy <= 2; dy += 1) {
        const yy = y + dy;
        if (yy >= 0 && yy < h) {
          s += rowCounts[yy];
          n += 1;
        }
      }
      smooth[y] = s / n;
    }

    const threshold = Math.max(0.012, maxRow * 0.18);
    const bands = [];
    let start = -1;
    let bandEnergy = 0;

    for (let y = 0; y < h; y += 1) {
      if (smooth[y] >= threshold) {
        if (start < 0) {
          start = y;
          bandEnergy = 0;
        }
        bandEnergy += smooth[y];
      } else if (start >= 0) {
        const bandH = y - start;
        if (bandH >= Math.max(6, Math.round(h * 0.045))) {
          bands.push({ y0: start, y1: y, height: bandH, energy: bandEnergy });
        }
        start = -1;
      }
    }
    if (start >= 0) {
      const bandH = h - start;
      if (bandH >= Math.max(6, Math.round(h * 0.045))) {
        bands.push({ y0: start, y1: h, height: bandH, energy: bandEnergy });
      }
    }

    // Ignore full-height background blocks
    const filtered = bands.filter(function (b) {
      return b.height < h * 0.9;
    });

    const selected = (filtered.length ? filtered : bands)
      .sort(function (a, b) { return b.energy - a.energy; })
      .slice(0, limit);

    const scaleX = source.width / w;
    const scaleY = source.height / h;

    return selected.map(function (b) {
      // Find tight horizontal ink bounds for this band
      let minX = w;
      let maxX = 0;
      for (let y = b.y0; y < b.y1; y += 1) {
        const rowOffset = y * w;
        for (let x = 0; x < w; x += 1) {
          if (bin[rowOffset + x] === 0) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      const padY = Math.max(6, Math.round(b.height * 0.25));
      const padX = Math.max(10, Math.round((maxX - minX) * 0.06));
      const sx = Math.max(0, Math.floor((minX < maxX ? minX - padX : 0) * scaleX));
      const sy = Math.max(0, Math.floor((b.y0 - padY) * scaleY));
      const ex = Math.min(source.width, Math.ceil((minX < maxX ? maxX + padX : w) * scaleX));
      const ey = Math.min(source.height, Math.ceil((b.y1 + padY) * scaleY));
      return {
        x: sx,
        y: sy,
        width: Math.max(1, ex - sx),
        height: Math.max(1, ey - sy),
        energy: b.energy
      };
    });
  }

  function cropCanvas(source, box) {
    const x = Math.max(0, Math.min(source.width - 1, Math.round(box.x)));
    const y = Math.max(0, Math.min(source.height - 1, Math.round(box.y)));
    const w = Math.max(1, Math.min(source.width - x, Math.round(box.width)));
    const h = Math.max(1, Math.min(source.height - y, Math.round(box.height)));
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(source, x, y, w, h, 0, 0, w, h);
    return canvas;
  }

  /**
   * Crops outer blank margins around detected dark ink strokes.
   */
  function autoCropTextRegion(source, padRatio) {
    const work = scaleCanvas(source, { maxWidth: 320 });
    const w = work.width;
    const h = work.height;
    const ctx = work.getContext("2d");
    const img = ctx.getImageData(0, 0, w, h);
    const bin = adaptiveThreshold(toGrayscaleArray(img), w, h, 0.06, 18);

    const rowHits = new Uint32Array(h);
    const colHits = new Uint32Array(w);
    for (let y = 0; y < h; y += 1) {
      const row = y * w;
      for (let x = 0; x < w; x += 1) {
        if (bin[row + x] === 0) {
          rowHits[y] += 1;
          colHits[x] += 1;
        }
      }
    }

    const minRowHits = Math.max(3, Math.round(w * 0.015));
    const minColHits = Math.max(3, Math.round(h * 0.015));
    let top = 0;
    let bottom = h - 1;
    let left = 0;
    let right = w - 1;

    while (top < bottom && rowHits[top] < minRowHits) top += 1;
    while (bottom > top && rowHits[bottom] < minRowHits) bottom -= 1;
    while (left < right && colHits[left] < minColHits) left += 1;
    while (right > left && colHits[right] < minColHits) right -= 1;

    const cropW = right - left + 1;
    const cropH = bottom - top + 1;
    if (cropW < w * 0.2 || cropH < h * 0.12) {
      return cloneCanvas(source);
    }

    const pad = padRatio != null ? padRatio : 0.06;
    const sx = source.width / w;
    const sy = source.height / h;
    return cropCanvas(source, {
      x: (left - cropW * pad) * sx,
      y: (top - cropH * pad) * sy,
      width: cropW * (1 + pad * 2) * sx,
      height: cropH * (1 + pad * 2) * sy
    });
  }

  /**
   * Computes a compact 64-bit difference hash (dHash) string to skip duplicate unchanged frames.
   */
  function computeFrameHash(source) {
    const thumb = createCanvas(9, 8);
    const ctx = thumb.getContext("2d");
    ctx.drawImage(source, 0, 0, 9, 8);
    const data = ctx.getImageData(0, 0, 9, 8).data;
    const gray = new Uint8Array(72);
    for (let i = 0, p = 0; i < 72; i += 1, p += 4) {
      gray[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
    }
    let bits = "";
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        bits += gray[y * 9 + x] > gray[y * 9 + x + 1] ? "1" : "0";
      }
    }
    return bits;
  }

  function hammingDistance(hashA, hashB) {
    if (!hashA || !hashB || hashA.length !== hashB.length) return 64;
    let dist = 0;
    for (let i = 0; i < hashA.length; i += 1) {
      if (hashA[i] !== hashB[i]) dist += 1;
    }
    return dist;
  }

  /**
   * Analyzes frame sharpness, brightness, contrast, glare, and text-like edge density.
   * Designed to run fast (~3-8ms) on a downsampled thumbnail for real-time camera feedback.
   */
  function computeFrameMetrics(source) {
    const thumbW = 160;
    const thumbH = Math.max(40, Math.round((source.height / Math.max(1, source.width)) * thumbW));
    const thumb = createCanvas(thumbW, thumbH);
    const ctx = thumb.getContext("2d");
    ctx.drawImage(source, 0, 0, thumbW, thumbH);
    const img = ctx.getImageData(0, 0, thumbW, thumbH);
    const gray = toGrayscaleArray(img);
    const len = gray.length;

    let sum = 0;
    let clippedHigh = 0;
    let clippedLow = 0;
    for (let i = 0; i < len; i += 1) {
      const v = gray[i];
      sum += v;
      if (v >= 248) clippedHigh += 1;
      if (v <= 8) clippedLow += 1;
    }
    const brightness = sum / len;

    let varSum = 0;
    for (let i = 0; i < len; i += 1) {
      const d = gray[i] - brightness;
      varSum += d * d;
    }
    const contrast = Math.sqrt(varSum / len);

    // Laplacian variance for focus/sharpness
    let lapSum = 0;
    let lapSqSum = 0;
    let edgeHits = 0;
    let count = 0;
    for (let y = 1; y < thumbH - 1; y += 1) {
      const row = y * thumbW;
      for (let x = 1; x < thumbW - 1; x += 1) {
        const idx = row + x;
        const lap =
          gray[idx - thumbW] +
          gray[idx + thumbW] +
          gray[idx - 1] +
          gray[idx + 1] -
          4 * gray[idx];
        lapSum += lap;
        lapSqSum += lap * lap;
        if (Math.abs(lap) > 28) edgeHits += 1;
        count += 1;
      }
    }
    const lapMean = count ? lapSum / count : 0;
    const sharpness = count ? lapSqSum / count - lapMean * lapMean : 0;
    const textEdgeDensity = count ? edgeHits / count : 0;
    const glareRatio = clippedHigh / len;
    const darkRatio = clippedLow / len;

    // Simple quality rating (calibrated for white paper labels with dark text)
    const isTooDark = brightness < 68 || darkRatio > 0.65;
    const isOverexposed = brightness > 249 || (glareRatio > 0.92 && contrast < 18);
    const isBlurry = sharpness < 55;
    const hasContrast = contrast >= 20;
    const hasTextSignal = textEdgeDensity >= 0.035 && textEdgeDensity <= 0.68;

    let qualityLabel = "Ready";
    let status = "ready";
    if (isTooDark) {
      qualityLabel = "Too dark — add light";
      status = "warn";
    } else if (isOverexposed) {
      qualityLabel = "Too bright / glare";
      status = "warn";
    } else if (!hasTextSignal) {
      qualityLabel = "Align text inside box";
      status = "idle";
    } else if (isBlurry) {
      qualityLabel = "Hold steady — blurry";
      status = "warn";
    } else if (!hasContrast) {
      qualityLabel = "Low contrast — move closer";
      status = "warn";
    }

    return {
      width: source.width,
      height: source.height,
      brightness: Math.round(brightness),
      contrast: Math.round(contrast),
      sharpness: Math.round(sharpness),
      textEdgeDensity: Number(textEdgeDensity.toFixed(3)),
      glareRatio: Number(glareRatio.toFixed(3)),
      isTooDark: isTooDark,
      isOverexposed: isOverexposed,
      isBlurry: isBlurry,
      hasContrast: hasContrast,
      hasTextSignal: hasTextSignal,
      isReadable: !isTooDark && !isOverexposed && !isBlurry && hasContrast && hasTextSignal,
      status: status,
      qualityLabel: qualityLabel
    };
  }

  /**
   * Computes mean absolute pixel difference between two frames (motion detection).
   */
  function frameSignature(source) {
    const size = 32;
    const thumb = createCanvas(size, size);
    const ctx = thumb.getContext("2d");
    ctx.drawImage(source, 0, 0, size, size);
    return toGrayscaleArray(ctx.getImageData(0, 0, size, size));
  }

  function signatureDiff(sigA, sigB) {
    if (!sigA || !sigB || sigA.length !== sigB.length) return 255;
    let sum = 0;
    for (let i = 0; i < sigA.length; i += 1) {
      sum += Math.abs(sigA[i] - sigB[i]);
    }
    return sum / sigA.length;
  }

  /**
   * Full preprocessing pipeline presets tailored for different OCR engines & text types.
   * Modes:
   *  - "printed-fast": illumination flatten + contrast stretch + upscale (preserves diacritics)
   *  - "printed-threshold": denoise + illumination flatten + adaptive threshold (high contrast labels)
   *  - "vietnamese": gentle upscale + illumination flatten + light unsharp (preserves accents/diacritics)
   *  - "handwriting": denoise + illumination flatten + contrast + unsharp + quiet border
   *  - "handwriting-bold": adaptive threshold + stroke thickening for faint pen/pencil
   */
  function preprocessForOcr(source, mode) {
    const preset = mode || "printed-fast";
    const scaled = scaleCanvas(source, {
      minWidth: preset.startsWith("handwriting") ? 640 : 1000,
      maxWidth: preset.startsWith("handwriting") ? 1280 : 1800,
      maxScale: 3
    });
    const ctx = scaled.getContext("2d");
    const img = ctx.getImageData(0, 0, scaled.width, scaled.height);
    const w = scaled.width;
    const h = scaled.height;

    let gray = toGrayscaleArray(img);

    if (preset === "printed-fast") {
      gray = flattenIllumination(gray, w, h, 0.09);
      gray = stretchContrast(gray, 0.015, 0.02);
      gray = unsharpMask(gray, w, h, 0.45);
      writeGrayscaleToImageData(gray, img);
      ctx.putImageData(img, 0, 0);
      return addBorder(scaled, 0.03, "#ffffff");
    }

    if (preset === "vietnamese") {
      // Avoid hard binarization which erases subtle Vietnamese diacritics
      gray = flattenIllumination(gray, w, h, 0.11);
      gray = stretchContrast(gray, 0.01, 0.015);
      gray = unsharpMask(gray, w, h, 0.35);
      writeGrayscaleToImageData(gray, img);
      ctx.putImageData(img, 0, 0);
      return addBorder(scaled, 0.04, "#ffffff");
    }

    if (preset === "printed-threshold") {
      gray = medianDenoise3x3(gray, w, h);
      gray = flattenIllumination(gray, w, h, 0.07);
      gray = adaptiveThreshold(gray, w, h, 0.045, 13);
      writeGrayscaleToImageData(gray, img);
      ctx.putImageData(img, 0, 0);
      return addBorder(scaled, 0.04, "#ffffff");
    }

    if (preset === "handwriting") {
      gray = medianDenoise3x3(gray, w, h);
      gray = flattenIllumination(gray, w, h, 0.09);
      gray = stretchContrast(gray, 0.02, 0.025);
      gray = unsharpMask(gray, w, h, 0.55);
      writeGrayscaleToImageData(gray, img);
      ctx.putImageData(img, 0, 0);
      return addBorder(scaled, 0.06, "#ffffff");
    }

    if (preset === "handwriting-bold") {
      gray = medianDenoise3x3(gray, w, h);
      gray = flattenIllumination(gray, w, h, 0.07);
      gray = adaptiveThreshold(gray, w, h, 0.05, 12);
      gray = thickenInk(gray, w, h);
      writeGrayscaleToImageData(gray, img);
      ctx.putImageData(img, 0, 0);
      return addBorder(scaled, 0.06, "#ffffff");
    }

    writeGrayscaleToImageData(gray, img);
    ctx.putImageData(img, 0, 0);
    return scaled;
  }

  /**
   * Detects fast coarse bounding boxes of likely text regions for real-time camera preview overlay.
   */
  function detectPreviewBoxes(source) {
    const workW = 240;
    const workH = Math.max(60, Math.round((source.height / Math.max(1, source.width)) * workW));
    const work = createCanvas(workW, workH);
    const ctx = work.getContext("2d");
    ctx.drawImage(source, 0, 0, workW, workH);
    const img = ctx.getImageData(0, 0, workW, workH);
    const gray = toGrayscaleArray(img);

    // Compute horizontal gradient magnitude per block
    const block = 12;
    const cols = Math.floor(workW / block);
    const rows = Math.floor(workH / block);
    const active = new Uint8Array(cols * rows);

    for (let by = 0; by < rows; by += 1) {
      for (let bx = 0; bx < cols; bx += 1) {
        let gradSum = 0;
        let samples = 0;
        for (let dy = 1; dy < block - 1; dy += 2) {
          const y = by * block + dy;
          const row = y * workW;
          for (let dx = 1; dx < block - 1; dx += 2) {
            const x = bx * block + dx;
            gradSum += Math.abs(gray[row + x + 1] - gray[row + x - 1]);
            samples += 1;
          }
        }
        const avgGrad = samples ? gradSum / samples : 0;
        if (avgGrad >= 18) active[by * cols + bx] = 1;
      }
    }

    // Group adjacent active blocks on each row into horizontal text strips
    const boxes = [];
    for (let by = 0; by < rows; by += 1) {
      let runStart = -1;
      for (let bx = 0; bx <= cols; bx += 1) {
        const isHit = bx < cols && active[by * cols + bx] === 1;
        if (isHit && runStart < 0) {
          runStart = bx;
        } else if (!isHit && runStart >= 0) {
          const runLen = bx - runStart;
          if (runLen >= 3) {
            boxes.push({
              x: (runStart * block) / workW,
              y: (by * block) / workH,
              width: (runLen * block) / workW,
              height: block / workH
            });
          }
          runStart = -1;
        }
      }
    }

    // Merge overlapping/vertically adjacent boxes
    const merged = [];
    boxes.forEach(function (box) {
      const target = merged.find(function (m) {
        const hOverlap = box.x <= m.x + m.width + 0.04 && box.x + box.width >= m.x - 0.04;
        const vClose = Math.abs(box.y - (m.y + m.height)) < 0.035;
        return hOverlap && vClose;
      });
      if (target) {
        const nx = Math.min(target.x, box.x);
        const ny = Math.min(target.y, box.y);
        const nr = Math.max(target.x + target.width, box.x + box.width);
        const nb = Math.max(target.y + target.height, box.y + box.height);
        target.x = nx;
        target.y = ny;
        target.width = nr - nx;
        target.height = nb - ny;
      } else {
        merged.push({ x: box.x, y: box.y, width: box.width, height: box.height });
      }
    });

    return merged
      .filter(function (b) { return b.width * b.height < 0.72 && b.width >= 0.14; })
      .slice(0, 6);
  }

  /**
   * Legacy helper kept for compatibility: returns the middle horizontal line strip.
   */
  function centerLineCrop(source) {
    return cropCanvas(source, {
      x: 0,
      y: Math.round(source.height * 0.28),
      width: source.width,
      height: Math.max(1, Math.round(source.height * 0.44))
    });
  }

  global.YarnOcrPreprocess = {
    createCanvas: createCanvas,
    cloneCanvas: cloneCanvas,
    scaleCanvas: scaleCanvas,
    rotateCanvas: rotateCanvas,
    rotateCanvas180: rotateCanvas180,
    estimateSkewAngle: estimateSkewAngle,
    deskewCanvas: deskewCanvas,
    detectTextLines: detectTextLines,
    cropCanvas: cropCanvas,
    autoCropTextRegion: autoCropTextRegion,
    centerLineCrop: centerLineCrop,
    preprocessForOcr: preprocessForOcr,
    computeFrameMetrics: computeFrameMetrics,
    computeFrameHash: computeFrameHash,
    hammingDistance: hammingDistance,
    frameSignature: frameSignature,
    signatureDiff: signatureDiff,
    detectPreviewBoxes: detectPreviewBoxes,
    addBorder: addBorder
  };
})(window);
