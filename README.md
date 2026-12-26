# Yarn Check

A phone-friendly browser app that reads a printed yarn code from a label and looks it up in an Excel workbook selected from the device.

## Run on a phone

1. Put the `yarn-check` folder on a static web host that serves HTTPS (for example, your organization's web hosting).
2. Open the hosted `index.html` URL in the phone's browser. Camera access requires HTTPS, except on localhost.
3. Choose the `.xlsx` or `.xls` workbook from the phone. The app searches the `Yarn Required New`, `Yarn Not Required`, and `New Yarn Required` worksheets and finds yarns by the `Yarn Code` column.
4. Tap **Start camera** and allow camera access. Point it at the printed yarn code (for example `Y010246-00000AA`), fill the image with the label, and tap **Take photo**. The camera stops and the captured photo is used to read the code. Check the detected code against the label. If it is not recognized, tap **Retake photo**, try better lighting, or type the code and tap **Check**.

You can add the page to the phone's home screen from the browser menu. Internet access is needed to load the Excel and text-recognition libraries and OCR language data. The selected workbook and captured image are processed in the browser and are not uploaded; codes are compared exactly, ignoring letter case and surrounding whitespace. If there are multiple matching rows, all are shown.

## Workbook format

The workbook should contain the three production-status worksheets above, each with a header row including `Yarn Code`, `Yarn Name`, `Color`, `Kanban/Low Consumption`, `Yarn needed`, `Actual Stock Check`, `Act Cones Cnt`, and `New Cones Cnt`. The app shows those details for each result, along with its production status:

- **Yarn Required New** — Required for production
- **Yarn Not Required** — Not required for production
- **New Yarn Required** — New yarn for new production

Worksheet name matching ignores capitalization and spaces. For codes with leading zeroes, format the Excel cells as **Text** so the zeros are preserved.

## Notes

- The camera shows a live preview but does not record video. Photos are processed locally and are not saved.
- Capture reads printed text, not barcodes. Required statuses are shown in green and not-required statuses in red.
- OCR can misread characters. Always verify the detected code against the label; if multiple workbook codes are detected, capture a single code or enter it manually.
- Files stay on the device; there is no server-side lookup or data upload.
- The OCR library and Excel parser are loaded from public CDNs, and OCR downloads its worker and English language data on first use, so an internet connection is required.
