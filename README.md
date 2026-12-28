# Yarn Check

A phone-friendly browser app that reads a printed or handwritten yarn code from a label and looks it up in an Excel workbook selected from the device.

## Run on a phone

1. Put the `yarn-check` folder on a static web host that serves HTTPS (for example, your organization's web hosting).
2. Open the hosted `index.html` URL in the phone's browser. Camera access requires HTTPS, except on localhost.
3. Choose the `.xlsx` or `.xls` workbook from the phone. The app searches the `Yarn Required New`, `Yarn Not Required`, and `New Yarn Required` worksheets and finds yarns by the `Yarn Code` column.
4. Tap **Scan yarn code** and allow camera access. In the camera window, fit the yarn code (for example after `Item:`, such as `Y010246-00000AA`) inside the compact square guide, then tap the red shutter. The app checks printed text in normal orientation first, automatically retries reversed (180°) orientation if needed, and falls back to handwriting recognition (including an enhanced-contrast retry) before displaying the result. Check the detected code against the label. If it is not recognized, tap **Retake photo**, try better lighting, or type the code and tap **Check**.
5. After loading a workbook, use the quick-view buttons under the file summary to inspect **Yarn Not Required** (`Yarn Not Required` only), **New Yarn Required** (`New Yarn Required` only), **Stock Check Pending** (`Yarn Required New` rows with an empty or missing `Actual Stock Check`), or **Stock Check Done** (items with an `Actual Stock Check` value already entered). Tap any item to open its details and update stock.
6. When editing `Actual Stock Check` on `LC` / `LC->K` rows, use **Clear** to reset the cell to genuinely blank (not `0`). `.xlsx` exports (and direct auto-saves) patch only the updated/cleared cells inside the original ZIP/XML package so original formatting, styles, formulas, column widths, merged cells, and other worksheets are preserved.
7. Tap **LC Rack Layout** to open the **Low Consumption Warehouse** WMS dashboard (summary cards, pan/zoom floor plan, search bar, View Mode vs Edit Layout Mode with Undo/Redo, drag & resize, **Auto Arrange** by columns/rows, draggable **MAIN ENTRANCE**, floor management, yarn assign/move with duplicate-code warnings, and right-side inspector). Checking or scanning a yarn code (for example `Y0120004-CU7083A`) automatically extracts its main code (`Y0120004`), displays **Rack Number** and **Floor**, and provides **Show It in the Rack Layout** to center, zoom, and highlight the exact rack, floor, and code.

## Multi-Device Cloud Sync (Supabase)

By default, the rack layout caches locally in `localStorage` (**Local Only**). To synchronize across multiple devices in real time with conflict prevention:

1. Create a free project at [Supabase](https://supabase.com).
2. Open the **SQL Editor** and run [supabase-setup.sql](./supabase-setup.sql).
3. Copy your **Project URL** and **public `anon` key** from **Project Settings → API** (never use the secret `service_role` key in browser code).
4. In the app, open **LC Rack Layout**, click the **Local Only** status badge in the header, paste your URL, `anon` key, Layout ID (`lc-warehouse`), and your device/user name, then click **Save & Connect**.
   - Alternatively, for zero-config deployment across many devices, fill in `cloud-config.js` with your Project URL and public `anon` key.
5. All connected devices receive updates automatically via Supabase Realtime (with a 30-second polling fallback) and show live sync status (`Synced`, `Saving`, `Syncing`, `Offline`, `Sync Error`). If two devices save simultaneously, optimistic version checks prevent silent overwrites and prompt **Reload Latest Version**.

You can add the page to the phone's home screen from the browser menu. Internet access is needed to load the Excel and text-recognition libraries and OCR language data. The selected workbook and captured image are processed in the browser and are not uploaded; codes are compared exactly, ignoring letter case and surrounding whitespace. If a code occurs in both a required sheet and `Yarn Not Required`, only its not-required rows are shown. Otherwise, all matching rows are shown.

If a code is not found, the result says **Yarn code not available**.

## Workbook format

The workbook should contain the three production-status worksheets above, each with a header row including `Yarn Code`, `Yarn Name`, `Color`, `Kanban/Low Consumption`, `Yarn needed`, `Actual Stock Check`, `Act Cones Cnt`, and `New Cones Cnt`. The app shows those details for each result, along with its production status:

- **Yarn Required New** — Required - New
- **Yarn Not Required** — Not required
- **New Yarn Required** — Required - New

Worksheet name matching ignores capitalization and spaces. For codes with leading zeroes, format the Excel cells as **Text** so the zeros are preserved.

## Notes

- The camera shows a live preview but does not record video. Photos are processed locally and are not saved.
- Capture reads printed or handwritten text, not barcodes. Required statuses are shown in green and not-required statuses in red.
- Handwriting recognition downloads a roughly 64 MB model the first time it is needed and can be slow on some phones. It works best with a clear, single handwritten line; recognition of codes may be imperfect.
- OCR can misread characters. Always verify the detected code against the label; if multiple workbook codes are detected, capture a single code or enter it manually.
- Files stay on the device; there is no server-side lookup or data upload.
- The OCR libraries and Excel parser are loaded from public CDNs. Printed OCR downloads English language data (`eng`, or `eng+vie` when Vietnamese mode is toggled); handwriting recognition downloads a model from Hugging Face. Internet access is required for these downloads.

## OCR & Handwriting Architecture

The camera recognition pipeline is modular and keeps all existing workbook lookup, stock editing, and rack layout behavior unchanged:

- **`ocr-preprocess.js`** (`window.YarnOcrPreprocess`): Client-side Canvas 2D preprocessing and live camera analysis — sharpness (Laplacian variance), brightness/glare detection, motion stability, perceptual hash (`dHash`) duplicate-frame skipping, real-time text-region bounding boxes, projection-based skew correction (deskew), illumination flattening (shadow/glare removal), 3×3 median denoising, unsharp masking, Bradley adaptive thresholding, stroke thickening for faint pen/pencil, and automatic horizontal text-line detection.
- **`ocr-validation.js`** (`window.YarnOcrValidation`): Always preserves the original OCR text, detects low confidence and visually confusable characters (`O↔0`, `I/l↔1`, `S↔5`, `B↔8`, `Z↔2`, `G↔6`), never silently modifies critical codes/numbers, and suggests clickable exact matches found in the loaded Excel workbook.
- **`ocr-engine.js`** (`window.YarnOcrEngine`): Swappable engine manager combining:
  1. **Tesseract.js v5 (local, primary printed engine):** Zero server cost, offline-friendly after first load, supports `EN` (fast yarn codes) and `EN+VI` (Vietnamese diacritics), PSM tuning, word confidence scores, and automatic 0° → adaptive threshold → 180° → 90°/270° orientation fallback.
  2. **TrOCR via Transformers.js (local handwriting AI fallback):** Uses `Xenova/trocr-small-handwritten` (q8, ~64 MB, first use only) across smart-detected ink line bands with both enhanced grayscale and thickened adaptive-threshold variants, plus 180° fallback.
  3. **Optional Cloud AI OCR Proxy (`cloud-config.js` → `ocr.proxyUrl`):** Ready to connect to a secure backend endpoint (e.g. Supabase Edge Function, Node/Express, or Python FastAPI) wrapping **Google Cloud Vision**, **Azure AI Vision (Read API v4)**, **PaddleOCR**, or multimodal Vision AI (Gemini/OpenAI) for difficult/irregular handwriting, forms, tables, and Vietnamese handwriting.

### Technology Evaluation Summary

| Engine | Printed Accuracy | Handwriting | Vietnamese | Speed | Cost | Browser Fit |
| --- | --- | --- | --- | --- | --- | --- |
| **Tesseract.js v5** *(Selected primary local)* | Good (high with preprocessing) | Weak | Good (`eng+vie`) | Fast (0.4–1.5s) | Free | Native WASM, static host |
| **TrOCR q8 (Transformers.js)** *(Selected local HW fallback)* | Good on single line | Moderate–Good (single line) | Limited | Moderate (2–8s after cached) | Free | Native Web/WASM, ~64 MB download |
| **Google Cloud Vision** *(Optional cloud proxy)* | Excellent | Excellent (incl. pen/pencil, forms) | Excellent | Fast (0.4–1.2s) | Free 1k/mo, then ~$1.50/1k | Requires backend proxy |
| **Azure AI Vision Read v4** *(Optional cloud proxy)* | Excellent | Excellent | Excellent | Fast (0.4–1.2s) | Free 5k/mo, then ~$1.00/1k | Requires backend proxy |
| **PaddleOCR** *(Optional backend)* | Excellent | Good | Very good | Fast on GPU/CPU server | Free (self-hosted) | Heavy in-browser; best on server |
| **Google ML Kit** *(Rejected for web)* | Excellent | Limited | Good | Very fast | Free | Native Android/iOS SDK only |

### Optional Cloud AI Proxy Configuration (No API Keys in Browser)

To enable **Google Cloud Vision**, **Azure AI Vision**, or another backend AI engine for irregular handwritten text and forms:

1. Deploy a small HTTPS backend endpoint (for example, a Supabase Edge Function) that holds your API key securely in server environment variables (`GOOGLE_VISION_API_KEY`, `AZURE_VISION_KEY`, etc.).
2. Configure `ocr.proxyUrl` in `cloud-config.js` (never add API keys to `cloud-config.js`):
   ```js
   ocr: {
     proxyUrl: "https://your-project.supabase.co/functions/v1/ocr-proxy",
     provider: "google-vision", // "google-vision" | "azure-vision" | "paddleocr" | "openai-vision"
     mode: "auto",              // "auto" | "printed" | "handwriting" | "cloud"
     lang: "eng",               // "eng" | "eng+vie"
     handwritingModel: "Xenova/trocr-small-handwritten"
   }
   ```
3. Expected proxy contract:
   - **Request (`POST` JSON):** `{ "image": "data:image/jpeg;base64,...", "provider": "google-vision", "language": "eng", "mode": "auto" }`
   - **Response (`200` JSON):** `{ "text": "Y0120004-CU7083A", "confidence": 96, "sourceType": "handwritten", "provider": "google-vision" }`
4. If the proxy is blank, unreachable, or times out, the app automatically falls back to local Tesseract.js + TrOCR recognition.

### Camera Controls & Tips

- **Auto / Printed / Handwriting:** Use **Auto** for normal labels (fastest printed OCR with automatic handwriting fallback), **Printed** to skip handwriting download, or **Handwriting** to run handwriting AI immediately.
- **EN / EN+VI:** Toggle **EN+VI** when scanning Vietnamese labels with diacritics.
- **Auto-cap:** Automatically captures when text is sharp, well-lit, and steady for ~0.9 seconds, skipping unchanged frames. You can always tap the red shutter button manually.
- **Light (Torch):** Appears on mobile devices whose camera supports a flashlight.
- **Review & Retry:** After capture, the app preserves the **Original OCR** text, flags low-confidence or ambiguous characters, offers clickable workbook matches (never silently replacing codes), and lets you tap **Retry Handwriting** on the same photo without retaking it.
