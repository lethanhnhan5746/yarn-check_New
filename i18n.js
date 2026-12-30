(function (global) {
  "use strict";

  const STORAGE_KEY = "yarn-check-language:v1";
  const DEFAULT_LANG = "en";
  const SUPPORTED_LANGS = ["en", "vi"];

  const TRANSLATIONS = {
    en: {
      // Meta / Topbar
      "app.title": "Yarn Check",
      "app.eyebrow": "YARN INVENTORY",
      "app.navRackLayout": "LC Rack Layout",
      "app.privacy": "On this device",
      "app.footer": "Files are processed locally in your browser and are not uploaded.",

      // Language toggle & confirmation dialog
      "lang.ariaGroup": "Language",
      "lang.confirmTitle": "Change language?",
      "lang.confirmMessage": "Switch all text to {target}?",
      "lang.confirmCancel": "Cancel",
      "lang.confirmOk": "Confirm",
      "lang.name.en": "English",
      "lang.name.vi": "Tiếng Việt (Vietnamese)",

      // Step 01: Workbook
      "workbook.heading": "Your yarn list",
      "workbook.desc": "Choose the yarn requirements workbook stored on this device.",
      "workbook.chooseFile": "Choose Excel file",
      "workbook.fileTypes": ".xlsx or .xls",
      "workbook.noFile": "No file loaded yet.",
      "workbook.export": "Export Excel",
      "workbook.exportUpdated": "Export Excel ({count} updated)",
      "workbook.summary": "{sheets} · {count} yarn codes",
      "workbook.modeAutoSave": " (auto-save enabled)",
      "workbook.modeExport": " (use Export Excel to save)",
      "workbook.loaded": "{name} loaded{mode}.",
      "workbook.loadedRestored": "{name} loaded — restored {count} unsaved edit(s){mode}.",
      "workbook.reading": "Reading {name}…",
      "workbook.readError": "Could not read this Excel file. {message}",
      "workbook.openError": "Could not open file for direct saving. {message}",
      "workbook.missingSheets": "This workbook does not contain the expected \"Yarn Required New\", \"Yarn Not Required\", or \"New Yarn Required\" worksheets.",
      "workbook.noXlsx": "Excel support did not load. Check your internet connection and reload the app.",
      "workbook.loadFirst": "Load an Excel workbook before checking codes.",
      "workbook.loadBeforeCapture": "Load a workbook containing yarn codes before capturing.",
      "workbook.loadBeforeRetry": "Load a workbook before retrying recognition.",

      // Quick view
      "qv.ariaLabel": "Yarn status quick views",
      "qv.notRequired": "Yarn Not Required",
      "qv.newRequired": "New Yarn Required",
      "qv.pending": "Stock Check Pending",
      "qv.completed": "Stock Check Done",
      "qv.hide": "Hide",
      "qv.hideAria": "Close quick view",
      "qv.notRequired.title": "Yarn Not Required ({count})",
      "qv.notRequired.subtitle": "All items from \"Yarn Not Required\".",
      "qv.notRequired.empty": "No items found in \"Yarn Not Required\".",
      "qv.newRequired.title": "New Yarn Required ({count})",
      "qv.newRequired.subtitle": "All items from \"New Yarn Required\".",
      "qv.newRequired.empty": "No items found in \"New Yarn Required\".",
      "qv.pending.title": "Yarn Required – Stock Check Pending ({count})",
      "qv.pending.subtitle": "Items from \"Yarn Required New\" with empty or missing \"Actual Stock Check\".",
      "qv.pending.empty": "All items in \"Yarn Required New\" already have an Actual Stock Check value.",
      "qv.completed.title": "Stock Check Done ({count})",
      "qv.completed.subtitle": "Items with an \"Actual Stock Check\" value entered.",
      "qv.completed.empty": "No items have an Actual Stock Check value yet.",
      "qv.tapDetails": "Tap to view details",
      "qv.neededPrefix": "Needed: {value}",
      "qv.stockPrefix": "Stock: {value}",

      // Step 02: Scan & Lookup
      "scan.heading": "Capture or enter a code",
      "scan.desc": "Searches all three production-status worksheets.",
      "scan.hintHtml": "Align the yarn code (for example after <strong>Item:</strong>) inside the compact square box. Reversed labels are automatically rotated and retried. A handwriting model (about 64 MB) may download automatically if needed.",
      "scan.startCamera": "Scan yarn code",
      "scan.retakePhoto": "Retake photo",
      "scan.retryHandwriting": "Retry Handwriting",
      "scan.originalOcr": "Original OCR:",
      "scan.suggestionsLabel": "Did you mean (from workbook):",
      "scan.processingDefault": "Processing image…",
      "scan.processingPrepare": "Preparing image for recognition…",
      "scan.cameraOff": "Camera is off.",
      "scan.cameraTitle": "Scan yarn code",
      "scan.torch": "Light",
      "scan.close": "Close",
      "scan.closeAria": "Close camera",
      "scan.modeAuto": "Auto",
      "scan.modePrinted": "Printed",
      "scan.modeHandwriting": "Handwriting",
      "scan.autoCap": "Auto-cap",
      "scan.guideLabel": "Fit yarn code in the box",
      "scan.qualityIdle": "Align text inside box",
      "scan.startingCamera": "Starting camera…",
      "scan.captureAria": "Capture photo",
      "scan.dividerOr": "or type it in",
      "scan.codeLabel": "Yarn code",
      "scan.codePlaceholder": "Enter yarn code",
      "scan.check": "Check",
      "scan.enterFirst": "Enter or scan a yarn code first.",
      "scan.takingPhoto": "Taking photo…",
      "scan.cameraFitHint": "Fit the yarn code inside the box, then hold steady or tap the red button.",
      "scan.cameraRequiresHttps": "Camera access requires HTTPS and a supported mobile browser. You can still type the code.",
      "scan.cameraStartError": "Could not start the camera. Allow camera access in your browser settings and try again. {message}",
      "scan.cameraStopBeforeLoad": "Stop the camera and load a workbook containing yarn codes before capturing.",
      "scan.cameraInAppVideo": "This in-app browser opened video mode. Please open this page in Safari or Chrome for live scanning.",
      "scan.cameraPaused": "Camera preview paused. Open this page in Safari or Chrome for live scanning.",
      "scan.torchUnsupported": "Flashlight is not supported on this device/browser.",
      "scan.holdSteady": "Hold steady…",
      "scan.sameLabel": "Same label — move to next or tap shutter",
      "scan.capturing": "Capturing…",
      "scan.autoCapturePct": "Text detected — auto-capture {pct}%",
      "scan.readableDetected": "Readable text detected — tap shutter",
      "scan.suggestionApplied": "Applied workbook suggestion: {code}",
      "scan.ocrErrorRead": "Could not read the label text. {message} Retake the photo or enter the code manually.",
      "scan.ocrRetryError": "Handwriting retry failed: {message}",
      "scan.ocrMultiMatch": "More than one workbook code was detected: {codes}. Retake the photo with one code or enter it manually.",
      "scan.ocrNoCode": "{prefix}No unique yarn code was found. Try Retry Handwriting, improve lighting, retake, or type the code manually.",
      "scan.ocrDetected": "{prefix}Code detected via {engine}{orientation}. Verify against the label.",
      "scan.ocrAutoRotated": " (auto-rotated {deg}°)",
      "scan.ocrNotFound": "{prefix}Detected code not found in the workbook. Check the suggestions below, retry handwriting, or edit it manually.",

      // Step 03: Lookup Results
      "results.heading": "Lookup result",
      "results.codeSummary": "Code: {code}",
      "results.notAvailable": "Yarn code not available",
      "results.yarnCode": "Yarn Code",
      "results.worksheet": "Worksheet",
      "results.mainYarnCode": "Main Yarn Code",
      "results.rackNumber": "Rack Number",
      "results.floor": "Floor",
      "results.rackNotAssigned": "Rack Not Assigned",
      "results.showInRack": "Show It in the Rack Layout",
      "results.status.required": "Required - New",
      "results.status.not-required": "Not required",

      // Display field labels
      "field.Yarn name": "Yarn name",
      "field.Color": "Color",
      "field.Kanban/Low Consumption": "Kanban/Low Consumption",
      "field.Yarn Needed": "Yarn Needed",
      "field.Actual Stock Check": "Actual Stock Check",
      "field.Active Cones": "Active Cones",
      "field.New Cones": "New Cones",

      // Stock Editor
      "stock.title": "Update Actual Stock Check",
      "stock.clear": "Clear",
      "stock.clearAria": "Clear Actual Stock Check value",
      "stock.updatesScope": "Updates: {sheets}",
      "stock.emptyPlaceholder": "Empty",
      "stock.valueAria": "Actual Stock Check value",
      "stock.unitAria": "Unit",
      "stock.unitKg": "Kg",
      "stock.unitCones": "Cones (cuộn)",
      "stock.decreaseAria": "Decrease stock",
      "stock.increaseAria": "Increase stock",
      "stock.stepLabel": "Step (±)",
      "stock.stepAria": "Increment/decrement step",

      // LC Rack Layout (WMS)
      "wms.back": "← Back",
      "wms.title": "LOW CONSUMPTION WAREHOUSE",
      "wms.subtitlePrefix": "Building LC · Yarn Storage Zone · ",
      "wms.lastUpdated": "Last updated: {time}",
      "wms.searchLabel": "Search yarn code, rack, or floor",
      "wms.searchPlaceholder": "Search yarn code, rack, or floor…",
      "wms.locate": "Locate",
      "wms.modeView": "View",
      "wms.modeEdit": "Edit Layout",
      "wms.syncTitle": "Configure multi-device cloud synchronization",
      "wms.sync.local": "Local Only",
      "wms.sync.synced": "Synced",
      "wms.sync.saving": "Saving…",
      "wms.sync.syncing": "Syncing…",
      "wms.sync.offline": "Offline",
      "wms.sync.error": "Sync Error",
      "wms.conflictText": "Another device updated this warehouse layout.",
      "wms.conflictReload": "Reload Latest Version",
      "wms.conflictDismiss": "Dismiss",
      "wms.card.totalRacks": "Total Racks",
      "wms.card.totalFloors": "Total Storage Floors",
      "wms.card.occupied": "Occupied Locations",
      "wms.card.available": "Available Locations",
      "wms.toolbar.addRack": "+ Add Rack",
      "wms.toolbar.duplicate": "Duplicate",
      "wms.toolbar.delete": "Delete",
      "wms.toolbar.autoArrange": "Auto Arrange",
      "wms.toolbar.undo": "Undo",
      "wms.toolbar.redo": "Redo",
      "wms.toolbar.cancel": "Cancel Changes",
      "wms.toolbar.save": "Save Changes",
      "wms.legend.occupied": "Occupied",
      "wms.legend.available": "Available",
      "wms.legend.selected": "Selected",
      "wms.legend.attention": "Attention",
      "wms.zoom.fit": "Fit to Screen",
      "wms.zoom.reset": "Reset View",
      "wms.status.viewActive": "View Mode active — click any rack or floor to inspect details, or switch to Edit Layout to make changes.",
      "wms.status.viewReadOnly": "View Mode active — layout is read-only to prevent accidental changes.",
      "wms.status.disconnected": "Disconnected from cloud sync (Local Only mode).",
      "wms.confirm.disconnect": "Disconnect this device from cloud sync and switch to Local Only mode?",
      "wms.inspector.heading": "Rack & Floor Details",

      // Dialogs (WMS)
      "dlg.arrange.title": "Auto Arrange Racks",
      "dlg.arrange.desc": "Choose how many columns or rows to use when arranging all racks.",
      "dlg.arrange.byCols": "By Columns",
      "dlg.arrange.byRows": "By Rows",
      "dlg.arrange.colsLabel": "Number of columns",
      "dlg.arrange.cancel": "Cancel",
      "dlg.arrange.apply": "Apply Arrange",

      "dlg.sync.title": "Cloud Sync Settings (Supabase)",
      "dlg.sync.descHtml": "Connect a Supabase project to synchronize the LC Rack Layout across multiple devices in real time. Run <code>supabase-setup.sql</code> once in your Supabase SQL Editor first.",
      "dlg.sync.url": "Supabase Project URL",
      "dlg.sync.key": "Supabase Public anon Key",
      "dlg.sync.layoutId": "Layout ID",
      "dlg.sync.user": "Your Name / Device",
      "dlg.sync.userPlaceholder": "e.g. Tablet 1",
      "dlg.sync.securityNoteHtml": "Use only the public <strong>anon</strong> key in browser apps — never enter a <code>service_role</code> secret key.",
      "dlg.sync.disconnect": "Disconnect",
      "dlg.sync.syncNow": "Sync Now",
      "dlg.sync.close": "Close",
      "dlg.sync.saveConnect": "Save & Connect",

      "dlg.auth.title": "Unlock Edit Layout",
      "dlg.auth.desc": "Enter the warehouse edit password to modify racks, assignments, or yarn labels. Password verification is performed securely on the backend.",
      "dlg.auth.password": "Edit Password",
      "dlg.auth.passwordPlaceholder": "Enter password",
      "dlg.auth.show": "Show",
      "dlg.auth.hide": "Hide",
      "dlg.auth.cancel": "Cancel",
      "dlg.auth.submit": "Unlock Edit Mode",

      "dlg.label.title": "Edit Yarn Label",
      "dlg.label.desc": "Update this label instance or allocate it to a different rack, floor, or the warehouse floor area. This does not modify the original Yarn Master record.",
      "dlg.label.code": "Yarn Code",
      "dlg.label.note": "Note (optional)",
      "dlg.label.location": "Location / Allocation",
      "dlg.label.cancel": "Cancel",
      "dlg.label.save": "Save Label",

      // Label context menu
      "menu.duplicate": "Duplicate Label",
      "menu.edit": "Edit Information",
      "menu.move": "Move / Allocate",
      "menu.resetPos": "Reset to Floor Slot",
      "menu.delete": "Delete Label"
    },

    vi: {
      // Meta / Topbar
      "app.title": "Kiểm Tra Sợi",
      "app.eyebrow": "TỒN KHO SỢI",
      "app.navRackLayout": "Sơ đồ kệ LC",
      "app.privacy": "Trên thiết bị này",
      "app.footer": "Tệp được xử lý cục bộ trên trình duyệt của bạn và không được tải lên.",

      // Language toggle & confirmation dialog
      "lang.ariaGroup": "Ngôn ngữ",
      "lang.confirmTitle": "Đổi ngôn ngữ?",
      "lang.confirmMessage": "Chuyển toàn bộ văn bản sang {target}?",
      "lang.confirmCancel": "Hủy",
      "lang.confirmOk": "Xác nhận",
      "lang.name.en": "English (Tiếng Anh)",
      "lang.name.vi": "Tiếng Việt",

      // Step 01: Workbook
      "workbook.heading": "Danh sách sợi của bạn",
      "workbook.desc": "Chọn tệp Excel yêu cầu sợi lưu trên thiết bị này.",
      "workbook.chooseFile": "Chọn tệp Excel",
      "workbook.fileTypes": ".xlsx hoặc .xls",
      "workbook.noFile": "Chưa tải tệp nào.",
      "workbook.export": "Xuất Excel",
      "workbook.exportUpdated": "Xuất Excel ({count} đã cập nhật)",
      "workbook.summary": "{sheets} · {count} mã sợi",
      "workbook.modeAutoSave": " (đã bật tự động lưu)",
      "workbook.modeExport": " (dùng Xuất Excel để lưu)",
      "workbook.loaded": "Đã tải {name}{mode}.",
      "workbook.loadedRestored": "Đã tải {name} — đã khôi phục {count} chỉnh sửa chưa lưu{mode}.",
      "workbook.reading": "Đang đọc {name}…",
      "workbook.readError": "Không thể đọc tệp Excel này. {message}",
      "workbook.openError": "Không thể mở tệp để lưu trực tiếp. {message}",
      "workbook.missingSheets": "Tệp Excel này không có các trang tính mong đợi: \"Yarn Required New\", \"Yarn Not Required\", hoặc \"New Yarn Required\".",
      "workbook.noXlsx": "Không thể tải bộ đọc Excel. Vui lòng kiểm tra kết nối mạng và tải lại ứng dụng.",
      "workbook.loadFirst": "Vui lòng tải tệp Excel trước khi kiểm tra mã.",
      "workbook.loadBeforeCapture": "Vui lòng tải tệp Excel có chứa mã sợi trước khi chụp.",
      "workbook.loadBeforeRetry": "Vui lòng tải tệp Excel trước khi thử nhận dạng lại.",

      // Quick view
      "qv.ariaLabel": "Xem nhanh trạng thái sợi",
      "qv.notRequired": "Sợi không cần",
      "qv.newRequired": "Sợi mới cần",
      "qv.pending": "Chờ kiểm kho",
      "qv.completed": "Đã kiểm kho",
      "qv.hide": "Ẩn",
      "qv.hideAria": "Đóng xem nhanh",
      "qv.notRequired.title": "Sợi không cần ({count})",
      "qv.notRequired.subtitle": "Tất cả mục từ trang \"Yarn Not Required\".",
      "qv.notRequired.empty": "Không có mục nào trong \"Yarn Not Required\".",
      "qv.newRequired.title": "Sợi mới cần ({count})",
      "qv.newRequired.subtitle": "Tất cả mục từ trang \"New Yarn Required\".",
      "qv.newRequired.empty": "Không có mục nào trong \"New Yarn Required\".",
      "qv.pending.title": "Sợi cần – Chờ kiểm kho ({count})",
      "qv.pending.subtitle": "Các mục từ \"Yarn Required New\" chưa có giá trị \"Actual Stock Check\".",
      "qv.pending.empty": "Tất cả mục trong \"Yarn Required New\" đã có giá trị Actual Stock Check.",
      "qv.completed.title": "Đã kiểm kho ({count})",
      "qv.completed.subtitle": "Các mục đã được nhập giá trị \"Actual Stock Check\".",
      "qv.completed.empty": "Chưa có mục nào có giá trị Actual Stock Check.",
      "qv.tapDetails": "Chạm để xem chi tiết",
      "qv.neededPrefix": "Cần: {value}",
      "qv.stockPrefix": "Tồn kho: {value}",

      // Step 02: Scan & Lookup
      "scan.heading": "Chụp hoặc nhập mã sợi",
      "scan.desc": "Tìm kiếm trên cả ba trang tính trạng thái sản xuất.",
      "scan.hintHtml": "Căn chỉnh mã sợi (ví dụ sau chữ <strong>Item:</strong>) vào trong khung vuông nhỏ. Nhãn bị ngược sẽ tự động xoay và thử lại. Mô hình nhận dạng chữ viết tay (khoảng 64 MB) có thể tự động tải xuống nếu cần.",
      "scan.startCamera": "Quét mã sợi",
      "scan.retakePhoto": "Chụp lại",
      "scan.retryHandwriting": "Thử chữ viết tay",
      "scan.originalOcr": "OCR gốc:",
      "scan.suggestionsLabel": "Có phải bạn muốn tìm (từ Excel):",
      "scan.processingDefault": "Đang xử lý ảnh…",
      "scan.processingPrepare": "Đang chuẩn bị ảnh để nhận dạng…",
      "scan.cameraOff": "Camera đang tắt.",
      "scan.cameraTitle": "Quét mã sợi",
      "scan.torch": "Đèn",
      "scan.close": "Đóng",
      "scan.closeAria": "Đóng camera",
      "scan.modeAuto": "Tự động",
      "scan.modePrinted": "Chữ in",
      "scan.modeHandwriting": "Viết tay",
      "scan.autoCap": "Tự chụp",
      "scan.guideLabel": "Đặt mã sợi vào trong khung",
      "scan.qualityIdle": "Căn chỉnh chữ vào khung",
      "scan.startingCamera": "Đang mở camera…",
      "scan.captureAria": "Chụp ảnh",
      "scan.dividerOr": "hoặc nhập thủ công",
      "scan.codeLabel": "Mã sợi",
      "scan.codePlaceholder": "Nhập mã sợi",
      "scan.check": "Kiểm tra",
      "scan.enterFirst": "Vui lòng nhập hoặc quét mã sợi trước.",
      "scan.takingPhoto": "Đang chụp ảnh…",
      "scan.cameraFitHint": "Đặt mã sợi vào trong khung, giữ yên hoặc chạm nút đỏ để chụp.",
      "scan.cameraRequiresHttps": "Truy cập camera yêu cầu HTTPS và trình duyệt di động được hỗ trợ. Bạn vẫn có thể nhập mã thủ công.",
      "scan.cameraStartError": "Không thể mở camera. Vui lòng cấp quyền camera trong cài đặt trình duyệt và thử lại. {message}",
      "scan.cameraStopBeforeLoad": "Hãy tắt camera và tải tệp Excel có chứa mã sợi trước khi chụp.",
      "scan.cameraInAppVideo": "Trình duyệt trong ứng dụng này đã mở chế độ video. Vui lòng mở bằng Safari hoặc Chrome để quét trực tiếp.",
      "scan.cameraPaused": "Bản xem trước camera bị tạm dừng. Mở trang này bằng Safari hoặc Chrome để quét trực tiếp.",
      "scan.torchUnsupported": "Đèn flash không được hỗ trợ trên thiết bị/trình duyệt này.",
      "scan.holdSteady": "Giữ yên…",
      "scan.sameLabel": "Cùng nhãn — chuyển sang nhãn tiếp hoặc chạm nút chụp",
      "scan.capturing": "Đang chụp…",
      "scan.autoCapturePct": "Đã phát hiện chữ — tự động chụp {pct}%",
      "scan.readableDetected": "Đã phát hiện chữ rõ — chạm nút chụp",
      "scan.suggestionApplied": "Đã áp dụng gợi ý từ Excel: {code}",
      "scan.ocrErrorRead": "Không thể đọc chữ trên nhãn. {message} Chụp lại hoặc nhập mã thủ công.",
      "scan.ocrRetryError": "Thử nhận dạng chữ viết tay thất bại: {message}",
      "scan.ocrMultiMatch": "Phát hiện nhiều hơn một mã trong Excel: {codes}. Hãy chụp lại chỉ một mã hoặc nhập thủ công.",
      "scan.ocrNoCode": "{prefix}Không tìm thấy mã sợi duy nhất. Thử lại với chữ viết tay, cải thiện ánh sáng, chụp lại hoặc nhập thủ công.",
      "scan.ocrDetected": "{prefix}Đã nhận dạng mã qua {engine}{orientation}. Vui lòng kiểm tra lại với nhãn.",
      "scan.ocrAutoRotated": " (tự xoay {deg}°)",
      "scan.ocrNotFound": "{prefix}Không tìm thấy mã nhận dạng trong Excel. Kiểm tra gợi ý bên dưới, thử chữ viết tay hoặc sửa thủ công.",

      // Step 03: Lookup Results
      "results.heading": "Kết quả tra cứu",
      "results.codeSummary": "Mã: {code}",
      "results.notAvailable": "Không có mã sợi này",
      "results.yarnCode": "Mã sợi",
      "results.worksheet": "Trang tính",
      "results.mainYarnCode": "Mã sợi chính",
      "results.rackNumber": "Số kệ",
      "results.floor": "Tầng",
      "results.rackNotAssigned": "Chưa gán kệ",
      "results.showInRack": "Xem trên sơ đồ kệ",
      "results.status.required": "Cần - Mới",
      "results.status.not-required": "Không cần",

      // Display field labels
      "field.Yarn name": "Tên sợi",
      "field.Color": "Màu sắc",
      "field.Kanban/Low Consumption": "Kanban/Tiêu thụ thấp",
      "field.Yarn Needed": "Sợi cần dùng",
      "field.Actual Stock Check": "Kiểm kho thực tế",
      "field.Active Cones": "Cuộn đang dùng",
      "field.New Cones": "Cuộn mới",

      // Stock Editor
      "stock.title": "Cập nhật Kiểm kho thực tế",
      "stock.clear": "Xóa",
      "stock.clearAria": "Xóa giá trị Kiểm kho thực tế",
      "stock.updatesScope": "Cập nhật: {sheets}",
      "stock.emptyPlaceholder": "Trống",
      "stock.valueAria": "Giá trị Kiểm kho thực tế",
      "stock.unitAria": "Đơn vị",
      "stock.unitKg": "Kg",
      "stock.unitCones": "Cuộn (Cones)",
      "stock.decreaseAria": "Giảm tồn kho",
      "stock.increaseAria": "Tăng tồn kho",
      "stock.stepLabel": "Bước (±)",
      "stock.stepAria": "Bước tăng/giảm",

      // LC Rack Layout (WMS)
      "wms.back": "← Quay lại",
      "wms.title": "KHO TIÊU THỤ THẤP (LC)",
      "wms.subtitlePrefix": "Tòa LC · Khu vực lưu trữ sợi · ",
      "wms.lastUpdated": "Cập nhật lần cuối: {time}",
      "wms.searchLabel": "Tìm mã sợi, kệ hoặc tầng",
      "wms.searchPlaceholder": "Tìm mã sợi, kệ hoặc tầng…",
      "wms.locate": "Tìm vị trí",
      "wms.modeView": "Xem",
      "wms.modeEdit": "Sửa sơ đồ",
      "wms.syncTitle": "Cấu hình đồng bộ đám mây nhiều thiết bị",
      "wms.sync.local": "Chỉ cục bộ",
      "wms.sync.synced": "Đã đồng bộ",
      "wms.sync.saving": "Đang lưu…",
      "wms.sync.syncing": "Đang đồng bộ…",
      "wms.sync.offline": "Ngoại tuyến",
      "wms.sync.error": "Lỗi đồng bộ",
      "wms.conflictText": "Một thiết bị khác đã cập nhật sơ đồ kho này.",
      "wms.conflictReload": "Tải phiên bản mới nhất",
      "wms.conflictDismiss": "Đóng",
      "wms.card.totalRacks": "Tổng số kệ",
      "wms.card.totalFloors": "Tổng số tầng",
      "wms.card.occupied": "Vị trí đã có hàng",
      "wms.card.available": "Vị trí còn trống",
      "wms.toolbar.addRack": "+ Thêm kệ",
      "wms.toolbar.duplicate": "Nhân bản",
      "wms.toolbar.delete": "Xóa",
      "wms.toolbar.autoArrange": "Tự sắp xếp",
      "wms.toolbar.undo": "Hoàn tác",
      "wms.toolbar.redo": "Làm lại",
      "wms.toolbar.cancel": "Hủy thay đổi",
      "wms.toolbar.save": "Lưu thay đổi",
      "wms.legend.occupied": "Có hàng",
      "wms.legend.available": "Còn trống",
      "wms.legend.selected": "Đang chọn",
      "wms.legend.attention": "Cần chú ý",
      "wms.zoom.fit": "Vừa màn hình",
      "wms.zoom.reset": "Đặt lại góc nhìn",
      "wms.status.viewActive": "Chế độ Xem đang bật — chọn bất kỳ kệ hoặc tầng nào để xem chi tiết, hoặc chuyển sang Sửa sơ đồ để thay đổi.",
      "wms.status.viewReadOnly": "Chế độ Xem đang bật — sơ đồ ở chế độ chỉ đọc để tránh thay đổi nhầm.",
      "wms.status.disconnected": "Đã ngắt kết nối đồng bộ đám mây (chế độ Chỉ cục bộ).",
      "wms.confirm.disconnect": "Ngắt kết nối thiết bị này khỏi đồng bộ đám mây và chuyển sang chế độ Chỉ cục bộ?",
      "wms.inspector.heading": "Chi tiết Kệ & Tầng",

      // Dialogs (WMS)
      "dlg.arrange.title": "Tự sắp xếp kệ",
      "dlg.arrange.desc": "Chọn số cột hoặc số hàng khi sắp xếp tất cả các kệ.",
      "dlg.arrange.byCols": "Theo cột",
      "dlg.arrange.byRows": "Theo hàng",
      "dlg.arrange.colsLabel": "Số cột",
      "dlg.arrange.cancel": "Hủy",
      "dlg.arrange.apply": "Áp dụng",

      "dlg.sync.title": "Cài đặt đồng bộ đám mây (Supabase)",
      "dlg.sync.descHtml": "Kết nối dự án Supabase để đồng bộ Sơ đồ kệ LC trên nhiều thiết bị theo thời gian thực. Chạy <code>supabase-setup.sql</code> một lần trong Supabase SQL Editor trước.",
      "dlg.sync.url": "Supabase Project URL",
      "dlg.sync.key": "Khóa công khai Supabase anon",
      "dlg.sync.layoutId": "Mã sơ đồ (Layout ID)",
      "dlg.sync.user": "Tên của bạn / Thiết bị",
      "dlg.sync.userPlaceholder": "ví dụ: Máy tính bảng 1",
      "dlg.sync.securityNoteHtml": "Chỉ dùng khóa công khai <strong>anon</strong> trong trình duyệt — tuyệt đối không nhập khóa bí mật <code>service_role</code>.",
      "dlg.sync.disconnect": "Ngắt kết nối",
      "dlg.sync.syncNow": "Đồng bộ ngay",
      "dlg.sync.close": "Đóng",
      "dlg.sync.saveConnect": "Lưu & Kết nối",

      "dlg.auth.title": "Mở khóa Sửa sơ đồ",
      "dlg.auth.desc": "Nhập mật khẩu chỉnh sửa kho để thay đổi kệ, vị trí hoặc nhãn sợi. Việc xác thực được thực hiện an toàn trên máy chủ.",
      "dlg.auth.password": "Mật khẩu chỉnh sửa",
      "dlg.auth.passwordPlaceholder": "Nhập mật khẩu",
      "dlg.auth.show": "Hiện",
      "dlg.auth.hide": "Ẩn",
      "dlg.auth.cancel": "Hủy",
      "dlg.auth.submit": "Mở khóa chế độ sửa",

      "dlg.label.title": "Chỉnh sửa nhãn sợi",
      "dlg.label.desc": "Cập nhật nhãn này hoặc phân bổ sang kệ, tầng hoặc khu vực sàn kho khác. Thao tác này không thay đổi dữ liệu gốc trong Yarn Master.",
      "dlg.label.code": "Mã sợi",
      "dlg.label.note": "Ghi chú (tùy chọn)",
      "dlg.label.location": "Vị trí / Phân bổ",
      "dlg.label.cancel": "Hủy",
      "dlg.label.save": "Lưu nhãn",

      // Label context menu
      "menu.duplicate": "Nhân bản nhãn",
      "menu.edit": "Sửa thông tin",
      "menu.move": "Di chuyển / Phân bổ",
      "menu.resetPos": "Đặt lại về ô tầng",
      "menu.delete": "Xóa nhãn"
    }
  };

  let currentLang = loadSavedLanguage();
  const listeners = new Set();
  let pendingLang = null;

  function loadSavedLanguage() {
    try {
      const saved = global.localStorage.getItem(STORAGE_KEY);
      if (saved && SUPPORTED_LANGS.indexOf(saved) >= 0) {
        return saved;
      }
    } catch (error) {
      // Ignore storage access errors
    }
    return DEFAULT_LANG;
  }

  function saveLanguage(lang) {
    try {
      global.localStorage.setItem(STORAGE_KEY, lang);
    } catch (error) {
      // Ignore storage access errors
    }
  }

  function interpolate(template, params) {
    if (!params) return template;
    return String(template).replace(/\{(\w+)\}/g, function (match, key) {
      return Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match;
    });
  }

  function t(key, params) {
    const dict = TRANSLATIONS[currentLang] || TRANSLATIONS[DEFAULT_LANG];
    const fallback = TRANSLATIONS[DEFAULT_LANG];
    const raw = Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : (Object.prototype.hasOwnProperty.call(fallback, key) ? fallback[key] : key);
    return interpolate(raw, params);
  }

  function getLang() {
    return currentLang;
  }

  function updateToggleUi() {
    document.querySelectorAll("[data-lang]").forEach(function (btn) {
      const active = btn.getAttribute("data-lang") === currentLang;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function applyTranslations(root) {
    const scope = root || document;
    document.documentElement.lang = currentLang;
    document.title = t("app.title");

    scope.querySelectorAll("[data-i18n]").forEach(function (el) {
      const key = el.getAttribute("data-i18n");
      if (!key) return;
      el.textContent = t(key);
    });

    scope.querySelectorAll("[data-i18n-html]").forEach(function (el) {
      const key = el.getAttribute("data-i18n-html");
      if (!key) return;
      el.innerHTML = t(key);
    });

    scope.querySelectorAll("[data-i18n-placeholder]").forEach(function (el) {
      const key = el.getAttribute("data-i18n-placeholder");
      if (!key) return;
      el.setAttribute("placeholder", t(key));
    });

    scope.querySelectorAll("[data-i18n-title]").forEach(function (el) {
      const key = el.getAttribute("data-i18n-title");
      if (!key) return;
      el.setAttribute("title", t(key));
    });

    scope.querySelectorAll("[data-i18n-aria-label]").forEach(function (el) {
      const key = el.getAttribute("data-i18n-aria-label");
      if (!key) return;
      el.setAttribute("aria-label", t(key));
    });

    updateToggleUi();
  }

  function setLang(nextLang, options) {
    if (SUPPORTED_LANGS.indexOf(nextLang) < 0) return false;
    const force = Boolean(options && options.force);
    if (!force && nextLang === currentLang) return false;

    currentLang = nextLang;
    saveLanguage(nextLang);
    applyTranslations(document);

    listeners.forEach(function (cb) {
      try {
        cb(currentLang);
      } catch (error) {
        // Keep other listeners running
      }
    });

    try {
      document.dispatchEvent(new CustomEvent("yarncheck:languagechange", { detail: { lang: currentLang } }));
    } catch (error) {
      // Ignore if CustomEvent unavailable
    }
    return true;
  }

  function onChange(callback) {
    if (typeof callback !== "function") return function () {};
    listeners.add(callback);
    return function () {
      listeners.delete(callback);
    };
  }

  function openConfirmDialog(targetLang) {
    if (targetLang === currentLang) return;
    if (SUPPORTED_LANGS.indexOf(targetLang) < 0) return;

    const dialog = document.getElementById("lang-confirm-dialog");
    const titleEl = document.getElementById("lang-confirm-title");
    const messageEl = document.getElementById("lang-confirm-message");
    const cancelBtn = document.getElementById("lang-confirm-cancel");
    const okBtn = document.getElementById("lang-confirm-ok");

    if (!dialog || typeof dialog.showModal !== "function") {
      const ok = global.confirm(t("lang.confirmMessage", { target: t("lang.name." + targetLang) }));
      if (ok) setLang(targetLang);
      return;
    }

    pendingLang = targetLang;
    if (titleEl) titleEl.textContent = t("lang.confirmTitle");
    if (messageEl) messageEl.textContent = t("lang.confirmMessage", { target: t("lang.name." + targetLang) });
    if (cancelBtn) cancelBtn.textContent = t("lang.confirmCancel");
    if (okBtn) okBtn.textContent = t("lang.confirmOk");

    if (!dialog.open) {
      dialog.showModal();
    }
  }

  function bindUi() {
    document.querySelectorAll("[data-lang]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const targetLang = btn.getAttribute("data-lang");
        openConfirmDialog(targetLang);
      });
    });

    const dialog = document.getElementById("lang-confirm-dialog");
    const form = document.getElementById("lang-confirm-form");
    const cancelBtn = document.getElementById("lang-confirm-cancel");

    if (cancelBtn && dialog) {
      cancelBtn.addEventListener("click", function () {
        pendingLang = null;
        dialog.close();
      });
    }

    if (form && dialog) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        const next = pendingLang;
        pendingLang = null;
        dialog.close();
        if (next) setLang(next);
      });
    }

    if (dialog) {
      dialog.addEventListener("cancel", function () {
        pendingLang = null;
      });
    }
  }

  function init() {
    applyTranslations(document);
    bindUi();
  }

  global.YarnI18n = {
    t: t,
    getLang: getLang,
    setLang: setLang,
    onChange: onChange,
    applyTranslations: applyTranslations,
    requestLanguageChange: openConfirmDialog,
    init: init
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window);
