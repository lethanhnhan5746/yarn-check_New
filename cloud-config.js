// Optional deployment-wide Supabase configuration for LC Rack Layout cloud sync.
// Leave blank to configure per-device using the in-app "Cloud Sync" dialog.
// ONLY use the Supabase Project URL and public "anon" key here.
// NEVER put a secret "service_role" key in browser code.
window.YARN_CHECK_CLOUD_CONFIG = {
  supabaseUrl: "https://azstfjckvjthbmlygtuh.supabase.co/rest/v1/",
  supabaseAnonKey: "sb_publishable_jxx0UNtZP82ubXejBVgnEg_EwowWKRJ",
  layoutId: "lc-warehouse",
  table: "warehouse_layouts"
};
