# Yarn Check

A phone-friendly browser app that reads a printed or handwritten yarn code from a label and looks it up in an Excel workbook selected from the device.

## Run on a phone

1. Put the `yarn-check` folder on a static web host that serves HTTPS (for example, your organization's web hosting).
2. Open the hosted `index.html` URL in the phone's browser. Camera access requires HTTPS, except on localhost.
3. Choose the `.xlsx` or `.xls` workbook from the phone. The app searches the `Yarn Required New`, `Yarn Not Required`, and `New Yarn Required` worksheets and finds yarns by the `Yarn Code` column.
4. Tap **Scan yarn code** and allow camera access. In the camera window, fit the yarn code (for example after `Item:`, such as `Y010246-00000AA`) inside the compact square guide, then tap the red shutter. The app checks printed text in normal orientation first, automatically retries reversed (180°) orientation if needed, and falls back to handwriting recognition (including an enhanced-contrast retry) before displaying the result. Check the detected code against the label. If it is not recognized, tap **Retake photo**, try better lighting, or type the code and tap **Check**.
5. After loading a workbook, use the quick-view buttons under the file summary to inspect **Yarn Not Required** (`Yarn Not Required` only), **New Yarn Required** (`New Yarn Required` only), or **Stock Check Pending** (`Yarn Required New` rows with an empty or missing `Actual Stock Check`). Tap any item to open its details and update stock.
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
- The OCR libraries and Excel parser are loaded from public CDNs. Printed OCR downloads English language data; handwriting recognition downloads a model from Hugging Face. Internet access is required for these downloads.
