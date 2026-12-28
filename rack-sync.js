(function () {
  "use strict";

  const SETTINGS_KEY = "yarn-check-cloud-settings:v1";
  const POLL_INTERVAL_MS = 30000;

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

  async function pushLayout(layoutData, expectedVersion) {
    if (!isConfigured()) {
      emitStatus("local");
      return { status: "local" };
    }
    if (!isOnline()) {
      emitStatus("offline");
      return { status: "offline", error: "Device is offline. Changes could not be saved to the cloud." };
    }

    emitStatus("saving");
    try {
      const sb = ensureClient();
      const payload = Object.assign({}, layoutData, {
        updatedBy: settings.userName
      });

      // If no row exists yet on the server (expectedVersion is null/0), insert version 1
      if (!expectedVersion || expectedVersion < 1) {
        const { data: existing, error: checkError } = await sb
          .from(settings.table)
          .select("id, layout_json, version, updated_at, updated_by")
          .eq("id", settings.layoutId)
          .maybeSingle();

        if (checkError) {
          emitStatus("error", checkError.message);
          return { status: "error", error: checkError.message };
        }

        if (existing) {
          emitStatus("synced");
          return { status: "conflict", serverRow: existing };
        }

        const { data: inserted, error: insertError } = await sb
          .from(settings.table)
          .insert({
            id: settings.layoutId,
            layout_json: payload,
            version: 1,
            updated_by: settings.userName
          })
          .select("id, layout_json, version, updated_at, updated_by")
          .single();

        if (insertError) {
          // Concurrent insert conflict
          if (insertError.code === "23505") {
            const latest = await fetchRemoteLayout();
            return { status: "conflict", serverRow: latest.row || null };
          }
          emitStatus("error", insertError.message);
          return { status: "error", error: insertError.message };
        }

        lastSyncedAt = new Date().toISOString();
        emitStatus("synced");
        return { status: "saved", row: inserted };
      }

      // Atomic optimistic concurrency update: succeeds only if server version matches expectedVersion
      const nextVersion = expectedVersion + 1;
      const { data: updatedRows, error: updateError } = await sb
        .from(settings.table)
        .update({
          layout_json: payload,
          version: nextVersion,
          updated_by: settings.userName
        })
        .eq("id", settings.layoutId)
        .eq("version", expectedVersion)
        .select("id, layout_json, version, updated_at, updated_by");

      if (updateError) {
        emitStatus("error", updateError.message);
        return { status: "error", error: updateError.message };
      }

      if (!updatedRows || updatedRows.length === 0) {
        // Another device updated the layout before us — fetch latest without overwriting
        const { data: serverRow } = await sb
          .from(settings.table)
          .select("id, layout_json, version, updated_at, updated_by")
          .eq("id", settings.layoutId)
          .maybeSingle();
        emitStatus("synced");
        return { status: "conflict", serverRow: serverRow || null };
      }

      lastSyncedAt = new Date().toISOString();
      emitStatus("synced");
      return { status: "saved", row: updatedRows[0] };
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
    stopSubscriptions();
    if (!isConfigured()) {
      emitStatus("local");
      return;
    }
    startSubscriptions();
  }

  function disconnect() {
    clearStoredSettings();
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
    pushLayout: pushLayout
  };
}());
