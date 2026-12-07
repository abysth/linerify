Linerify.register({
  id: "custom-background",
  name: "Custom Background",

  setup: function (api) {
    var LS_KEY = "linerify:custom-bg";
    var DB_NAME = "linerify";
    var STORE = "assets";
    var ASSET_KEY = "custom-background:upload";
    var DEFAULTS = {
      mode: "preset",
      preset: "nebula",
      url: "",
      opacity: 0.55,
      blur: 14,
      brightness: 0.72,
      saturation: 1.25,
      glassAlpha: 0.68
    };

    var PRESETS = {
      nebula: "radial-gradient(1200px 700px at 15% 15%, rgba(168,85,247,.55), transparent 60%), radial-gradient(1000px 650px at 85% 20%, rgba(56,189,248,.48), transparent 58%), radial-gradient(900px 600px at 50% 95%, rgba(236,72,153,.42), transparent 62%), linear-gradient(135deg, #070514 0%, #12092b 50%, #07131e 100%)",
      tokyo: "radial-gradient(900px 600px at 80% 10%, rgba(244,63,94,.42), transparent 55%), radial-gradient(1000px 700px at 15% 85%, rgba(34,211,238,.36), transparent 60%), linear-gradient(160deg, #090b16 0%, #1a102c 55%, #0c1926 100%)",
      aurora: "radial-gradient(1100px 550px at 25% 0%, rgba(16,185,129,.45), transparent 60%), radial-gradient(900px 550px at 78% 12%, rgba(99,102,241,.48), transparent 60%), linear-gradient(180deg, #030712 0%, #081c24 100%)",
      sunset: "radial-gradient(1000px 650px at 50% 15%, rgba(251,146,60,.48), transparent 60%), radial-gradient(900px 600px at 85% 85%, rgba(225,29,72,.42), transparent 60%), linear-gradient(180deg, #160915 0%, #24101f 55%, #0c0710 100%)",
      emerald: "radial-gradient(1000px 650px at 20% 20%, rgba(52,211,153,.35), transparent 60%), radial-gradient(800px 600px at 85% 80%, rgba(20,184,166,.3), transparent 60%), linear-gradient(160deg, #040d0b 0%, #091e1a 100%)"
    };

    function readCfg() {
      try {
        var raw = localStorage.getItem(LS_KEY);
        return Object.assign({}, DEFAULTS, raw ? JSON.parse(raw) : {});
      } catch (e) {
        return Object.assign({}, DEFAULTS);
      }
    }

    function writeCfg(next) {
      var clean = Object.assign({}, next);
      /* Large base64 images live in IndexedDB, never in the 5 MB quota. */
      delete clean.dataUrl;
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(clean));
      } catch (e) {
        console.error("[Linerify:custom-background] storage full", e);
      }
    }

    var dbPromise = null;
    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise(function (resolve, reject) {
        if (typeof indexedDB === "undefined") {
          reject(new Error("IndexedDB unavailable"));
          return;
        }
        var request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = function () {
          var db = request.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        };
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { reject(request.error); };
      });
      return dbPromise;
    }

    function idbGet(key) {
      return openDb().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(STORE, "readonly");
          var request = tx.objectStore(STORE).get(key);
          request.onsuccess = function () { resolve(request.result || ""); };
          request.onerror = function () { reject(request.error); };
        });
      });
    }

    function idbPut(key, value) {
      return openDb().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).put(value, key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { reject(tx.error); };
        });
      });
    }

    function idbDelete(key) {
      return openDb().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).delete(key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { reject(tx.error); };
        });
      });
    }

    var uploadSrc = "";
    var uploadReady = false;

    function persistUpload(value) {
      uploadSrc = value;
      uploadReady = true;
      return idbPut(ASSET_KEY, value).catch(function (error) {
        console.error("[Linerify:custom-background] IndexedDB write failed, falling back to localStorage", error);
        try {
          var cfg = readCfg();
          cfg.dataUrl = value;
          localStorage.setItem(LS_KEY, JSON.stringify(cfg));
        } catch (e) {
          console.error("[Linerify:custom-background] upload could not be persisted", e);
        }
      });
    }

    function loadUpload() {
      var cfg = readCfg();
      if (cfg.dataUrl) {
        /* One-time migration from the old localStorage format. */
        uploadSrc = cfg.dataUrl;
        uploadReady = true;
        persistUpload(cfg.dataUrl);
        writeCfg(cfg);
        return;
      }
      idbGet(ASSET_KEY)
        .then(function (value) {
          uploadSrc = value || "";
          uploadReady = true;
          render();
        })
        .catch(function () {
          uploadReady = true;
        });
    }

    var layer = document.getElementById("linerify-custom-bg");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "linerify-custom-bg";
      layer.setAttribute("aria-hidden", "true");
      document.body.insertBefore(layer, document.body.firstChild);
    }

    var styleEl = api.addStyle([
      "html.linerify-custom-bg #linerify-custom-bg {",
      "  position: fixed; inset: -6%; z-index: 0; pointer-events: none;",
      "  background-position: center; background-size: cover; background-repeat: no-repeat;",
      "  transition: opacity 0.45s ease, filter 0.35s ease;",
      "}",
      "html.linerify-custom-bg #linerify-custom-bg::after {",
      "  content: ''; position: absolute; inset: 0;",
      "  background: radial-gradient(closest-side at 50% 45%, transparent 30%, rgba(5,5,10,0.72) 100%);",
      "  opacity: var(--linerify-bg-vignette, 1);",
      "}",
      "html.linerify-custom-bg .app-shell-enter { background-color: transparent !important; background-image: none !important; }",
      "html.linerify-custom-bg main {",
      "  background-color: color-mix(in oklab, var(--bg-primary, #0c0a14) var(--linerify-glass-pct, 68%), transparent) !important;",
      "  background-image: none !important;",
      "  backdrop-filter: blur(22px) saturate(1.25);",
      "}",
      "html.linerify-custom-bg [class*='h-[66px]'] {",
      "  background-color: color-mix(in oklab, var(--bg-primary, #0c0a14) 64%, transparent) !important;",
      "  backdrop-filter: blur(26px) saturate(1.3);",
      "}"
    ].join("\n"));

    document.documentElement.classList.add("linerify-custom-bg");

    function render() {
      var cfg = readCfg();
      var imgSrc = "";
      if (cfg.mode === "upload" && uploadSrc) {
        imgSrc = 'url("' + uploadSrc.replace(/["\\]/g, "") + '")';
      } else if (cfg.mode === "upload" && !uploadReady) {
        /* Storage read is async: show the preset until the image arrives. */
        imgSrc = PRESETS[cfg.preset] || PRESETS.nebula;
      } else if (cfg.mode === "url" && cfg.url) {
        imgSrc = 'url("' + cfg.url.replace(/["\\]/g, "") + '")';
      } else {
        imgSrc = PRESETS[cfg.preset] || PRESETS.nebula;
      }
      layer.style.backgroundImage = imgSrc;
      layer.style.opacity = String(cfg.opacity);
      layer.style.filter = "blur(" + cfg.blur + "px) brightness(" + cfg.brightness + ") saturate(" + cfg.saturation + ")";
      document.documentElement.style.setProperty("--linerify-glass-pct", Math.round(cfg.glassAlpha * 100) + "%");
      document.documentElement.style.setProperty("--linerify-bg-vignette", api.settings.get("vignette") === false ? "0" : "1");
    }

    window.__LINERIFY_CUSTOM_BG__ = {
      presets: Object.keys(PRESETS),
      get: readCfg,
      set: function (patch) {
        var next = Object.assign({}, readCfg(), patch);
        if (patch && patch.dataUrl) persistUpload(patch.dataUrl);
        if (patch && patch.mode === "upload" && !patch.dataUrl && !uploadSrc) {
          /* Nothing uploaded yet: keep presets visible. */
          next.mode = "preset";
        }
        writeCfg(next);
        render();
        return next;
      },
      reset: function () {
        uploadSrc = "";
        idbDelete(ASSET_KEY).catch(function () { /* nothing stored */ });
        writeCfg(DEFAULTS);
        render();
        return DEFAULTS;
      }
    };

    render();
    loadUpload();
    api._refreshBg = render;
  },

  onSetting: function (api) {
    if (api._refreshBg) api._refreshBg();
  },

  teardown: function () {
    document.documentElement.classList.remove("linerify-custom-bg");
    document.documentElement.style.removeProperty("--linerify-glass-pct");
    document.documentElement.style.removeProperty("--linerify-bg-vignette");
    var layer = document.getElementById("linerify-custom-bg");
    if (layer) layer.remove();
    delete window.__LINERIFY_CUSTOM_BG__;
  }
});
