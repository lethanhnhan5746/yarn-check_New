// Optional deployment-wide Supabase configuration for LC Rack Layout cloud sync.
// Leave blank to configure per-device using the in-app "Cloud Sync" dialog.
// ONLY use the Supabase Project URL and public "anon" key here.
// NEVER put a secret "service_role" key in browser code.
window.YARN_CHECK_CLOUD_CONFIG = {
  supabaseUrl: "https://azstfjckvjthbmlygtuh.supabase.co/rest/v1/",
  supabaseAnonKey: "sb_publishable_jxx0UNtZP82ubXejBVgnEg_EwowWKRJ",
  layoutId: "lc-warehouse",
  table: "warehouse_layouts",
  // Optional backend proxy for cloud OCR / handwriting AI (Google Vision, Azure AI Vision, PaddleOCR, etc.)
  // NEVER put third-party API keys here. Keep secrets strictly on your backend proxy server.
  ocr: {
    proxyUrl: "",
    provider: "google-vision",
    mode: "auto",
    lang: "eng",
    handwritingModel: "Xenova/trocr-small-handwritten"
  }
};
