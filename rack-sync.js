(function () {
  "use strict";

  const SETTINGS_KEY = "yarn-check-cloud-settings:v1";
  const SESSION_KEY = "yarn-check-edit-session:v1";
  const POLL_INTERVAL_MS = 30000;

  function loadEditSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.token || !parsed.expiresAt || !parsed.layoutId) return null;
      if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
        sessionStorage.removeItem(SESSION_KEY);
        return null;
      }
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function saveEditSession(layoutId, token, expiresAt) {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        layoutId: layoutId,
        token: token,
        expiresAt: expiresAt
      }));
    } catch (error) {
      // Ignore storage errors
    }
  }

  function clearEditSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (error) {
      // Ignore storage errors
    }
  }

  function normalizeSupabaseUrl(url) {
    return String(url || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/i, "");
  }

  function loadSettings() {
    const defaults = window.YARN_CHECK_CLOUD_CONFIG || {};
    let stored = {};
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) stored = JSON.parse(raw) || {};
    } catch (error) {
      stored = {};
    }
    return {
      supabaseUrl: normalizeSupabaseUrl(stored.supabaseUrl || defaults.supabaseUrl || ""),
      supabaseAnonKey: String(stored.supabaseAnonKey || defaults.supabaseAnonKey || "").trim(),
      layoutId: String(stored.layoutId || defaults.layoutId || "lc-warehouse").trim() || "lc-warehouse",
      table: String(stored.table || defaults.table || "warehouse_layouts").trim() || "warehouse_layouts",
      userName: String(stored.userName || "").trim() || "Warehouse Device"
    };
  }

  function saveSettings(next) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        supabaseUrl: normalizeSupabaseUrl(next.supabaseUrl || ""),
        supabaseAnonKey: String(next.supabaseAnonKey || "").trim(),
        layoutId: String(next.layoutId || "lc-warehouse").trim() || "lc-warehouse",
        table: String(next.table || "warehouse_layouts").trim() || "warehouse_layouts",
        userName: String(next.userName || "").trim() || "Warehouse Device"
      }));
      return true;
    } catch (error) {
      return false;
    }
  }

  function clearStoredSettings() {
    try {
      localStorage.removeItem(SETTINGS_KEY);
    } catch (error) {
      // Ignore storage errors
    }
  }

  let settings = loadSettings();
  let client = null;
  let channel = null;
  let pollTimer = null;
  let state = "local"; // local | synced | saving | syncing | offline | error
  let lastSyncedAt = null;
  let lastError = "";
  let listeners = {
    onStatusChange: null,
    onRemoteUpdate: null
  };

  function isConfigured() {
    return Boolean(settings.supabaseUrl && settings.supabaseAnonKey);
  }

  function isOnline() {
    return typeof navigator.onLine === "boolean" ? navigator.onLine : true;
  }

  function emitStatus(nextState, errorMessage) {
    state = nextState;
    lastError = errorMessage || "";
    if (typeof listeners.onStatusChange === "function") {
      listeners.onStatusChange({
        state: state,
        lastSyncedAt: lastSyncedAt,
        lastError: lastError,
        configured: isConfigured(),
        userName: settings.userName
      });
    }
  }

  function ensureClient() {
    if (!isConfigured()) return null;
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      throw new Error("Supabase SDK did not load. Check your internet connection.");
    }
    if (!client) {
      client = window.supabase.createClient(settings.supabaseUrl, settings.supabaseAnonKey);
    }
    return client;
  }

  function stopSubscriptions() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (channel && client) {
      try {
        client.removeChannel(channel);
      } catch (error) {
        // Ignore cleanup errors
      }
    }
    channel = null;
  }

  async function fetchRemoteLayout() {
    if (!isConfigured()) {
      emitStatus("local");
      return { status: "local", row: null };
    }
    if (!isOnline()) {
      emitStatus("offline");
      return { status: "offline", row: null };
    }

    emitStatus("syncing");
    try {
      const sb = ensureClient();
      const { data, error } = await sb
        .from(settings.table)
        .select("id, layout_json, version, updated_at, updated_by")
        .eq("id", settings.layoutId)
        .maybeSingle();

      if (error) {
        emitStatus("error", error.message);
        return { status: "error", error: error.message };
      }

      lastSyncedAt = new Date().toISOString();
      emitStatus("synced");
      return { status: "ok", row: data || null };
    } catch (error) {
      const msg = error && error.message ? error.message : String(error);
      emitStatus(isOnline() ? "error" : "offline", msg);
      return { status: "error", error: msg };
    }
  }

  function getEditSession() {
    const sess = loadEditSession();
    if (!sess) return null;
    if (sess.layoutId !== settings.layoutId) return null;
    return sess;
  }

  function hasValidEditSession() {
    return Boolean(getEditSession());
  }

  async function verifyEditPassword(password) {
    if (!isConfigured()) {
      return {
        ok: false,
        error: "Cloud Sync (Supabase) is not configured. Configure Supabase in Cloud Sync Settings to enable backend password authentication."
      };
    }
    if (!isOnline()) {
      return {
        ok: false,
        error: "Device is offline. An internet connection is required to verify your password."
      };
    }
    try {
      const sb = ensureClient();
      const { data, error } = await sb.rpc("verify_layout_edit_password", {
        p_layout_id: settings.layoutId,
        p_password: String(password == null ? "" : password)
      });
      if (error) {
        return { ok: false, error: error.message || "Authentication failed." };
      }
      if (!data || !data.ok || !data.token) {
        return { ok: false, error: (data && data.error) || "Incorrect password." };
      }
      saveEditSession(settings.layoutId, data.token, data.expires_at);
      return { ok: true, expiresAt: data.expires_at };
    } catch (error) {
      const msg = error && error.message ? error.message : String(error);
      return { ok: false, error: msg };
    }
  }

  async function pushLayout(layoutData, expectedVersion) {
    if (!isConfigured()) {
      emitStatus("local");
      return { status: "local" };
    }
    if (!isOnline()) {
      emitStatus("offline");
      return { status: "offline", error: "Device is offline. Changes could not be saved to the cloud." };
    }

    const editSession = getEditSession();
    if (!editSession) {
      return {
        status: "unauthorized",
        error: "Edit session expired or locked. Please authenticate with the Edit Layout password."
      };
    }

    emitStatus("saving");
    try {
      const sb = ensureClient();
      const payload = Object.assign({}, layoutData, {
        updatedBy: settings.userName
      });

      const { data, error } = await sb.rpc("save_layout_with_session", {
        p_layout_id: settings.layoutId,
        p_token: editSession.token,
        p_layout_json: payload,
        p_expected_version: expectedVersion || 0,
        p_updated_by: settings.userName
      });

      if (error) {
        emitStatus("error", error.message);
        return { status: "error", error: error.message };
      }

      if (!data || data.status === "unauthorized") {
        clearEditSession();
        emitStatus("synced");
        return {
          status: "unauthorized",
          error: (data && data.error) || "Edit session expired. Please sign in again."
        };
      }

      if (data.status === "conflict") {
        emitStatus("synced");
        return { status: "conflict", serverRow: data.serverRow || null };
      }

      if (data.status === "saved" && data.row) {
        lastSyncedAt = new Date().toISOString();
        emitStatus("synced");
        return { status: "saved", row: data.row };
      }

      emitStatus("error", "Unexpected response while saving layout.");
      return { status: "error", error: "Unexpected response while saving layout." };
    } catch (error) {
      const msg = error && error.message ? error.message : String(error);
      emitStatus(isOnline() ? "error" : "offline", msg);
      return { status: "error", error: msg };
    }
  }

  function startSubscriptions() {
    stopSubscriptions();
    if (!isConfigured()) {
      emitStatus("local");
      return;
    }
    if (!isOnline()) {
      emitStatus("offline");
      return;
    }

    try {
      const sb = ensureClient();
      channel = sb
        .channel("warehouse_layouts:" + settings.layoutId)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: settings.table,
            filter: "id=eq." + settings.layoutId
          },
          function (payload) {
            if (!payload || !payload.new) return;
            lastSyncedAt = new Date().toISOString();
            emitStatus("synced");
            if (typeof listeners.onRemoteUpdate === "function") {
              listeners.onRemoteUpdate(payload.new, "realtime");
            }
          }
        )
        .subscribe();
    } catch (error) {
      // Realtime may fail behind strict corporate proxies — polling fallback stays active
    }

    pollTimer = setInterval(async function () {
      if (!isConfigured() || !isOnline()) return;
      const result = await fetchRemoteLayout();
      if (result.status === "ok" && result.row && typeof listeners.onRemoteUpdate === "function") {
        listeners.onRemoteUpdate(result.row, "poll");
      }
    }, POLL_INTERVAL_MS);
  }

  function configure(nextSettings) {
    saveSettings(nextSettings);
    settings = loadSettings();
    client = null;
    clearEditSession();
    stopSubscriptions();
    if (!isConfigured()) {
      emitStatus("local");
      return;
    }
    startSubscriptions();
  }

  function disconnect() {
    clearStoredSettings();
    clearEditSession();
    settings = loadSettings();
    client = null;
    stopSubscriptions();
    emitStatus(isConfigured() ? "syncing" : "local");
  }

  function init(callbacks) {
    if (callbacks) {
      listeners.onStatusChange = callbacks.onStatusChange || null;
      listeners.onRemoteUpdate = callbacks.onRemoteUpdate || null;
    }

    window.addEventListener("online", function () {
      if (!isConfigured()) return;
      startSubscriptions();
      fetchRemoteLayout().then(function (result) {
        if (result.status === "ok" && result.row && typeof listeners.onRemoteUpdate === "function") {
          listeners.onRemoteUpdate(result.row, "reconnect");
        }
      });
    });

    window.addEventListener("offline", function () {
      stopSubscriptions();
      if (isConfigured()) emitStatus("offline");
    });

    if (!isConfigured()) {
      emitStatus("local");
      return;
    }

    if (!isOnline()) {
      emitStatus("offline");
      return;
    }

    startSubscriptions();
    fetchRemoteLayout().then(function (result) {
      if (result.status === "ok" && result.row && typeof listeners.onRemoteUpdate === "function") {
        listeners.onRemoteUpdate(result.row, "init");
      }
    });
  }

  window.YarnRackSync = {
    init: init,
    configure: configure,
    disconnect: disconnect,
    getSettings: function () { return Object.assign({}, settings); },
    isConfigured: isConfigured,
    isOnline: isOnline,
    getState: function () {
      return {
        state: state,
        lastSyncedAt: lastSyncedAt,
        lastError: lastError,
        configured: isConfigured(),
        userName: settings.userName
      };
    },
    fetchRemoteLayout: fetchRemoteLayout,
    pushLayout: pushLayout,
    verifyEditPassword: verifyEditPassword,
    getEditSession: getEditSession,
    hasValidEditSession: hasValidEditSession,
    clearEditSession: clearEditSession
  };
}());
