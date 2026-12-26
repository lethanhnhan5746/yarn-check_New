# Yarn Check

A phone-friendly browser app that scans a yarn barcode or QR code and looks it up in an Excel workbook selected from the device.

## Run on a phone

1. Put the `yarn-check` folder on a static web host that serves HTTPS (for example, your organization's web hosting).
2. Open the hosted `index.html` URL in the phone's browser. Camera access requires HTTPS, except on localhost.
3. Choose the `.xlsx` or `.xls` workbook from the phone. The app searches the `Yarn Required New`, `Yarn Not Required`, and `New Yarn Required` worksheets and finds yarns by the `Yarn Code` column.
4. Tap **Start camera** and allow camera access. Point it at the sticker's barcode or QR code; it scans automatically, or you can tap **Capture code** to scan a still image. If no code is found, start the camera and try again, or type the yarn code and tap **Check**.

You can add the page to the phone's home screen from the browser menu. Internet access is needed to load the Excel and camera-scanning libraries. The selected workbook is read in the browser and is not uploaded; scanned codes are compared exactly, ignoring letter case and surrounding whitespace. If there are multiple matching rows, all are shown.

## Workbook format

The workbook should contain the three production-status worksheets above, each with a header row including `Yarn Code`, `Yarn Name`, `Color`, `Kanban/Low Consumption`, `Yarn needed`, `Actual Stock Check`, `Act Cones Cnt`, and `New Cones Cnt`. The app shows those details for each result, along with its production status:

- **Yarn Required New** — Required for production
- **Yarn Not Required** — Not required for production
- **New Yarn Required** — New yarn for new production

Worksheet name matching ignores capitalization and spaces. For codes with leading zeroes, format the Excel cells as **Text** so the zeros are preserved.

## Notes

- Supports common QR codes and 1D barcode formats, including Code 128, Code 39, EAN and UPC.
- Capture scans barcodes and QR codes, not printed text. Captured images are processed locally and are not saved.
- Files stay on the device; there is no server-side lookup or data upload.
- The scanner and Excel parser are loaded from their public CDNs when the page is opened, so an internet connection is required.
