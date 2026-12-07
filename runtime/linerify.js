/*
 * Linerify runtime — injected into the Liner renderer.
 * API globale: window.Linerify
 */
(function () {
  "use strict";

  var CFG = window.__LINERIFY_CONFIG__ || { themes: [], plugins: [], snippets: [], looks: [], theme: "aurora", enabled: [] };
  var VERSION = CFG.version || "0.0.0";
  var BUILD_ID = CFG.buildId || VERSION;
  var LS = {
    enabled: "linerify:enabled",
    theme: "linerify:theme",
    options: "linerify:options",
    studio: "linerify:studio",
    userPlugins: "linerify:user-plugins",
    looks: "linerify:looks",
    pulse: "linerify:pulse"
  };

  var registry = new Map();
  var active = new Map();
  var listeners = new Map();
  var lastTrackKey = "";
  var LYRICS_STYLE_KEY = "linerify:lyrics";
  var LYRICS_STYLE_DEFAULTS = {
    size: 30,
    spacing: 1.5,
    align: "left",
    font: "",
    glow: true,
    blur: true,
    bold: true
  };
  var LYRICS_CACHE_MAX = 80;
  var lyricsCache = new Map();
  var lyricsPending = new Map();
  var ready = false;
  var dockHost = null;
  var dockActions = [];

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* storage unavailable */
    }
  }

  /*
   * Local overrides (panel / marketplace) are scoped to one build: a CLI
   * `linerify apply` changes BUILD_ID and config.json becomes authoritative
   * again. Reloads keep the overrides.
   */
  function readScoped(key, fallback) {
    var box = read(key, null);
    if (box && box.build === BUILD_ID && Object.prototype.hasOwnProperty.call(box, "value")) {
      return box.value;
    }
    return fallback;
  }

  function writeScoped(key, value) {
    write(key, { build: BUILD_ID, value: value });
  }

  function currentThemeId() {
    return readScoped(LS.theme, CFG.theme) || (CFG.themes[0] && CFG.themes[0].id) || null;
  }

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return function () {
      listeners.get(event) && listeners.get(event).delete(fn);
    };
  }

  function emit(event, payload) {
    var set = listeners.get(event);
    if (!set) return;
    set.forEach(function (fn) {
      try {
        fn(payload);
      } catch (e) {
        console.error("[Linerify] " + event + " listener", e);
      }
    });
  }

  function currentTrack() {
    try {
      var media = navigator.mediaSession && navigator.mediaSession.metadata;
      if (!media) return null;
      var artwork = media.artwork && media.artwork.length ? media.artwork[media.artwork.length - 1] : null;
      return {
        title: media.title || "",
        artist: media.artist || "",
        album: media.album || "",
        art: artwork ? artwork.src : null
      };
    } catch (e) {
      return null;
    }
  }

  function watchMediaSession() {
    function tick() {
      if (document.hidden) return;
      var track = currentTrack();
      var key = track ? track.title + "\u0000" + track.artist + "\u0000" + (track.art || "") : "";
      if (key !== lastTrackKey) {
        lastTrackKey = key;
        document.documentElement.dataset.linerifyTrack = track ? "on" : "off";
        emit("track", track);
      }
    }
    tick();
    setInterval(tick, 400);
  }

  /* ---------------- shared lyrics ---------------- */

  // LRC timestamps: [mm:ss.xx] or [mm:ss.xxx].
  function parseLrc(lrc) {
    var out = [];
    String(lrc || "").split(/\r?\n/).forEach(function (row) {
      var match = row.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
      if (match) {
        out.push({
          time: Number(match[1]) * 60 + Number(match[2]),
          text: match[3] || "\u266a"
        });
      }
    });
    return out;
  }

  function readLyricsStyle() {
    var stored = read(LYRICS_STYLE_KEY, null);
    return Object.assign({}, LYRICS_STYLE_DEFAULTS, stored && typeof stored === "object" ? stored : {});
  }

  function writeLyricsStyle(patch) {
    var next = Object.assign({}, readLyricsStyle(), patch || {});
    write(LYRICS_STYLE_KEY, next);
    emit("lyricsstyle", next);
    return next;
  }

  // One LRCLIB request per track, shared by every lyrics plugin.
  function loadLyrics(track) {
    if (!track || !track.title) {
      return Promise.resolve({ items: [], synced: false });
    }
    var key = ((track.artist || "") + "::" + track.title).toLowerCase();
    if (lyricsCache.has(key)) return Promise.resolve(lyricsCache.get(key));
    if (lyricsPending.has(key)) return lyricsPending.get(key);
    if (typeof fetch !== "function") {
      return Promise.reject(new Error("fetch is unavailable in this host"));
    }

    var url =
      "https://lrclib.net/api/get?track_name=" +
      encodeURIComponent(track.title) +
      "&artist_name=" +
      encodeURIComponent(track.artist || "");

    var request = fetch(url)
      .then(function (response) {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("LRCLIB HTTP " + response.status);
        return response.json();
      })
      .then(function (data) {
        var result;
        if (data && data.syncedLyrics) {
          result = { items: parseLrc(data.syncedLyrics), synced: true };
        } else if (data && data.plainLyrics) {
          result = {
            items: String(data.plainLyrics).split(/\r?\n/).filter(function (line) {
              return line.trim() !== "";
            }),
            synced: false
          };
        } else {
          result = { items: [], synced: false };
        }
        lyricsCache.set(key, result);
        if (lyricsCache.size > LYRICS_CACHE_MAX) {
          lyricsCache.delete(lyricsCache.keys().next().value);
        }
        return result;
      });

    lyricsPending.set(key, request);
    var clear = function () {
      lyricsPending.delete(key);
    };
    request.then(clear, clear);
    return request;
  }

  function makeApi(def) {
    var cleanups = [];
    var options = read(LS.options, {});
    var values = Object.assign({}, def.defaults || {}, options[def.id] || {});

    var api = {
      id: def.id,
      version: VERSION,
      buildId: BUILD_ID,
      snippets: CFG.snippets || [],
      track: currentTrack,
      addStyle: function (css) {
        var node = document.createElement("style");
        node.dataset.linerifyPlugin = def.id;
        node.textContent = css;
        document.head.appendChild(node);
        cleanups.push(function () {
          node.remove();
        });
        return function () {
          node.remove();
        };
      },
      on: function (event, fn) {
        var off = on(event, fn);
        cleanups.push(off);
        return off;
      },
      onTrack: function (fn) {
        return api.on("track", fn);
      },
      waitFor: function (selector, timeout) {
        var limit = typeof timeout === "number" ? timeout : 12000;
        return new Promise(function (resolve) {
          var found = document.querySelector(selector);
          if (found) return resolve(found);
          var observer = new MutationObserver(function () {
            var match = document.querySelector(selector);
            if (match) {
              observer.disconnect();
              clearTimeout(timer);
              resolve(match);
            }
          });
          observer.observe(document.documentElement, { childList: true, subtree: true });
          var timer = setTimeout(function () {
            observer.disconnect();
            resolve(null);
          }, limit);
          cleanups.push(function () {
            observer.disconnect();
            clearTimeout(timer);
          });
        });
      },
      q: function (selector) {
        return document.querySelector(selector);
      },
      qa: function (selector) {
        return Array.prototype.slice.call(document.querySelectorAll(selector));
      },
      /* Shared LRCLIB loader + lyrics display settings (Full App / Popup). */
      lyrics: {
        load: loadLyrics,
        parseLrc: parseLrc,
        style: {
          defaults: Object.assign({}, LYRICS_STYLE_DEFAULTS),
          read: readLyricsStyle,
          write: writeLyricsStyle
        }
      },
      /* Per-plugin persisted JSON, namespaced and removed with the plugin. */
      storage: {
        get: function (key, fallback) {
          return read("linerify:plugin:" + def.id + ":" + key, fallback);
        },
        set: function (key, value) {
          write("linerify:plugin:" + def.id + ":" + key, value);
        },
        remove: function (key) {
          try {
            localStorage.removeItem("linerify:plugin:" + def.id + ":" + key);
          } catch (e) {
            /* storage unavailable */
          }
        }
      },
      /* Interval that pauses while the window is hidden; auto-cleared on teardown. */
      every: function (ms, fn) {
        var timer = setInterval(function () {
          if (document.hidden) return;
          try {
            fn();
          } catch (e) {
            console.error("[Linerify] every " + def.id, e);
          }
        }, ms);
        var stop = function () {
          clearInterval(timer);
        };
        cleanups.push(stop);
        return stop;
      },
      addAction: function (opts) {
        return registerDockAction(def.id, opts, cleanups);
      },
      log: function () {
        var args = Array.prototype.slice.call(arguments);
        console.log.apply(console, ["%c[Linerify:" + def.id + "]", "color:#a78bfa"].concat(args));
      },
      settings: {
        all: function () {
          return Object.assign({}, values);
        },
        get: function (key) {
          return values[key];
        },
        set: function (key, value) {
          values[key] = value;
          var store = read(LS.options, {});
          store[def.id] = values;
          write(LS.options, store);
          if (typeof def.onSetting === "function") {
            try {
              def.onSetting(api, key, value);
            } catch (e) {
              console.error("[Linerify] onSetting " + def.id, e);
            }
          }
          emit("settings", { id: def.id, key: key, value: value });
        }
      }
    };

    /*
     * Legacy convention: plugins store extra cleanup in api._cleanup. Wrap it
     * so it runs at most once (teardown may call it, the runtime will too).
     */
    var cleanupFn = null;
    Object.defineProperty(api, "_cleanup", {
      configurable: true,
      get: function () {
        return cleanupFn;
      },
      set: function (fn) {
        if (typeof fn !== "function") {
          cleanupFn = null;
          return;
        }
        var done = false;
        cleanupFn = function () {
          if (done) return;
          done = true;
          try {
            fn();
          } catch (e) {
            console.error("[Linerify] cleanup " + def.id, e);
          }
        };
      }
    });

    return {
      api: api,
      cleanups: cleanups
    };
  }

  function activate(def) {
    if (active.has(def.id)) return;
    var made = makeApi(def);
    var record = { def: def, api: made.api, cleanups: made.cleanups };
    active.set(def.id, record);
    try {
      if (typeof def.setup === "function") {
        var result = def.setup(made.api);
        if (result && typeof result.then === "function") {
          result.catch(function (error) {
            console.error("[Linerify] setup " + def.id, error);
          });
        }
      }
    } catch (error) {
      console.error("[Linerify] setup " + def.id, error);
    }
  }

  function deactivate(id) {
    var record = active.get(id);
    if (!record) return;
    active.delete(id);
    try {
      if (typeof record.def.teardown === "function") record.def.teardown(record.api);
    } catch (error) {
      console.error("[Linerify] teardown " + id, error);
    }
    if (typeof record.api._cleanup === "function") record.api._cleanup();
    record.cleanups.forEach(function (cleanup) {
      try {
        cleanup();
      } catch (e) {
        /* ignore */
      }
    });
    record.cleanups.length = 0;
  }

  /* ---------------- user plugins (in-app, Windhawk-style) ---------------- */

  function userPluginRecords() {
    var list = read(LS.userPlugins, []);
    if (!Array.isArray(list)) return [];
    return list.filter(function (record) {
      return record && record.id && typeof record.code === "string";
    });
  }

  function saveUserPluginRecords(list) {
    write(LS.userPlugins, list);
  }

  function findUserPlugin(id) {
    var list = userPluginRecords();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function slugId(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  }

  function userPluginTemplate(id, name) {
    id = slugId(id) || "my-plugin";
    name = name || "My plugin";
    return [
      "Linerify.register({",
      '  id: "' + id + '",',
      '  name: "' + name + '",',
      "",
      "  setup: function (api) {",
      '    api.log("enabled");',
      "",
      "    // Inject CSS. It is removed automatically when the plugin is disabled.",
      "    api.addStyle(`",
      "      /* main { border-color: #ff6fae !important; } */",
      "    `);",
      "",
      "    // Hooks: track, theme, route, ready, settings, settings:<key>.",
      "    // api.onTrack(function (track) { console.log(track.title); });",
      "    // api.on('theme', function (id) { console.log(id); });",
      "    // api.waitFor('main').then(function (node) { ... });",
      "    // api.every(1000, function () { ... });",
      "    // api.addAction({ label: 'My action', onClick: function () {} });",
      "  },",
      "",
      "  teardown: function (api) {",
      "    // Optional manual cleanup. Styles and listeners are auto-removed.",
      "  }",
      "});",
      ""
    ].join("\n");
  }

  /*
   * Run user code with a scoped Linerify that captures the registered
   * definition, so the runtime knows exactly which plugin was written.
   */
  function compileUserPlugin(record) {
    var captured = null;
    var scoped = Object.create(window.Linerify);
    scoped.register = function (def) {
      captured = def;
      window.Linerify.register(def);
    };
    var run = new Function(
      "Linerify",
      record.code + "\n//# sourceURL=linerify-user-" + record.id + ".js"
    );
    run(scoped);
    if (!captured || typeof captured !== "object") {
      throw new Error("Code must call Linerify.register({ id, name, setup }).");
    }
    if (!captured.id) throw new Error("Linerify.register() needs an id.");
    captured.user = true;
    return captured;
  }

  function removeUserMeta(id) {
    for (var i = CFG.plugins.length - 1; i >= 0; i--) {
      if (CFG.plugins[i].id === id) CFG.plugins.splice(i, 1);
    }
  }

  function addUserMeta(record) {
    var meta = null;
    for (var i = 0; i < CFG.plugins.length; i++) {
      if (CFG.plugins[i].id === record.id) {
        meta = CFG.plugins[i];
        break;
      }
    }
    if (!meta) {
      meta = {
        id: record.id,
        name: record.name || record.id,
        description: record.description || "",
        kind: "plugin",
        user: true,
        settings: [],
        defaults: {}
      };
      CFG.plugins.push(meta);
    }
    meta.user = true;
    meta.name = record.name || meta.name || record.id;
    meta.description = record.description || meta.description || "";
    return meta;
  }

  function loadUserPlugins() {
    var list = userPluginRecords();
    var changed = false;
    list.forEach(function (record) {
      try {
        var def = compileUserPlugin(record);
        if (def.id !== record.id) {
          if (findUserPlugin(def.id)) {
            throw new Error('Plugin id "' + def.id + '" is already used.');
          }
          record.id = def.id;
          changed = true;
        }
        addUserMeta(record);
      } catch (error) {
        console.error("[Linerify] user plugin " + record.id, error);
      }
    });
    if (changed) saveUserPluginRecords(list);
  }

  function saveUserPlugin(input) {
    input = input || {};
    var id = slugId(input.id || input.name);
    if (!id) throw new Error("Plugin name is required (letters, digits, dash).");
    var list = userPluginRecords();
    var existing = findUserPlugin(id);
    var record = {
      id: id,
      name: String(input.name || (existing && existing.name) || id),
      description: String(input.description !== undefined ? input.description : (existing && existing.description) || ""),
      code: String(input.code || ""),
      enabled: input.enabled !== undefined ? !!input.enabled : existing ? !!existing.enabled : true
    };

    var def = compileUserPlugin(record);
    if (def.id !== id) {
      /* The code registers another id: adopt it instead of silently drifting. */
      if (findUserPlugin(def.id)) {
        throw new Error('A plugin with id "' + def.id + '" already exists.');
      }
      if (existing) {
        deactivate(existing.id);
        registry.delete(existing.id);
        removeUserMeta(existing.id);
        list = list.filter(function (item) {
          return item.id !== existing.id;
        });
      }
      record.id = def.id;
    }

    deactivate(record.id);
    var replaced = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === record.id) {
        list[i] = record;
        replaced = true;
        break;
      }
    }
    if (!replaced) list.push(record);
    saveUserPluginRecords(list);
    addUserMeta(record);
    setEnabled(record.id, record.enabled);
    emit("user-plugins", { action: "save", id: record.id });
    return record;
  }

  function removeUserPlugin(id) {
    if (!findUserPlugin(id)) return false;
    deactivate(id);
    registry.delete(id);
    saveUserPluginRecords(userPluginRecords().filter(function (record) {
      return record.id !== id;
    }));
    removeUserMeta(id);
    var set = enabledSet();
    set.delete(id);
    writeScoped(LS.enabled, Array.from(set));
    emit("user-plugins", { action: "remove", id: id });
    return true;
  }

  function enabledSet() {
    var stored = readScoped(LS.enabled, null);
    var set = new Set(Array.isArray(stored) ? stored : CFG.enabled || []);
    userPluginRecords().forEach(function (record) {
      if (record.enabled) set.add(record.id);
    });
    return set;
  }

  function setEnabled(id, value) {
    var set = enabledSet();
    if (value) set.add(id);
    else set.delete(id);
    writeScoped(LS.enabled, Array.from(set));
    if (findUserPlugin(id)) {
      var list = userPluginRecords();
      list.forEach(function (record) {
        if (record.id === id) record.enabled = !!value;
      });
      saveUserPluginRecords(list);
    }
    if (value) {
      var def = registry.get(id);
      if (def) activate(def);
    } else {
      deactivate(id);
    }
    emit("enabled", { id: id, value: value });
  }

  function applyTheme(id) {
    var theme = id || currentThemeId();
    if (!theme) return;
    var link = document.getElementById("linerify-theme");
    if (link) link.setAttribute("href", "./linerify/themes/" + theme + ".css");
    document.documentElement.dataset.linerifyTheme = theme;
    writeScoped(LS.theme, theme);
    emit("theme", theme);
  }

  function applyStudio(patch) {
    var st = read(LS.studio, {});
    if (patch) {
      st = Object.assign({}, st, patch);
      write(LS.studio, st);
    }
    var style = document.getElementById("linerify-studio-css");
    if (!style) {
      style = document.createElement("style");
      style.id = "linerify-studio-css";
      document.head.appendChild(style);
    }
    var rules = [];
    if (st.accent) {
      rules.push(
        "html:root { --linerify-accent: " + st.accent + " !important; " +
        "--linerify-accent-soft: color-mix(in oklab, " + st.accent + " 30%, transparent) !important; " +
        "--accent-brand: " + st.accent + " !important; " +
        "--accent-brand-text: " + st.accent + " !important; }"
      );
    }
    if (typeof st.radius === "number") {
      rules.push(
        "main, [class*='h-[66px]'], [class*='rounded-panel'] { border-radius: " + st.radius + "px !important; }"
      );
    }
    if (st.font) {
      rules.push("body, button, input { font-family: " + st.font + " !important; }");
    }
    if (st.css) {
      rules.push(st.css);
    }
    style.textContent = rules.join("\n");
    return st;
  }

  /* ---------------- looks (shareable scenes) ---------------- */

  var LOOK_CODE_PREFIX = "LNR1.";

  /* Applying a look changes theme + accent + backgrounds at once; a short
   * color glide (same selectors theme-fade uses) keeps the switch fluid
   * without permanently forcing transitions on the whole app. */
  var lookFadeTimer = 0;
  function ensureLookFadeCss() {
    if (document.getElementById("linerify-look-fade-css")) return;
    var style = document.createElement("style");
    style.id = "linerify-look-fade-css";
    style.textContent =
      "html.linerify-look-fade body,html.linerify-look-fade main,html.linerify-look-fade aside," +
      "html.linerify-look-fade [class*='h-[66px]'],html.linerify-look-fade [class*='rounded-panel']," +
      "html.linerify-look-fade [class*='bg-bg-']{" +
      "transition:background-color .55s ease,border-color .55s ease,color .4s ease,box-shadow .55s ease !important}";
    document.head.appendChild(style);
  }
  function startLookFade() {
    ensureLookFadeCss();
    var root = document.documentElement;
    root.classList.add("linerify-look-fade");
    clearTimeout(lookFadeTimer);
    lookFadeTimer = setTimeout(function () {
      root.classList.remove("linerify-look-fade");
    }, 750);
  }
  var ACTIVE_LOOK_KEY = "linerify:active-look";

  function clone(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (e) {
      return value;
    }
  }

  function uid(prefix) {
    return (prefix || "id") + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  }

  function mk(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function btn(label, className, onClick) {
    var node = mk("button", className || "s-btn", label);
    node.type = "button";
    if (onClick) node.addEventListener("click", onClick);
    return node;
  }

  function copyText(text) {
    function fallback() {
      var area = document.createElement("textarea");
      area.value = text;
      area.style.cssText = "position:fixed;opacity:0;pointer-events:none";
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      area.remove();
      return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }

  function looksStore() {
    var raw = read(LS.looks, null);
    var items = raw && Array.isArray(raw.items) ? raw.items : [];
    return items.filter(function (item) {
      return item && typeof item.id === "string" && item.snap && typeof item.snap === "object";
    });
  }

  function saveLooks(items) {
    write(LS.looks, { v: 1, items: items });
  }

  /* Curated scenes come from mods/shared/looks.json (injected by the build). */
  var BUILTIN_LOOKS = (CFG.looks || []).filter(function (look) {
    return look && typeof look.id === "string" && look.snap && typeof look.snap === "object";
  });

  function cleanOptions(options) {
    var out = {};
    if (!options || typeof options !== "object") return out;
    Object.keys(options).forEach(function (id) {
      if (options[id] && typeof options[id] === "object") out[id] = clone(options[id]);
    });
    return out;
  }

  function normalizeLook(raw) {
    var src = raw && raw.snap ? raw.snap : raw;
    if (!src || typeof src !== "object") throw new Error("This is not a Linerify look.");
    var snap = {
      v: 1,
      theme: typeof src.theme === "string" ? src.theme : null,
      enabled: Array.isArray(src.enabled)
        ? src.enabled.filter(function (id) { return typeof id === "string"; }).slice(0, 200)
        : [],
      options: cleanOptions(src.options),
      studio: {},
      bg: null
    };
    if (src.studio && typeof src.studio === "object") {
      if (typeof src.studio.accent === "string") snap.studio.accent = src.studio.accent;
      if (typeof src.studio.radius === "number") snap.studio.radius = src.studio.radius;
      if (typeof src.studio.font === "string") snap.studio.font = src.studio.font;
    }
    if (src.bg && typeof src.bg === "object") {
      snap.bg = clone(src.bg);
      delete snap.bg.dataUrl;
    }
    if (!snap.theme && !snap.enabled.length) throw new Error("The look is empty.");
    return snap;
  }

  function snapshotLook() {
    var enabled = Array.from(enabledSet()).filter(function (id) {
      return registry.has(id);
    });
    var all = read(LS.options, {});
    var options = {};
    enabled.forEach(function (id) {
      if (all[id] && typeof all[id] === "object") options[id] = clone(all[id]);
    });
    var studio = read(LS.studio, {});
    var snap = {
      v: 1,
      theme: currentThemeId(),
      enabled: enabled,
      options: options,
      studio: {},
      bg: null
    };
    ["accent", "radius", "font"].forEach(function (key) {
      if (studio && studio[key] !== undefined && studio[key] !== "") snap.studio[key] = studio[key];
    });
    if (enabled.indexOf("custom-background") !== -1) {
      var bg = read("linerify:custom-bg", null);
      if (bg && typeof bg === "object") {
        snap.bg = clone(bg);
        delete snap.bg.dataUrl;
      }
    }
    return snap;
  }

  function applyLook(raw) {
    var snap = normalizeLook(raw);
    startLookFade();
    var options = read(LS.options, {});
    var changedOptions = {};
    Object.keys(snap.options).forEach(function (id) {
      var before = options[id] ? JSON.stringify(options[id]) : "";
      options[id] = clone(snap.options[id]);
      if (before !== JSON.stringify(options[id])) changedOptions[id] = true;
    });
    write(LS.options, options);

    writeScoped(LS.enabled, snap.enabled.slice());
    var records = userPluginRecords();
    var touched = false;
    records.forEach(function (record) {
      var on = snap.enabled.indexOf(record.id) !== -1;
      if (!!record.enabled !== on) {
        record.enabled = on;
        touched = true;
      }
    });
    if (touched) saveUserPluginRecords(records);

    registry.forEach(function (def, id) {
      var want = snap.enabled.indexOf(id) !== -1;
      if (want) {
        /* A settings change only takes effect at setup for legacy plugins. */
        if (active.has(id) && changedOptions[id]) deactivate(id);
        activate(def);
      } else if (active.has(id)) {
        deactivate(id);
      }
    });

    if (snap.theme) applyTheme(snap.theme);

    var current = read(LS.studio, {}) || {};
    var studio = {};
    /* Never destroy the user's custom CSS when switching looks. */
    if (current.css) studio.css = current.css;
    if (snap.studio.accent) studio.accent = snap.studio.accent;
    if (typeof snap.studio.radius === "number") studio.radius = snap.studio.radius;
    if (snap.studio.font) studio.font = snap.studio.font;
    write(LS.studio, studio);
    applyStudio();

    if (snap.bg) {
      write("linerify:custom-bg", snap.bg);
      if (window.__LINERIFY_CUSTOM_BG__) {
        try {
          window.__LINERIFY_CUSTOM_BG__.set(snap.bg);
        } catch (error) {
          console.error("[Linerify] look background", error);
        }
      }
    }
    if (raw && typeof raw.id === "string") writeScoped(ACTIVE_LOOK_KEY, raw.id);
    emit("look", snap);
    return snap;
  }

  function lookById(id) {
    for (var i = 0; i < BUILTIN_LOOKS.length; i++) {
      if (BUILTIN_LOOKS[i].id === id) return BUILTIN_LOOKS[i];
    }
    var items = looksStore();
    for (var j = 0; j < items.length; j++) {
      if (items[j].id === id) return items[j];
    }
    return null;
  }

  function saveLook(name, description) {
    var clean = String(name || "").trim().slice(0, 48);
    if (!clean) throw new Error("Give the look a name.");
    var items = looksStore();
    var record = {
      id: uid("look"),
      name: clean,
      description: String(description || "").trim().slice(0, 120),
      createdAt: Date.now(),
      snap: snapshotLook()
    };
    items.unshift(record);
    saveLooks(items.slice(0, 60));
    return record;
  }

  function removeLook(id) {
    var items = looksStore().filter(function (item) {
      return item.id !== id;
    });
    saveLooks(items);
    return items;
  }

  function b64Encode(text) {
    return btoa(unescape(encodeURIComponent(text)));
  }

  function b64Decode(text) {
    return decodeURIComponent(escape(atob(text)));
  }

  function encodeLookCode(snap) {
    var body = b64Encode(JSON.stringify(snap));
    return LOOK_CODE_PREFIX + body.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeLookCode(code) {
    var text = String(code || "").trim();
    if (text.indexOf(LOOK_CODE_PREFIX) !== 0) throw new Error("A look code starts with " + LOOK_CODE_PREFIX);
    var body = text.slice(LOOK_CODE_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
    while (body.length % 4) body += "=";
    return normalizeLook(JSON.parse(b64Decode(body)));
  }

  function importLookCode(code) {
    var snap = decodeLookCode(code);
    var items = looksStore();
    var record = {
      id: uid("look"),
      name: "Imported look",
      description: "Imported from a share code",
      createdAt: Date.now(),
      snap: snap
    };
    items.unshift(record);
    saveLooks(items.slice(0, 60));
    return record;
  }

  function surpriseLook() {
    var themes = (CFG.themes || []).map(function (theme) { return theme.id; });
    if (!themes.length) throw new Error("No theme available.");
    var pool = [
      "aurora-bg", "particles", "starfield", "glassmorphism", "liquid-glass",
      "ambilight", "cover-motion", "lyrics-motion", "theme-fade", "weather-fx",
      "glow-neon", "cursor-glow", "ripple", "tilt-cards", "rain", "visualizer"
    ];
    var picks = pool.filter(function () { return Math.random() < 0.42; }).slice(0, 6);
    if (!picks.length) picks = ["glassmorphism", "theme-fade", "ambilight"];
    var shapes = ["bars", "wave", "ring"];
    return {
      v: 1,
      theme: themes[Math.floor(Math.random() * themes.length)],
      enabled: picks,
      options: picks.indexOf("visualizer") !== -1
        ? { visualizer: { shape: shapes[Math.floor(Math.random() * shapes.length)] } }
        : {},
      studio: {},
      bg: null
    };
  }

  /* ---------------- pulse (listening insights) ---------------- */

  var pulseState = null;
  var pulseTimer = null;
  var pulseSession = null;
  var lastPulseSave = 0;

  function dayKey(date) {
    var d = date || new Date();
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function emptyPulse() {
    return { v: 1, total: 0, days: {}, artists: {}, tracks: {}, plays: [] };
  }

  function loadPulse() {
    var raw = read(LS.pulse, null);
    if (!raw || typeof raw !== "object") return emptyPulse();
    return {
      v: 1,
      total: Number(raw.total) || 0,
      days: raw.days && typeof raw.days === "object" ? raw.days : {},
      artists: raw.artists && typeof raw.artists === "object" ? raw.artists : {},
      tracks: raw.tracks && typeof raw.tracks === "object" ? raw.tracks : {},
      plays: Array.isArray(raw.plays) ? raw.plays.slice(0, 240) : []
    };
  }

  function trimPulse() {
    var entries;
    entries = Object.keys(pulseState.artists).map(function (name) {
      return [name, pulseState.artists[name]];
    }).sort(function (a, b) { return b[1] - a[1]; });
    pulseState.artists = {};
    entries.slice(0, 60).forEach(function (pair) { pulseState.artists[pair[0]] = pair[1]; });

    entries = Object.keys(pulseState.tracks).map(function (key) {
      return [key, pulseState.tracks[key]];
    }).sort(function (a, b) { return (b[1].seconds || 0) - (a[1].seconds || 0); });
    pulseState.tracks = {};
    entries.slice(0, 120).forEach(function (pair) { pulseState.tracks[pair[0]] = pair[1]; });

    var cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 365);
    var minKey = dayKey(cutoff);
    Object.keys(pulseState.days).forEach(function (key) {
      if (key < minKey) delete pulseState.days[key];
    });
    if (pulseState.plays.length > 240) pulseState.plays.length = 240;
  }

  function savePulse() {
    if (!pulseState) return;
    trimPulse();
    write(LS.pulse, pulseState);
  }

  function mediaPlaying() {
    try {
      var list = document.querySelectorAll("audio,video");
      for (var i = 0; i < list.length; i++) {
        if (!list[i].paused && !list[i].ended && list[i].readyState > 2) return true;
      }
      if (navigator.mediaSession && navigator.mediaSession.playbackState === "playing") return true;
    } catch (e) {
      /* ignore */
    }
    return false;
  }

  function pulseRecordPlay(track) {
    if (!track || !track.title) return;
    pulseState.plays.unshift({
      t: Date.now(),
      title: track.title,
      artist: track.artist || "",
      album: track.album || "",
      art: track.art || null
    });
  }

  function pulseTick() {
    if (document.hidden || !pulseState) return;
    var now = Date.now();
    var track = currentTrack();
    var key = track ? (track.title + "\u0000" + (track.artist || "")) : "";

    if (!pulseSession || pulseSession.key !== key) {
      if (pulseSession && !pulseSession.recorded && pulseSession.seconds >= 20) {
        pulseRecordPlay(pulseSession.track);
      }
      pulseSession = key
        ? { key: key, track: track, seconds: 0, recorded: false }
        : null;
    }
    if (!pulseSession || !mediaPlaying()) return;

    pulseSession.seconds += 5;
    pulseState.total += 5;
    var day = dayKey();
    pulseState.days[day] = (pulseState.days[day] || 0) + 5;

    var artist = track.artist || "Unknown artist";
    pulseState.artists[artist] = (pulseState.artists[artist] || 0) + 5;

    var tkey = key.toLowerCase();
    var record = pulseState.tracks[tkey] || {
      title: track.title,
      artist: track.artist || "",
      art: track.art || null,
      seconds: 0,
      plays: 0
    };
    record.seconds += 5;
    record.art = track.art || record.art;
    pulseState.tracks[tkey] = record;

    if (pulseSession.seconds >= 20 && !pulseSession.recorded) {
      pulseSession.recorded = true;
      record.plays = (record.plays || 0) + 1;
      pulseRecordPlay(track);
    }

    if (now - lastPulseSave > 12000) {
      lastPulseSave = now;
      savePulse();
    }
  }

  function startPulse() {
    pulseState = loadPulse();
    if (pulseTimer) return;
    pulseTimer = setInterval(pulseTick, 5000);
    pulseTick();
  }

  function pulseStreak(days) {
    var cursor = new Date();
    if (!days[dayKey(cursor)]) cursor.setDate(cursor.getDate() - 1);
    var count = 0;
    while (days[dayKey(cursor)] > 0 && count < 3650) {
      count++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return count;
  }

  function pulseStats() {
    if (!pulseState) pulseState = loadPulse();
    var days = pulseState.days || {};
    var week = [];
    for (var i = 6; i >= 0; i--) {
      var d = new Date();
      d.setDate(d.getDate() - i);
      var key = dayKey(d);
      week.push({
        key: key,
        label: ["S", "M", "T", "W", "T", "F", "S"][d.getDay()],
        seconds: days[key] || 0
      });
    }
    var artists = Object.keys(pulseState.artists).map(function (name) {
      return { name: name, seconds: pulseState.artists[name] };
    }).sort(function (a, b) { return b.seconds - a.seconds; });
    var tracks = Object.keys(pulseState.tracks).map(function (key) {
      return pulseState.tracks[key];
    }).sort(function (a, b) { return (b.seconds || 0) - (a.seconds || 0); });
    var plays = tracks.reduce(function (sum, track) {
      return sum + (track.plays || 0);
    }, 0);
    var weekSeconds = week.reduce(function (sum, day) { return sum + day.seconds; }, 0);
    return {
      totalSeconds: pulseState.total || 0,
      weekSeconds: weekSeconds,
      plays: plays,
      artists: artists.length,
      streak: pulseStreak(days),
      week: week,
      topArtists: artists.slice(0, 5),
      topTracks: tracks.slice(0, 5),
      recent: (pulseState.plays || []).slice(0, 8)
    };
  }

  function clearPulse() {
    pulseState = emptyPulse();
    pulseSession = null;
    savePulse();
    return pulseStats();
  }

  /* Pulse export/import: local backup + transfer between devices. Import is
   * replace-only (merge rules would be ambiguous) and every field is validated
   * and clamped: untrusted JSON must never be able to poison the stats. */

  function exportText(value, max) {
    if (typeof value !== "string") return "";
    return value.slice(0, max);
  }

  function exportNumber(value, max) {
    var num = Number(value);
    if (!isFinite(num) || num < 0) return 0;
    return Math.min(Math.round(num), max);
  }

  function exportArt(value) {
    if (typeof value !== "string") return null;
    if (!/^https?:\/\//i.test(value) && !/^data:image\//i.test(value)) return null;
    return value.length > 100000 ? null : value;
  }

  function sanitizeImportedPulse(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("the data object is missing");
    }
    var out = emptyPulse();
    out.total = exportNumber(data.total, 1000000000);

    var cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 365);
    var minKey = dayKey(cutoff);
    var maxKey = dayKey();
    var days = {};
    if (data.days && typeof data.days === "object" && !Array.isArray(data.days)) {
      Object.keys(data.days).slice(0, 400).forEach(function (key) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(key) && key >= minKey && key <= maxKey) {
          days[key] = exportNumber(data.days[key], 86400);
        }
      });
    }
    out.days = days;

    var artists = {};
    if (data.artists && typeof data.artists === "object" && !Array.isArray(data.artists)) {
      Object.keys(data.artists).slice(0, 300).forEach(function (name) {
        var clean = exportText(name, 120);
        if (clean) artists[clean] = exportNumber(data.artists[name], 31536000);
      });
    }
    out.artists = artists;

    var tracks = {};
    if (data.tracks && typeof data.tracks === "object" && !Array.isArray(data.tracks)) {
      Object.keys(data.tracks).slice(0, 300).forEach(function (key) {
        var entry = data.tracks[key];
        if (!entry || typeof entry !== "object") return;
        var title = exportText(entry.title, 200);
        var cleanKey = exportText(key, 200).toLowerCase();
        if (!title || !cleanKey) return;
        tracks[cleanKey] = {
          title: title,
          artist: exportText(entry.artist, 120),
          art: exportArt(entry.art),
          seconds: exportNumber(entry.seconds, 31536000),
          plays: exportNumber(entry.plays, 100000)
        };
      });
    }
    out.tracks = tracks;

    var plays = [];
    if (Array.isArray(data.plays)) {
      data.plays.slice(0, 240).forEach(function (play) {
        if (!play || typeof play !== "object") return;
        var title = exportText(play.title, 200);
        if (!title) return;
        var stamp = Number(play.t);
        plays.push({
          t: isFinite(stamp) ? Math.min(Math.max(0, stamp), Date.now()) : Date.now(),
          title: title,
          artist: exportText(play.artist, 120),
          album: exportText(play.album, 200),
          art: exportArt(play.art)
        });
      });
    }
    out.plays = plays;
    return out;
  }

  function pulseExport() {
    if (!pulseState) pulseState = loadPulse();
    savePulse();
    return JSON.stringify({
      linerify: 1,
      kind: "pulse",
      exportedAt: new Date().toISOString(),
      data: pulseState
    }, null, 2);
  }

  function importPulse(text) {
    var parsed;
    try {
      parsed = JSON.parse(typeof text === "string" ? text : String(text));
    } catch (e) {
      throw new Error("not a valid JSON file");
    }
    if (!parsed || typeof parsed !== "object" || parsed.linerify !== 1 || parsed.kind !== "pulse") {
      throw new Error("this file is not a Linerify pulse export");
    }
    pulseState = sanitizeImportedPulse(parsed.data);
    pulseSession = null;
    savePulse();
    return pulseStats();
  }

  function accentColor() {
    var value = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim();
    return /^#[0-9a-f]{3,8}$/i.test(value) ? value : "#a78bfa";
  }

  function hexRgb(hex) {
    var value = String(hex || "").replace("#", "");
    if (value.length === 3) {
      value = value.split("").map(function (c) { return c + c; }).join("");
    }
    var num = parseInt(value.slice(0, 6), 16);
    if (!isFinite(num)) return [167, 139, 250];
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function rgba(hex, alpha) {
    var rgb = hexRgb(hex);
    return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + alpha + ")";
  }

  function roundRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function loadArt(url) {
    return new Promise(function (resolve) {
      if (!url) return resolve(null);
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
  }

  function minutesText(seconds) {
    var minutes = seconds / 60;
    if (minutes >= 100) return String(Math.round(minutes));
    if (minutes >= 10) return minutes.toFixed(0);
    return minutes.toFixed(1).replace(/\.0$/, "");
  }

  function drawStatsCard(ctx, stats) {
    var accent = accentColor();
    var W = 1080;
    var H = 1350;

    var bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0b0912");
    bg.addColorStop(1, "#060509");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    var glow = ctx.createRadialGradient(W * 0.82, H * 0.06, 0, W * 0.82, H * 0.06, 720);
    glow.addColorStop(0, rgba(accent, 0.5));
    glow.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = rgba("#ffffff", 0.62);
    ctx.font = "600 26px Inter, system-ui, sans-serif";
    ctx.fillText("LINERIFY  ·  PULSE", 84, 116);

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 92px Inter, system-ui, sans-serif";
    ctx.fillText(minutesText(stats.totalSeconds), 84, 300);
    ctx.fillStyle = rgba("#ffffff", 0.55);
    ctx.font = "500 32px Inter, system-ui, sans-serif";
    var minutesLabel = minutesText(stats.totalSeconds);
    ctx.fillText(minutesLabel === "1" ? "minute listened" : "minutes listened", 88, 352);

    var boxes = [
      ["plays", String(stats.plays)],
      ["artists", String(stats.artists)],
      ["day streak", String(stats.streak)]
    ];
    boxes.forEach(function (box, index) {
      var x = 84 + index * 306;
      ctx.fillStyle = rgba("#ffffff", 0.04);
      roundRect(ctx, x, 410, 282, 128, 26);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 46px Inter, system-ui, sans-serif";
      ctx.fillText(box[1], x + 26, 476);
      ctx.fillStyle = rgba("#ffffff", 0.45);
      ctx.font = "500 22px Inter, system-ui, sans-serif";
      ctx.fillText(box[0], x + 26, 512);
    });

    /* Last 7 days */
    var maxDay = Math.max.apply(null, stats.week.map(function (d) { return d.seconds; }).concat([1]));
    var baseY = 760;
    var barW = 88;
    stats.week.forEach(function (day, index) {
      var x = 84 + index * 128;
      var h = Math.max(6, (day.seconds / maxDay) * 190);
      ctx.fillStyle = index === 6 ? accent : rgba(accent, 0.32 + (day.seconds / maxDay) * 0.5);
      roundRect(ctx, x, baseY - h, barW, h, 18);
      ctx.fill();
      ctx.fillStyle = rgba("#ffffff", index === 6 ? 0.9 : 0.42);
      ctx.font = "600 22px Inter, system-ui, sans-serif";
      ctx.fillText(day.label, x + barW / 2 - 7, baseY + 38);
    });
    ctx.fillStyle = rgba("#ffffff", 0.38);
    ctx.font = "500 22px Inter, system-ui, sans-serif";
    ctx.fillText("LAST 7 DAYS", 84, 690);

    /* Top artists */
    ctx.fillStyle = rgba("#ffffff", 0.55);
    ctx.font = "600 24px Inter, system-ui, sans-serif";
    ctx.fillText("TOP ARTISTS", 84, 900);
    if (!stats.topArtists.length) {
      ctx.fillStyle = rgba("#ffffff", 0.34);
      ctx.font = "500 28px Inter, system-ui, sans-serif";
      ctx.fillText("Play a track to start your story.", 84, 952);
    }
    stats.topArtists.slice(0, 3).forEach(function (artist, index) {
      var y = 956 + index * 66;
      ctx.fillStyle = rgba("#ffffff", 0.06);
      roundRect(ctx, 84, y, 912, 52, 14);
      ctx.fill();
      ctx.fillStyle = rgba(accent, 0.32);
      roundRect(ctx, 84, y, Math.max(52, (artist.seconds / stats.topArtists[0].seconds) * 912), 52, 14);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "600 24px Inter, system-ui, sans-serif";
      ctx.fillText(artist.name.slice(0, 42), 104, y + 34);
      ctx.fillStyle = rgba("#ffffff", 0.85);
      ctx.font = "600 20px Inter, system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(minutesText(artist.seconds) + " min", 976, y + 34);
      ctx.textAlign = "left";
    });

    ctx.fillStyle = rgba("#ffffff", 0.32);
    ctx.font = "500 22px Inter, system-ui, sans-serif";
    ctx.fillText("linerify · make Liner yours", 84, 1288);
  }

  function drawNowPlayingCard(ctx, track, art) {
    var accent = accentColor();
    var W = 1080;
    var H = 1350;
    ctx.fillStyle = "#08060d";
    ctx.fillRect(0, 0, W, H);

    if (art) {
      ctx.save();
      ctx.filter = "blur(46px) saturate(1.5) brightness(.55)";
      var scale = Math.max(W / art.width, H / art.height) * 1.18;
      ctx.drawImage(art, (W - art.width * scale) / 2, (H - art.height * scale) / 2, art.width * scale, art.height * scale);
      ctx.restore();
    }
    var shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, "rgba(8,6,13,.42)");
    shade.addColorStop(0.55, "rgba(8,6,13,.82)");
    shade.addColorStop(1, "#08060d");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);

    var glow = ctx.createRadialGradient(W / 2, 620, 40, W / 2, 620, 620);
    glow.addColorStop(0, rgba(accent, 0.42));
    glow.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = rgba("#ffffff", 0.6);
    ctx.font = "600 25px Inter, system-ui, sans-serif";
    ctx.fillText("NOW PLAYING", 84, 116);

    var size = 540;
    var x = (W - size) / 2;
    var y = 210;
    if (art) {
      ctx.save();
      roundRect(ctx, x, y, size, size, 36);
      ctx.clip();
      ctx.drawImage(art, x, y, size, size);
      ctx.restore();
    } else {
      var fallback = ctx.createLinearGradient(x, y, x + size, y + size);
      fallback.addColorStop(0, rgba(accent, 0.9));
      fallback.addColorStop(1, "#1a1430");
      ctx.fillStyle = fallback;
      roundRect(ctx, x, y, size, size, 36);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.16)";
      ctx.beginPath();
      ctx.arc(W / 2, y + size / 2, size * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(W / 2, y + size / 2, size * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = rgba("#ffffff", 0.14);
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, size, size, 36);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 54px Inter, system-ui, sans-serif";
    var title = (track && track.title) || "Unknown track";
    ctx.fillText(title.length > 30 ? title.slice(0, 29) + "…" : title, W / 2, 880);
    ctx.fillStyle = rgba("#ffffff", 0.58);
    ctx.font = "500 34px Inter, system-ui, sans-serif";
    var artist = (track && track.artist) || "";
    ctx.fillText(artist.length > 40 ? artist.slice(0, 39) + "…" : artist, W / 2, 938);

    ctx.fillStyle = rgba(accent, 0.9);
    roundRect(ctx, W / 2 - 46, 1000, 92, 8, 4);
    ctx.fill();

    ctx.fillStyle = rgba("#ffffff", 0.26);
    ctx.font = "500 24px Inter, system-ui, sans-serif";
    ctx.fillText("linerify · make Liner yours", W / 2, 1288);
    ctx.textAlign = "left";
  }

  function pulseCard(kind) {
    if (!pulseState) pulseState = loadPulse();
    var canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    var ctx = canvas.getContext("2d");
    var stats;
    if (kind === "now") {
      var track = currentTrack();
      stats = pulseStats();
      return loadArt(track && track.art).then(function (art) {
        drawNowPlayingCard(ctx, track, art);
        return canvas.toDataURL("image/png");
      });
    }
    stats = pulseStats();
    drawStatsCard(ctx, stats);
    return Promise.resolve(canvas.toDataURL("image/png"));
  }

  function downloadDataUrl(dataUrl, name) {
    var link = document.createElement("a");
    link.href = dataUrl;
    link.download = name || "linerify.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function downloadPulseCard(kind) {
    toast(kind === "now" ? "Rendering now-playing card…" : "Rendering your listening card…");
    return pulseCard(kind).then(function (dataUrl) {
      downloadDataUrl(dataUrl, "linerify-" + (kind === "now" ? "now-playing" : "pulse") + ".png");
      toast("Card saved to Downloads", "ok");
      return dataUrl;
    }).catch(function (error) {
      toast("Could not render the card: " + ((error && error.message) || error), "err");
      throw error;
    });
  }

  function downloadPulseExport() {
    try {
      var blob = new Blob([pulseExport()], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var link = document.createElement("a");
      link.href = url;
      link.download = "linerify-pulse-" + dayKey() + ".json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      toast("Listening data exported", "ok");
      return true;
    } catch (error) {
      toast("Export failed: " + ((error && error.message) || error), "err");
      return false;
    }
  }

  function importPulseData(text) {
    try {
      importPulse(text);
      emit("pulse");
      toast("Listening data imported", "ok");
      return true;
    } catch (error) {
      toast("Import failed: " + ((error && error.message) || error), "err");
      return false;
    }
  }

  /* File picker shared by the Pulse tab and the command palette. */
  function pickPulseImportFile() {
    var input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.style.display = "none";
    document.body.appendChild(input);
    var cleanup = function () { if (input.parentNode) input.remove(); };
    input.addEventListener("change", function () {
      var file = input.files && input.files[0];
      cleanup();
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        toast("Import failed: file too large (max 5 MB)", "err");
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        if (!window.confirm("Replace current listening stats with this file?")) return;
        importPulseData(String(reader.result));
      };
      reader.onerror = function () { toast("Import failed: could not read the file", "err"); };
      reader.readAsText(file);
    });
    input.addEventListener("cancel", cleanup);
    input.click();
  }

  /* ---------------- command palette + toasts ---------------- */

  var commandRegistry = new Map();

  function addCommand(command) {
    if (!command || typeof command.title !== "string" || typeof command.run !== "function") {
      throw new Error("A command needs a title and a run function.");
    }
    var id = command.id || uid("cmd");
    commandRegistry.set(id, {
      id: id,
      title: command.title,
      group: command.group || "Custom",
      keywords: command.keywords || "",
      run: command.run
    });
    return function () {
      commandRegistry.delete(id);
    };
  }

  function runCommand(id) {
    var command = commandRegistry.get(id);
    if (command) {
      command.run();
      return true;
    }
    var builtin = paletteCommands().filter(function (entry) {
      return entry.id === id;
    })[0];
    if (builtin) {
      builtin.run();
      return true;
    }
    return false;
  }

  var toastHost = null;

  function ensureToastHost() {
    if (toastHost) return toastHost;
    toastHost = document.createElement("div");
    toastHost.id = "linerify-toast-host";
    toastHost.style.cssText = "position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483600;pointer-events:none";
    var shadow = toastHost.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent = [
      ":host{all:initial}",
      ".stack{display:flex;flex-direction:column;align-items:center;gap:8px}",
      ".toast{pointer-events:auto;font-family:'Inter',system-ui,sans-serif;font-size:12.5px;color:#f2f2fa;background:rgba(18,18,28,.92);border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:9px 16px;box-shadow:0 14px 44px rgba(0,0,0,.5);backdrop-filter:blur(18px);animation:tin .2s ease}",
      ".toast.ok{border-color:rgba(134,239,172,.4)}",
      ".toast.err{border-color:rgba(253,164,175,.45)}",
      "@keyframes tin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}"
    ].join("");
    var stack = document.createElement("div");
    stack.className = "stack";
    shadow.append(style, stack);
    document.body.appendChild(toastHost);
    return toastHost;
  }

  function toast(message, kind) {
    if (!message) return;
    var host = ensureToastHost();
    var stack = host.shadowRoot.querySelector(".stack");
    var node = document.createElement("div");
    node.className = "toast" + (kind ? " " + kind : "");
    node.textContent = String(message);
    stack.appendChild(node);
    while (stack.children.length > 3) stack.removeChild(stack.firstChild);
    var remove = function () {
      node.style.opacity = "0";
      node.style.transform = "translateY(6px)";
      node.style.transition = "all .18s ease";
      setTimeout(function () { node.remove(); }, 200);
    };
    node.addEventListener("click", remove);
    setTimeout(remove, kind === "err" ? 5200 : 3000);
  }

  var paletteHost = null;
  var paletteOpen = false;
  var paletteSelection = 0;
  var paletteResults = [];
  var setPanelTab = null;

  function paletteCommands() {
    var list = [];
    function push(id, title, group, keywords, run) {
      list.push({ id: id, title: title, group: group, keywords: keywords || "", run: run });
    }

    push("open-panel", "Open Linerify panel", "Actions", "settings home", function () { togglePanel(true); });
    push("open-marketplace", "Open Marketplace", "Actions", "store themes plugins", function () {
      if (!enabledSet().has("marketplace")) setEnabled("marketplace", true);
      if (window.__LINERIFY_OPEN_MARKETPLACE__) window.__LINERIFY_OPEN_MARKETPLACE__();
    });
    push("open-studio", "Open Studio", "Actions", "accent radius font css design", function () {
      togglePanel(true);
      if (setPanelTab) setPanelTab("studio");
    });
    push("open-looks", "Open Looks", "Actions", "scenes presets appearance", function () {
      togglePanel(true);
      if (setPanelTab) setPanelTab("looks");
    });
    push("open-pulse", "Open Pulse", "Actions", "stats listening wrapped history", function () {
      togglePanel(true);
      if (setPanelTab) setPanelTab("pulse");
    });
    push("share-pulse-card", "Share listening card", "Actions", "pulse stats png export", function () { downloadPulseCard("stats"); });
    push("share-now-card", "Share now playing card", "Actions", "track png export", function () { downloadPulseCard("now"); });
    push("export-pulse", "Export listening data (JSON)", "Data", "pulse backup export json save stats", downloadPulseExport);
    push("import-pulse", "Import listening data (JSON)", "Data", "pulse backup import json restore stats", pickPulseImportFile);
    push("reload", "Reload Liner", "Actions", "restart refresh", function () { location.reload(); });

    BUILTIN_LOOKS.concat(looksStore()).forEach(function (look) {
      push("look:" + look.id, "Apply look — " + look.name, "Looks", look.description || "", function () {
        applyLook(look);
        toast("Look applied: " + look.name, "ok");
      });
    });

    (CFG.themes || []).forEach(function (theme) {
      push("theme:" + theme.id, "Theme — " + theme.name, "Themes", theme.id + " " + (theme.description || ""), function () {
        applyTheme(theme.id);
        toast("Theme: " + theme.name, "ok");
      });
    });

    (CFG.plugins || []).forEach(function (meta) {
      var on = enabledSet().has(meta.id);
      push("mod-toggle:" + meta.id, (on ? "Disable — " : "Enable — ") + meta.name, "Mods", meta.id + " " + (meta.description || ""), function () {
        setEnabled(meta.id, !on);
        toast((on ? "Disabled: " : "Enabled: ") + meta.name, "ok");
      });
    });

    commandRegistry.forEach(function (command) {
      push(command.title, command.group, command.keywords, command.run);
    });
    return list;
  }

  function paletteRender(query) {
    var host = paletteHost && paletteHost.shadowRoot;
    if (!host) return;
    var all = paletteCommands();
    var tokens = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    paletteResults = all.filter(function (command) {
      var hay = (command.title + " " + command.group + " " + command.keywords).toLowerCase();
      for (var i = 0; i < tokens.length; i++) {
        if (hay.indexOf(tokens[i]) === -1) return false;
      }
      return true;
    }).slice(0, 40);
    paletteSelection = Math.min(paletteSelection, Math.max(0, paletteResults.length - 1));

    var list = host.querySelector(".plist");
    list.innerHTML = "";
    if (!paletteResults.length) {
      var empty = document.createElement("div");
      empty.className = "pempty";
      empty.textContent = "No command matches.";
      list.appendChild(empty);
      return;
    }
    paletteResults.forEach(function (command, index) {
      var row = document.createElement("button");
      row.type = "button";
      row.className = "pitem" + (index === paletteSelection ? " sel" : "");
      var t = document.createElement("span");
      t.className = "ptitle";
      t.textContent = command.title;
      var g = document.createElement("span");
      g.className = "pgroup";
      g.textContent = command.group;
      row.append(t, g);
      row.addEventListener("mousemove", function () {
        if (paletteSelection !== index) {
          paletteSelection = index;
          paletteRender(host.querySelector(".pinput").value);
        }
      });
      row.addEventListener("click", function () { paletteRun(index); });
      list.appendChild(row);
    });
    var sel = list.querySelector(".sel");
    if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: "nearest" });
  }

  function paletteRun(index) {
    var command = paletteResults[index];
    if (!command) return;
    closePalette();
    try {
      command.run();
    } catch (error) {
      console.error("[Linerify] command", error);
      toast("Command failed: " + ((error && error.message) || error), "err");
    }
  }

  function ensurePalette() {
    if (paletteHost) return;
    paletteHost = document.createElement("div");
    paletteHost.id = "linerify-palette-host";
    paletteHost.style.cssText = "position:fixed;inset:0;z-index:2147483500;display:none";
    var shadow = paletteHost.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent = [
      ":host{all:initial}",
      "*{box-sizing:border-box;font-family:'Inter',system-ui,sans-serif}",
      ".backdrop{position:fixed;inset:0;background:rgba(4,4,10,.5);backdrop-filter:blur(6px);display:flex;justify-content:center;align-items:flex-start;padding-top:14vh}",
      ".box{width:min(580px,92vw);border-radius:18px;border:1px solid rgba(255,255,255,.13);background:rgba(15,15,23,.96);box-shadow:0 40px 120px rgba(0,0,0,.62);overflow:hidden}",
      ".pinput{width:100%;border:0;border-bottom:1px solid rgba(255,255,255,.08);background:transparent;color:#f2f2fa;font-size:15px;padding:16px 20px;outline:none}",
      ".pinput::placeholder{color:rgba(242,242,250,.35)}",
      ".plist{max-height:54vh;overflow-y:auto;padding:8px}",
      ".pitem{width:100%;display:flex;align-items:center;gap:12px;border:0;background:transparent;color:#ececf4;border-radius:10px;padding:10px 12px;font-size:13px;text-align:left;cursor:pointer}",
      ".pitem.sel{background:color-mix(in oklab,var(--linerify-accent,#a78bfa) 22%,transparent)}",
      ".ptitle{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".pgroup{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:rgba(236,236,244,.38)}",
      ".pempty{padding:22px;text-align:center;color:rgba(236,236,244,.4);font-size:12.5px}",
      ".pfoot{border-top:1px solid rgba(255,255,255,.07);padding:8px 14px;font-size:10.5px;color:rgba(236,236,244,.34);display:flex;gap:14px}",
      "kbd{font-family:inherit;border:1px solid rgba(255,255,255,.16);border-radius:4px;padding:1px 5px;font-size:9.5px}"
    ].join("");
    var backdrop = document.createElement("div");
    backdrop.className = "backdrop";
    var box = document.createElement("div");
    box.className = "box";
    var input = document.createElement("input");
    input.className = "pinput";
    input.type = "text";
    input.placeholder = "Search themes, looks, plugins, actions…";
    input.spellcheck = false;
    var list = document.createElement("div");
    list.className = "plist";
    var foot = document.createElement("div");
    foot.className = "pfoot";
    foot.innerHTML = "<span><kbd>↑</kbd> <kbd>↓</kbd> navigate</span><span><kbd>↵</kbd> run</span><span><kbd>esc</kbd> close</span>";
    box.append(input, list, foot);
    backdrop.appendChild(box);
    shadow.append(style, backdrop);
    document.body.appendChild(paletteHost);

    backdrop.addEventListener("mousedown", function (event) {
      if (event.target === backdrop) closePalette();
    });
    input.addEventListener("input", function () {
      paletteSelection = 0;
      paletteRender(input.value);
    });
    input.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        paletteSelection = Math.min(paletteResults.length - 1, paletteSelection + 1);
        paletteRender(input.value);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        paletteSelection = Math.max(0, paletteSelection - 1);
        paletteRender(input.value);
      } else if (event.key === "Enter") {
        event.preventDefault();
        paletteRun(paletteSelection);
      } else if (event.key === "Escape") {
        event.preventDefault();
        closePalette();
      }
      event.stopPropagation();
    });
  }

  function openPalette() {
    ensurePalette();
    paletteOpen = true;
    paletteSelection = 0;
    paletteHost.style.display = "block";
    var shadow = paletteHost.shadowRoot;
    var input = shadow.querySelector(".pinput");
    input.value = "";
    paletteRender("");
    setTimeout(function () { input.focus(); }, 0);
  }

  function closePalette() {
    if (!paletteHost) return;
    paletteOpen = false;
    paletteHost.style.display = "none";
  }

  function togglePalette() {
    if (paletteOpen) closePalette();
    else openPalette();
  }

  function boot() {
    if (ready) return;
    ready = true;
    /* User plugins are loaded before the enabled list is resolved. */
    loadUserPlugins();
    var set = enabledSet();
    CFG.plugins.forEach(function (meta) {
      var def = registry.get(meta.id);
      if (!def) return;
      if (set.has(def.id)) activate(def);
    });
    applyTheme();
    applyStudio();
    watchMediaSession();
    startPulse();
    window.addEventListener("hashchange", function () {
      emit("route", location.hash);
    });
    document.documentElement.dataset.linerify = VERSION;
    emit("ready", { version: VERSION });
    mountUi();
  }

  window.Linerify = {
    version: VERSION,
    buildId: BUILD_ID,
    register: function (def) {
      if (!def || !def.id) return;
      var meta = (CFG.plugins || []).filter(function (item) {
        return item.id === def.id;
      })[0];
      if (meta) {
        def.defaults = Object.assign({}, meta.defaults || {}, def.defaults || {});
        def.name = def.name || meta.name;
        def.description = def.description || meta.description;
      }
      registry.set(def.id, def);
    },
    get: function (id) {
      return registry.get(id);
    },
    themes: CFG.themes,
    plugins: CFG.plugins,
    snippets: CFG.snippets || [],
    userPlugins: {
      list: function () {
        return userPluginRecords().map(function (record) {
          return {
            id: record.id,
            name: record.name,
            description: record.description,
            enabled: !!record.enabled
          };
        });
      },
      get: function (id) {
        var record = findUserPlugin(id);
        return record
          ? {
              id: record.id,
              name: record.name,
              description: record.description,
              code: record.code,
              enabled: !!record.enabled
            }
          : null;
      },
      template: userPluginTemplate,
      save: saveUserPlugin,
      remove: removeUserPlugin,
      toggle: function (id, value) {
        setEnabled(id, value === undefined ? !enabledSet().has(id) : !!value);
      },
      export: function (id) {
        var record = findUserPlugin(id);
        return record ? record.code : "";
      }
    },
    enabled: function () {
      return Array.from(enabledSet());
    },
    enable: function (id) {
      setEnabled(id, true);
    },
    disable: function (id) {
      setEnabled(id, false);
    },
    isActive: function (id) {
      return active.has(id);
    },
    looks: {
      builtin: function () {
        return clone(BUILTIN_LOOKS);
      },
      list: function () {
        return clone(looksStore());
      },
      get: function (id) {
        return clone(lookById(id));
      },
      snapshot: snapshotLook,
      apply: function (look) {
        var target = typeof look === "string" ? lookById(look) : look;
        if (!target) throw new Error("Unknown look: " + look);
        return applyLook(target);
      },
      save: saveLook,
      remove: removeLook,
      code: function (look) {
        var target = typeof look === "string" ? lookById(look) : look;
        return encodeLookCode(normalizeLook(target && target.snap ? target.snap : target));
      },
      decode: decodeLookCode,
      import: importLookCode
    },
    pulse: {
      stats: pulseStats,
      clear: clearPulse,
      card: pulseCard,
      download: downloadPulseCard,
      export: pulseExport,
      import: importPulse
    },
    commands: {
      add: addCommand,
      remove: function (id) { commandRegistry.delete(id); },
      list: function () {
        var builtin = paletteCommands().map(function (entry) {
          return { id: entry.id, title: entry.title, group: entry.group, keywords: entry.keywords, builtin: true };
        });
        var plugin = Array.from(commandRegistry.values()).map(function (command) {
          return { id: command.id, title: command.title, group: command.group, keywords: command.keywords, builtin: false };
        });
        return builtin.concat(plugin);
      },
      run: runCommand,
      open: openPalette
    },
    toast: toast,
    studio: {
      read: function () {
        return clone(read(LS.studio, {}));
      },
      apply: applyStudio
    },
    setTheme: applyTheme,
    currentTheme: function () {
      return document.documentElement.dataset.linerifyTheme;
    },
    themeMeta: function () {
      var id = document.documentElement.dataset.linerifyTheme;
      return (CFG.themes || []).filter(function (theme) {
        return theme.id === id;
      })[0] || null;
    },
    track: currentTrack,
    lyrics: {
      load: loadLyrics,
      parseLrc: parseLrc,
      style: {
        defaults: Object.assign({}, LYRICS_STYLE_DEFAULTS),
        read: readLyricsStyle,
        write: writeLyricsStyle
      }
    },
    on: on,
    open: function () {
      togglePanel(true);
    },
    close: function () {
      togglePanel(false);
    }
  };

  /* ---------------- interface ---------------- */

  var panelHost = null;
  var panelOpen = false;
  var PANEL_CSS = [
    ":host{all:initial}",
    "*{box-sizing:border-box;font-family:'Inter',system-ui,-apple-system,sans-serif}",
    ".wrap{position:fixed;right:16px;bottom:16px;width:380px;max-height:min(700px,84vh);display:flex;flex-direction:column;border-radius:16px;overflow:hidden;color:#ececf4;background:rgba(16,16,24,.86);border:1px solid rgba(255,255,255,.1);box-shadow:0 24px 60px rgba(0,0,0,.55);backdrop-filter:blur(24px) saturate(1.3);z-index:2147483000}",
    ".head{display:flex;align-items:center;gap:8px;padding:14px 16px 10px}",
    ".dot{width:8px;height:8px;border-radius:50%;background:var(--linerify-accent,#a78bfa);box-shadow:0 0 12px var(--linerify-accent,#a78bfa)}",
    ".title{font-size:13px;font-weight:600;letter-spacing:.01em;flex:1}",
    ".ver{font-size:11px;color:rgba(236,236,244,.45)}",
    ".close{border:0;background:transparent;color:rgba(236,236,244,.6);font-size:18px;line-height:1;cursor:pointer;padding:2px 4px}",
    ".body{overflow-y:auto;padding:4px 10px 10px}",
    ".body::-webkit-scrollbar{width:8px}",
    ".body::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:8px}",
    ".group{padding:8px 6px 4px;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:rgba(236,236,244,.38);font-weight:600}",
    ".row{display:flex;align-items:center;gap:10px;padding:9px 8px;border-radius:10px;cursor:pointer}",
    ".row:hover{background:rgba(255,255,255,.055)}",
    ".row+.row{margin-top:2px}",
    ".name{flex:1;font-size:12.5px;font-weight:500}",
    ".sub{font-size:11px;color:rgba(236,236,244,.45);margin-top:2px}",
    ".switch{width:34px;height:20px;border-radius:999px;background:rgba(255,255,255,.12);position:relative;transition:background .18s;flex:0 0 auto}",
    ".switch::after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .18s}",
    ".on .switch{background:var(--linerify-accent,#a78bfa)}",
    ".on .switch::after{transform:translateX(14px)}",
    "select{appearance:none;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;border-radius:9px;padding:7px 9px;font-size:12px;width:100%;cursor:pointer}",
    ".field{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 8px 7px 30px}",
    ".field label{font-size:12px;color:rgba(236,236,244,.72);flex:1}",
    "input[type=checkbox]{accent-color:var(--linerify-accent,#a78bfa)}",
    ".field select{flex:0 0 132px;padding:5px 8px;font-size:11.5px}",
    ".field input[type=number],.field input[type=text]{flex:0 0 96px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;border-radius:8px;padding:5px 8px;font-size:11.5px;outline:none}",
    ".field input[type=range]{flex:0 1 116px;accent-color:var(--linerify-accent,#a78bfa);cursor:pointer;min-width:60px}",
    ".field .sval{font-size:10.5px;color:rgba(236,236,244,.45);min-width:34px;text-align:right}",
    ".foot{display:flex;gap:8px;padding:10px 12px 14px;border-top:1px solid rgba(255,255,255,.07)}",
    ".btn{flex:1;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;border-radius:10px;padding:9px 10px;font-size:12px;font-weight:500;cursor:pointer;transition:background .15s}",
    ".btn:hover{background:rgba(255,255,255,.12)}",
    ".btn.primary{background:var(--linerify-accent,#a78bfa);color:#0d0b14;border-color:transparent}",
    ".fab{position:fixed;right:22px;bottom:22px;width:12px;height:12px;border-radius:50%;background:var(--linerify-accent,#a78bfa);opacity:.28;cursor:pointer;z-index:2147482999;transition:all .2s;box-shadow:0 0 0 rgba(0,0,0,0)}",
    ".fab:hover{opacity:1;transform:scale(1.4);box-shadow:0 0 18px var(--linerify-accent,#a78bfa)}",
    ".hint{font-size:10.5px;color:rgba(236,236,244,.35);padding:0 10px 8px;line-height:1.5}",
    ".search{width:100%;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:inherit;border-radius:9px;padding:7px 10px;font-size:12px;outline:none;margin-bottom:8px}",
    ".search:focus{border-color:var(--linerify-accent,#a78bfa)}",
    ".tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-bottom:8px}",
    ".tab{flex:1;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);color:rgba(236,236,244,.65);border-radius:8px;padding:5px 6px;font-size:11px;font-weight:500;cursor:pointer;text-align:center;transition:all .15s}",
    ".tab:hover{background:rgba(255,255,255,.08)}",
    ".tab.active{background:var(--linerify-accent,#a78bfa);color:#0d0b14;border-color:transparent;font-weight:600}",
    ".badge{font-size:9.5px;padding:2px 6px;border-radius:999px;background:rgba(255,255,255,.08);color:rgba(236,236,244,.65);margin-left:6px;vertical-align:middle;text-transform:uppercase;letter-spacing:.05em}",
    ".theme-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px}",
    ".theme-card{border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);border-radius:10px;padding:8px 10px;cursor:pointer;transition:all .15s;text-align:left;color:inherit}",
    ".theme-card:hover{background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.18)}",
    ".theme-card.active{border-color:var(--linerify-accent,#a78bfa);background:color-mix(in oklab,var(--linerify-accent,#a78bfa) 16%,transparent)}",
    ".theme-card .tname{font-size:12px;font-weight:600}",
    ".theme-card .tdesc{font-size:10px;color:rgba(236,236,244,.48);margin-top:2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",
    ".studio-box{display:none;flex-direction:column;gap:10px;padding:4px 4px 8px}",
    ".studio-row{display:flex;align-items:center;justify-content:space-between;gap:8px}",
    ".studio-lbl{font-size:11.5px;color:rgba(236,236,244,.82);font-weight:500}",
    ".studio-val{font-size:11px;color:rgba(236,236,244,.48);min-width:34px;text-align:right}",
    "input[type=range]{flex:1;accent-color:var(--linerify-accent,#a78bfa);cursor:pointer}",
    "input[type=color]{width:32px;height:24px;border:1px solid rgba(255,255,255,.15);border-radius:6px;background:transparent;cursor:pointer;padding:0}",
    ".s-inp{flex:1;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:inherit;border-radius:8px;padding:6px 8px;font-size:11.5px;outline:none}",
    ".s-btn{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:inherit;border-radius:8px;padding:5px 9px;font-size:11px;cursor:pointer}",
    ".s-btn:hover{background:rgba(255,255,255,.14)}",
    ".s-chips{display:flex;flex-wrap:wrap;gap:5px}",
    ".s-area{width:100%;min-height:74px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:inherit;border-radius:8px;padding:7px 8px;font-family:monospace;font-size:11px;resize:vertical;outline:none}",
    ".s-btn.danger{color:#ff9aa8;border-color:rgba(255,120,140,.35)}",
    ".s-btn.primary{background:var(--linerify-accent,#a78bfa);color:#0d0b14;border-color:transparent;font-weight:600}",
    ".dev-box{gap:8px}",
    ".dev-list{display:flex;flex-direction:column;gap:2px}",
    ".dev-list .row{padding:7px 8px}",
    ".dev-actions{display:flex;gap:5px}",
    ".dev-actions .s-btn{flex:1}",
    ".dev-row-actions{display:flex;gap:5px;padding:0 8px 4px 8px}",
    ".dev-row-actions .s-btn{padding:4px 8px;font-size:10.5px}",
    ".dev-code{min-height:210px;line-height:1.45;tab-size:2;white-space:pre}",
    ".dev-status{font-size:10.5px;min-height:14px;color:rgba(236,236,244,.5);word-break:break-word}",
    ".dev-status.ok{color:#86efac}",
    ".dev-status.err{color:#fda4af}",
    ".dev-help{border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:6px 8px}",
    ".dev-help summary{cursor:pointer;color:rgba(236,236,244,.75);font-weight:600;font-size:11px}",
    ".dev-help pre{margin:6px 0 0;font-size:10.5px;line-height:1.5;color:rgba(236,236,244,.55);white-space:pre-wrap;font-family:monospace}",
    ".kbtn{border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:rgba(236,236,244,.75);border-radius:7px;padding:3px 6px;font-size:10px;cursor:pointer;line-height:1.35}",
    ".kbtn:hover{background:rgba(255,255,255,.13)}",
    ".now{display:flex;align-items:center;gap:10px;padding:8px;margin:0 2px 8px;border:1px solid rgba(255,255,255,.07);border-radius:12px;background:rgba(255,255,255,.035)}",
    ".now .nart{width:40px;height:40px;border-radius:8px;object-fit:cover;background:rgba(255,255,255,.08);flex:0 0 auto}",
    ".now .ninfo{flex:1;min-width:0}",
    ".now .nt{font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".now .na{font-size:10.5px;color:rgba(236,236,244,.45);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}",
    ".eq{display:flex;align-items:flex-end;gap:2px;height:16px;flex:0 0 auto}",
    ".eq i{width:3px;border-radius:2px;background:var(--linerify-accent,#a78bfa);height:5px;animation:eqp 1s ease-in-out infinite}",
    ".eq i:nth-child(2){animation-delay:.18s}.eq i:nth-child(3){animation-delay:.36s}.eq i:nth-child(4){animation-delay:.12s}",
    "@keyframes eqp{0%,100%{height:4px}50%{height:15px}}",
    ".look-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:2px 2px 8px}",
    ".look-card{border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);border-radius:11px;padding:8px 9px;cursor:pointer;color:inherit;text-align:left;transition:all .15s;position:relative;overflow:hidden}",
    ".look-card:hover{border-color:color-mix(in oklab,var(--linerify-accent,#a78bfa) 55%,transparent);background:rgba(255,255,255,.06)}",
    ".look-card.active{border-color:var(--linerify-accent,#a78bfa);box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--linerify-accent,#a78bfa) 35%,transparent)}",
    ".look-card .lk-name{font-size:11.5px;font-weight:600;line-height:1.25}",
    ".look-card .lk-desc{font-size:9.5px;line-height:1.35;color:rgba(236,236,244,.42);margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",
    ".look-card .lk-meta{font-size:9px;color:rgba(236,236,244,.3);margin-top:5px;text-transform:uppercase;letter-spacing:.06em}",
    ".look-card .lk-del{position:absolute;top:5px;right:6px;border:0;background:transparent;color:rgba(255,255,255,.28);font-size:12px;cursor:pointer;padding:1px 3px;opacity:0;z-index:1}",
    ".look-card:hover .lk-del{opacity:1}",
    ".look-card .lk-del:hover{color:#ff9aa8}",
    ".look-card .lk-art{position:relative;height:34px;border-radius:7px;margin-bottom:7px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)}",
    ".look-card .lk-dot{position:absolute;right:9px;bottom:7px;width:9px;height:9px;border-radius:3px;border:1px solid rgba(255,255,255,.4)}",
    ".save-row{display:flex;gap:6px;margin:0 2px 8px}",
    ".save-row .s-inp{font-size:11px;padding:6px 8px}",
    ".save-row .s-btn{white-space:nowrap}",
    ".tag{display:inline-block;font-size:9px;letter-spacing:.06em;text-transform:uppercase;padding:1px 5px;border-radius:999px;background:rgba(255,255,255,.07);color:rgba(236,236,244,.5);margin-left:5px;vertical-align:middle}",
    ".pulse-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:2px 2px 10px}",
    ".stat-card{border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.035);border-radius:12px;padding:9px 10px}",
    ".stat-num{font-size:20px;font-weight:700;letter-spacing:-.01em}",
    ".stat-lbl{font-size:9.5px;letter-spacing:.08em;text-transform:uppercase;color:rgba(236,236,244,.4);margin-top:2px}",
    ".pulse-sub{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:rgba(236,236,244,.35);font-weight:600;margin:10px 4px 6px}",
    ".spark{display:flex;align-items:flex-end;gap:5px;height:56px;padding:4px 4px 0;margin-bottom:2px}",
    ".spark .sb{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px;height:100%}",
    ".spark .sbar{width:100%;border-radius:4px 4px 0 0;background:color-mix(in oklab,var(--linerify-accent,#a78bfa) 60%,transparent);min-height:2px}",
    ".spark .sbar.today{background:var(--linerify-accent,#a78bfa)}",
    ".spark .sd{font-size:8.5px;color:rgba(236,236,244,.35)}",
    ".pulse-row{display:flex;align-items:center;gap:8px;padding:5px 4px;border-radius:8px}",
    ".pulse-row:hover{background:rgba(255,255,255,.04)}",
    ".pulse-art{width:30px;height:30px;border-radius:6px;object-fit:cover;background:rgba(255,255,255,.08);flex:0 0 auto}",
    ".pulse-art.ph{display:flex;align-items:center;justify-content:center;font-size:13px;color:rgba(255,255,255,.28)}",
    ".pulse-main{flex:1;min-width:0}",
    ".pulse-t{font-size:11.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".pulse-a{font-size:10px;color:rgba(236,236,244,.42);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".pulse-side{font-size:10px;color:rgba(236,236,244,.4);text-align:right;white-space:nowrap}",
    ".pulse-actions{display:flex;gap:6px;margin:10px 2px 4px}",
    ".pulse-actions .s-btn{flex:1}",
    ".empty{padding:18px 10px;text-align:center;color:rgba(236,236,244,.38);font-size:11.5px;line-height:1.5}",
    ".sep{height:1px;background:rgba(255,255,255,.06);margin:8px 4px}"
  ].join("");

  function buildPanel() {
    panelHost = document.createElement("div");
    panelHost.id = "linerify-panel-host";
    panelHost.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483000";
    var shadow = panelHost.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent = PANEL_CSS;
    shadow.appendChild(style);
    document.body.appendChild(panelHost);

    var wrap = document.createElement("div");
    wrap.className = "wrap";
    wrap.style.pointerEvents = "auto";
    shadow.appendChild(wrap);

    var head = document.createElement("div");
    head.className = "head";
    var dot = document.createElement("span");
    dot.className = "dot";
    var title = document.createElement("span");
    title.className = "title";
    title.textContent = "Linerify";
    var ver = document.createElement("span");
    ver.className = "ver";
    ver.textContent = "v" + VERSION;
    var kbtn = document.createElement("button");
    kbtn.type = "button";
    kbtn.className = "kbtn";
    kbtn.textContent = "Ctrl K";
    kbtn.title = "Command palette (Ctrl+K)";
    kbtn.addEventListener("click", function () {
      openPalette();
    });
    var close = document.createElement("button");
    close.className = "close";
    close.type = "button";
    close.textContent = "\u00d7";
    close.addEventListener("click", function () {
      togglePanel(false);
    });
    head.append(dot, title, ver, kbtn, close);

    var body = document.createElement("div");
    body.className = "body";

    var search = document.createElement("input");
    search.className = "search";
    search.type = "search";
    search.placeholder = "Search theme, extension, plugin…";

    var tabs = document.createElement("div");
    tabs.className = "tabs";
    var currentTab = "all";
    var tabDefs = [
      { id: "all", label: "All" },
      { id: "themes", label: "Themes" },
      { id: "looks", label: "Looks" },
      { id: "extensions", label: "Extensions" },
      { id: "plugins", label: "Plugins" },
      { id: "studio", label: "Studio" },
      { id: "pulse", label: "Pulse" },
      { id: "dev", label: "Dev" }
    ];
    var tabBtns = new Map();
    function setTab(id) {
      currentTab = id;
      tabBtns.forEach(function (b, k) {
        b.classList.toggle("active", k === currentTab);
      });
      renderFilter();
      if (currentTab === "dev") renderUserPlugins();
      if (currentTab === "looks") renderLooks();
      if (currentTab === "pulse") renderPulse();
    }
    setPanelTab = setTab;
    tabDefs.forEach(function (t) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab" + (t.id === currentTab ? " active" : "");
      btn.textContent = t.label;
      btn.addEventListener("click", function () {
        setTab(t.id);
      });
      tabBtns.set(t.id, btn);
      tabs.appendChild(btn);
    });
    body.append(search, tabs);

    var nowStrip = document.createElement("div");
    nowStrip.className = "now";
    var nowArt = document.createElement("img");
    nowArt.className = "nart";
    nowArt.alt = "";
    var nowInfo = document.createElement("div");
    nowInfo.className = "ninfo";
    var nowTitle = document.createElement("div");
    nowTitle.className = "nt";
    var nowArtist = document.createElement("div");
    nowArtist.className = "na";
    nowInfo.append(nowTitle, nowArtist);
    var nowEq = document.createElement("div");
    nowEq.className = "eq";
    nowEq.innerHTML = "<i></i><i></i><i></i><i></i>";
    nowStrip.append(nowArt, nowInfo, nowEq);
    body.appendChild(nowStrip);

    function renderNow(track) {
      nowStrip.style.display = track && track.title ? "flex" : "none";
      if (!track || !track.title) return;
      nowTitle.textContent = track.title;
      nowArtist.textContent = track.artist || "";
      if (track.art) {
        nowArt.src = track.art;
        nowArt.style.display = "";
      } else {
        nowArt.removeAttribute("src");
        nowArt.style.display = "none";
      }
    }
    renderNow(currentTrack());
    on("track", renderNow);

    var themeSection = document.createElement("div");
    var themeGroup = document.createElement("div");
    themeGroup.className = "group";
    themeGroup.textContent = "Themes (" + CFG.themes.length + ")";
    var themeGrid = document.createElement("div");
    themeGrid.className = "theme-grid";
    var themeCards = [];
    var currentThemeId_ = currentThemeId();
    CFG.themes.forEach(function (theme) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "theme-card" + (theme.id === currentThemeId_ ? " active" : "");
      var tn = document.createElement("div");
      tn.className = "tname";
      tn.textContent = theme.name;
      card.appendChild(tn);
      if (theme.description) {
        var td = document.createElement("div");
        td.className = "tdesc";
        td.textContent = theme.description;
        card.appendChild(td);
      }
      card.addEventListener("click", function () {
        applyTheme(theme.id);
        themeCards.forEach(function (c) {
          c.el.classList.toggle("active", c.theme.id === theme.id);
        });
      });
      themeCards.push({ el: card, theme: theme });
      themeGrid.appendChild(card);
    });
    themeSection.append(themeGroup, themeGrid);
    body.appendChild(themeSection);

    on("theme", function (id) {
      themeCards.forEach(function (c) {
        c.el.classList.toggle("active", c.theme.id === id);
      });
    });

    function currentSettingValue(meta, setting) {
      var stored = (read(LS.options, {})[meta.id] || {})[setting.key];
      if (stored !== undefined && stored !== null) return stored;
      return setting.default;
    }

    function persistSetting(meta, setting, value) {
      var record = active.get(meta.id);
      if (record) {
        /* Persists, calls the plugin's onSetting and emits "settings". */
        record.api.settings.set(setting.key, value);
        return;
      }
      /* Plugin disabled: persist only, applied on next activation. */
      var values = read(LS.options, {});
      values[meta.id] = Object.assign({}, values[meta.id] || {}, { [setting.key]: value });
      write(LS.options, values);
    }

    function optionValue(option) {
      return typeof option === "string" ? option : String(option && option.value);
    }

    function optionLabel(option) {
      return typeof option === "string" ? option : String((option && (option.label || option.value)) || "");
    }

    function buildSettingField(meta, setting) {
      var field = document.createElement("div");
      field.className = "field";
      var label = document.createElement("label");
      label.textContent = setting.label || setting.key;
      var value = currentSettingValue(meta, setting);
      var type = setting.type || "boolean";

      if (type === "boolean") {
        var input = document.createElement("input");
        input.type = "checkbox";
        input.checked = value === undefined ? setting.default !== false : !!value;
        input.addEventListener("change", function () {
          persistSetting(meta, setting, input.checked);
        });
        field.append(label, input);
        return field;
      }

      if (type === "select") {
        var select = document.createElement("select");
        (setting.options || []).forEach(function (option) {
          var opt = document.createElement("option");
          opt.value = optionValue(option);
          opt.textContent = optionLabel(option);
          select.appendChild(opt);
        });
        if (value !== undefined) select.value = String(value);
        select.addEventListener("change", function () {
          persistSetting(meta, setting, select.value);
        });
        field.append(label, select);
        return field;
      }

      if (type === "number") {
        var numeric = Number(value);
        if (!isFinite(numeric)) numeric = Number(setting.default) || 0;
        var hasRange = setting.min !== undefined || setting.max !== undefined;
        var number = document.createElement("input");
        number.type = hasRange ? "range" : "number";
        if (setting.min !== undefined) number.min = String(setting.min);
        if (setting.max !== undefined) number.max = String(setting.max);
        number.step = String(setting.step === undefined ? 1 : setting.step);
        number.value = String(numeric);
        var shown = document.createElement("span");
        shown.className = "sval";
        shown.textContent = String(numeric);
        number.addEventListener("input", function () {
          var next = Number(number.value);
          if (!isFinite(next)) return;
          shown.textContent = String(next);
          persistSetting(meta, setting, next);
        });
        field.append(label, number, shown);
        return field;
      }

      var text = document.createElement("input");
      text.type = "text";
      text.value = value === undefined ? "" : String(value);
      text.placeholder = setting.placeholder || "";
      text.addEventListener("change", function () {
        persistSetting(meta, setting, text.value);
      });
      field.append(label, text);
      return field;
    }

    var modItems = [];
    function buildModSection(titleLabel, list) {
      var sec = document.createElement("div");
      var grp = document.createElement("div");
      grp.className = "group";
      grp.textContent = titleLabel + " (" + list.length + ")";
      sec.appendChild(grp);
      list.forEach(function (meta) {
        var itemWrap = document.createElement("div");
        var row = document.createElement("div");
        row.className = "row";
        var info = document.createElement("div");
        info.style.flex = "1";
        var name = document.createElement("div");
        name.className = "name";
        name.textContent = meta.name;
        var badge = document.createElement("span");
        badge.className = "badge";
        badge.textContent = meta.kind === "extension" ? "ext" : "mod";
        name.appendChild(badge);
        info.appendChild(name);
        if (meta.description) {
          var sub = document.createElement("div");
          sub.className = "sub";
          sub.textContent = meta.description;
          info.appendChild(sub);
        }
        var sw = document.createElement("div");
        sw.className = "switch";
        row.append(info, sw);
        row.addEventListener("click", function (event) {
          if (event.target.closest(".field")) return;
          var next = !enabledSet().has(meta.id);
          setEnabled(meta.id, next);
          row.classList.toggle("on", next);
        });
        if (enabledSet().has(meta.id)) row.classList.add("on");
        itemWrap.appendChild(row);

        (meta.settings || []).forEach(function (setting) {
          itemWrap.appendChild(buildSettingField(meta, setting));
        });

        sec.appendChild(itemWrap);
        modItems.push({ el: itemWrap, meta: meta, kind: meta.kind || "plugin" });
      });
      body.appendChild(sec);
      return sec;
    }

    var extList = CFG.plugins.filter(function (p) { return p.kind === "extension"; });
    var plugList = CFG.plugins.filter(function (p) { return p.kind !== "extension"; });
    var extSection = extList.length ? buildModSection("Extensions", extList) : null;
    var plugSection = plugList.length ? buildModSection("Plugins", plugList) : null;

    /* ----- Looks tab ----- */
    var looksSection = mk("div", "studio-box");
    body.appendChild(looksSection);

    var lookHead = mk("div", "group", "Looks & scenes");
    var lookSaveRow = mk("div", "save-row");
    var lookName = mk("input", "s-inp");
    lookName.placeholder = "Name this look…";
    lookName.maxLength = 48;
    var lookSaveBtn = btn("Save", "s-btn primary");
    lookSaveRow.append(lookName, lookSaveBtn);

    var lookImportRow = mk("div", "save-row");
    var lookCode = mk("input", "s-inp");
    lookCode.placeholder = "Paste a LNR1. share code…";
    var lookImportBtn = btn("Import", "s-btn");
    var lookSurpriseBtn = btn("Surprise me", "s-btn");
    lookImportRow.append(lookCode, lookImportBtn, lookSurpriseBtn);

    var looksGridEl = mk("div", "look-grid");
    var looksHint = mk("div", "hint", "A look saves the theme, enabled mods, their settings, studio accent and background. Share it with a code.");
    looksHint.style.padding = "0 4px 8px";
    looksSection.append(lookHead, lookSaveRow, looksGridEl, lookImportRow, looksHint);

    /* Mood palette for a look card: curated for built-ins, derived from the
     * look's own accent (or a stable hue from its id) for saved looks. */
    function lookPalette(look) {
      var p = look && look.preview && typeof look.preview === "object" ? look.preview : null;
      if (p && typeof p.from === "string" && typeof p.to === "string" && typeof p.glow === "string") {
        return {
          from: p.from,
          to: p.to,
          glow: p.glow,
          glow2: typeof p.glow2 === "string" ? p.glow2 : p.glow
        };
      }
      var accent = (look && look.snap && look.snap.studio && look.snap.studio.accent) || "";
      var hue = null;
      if (/^#[0-9a-fA-F]{6}$/.test(accent)) {
        var rgb = hexRgb(accent);
        var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
        var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
        if (!d) hue = 228;
        else if (max === r) hue = (((g - b) / d) % 6 + 6) % 6 * 60;
        else if (max === g) hue = ((b - r) / d + 2) * 60;
        else hue = ((r - g) / d + 4) * 60;
      } else {
        var seed = String((look && look.id) || (look && look.name) || "look");
        hue = 0;
        for (var i = 0; i < seed.length; i++) hue = (hue * 31 + seed.charCodeAt(i)) % 360;
      }
      hue = Math.round(hue);
      return {
        from: "hsl(" + hue + " 24% 7%)",
        to: "hsl(" + hue + " 30% 17%)",
        glow: /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : "hsl(" + hue + " 70% 66%)",
        glow2: "hsl(" + ((hue + 40) % 360) + " 55% 58%)"
      };
    }

    function lookArt(look) {
      var art = mk("div", "lk-art");
      var p = lookPalette(look);
      art.style.background =
        "radial-gradient(110px 38px at 16% 118%, color-mix(in oklab, " + p.glow + " 55%, transparent), transparent 72%)," +
        "radial-gradient(120px 42px at 45% -32%, color-mix(in oklab, " + p.glow2 + " 42%, transparent), transparent 74%)," +
        "linear-gradient(135deg, " + p.from + ", " + p.to + ")";
      var dot = mk("i", "lk-dot");
      dot.style.background = "color-mix(in oklab, " + p.glow + " 92%, white)";
      dot.style.boxShadow = "0 0 9px color-mix(in oklab, " + p.glow + " 60%, transparent)";
      art.appendChild(dot);
      return art;
    }

    function makeLookCard(look, mine) {
      var card = mk("button", "look-card");
      card.type = "button";
      card.appendChild(lookArt(look));
      if (readScoped(ACTIVE_LOOK_KEY, null) === look.id) card.classList.add("active");
      card.appendChild(mk("div", "lk-name", look.name));
      if (look.description) card.appendChild(mk("div", "lk-desc", look.description));
      card.appendChild(
        mk(
          "div",
          "lk-meta",
          (look.builtin ? "Built-in" : "Saved") +
            " · " +
            (look.snap.theme || "theme") +
            " · " +
            look.snap.enabled.length +
            " mods"
        )
      );
      card.addEventListener("click", function () {
        try {
          applyLook(look);
          toast("Look applied: " + look.name, "ok");
          renderLooks();
        } catch (error) {
          toast("Could not apply look: " + ((error && error.message) || error), "err");
        }
      });
      if (mine) {
        var share = mk("button", "lk-del", "\u29c9");
        share.type = "button";
        share.title = "Copy share code";
        share.addEventListener("click", function (event) {
          event.stopPropagation();
          copyText(encodeLookCode(look.snap)).then(function (ok) {
            toast(ok ? "Share code copied" : "Could not access the clipboard", ok ? "ok" : "err");
          });
        });
        var del = mk("button", "lk-del", "\u00d7");
        del.type = "button";
        del.title = "Delete look";
        del.style.right = "22px";
        del.addEventListener("click", function (event) {
          event.stopPropagation();
          if (!window.confirm('Delete look "' + look.name + '"?')) return;
          removeLook(look.id);
          renderLooks();
          toast("Look deleted");
        });
        card.append(share, del);
      }
      return card;
    }

    function renderLooks() {
      looksGridEl.innerHTML = "";
      BUILTIN_LOOKS.forEach(function (look) {
        looksGridEl.appendChild(makeLookCard(look, false));
      });
      looksStore().forEach(function (look) {
        looksGridEl.appendChild(makeLookCard(look, true));
      });
    }

    lookSaveBtn.addEventListener("click", function () {
      try {
        var record = saveLook(lookName.value);
        lookName.value = "";
        renderLooks();
        toast("Look saved: " + record.name, "ok");
      } catch (error) {
        toast((error && error.message) || String(error), "err");
      }
    });
    lookName.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        lookSaveBtn.click();
      }
    });

    lookImportBtn.addEventListener("click", function () {
      var raw = lookCode.value.trim();
      if (!raw) return;
      try {
        var record;
        if (raw.charAt(0) === "{") {
          var parsed = JSON.parse(raw);
          record = saveLook(parsed.name || "Imported look", parsed.description || "");
          record.snap = normalizeLook(parsed.snap || parsed);
          var items = looksStore();
          items.forEach(function (item) {
            if (item.id === record.id) item.snap = record.snap;
          });
          saveLooks(items);
        } else {
          record = importLookCode(raw);
        }
        lookCode.value = "";
        renderLooks();
        toast("Look imported: " + record.name, "ok");
      } catch (error) {
        toast("Invalid look: " + ((error && error.message) || error), "err");
      }
    });

    lookSurpriseBtn.addEventListener("click", function () {
      try {
        var snap = surpriseLook();
        applyLook({ id: "builtin:surprise", name: "Surprise", snap: snap });
        toast("Surprise look applied", "ok");
        renderLooks();
      } catch (error) {
        toast("Could not build a look: " + ((error && error.message) || error), "err");
      }
    });

    /* ----- Pulse tab ----- */
    var pulseSection = mk("div", "studio-box");
    body.appendChild(pulseSection);

    function ago(timestamp) {
      var seconds = Math.max(0, (Date.now() - timestamp) / 1000);
      if (seconds < 60) return "now";
      if (seconds < 3600) return Math.round(seconds / 60) + "m";
      if (seconds < 86400) return Math.round(seconds / 3600) + "h";
      return Math.round(seconds / 86400) + "d";
    }

    function statCard(number, label) {
      var card = mk("div", "stat-card");
      card.append(mk("div", "stat-num", number), mk("div", "stat-lbl", label));
      return card;
    }

    function artifact(url, title) {
      if (!url) {
        var placeholder = mk("div", "pulse-art ph", "\u266b");
        placeholder.title = title || "";
        return placeholder;
      }
      var img = mk("img", "pulse-art");
      img.src = url;
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.loading = "lazy";
      return img;
    }

    function renderPulse() {
      pulseSection.innerHTML = "";
      var stats = pulseStats();
      var hasData = stats.totalSeconds > 0;
      var head = mk("div", "group", "Pulse · your listening");
      pulseSection.appendChild(head);

      var grid = mk("div", "pulse-grid");
      grid.append(
        statCard(minutesText(stats.totalSeconds), "minutes listened"),
        statCard(String(stats.plays), "plays"),
        statCard(String(stats.artists), "artists"),
        statCard(String(stats.streak), "day streak")
      );
      pulseSection.appendChild(grid);

      var weekTotal = mk("div", "pulse-sub", "Last 7 days · " + minutesText(stats.weekSeconds) + " min");
      pulseSection.appendChild(weekTotal);
      var maxDay = Math.max.apply(null, stats.week.map(function (d) { return d.seconds; }).concat([1]));
      var spark = mk("div", "spark");
      stats.week.forEach(function (day, index) {
        var wrap = mk("div", "sb");
        var bar = mk("div", "sbar" + (index === stats.week.length - 1 ? " today" : ""));
        bar.style.height = Math.max(3, Math.round((day.seconds / maxDay) * 42)) + "px";
        bar.title = minutesText(day.seconds) + " min";
        wrap.append(bar, mk("div", "sd", day.label));
        spark.appendChild(wrap);
      });
      pulseSection.appendChild(spark);

      var actions = mk("div", "pulse-actions");
      actions.append(
        btn("Share stats", "s-btn primary", function () { downloadPulseCard("stats"); }),
        btn("Now playing", "s-btn", function () { downloadPulseCard("now"); })
      );
      pulseSection.appendChild(actions);
      var dataActions = mk("div", "pulse-actions");
      dataActions.append(
        btn("Export JSON", "s-btn", function () { downloadPulseExport(); }),
        btn("Import JSON", "s-btn", function () { pickPulseImportFile(); })
      );
      pulseSection.appendChild(dataActions);

      if (!hasData) {
        pulseSection.appendChild(
          mk("div", "empty", "Nothing yet. Play a track for 20 seconds and your first play will appear here.")
        );
      }

      if (stats.topArtists.length) {
        pulseSection.appendChild(mk("div", "pulse-sub", "Top artists"));
        stats.topArtists.slice(0, 4).forEach(function (artist) {
          var row = mk("div", "pulse-row");
          var disc = mk("div", "pulse-art ph", "\u25cf");
          disc.style.color = "var(--linerify-accent,#a78bfa)";
          var main = mk("div", "pulse-main");
          main.append(mk("div", "pulse-t", artist.name));
          row.append(disc, main, mk("div", "pulse-side", minutesText(artist.seconds) + " min"));
          pulseSection.appendChild(row);
        });
      }

      if (stats.recent.length) {
        pulseSection.appendChild(mk("div", "pulse-sub", "Recently played"));
        stats.recent.slice(0, 5).forEach(function (item) {
          var row = mk("div", "pulse-row");
          var main = mk("div", "pulse-main");
          main.append(mk("div", "pulse-t", item.title), mk("div", "pulse-a", item.artist || ""));
          row.append(artifact(item.art, item.title), main, mk("div", "pulse-side", ago(item.t)));
          pulseSection.appendChild(row);
        });
      }

      if (hasData) {
        var clear = btn("Clear listening history", "s-btn danger", function () {
          if (!window.confirm("Clear all Linerify listening stats? This cannot be undone.")) return;
          clearPulse();
          renderPulse();
          toast("Listening history cleared");
        });
        clear.style.width = "calc(100% - 4px)";
        clear.style.margin = "10px 2px 2px";
        pulseSection.appendChild(clear);
      }

      pulseSection.appendChild(
        mk("div", "hint", "Stats stay on this device. Nothing is uploaded — the share cards are generated locally.")
      );
    }

    /* Imported data re-renders the open Pulse view. */
    on("pulse", function () {
      renderPulse();
    });

    on("look", function () {
      modItems.forEach(function (item) {
        var row = item.el.querySelector(".row");
        if (row) row.classList.toggle("on", enabledSet().has(item.meta.id));
      });
      renderLooks();
      if (currentTab === "pulse") renderPulse();
    });
    on("track", function () {
      if (panelOpen && currentTab === "pulse") renderPulse();
    });
    setInterval(function () {
      if (panelOpen && currentTab === "pulse") renderPulse();
    }, 15000);

    var studioSection = document.createElement("div");
    studioSection.className = "studio-box";

    function ensureCustomBgOn() {
      if (!enabledSet().has("custom-background")) {
        setEnabled("custom-background", true);
        modItems.forEach(function (it) {
          if (it.meta.id === "custom-background") {
            var r = it.el.querySelector(".row");
            if (r) r.classList.add("on");
          }
        });
      }
    }

    function updateBg(patch) {
      ensureCustomBgOn();
      if (window.__LINERIFY_CUSTOM_BG__) {
        return window.__LINERIFY_CUSTOM_BG__.set(patch);
      }
      var cur = read("linerify:custom-bg", {});
      var next = Object.assign({}, cur, patch);
      write("linerify:custom-bg", next);
      return next;
    }

    var bgGrp = document.createElement("div");
    bgGrp.className = "group";
    bgGrp.textContent = "Background Image & Wallpaper";
    studioSection.appendChild(bgGrp);

    var presetChips = document.createElement("div");
    presetChips.className = "s-chips";
    [
      { id: "nebula", label: "Nebula" },
      { id: "tokyo", label: "Tokyo" },
      { id: "aurora", label: "Aurora" },
      { id: "sunset", label: "Sunset" },
      { id: "emerald", label: "Emerald" }
    ].forEach(function (p) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "s-btn";
      b.textContent = p.label;
      b.addEventListener("click", function () {
        updateBg({ mode: "preset", preset: p.id });
      });
      presetChips.appendChild(b);
    });
    studioSection.appendChild(presetChips);

    var urlRow = document.createElement("div");
    urlRow.className = "studio-row";
    var urlInp = document.createElement("input");
    urlInp.className = "s-inp";
    urlInp.type = "url";
    urlInp.placeholder = "Image URL (https://...)";
    urlInp.value = read("linerify:custom-bg", {}).url || "";
    var urlBtn = document.createElement("button");
    urlBtn.type = "button";
    urlBtn.className = "s-btn";
    urlBtn.textContent = "Apply";
    urlBtn.addEventListener("click", function () {
      if (urlInp.value.trim()) updateBg({ mode: "url", url: urlInp.value.trim() });
    });
    urlRow.append(urlInp, urlBtn);
    studioSection.appendChild(urlRow);

    var fileRow = document.createElement("div");
    fileRow.className = "studio-row";
    var fileInp = document.createElement("input");
    fileInp.type = "file";
    fileInp.accept = "image/*";
    fileInp.style.display = "none";
    var fileBtn = document.createElement("button");
    fileBtn.type = "button";
    fileBtn.className = "s-btn";
    fileBtn.textContent = "Upload local image…";
    fileBtn.addEventListener("click", function () { fileInp.click(); });
    fileInp.addEventListener("change", function () {
      var f = fileInp.files && fileInp.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 1600;
          var scale = Math.min(1, max / Math.max(img.width, img.height));
          var c = document.createElement("canvas");
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          var dataUrl = c.toDataURL("image/jpeg", 0.85);
          updateBg({ mode: "upload", dataUrl: dataUrl });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(f);
    });
    var bgOffBtn = document.createElement("button");
    bgOffBtn.type = "button";
    bgOffBtn.className = "s-btn";
    bgOffBtn.textContent = "Disable";
    bgOffBtn.addEventListener("click", function () {
      setEnabled("custom-background", false);
    });
    fileRow.append(fileBtn, fileInp, bgOffBtn);
    studioSection.appendChild(fileRow);

    function makeSlider(labelText, key, min, max, step, defVal, fmt) {
      var row = document.createElement("div");
      row.className = "studio-row";
      var lbl = document.createElement("span");
      lbl.className = "studio-lbl";
      lbl.textContent = labelText;
      var rng = document.createElement("input");
      rng.type = "range";
      rng.min = String(min);
      rng.max = String(max);
      rng.step = String(step);
      var cur = read("linerify:custom-bg", {})[key];
      rng.value = String(cur === undefined ? defVal : cur);
      var val = document.createElement("span");
      val.className = "studio-val";
      val.textContent = fmt(Number(rng.value));
      rng.addEventListener("input", function () {
        var num = Number(rng.value);
        val.textContent = fmt(num);
        var patch = {};
        patch[key] = num;
        updateBg(patch);
      });
      row.append(lbl, rng, val);
      studioSection.appendChild(row);
    }

    makeSlider("BG Opacity", "opacity", 0.1, 1, 0.05, 0.55, function (v) { return Math.round(v * 100) + "%"; });
    makeSlider("BG Blur", "blur", 0, 50, 1, 14, function (v) { return v + "px"; });
    makeSlider("Brightness", "brightness", 0.25, 1.3, 0.05, 0.72, function (v) { return Math.round(v * 100) + "%"; });
    makeSlider("UI Opacity", "glassAlpha", 0.25, 0.95, 0.05, 0.68, function (v) { return Math.round(v * 100) + "%"; });

    var styleGrp = document.createElement("div");
    styleGrp.className = "group";
    styleGrp.textContent = "Style & Colors";
    studioSection.appendChild(styleGrp);

    var studioState = read(LS.studio, {});

    var accRow = document.createElement("div");
    accRow.className = "studio-row";
    var accLbl = document.createElement("span");
    accLbl.className = "studio-lbl";
    accLbl.textContent = "Accent color";
    var accInp = document.createElement("input");
    accInp.type = "color";
    accInp.value = studioState.accent || "#a78bfa";
    accInp.addEventListener("input", function () {
      applyStudio({ accent: accInp.value });
    });
    var accRst = document.createElement("button");
    accRst.type = "button";
    accRst.className = "s-btn";
    accRst.textContent = "Reset";
    accRst.addEventListener("click", function () {
      applyStudio({ accent: "" });
    });
    accRow.append(accLbl, accInp, accRst);
    studioSection.appendChild(accRow);

    var radRow = document.createElement("div");
    radRow.className = "studio-row";
    var radLbl = document.createElement("span");
    radLbl.className = "studio-lbl";
    radLbl.textContent = "Corner radius";
    var radRng = document.createElement("input");
    radRng.type = "range";
    radRng.min = "0";
    radRng.max = "24";
    radRng.step = "1";
    radRng.value = String(typeof studioState.radius === "number" ? studioState.radius : 16);
    var radVal = document.createElement("span");
    radVal.className = "studio-val";
    radVal.textContent = radRng.value + "px";
    radRng.addEventListener("input", function () {
      var n = Number(radRng.value);
      radVal.textContent = n + "px";
      applyStudio({ radius: n });
    });
    radRow.append(radLbl, radRng, radVal);
    studioSection.appendChild(radRow);

    var fontRow = document.createElement("div");
    fontRow.className = "studio-row";
    var fontLbl = document.createElement("span");
    fontLbl.className = "studio-lbl";
    fontLbl.textContent = "Font family";
    var fontSel = document.createElement("select");
    fontSel.style.width = "160px";
    [
      { v: "", l: "Default" },
      { v: "'Inter', sans-serif", l: "Inter" },
      { v: "system-ui, sans-serif", l: "System UI" },
      { v: "'JetBrains Mono', monospace", l: "JetBrains Mono" },
      { v: "Georgia, serif", l: "Georgia (Serif)" }
    ].forEach(function (f) {
      var o = document.createElement("option");
      o.value = f.v;
      o.textContent = f.l;
      fontSel.appendChild(o);
    });
    fontSel.value = studioState.font || "";
    fontSel.addEventListener("change", function () {
      applyStudio({ font: fontSel.value });
    });
    fontRow.append(fontLbl, fontSel);
    studioSection.appendChild(fontRow);

    var cssGrp = document.createElement("div");
    cssGrp.className = "group";
    cssGrp.textContent = "Custom CSS (Live)";
    studioSection.appendChild(cssGrp);

    var cssArea = document.createElement("textarea");
    cssArea.className = "s-area";
    cssArea.placeholder = "/* e.g. main { border-color: #ff6fae !important; } */";
    cssArea.value = studioState.css || "";
    cssArea.addEventListener("input", function () {
      applyStudio({ css: cssArea.value });
    });
    studioSection.appendChild(cssArea);

    var rstAll = document.createElement("button");
    rstAll.type = "button";
    rstAll.className = "s-btn";
    rstAll.textContent = "Reset all Studio settings";
    rstAll.addEventListener("click", function () {
      write(LS.studio, {});
      applyStudio({});
      cssArea.value = "";
      fontSel.value = "";
      if (window.__LINERIFY_CUSTOM_BG__) window.__LINERIFY_CUSTOM_BG__.reset();
    });
    studioSection.appendChild(rstAll);

    body.appendChild(studioSection);

    /* ---------------- Dev: create and run plugins live ---------------- */

    var devSection = document.createElement("div");
    devSection.className = "studio-box dev-box";

    var devGrp = document.createElement("div");
    devGrp.className = "group";
    devGrp.textContent = "My Plugins";
    devSection.appendChild(devGrp);

    var devList = document.createElement("div");
    devList.className = "dev-list";
    devSection.appendChild(devList);

    var devName = document.createElement("input");
    devName.className = "s-inp";
    devName.placeholder = "Plugin name (e.g. Neon Borders)";
    var devDesc = document.createElement("input");
    devDesc.className = "s-inp";
    devDesc.placeholder = "Short description (optional)";
    devSection.append(devName, devDesc);

    var devArea = document.createElement("textarea");
    devArea.className = "s-area dev-code";
    devArea.spellcheck = false;
    devArea.placeholder = "Linerify.register({ ... })";
    devSection.appendChild(devArea);

    var devActions = document.createElement("div");
    devActions.className = "dev-actions";
    var devSave = document.createElement("button");
    devSave.type = "button";
    devSave.className = "s-btn primary";
    devSave.textContent = "Save & Run";
    var devNew = document.createElement("button");
    devNew.type = "button";
    devNew.className = "s-btn";
    devNew.textContent = "New";
    devActions.append(devSave, devNew);
    devSection.appendChild(devActions);

    var devStatus = document.createElement("div");
    devStatus.className = "dev-status";
    devSection.appendChild(devStatus);

    var devHelp = document.createElement("details");
    devHelp.className = "dev-help";
    var devHelpSum = document.createElement("summary");
    devHelpSum.textContent = "Plugin API";
    var devHelpPre = document.createElement("pre");
    devHelpPre.textContent = [
      "Linerify.register({ id, name, setup(api), teardown(api) })",
      "",
      "api.addStyle(css)        inject CSS, auto-removed",
      "api.onTrack(fn)          fn(track) on track change",
      "api.on(event, fn)        track, theme, route, ready",
      "api.waitFor(sel, ms)     resolve a DOM node",
      "api.every(ms, fn)        interval, paused when hidden",
      "api.addAction({label, onClick})  bottom-bar button",
      "api.settings.get/set(key)        persisted values",
      "api.storage.get/set/remove(key)  plugin-scoped JSON",
      "api.log(...)             prefixed console output",
      "",
      "Saved plugins can be exported to mods/plugins/<id>/."
    ].join("\n");
    devHelp.append(devHelpSum, devHelpPre);
    devSection.appendChild(devHelp);

    var devWarn = document.createElement("div");
    devWarn.className = "hint";
    devWarn.textContent = "Your code runs inside Liner with the app's permissions: only run plugins you trust.";
    devSection.appendChild(devWarn);

    var editingId = null;

    function setDevStatus(text, kind) {
      devStatus.textContent = text || "";
      devStatus.className = "dev-status" + (text ? " " + (kind || "") : "");
    }

    function loadIntoEditor(record) {
      editingId = record ? record.id : null;
      devName.value = record ? record.name : "";
      devDesc.value = record ? record.description || "" : "";
      devArea.value = record
        ? record.code
        : window.Linerify.userPlugins.template("my-plugin", "My plugin");
      setDevStatus(record ? "Editing " + record.id + " (save to apply)." : "New plugin: adjust the id in the code if needed.", "");
    }

    function downloadPlugin(id) {
      var code = window.Linerify.userPlugins.export(id);
      if (!code) return;
      var blob = new Blob([code], { type: "text/javascript" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = id + ".js";
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }

    function renderUserPlugins() {
      devList.innerHTML = "";
      var items = window.Linerify.userPlugins.list();
      if (!items.length) {
        var empty = document.createElement("div");
        empty.className = "sub";
        empty.textContent = "No user plugin yet. Click New.";
        devList.appendChild(empty);
        return;
      }
      items.forEach(function (item) {
        var wrap = document.createElement("div");

        var row = document.createElement("div");
        row.className = "row" + (item.enabled ? " on" : "");
        var info = document.createElement("div");
        info.style.flex = "1";
        var name = document.createElement("div");
        name.className = "name";
        name.textContent = item.name;
        var badge = document.createElement("span");
        badge.className = "badge";
        badge.textContent = "user";
        name.appendChild(badge);
        info.appendChild(name);
        if (item.description) {
          var sub = document.createElement("div");
          sub.className = "sub";
          sub.textContent = item.description;
          info.appendChild(sub);
        }
        var sw = document.createElement("div");
        sw.className = "switch";
        row.append(info, sw);
        row.addEventListener("click", function () {
          window.Linerify.userPlugins.toggle(item.id);
          renderUserPlugins();
        });
        wrap.appendChild(row);

        var acts = document.createElement("div");
        acts.className = "dev-row-actions";
        var edit = document.createElement("button");
        edit.type = "button";
        edit.className = "s-btn";
        edit.textContent = "Edit";
        edit.addEventListener("click", function () {
          var record = window.Linerify.userPlugins.get(item.id);
          loadIntoEditor(record);
          devArea.focus();
        });
        var exp = document.createElement("button");
        exp.type = "button";
        exp.className = "s-btn";
        exp.textContent = "Export";
        exp.addEventListener("click", function () { downloadPlugin(item.id); });
        var del = document.createElement("button");
        del.type = "button";
        del.className = "s-btn danger";
        del.textContent = "Delete";
        del.addEventListener("click", function () {
          if (!window.confirm("Delete plugin \"" + item.name + "\"?")) return;
          window.Linerify.userPlugins.remove(item.id);
          if (editingId === item.id) loadIntoEditor(null);
          renderUserPlugins();
        });
        acts.append(edit, exp, del);
        wrap.appendChild(acts);

        devList.appendChild(wrap);
      });
    }

    devSave.addEventListener("click", function () {
      try {
        var record = window.Linerify.userPlugins.save({
          id: editingId || devName.value,
          name: devName.value || (editingId ? editingId : "My plugin"),
          description: devDesc.value,
          code: devArea.value,
          enabled: true
        });
        editingId = record.id;
        devName.value = record.name;
        setDevStatus("Running: " + record.id, "ok");
        renderUserPlugins();
      } catch (error) {
        setDevStatus(String((error && error.message) || error), "err");
      }
    });

    devNew.addEventListener("click", function () {
      loadIntoEditor(null);
      devName.focus();
    });

    loadIntoEditor(null);
    renderUserPlugins();
    body.appendChild(devSection);

    function renderFilter() {
      var isStudio = currentTab === "studio";
      var isDev = currentTab === "dev";
      var isLooks = currentTab === "looks";
      var isPulse = currentTab === "pulse";
      search.style.display = isStudio || isDev || isLooks || isPulse ? "none" : "";
      studioSection.style.display = isStudio ? "flex" : "none";
      devSection.style.display = isDev ? "flex" : "none";
      looksSection.style.display = isLooks ? "flex" : "none";
      pulseSection.style.display = isPulse ? "flex" : "none";
      if (isStudio || isDev || isLooks || isPulse) {
        themeSection.style.display = "none";
        if (extSection) extSection.style.display = "none";
        if (plugSection) plugSection.style.display = "none";
        return;
      }
      var q = (search.value || "").trim().toLowerCase();
      var showThemes = currentTab === "all" || currentTab === "themes";
      var themeHits = 0;
      themeCards.forEach(function (c) {
        var match = !q || (c.theme.name + " " + (c.theme.description || "") + " " + c.theme.id).toLowerCase().indexOf(q) !== -1;
        c.el.style.display = showThemes && match ? "" : "none";
        if (showThemes && match) themeHits++;
      });
      themeSection.style.display = showThemes && themeHits > 0 ? "" : "none";

      var extHits = 0;
      var plugHits = 0;
      modItems.forEach(function (item) {
        var isExt = item.kind === "extension";
        var showTab = currentTab === "all" || (isExt && currentTab === "extensions") || (!isExt && currentTab === "plugins");
        var match = !q || (item.meta.name + " " + (item.meta.description || "") + " " + item.meta.id).toLowerCase().indexOf(q) !== -1;
        var vis = showTab && match;
        item.el.style.display = vis ? "" : "none";
        if (vis) {
          if (isExt) extHits++;
          else plugHits++;
        }
      });
      if (extSection) extSection.style.display = extHits > 0 ? "" : "none";
      if (plugSection) plugSection.style.display = plugHits > 0 ? "" : "none";
    }
    search.addEventListener("input", renderFilter);
    renderFilter();

    var hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = "Ctrl+K commands · Ctrl+Alt+L panel · Alt+Shift+M marketplace";
    body.appendChild(hint);

    var foot = document.createElement("div");
    foot.className = "foot";
    var mpBtn = document.createElement("button");
    mpBtn.className = "btn";
    mpBtn.type = "button";
    mpBtn.textContent = "Marketplace";
    mpBtn.addEventListener("click", function () {
      if (!enabledSet().has("marketplace")) setEnabled("marketplace", true);
      togglePanel(false);
      if (window.__LINERIFY_OPEN_MARKETPLACE__) window.__LINERIFY_OPEN_MARKETPLACE__();
    });
    var reload = document.createElement("button");
    reload.className = "btn primary";
    reload.type = "button";
    reload.textContent = "Reload";
    reload.addEventListener("click", function () {
      location.reload();
    });
    var closeBtn = document.createElement("button");
    closeBtn.className = "btn";
    closeBtn.type = "button";
    closeBtn.textContent = "Close";
    closeBtn.addEventListener("click", function () {
      togglePanel(false);
    });
    foot.append(mpBtn, reload, closeBtn);

    wrap.append(head, body, foot);

    var fab = document.createElement("div");
    fab.className = "fab";
    fab.title = "Linerify (Ctrl+Alt+L)";
    fab.addEventListener("click", function () {
      togglePanel(true);
    });
    shadow.appendChild(fab);
    panelHost._fab = fab;
  }

  function togglePanel(value) {
    if (!panelHost) buildPanel();
    panelOpen = value === undefined ? !panelOpen : !!value;
    var wrap = panelHost.shadowRoot.querySelector(".wrap");
    var fab = panelHost._fab;
    if (wrap) wrap.style.display = panelOpen ? "flex" : "none";
    if (fab) fab.style.display = panelOpen ? "none" : "block";
    if (panelOpen) applyTheme(currentThemeId());
  }

  function registerDockAction(pluginId, opts, cleanups) {
    var item = {
      id: pluginId,
      label: (opts && opts.label) || pluginId,
      title: (opts && opts.title) || "",
      onClick: opts && opts.onClick
    };
    dockActions.push(item);
    renderDock();
    var remove = function () {
      dockActions = dockActions.filter(function (x) { return x !== item; });
      renderDock();
    };
    if (cleanups) cleanups.push(remove);
    return remove;
  }

  function renderDock() {
    if (!dockHost || !dockHost.shadowRoot) return;
    var bar = dockHost.shadowRoot.querySelector(".dock");
    if (!bar) return;
    bar.innerHTML = "";

    function makeBtn(label, title, primary, onClick) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "dbtn" + (primary ? " pri" : "");
      b.textContent = label;
      if (title) b.title = title;
      b.addEventListener("click", onClick);
      return b;
    }

    dockActions.forEach(function (act) {
      bar.appendChild(makeBtn(act.label, act.title, false, function () {
        if (typeof act.onClick === "function") act.onClick();
      }));
    });

    bar.appendChild(makeBtn("Marketplace", "Linerify Marketplace (Alt+Shift+M)", false, function () {
      if (!enabledSet().has("marketplace")) setEnabled("marketplace", true);
      if (window.__LINERIFY_OPEN_MARKETPLACE__) window.__LINERIFY_OPEN_MARKETPLACE__();
    }));

    bar.appendChild(makeBtn("Linerify", "Panel & Studio (Ctrl+Alt+L)", true, function () {
      togglePanel();
    }));
  }

  function buildDock() {
    if (dockHost) return;
    dockHost = document.createElement("div");
    dockHost.id = "linerify-dock-host";
    dockHost.style.cssText = "position:fixed;top:4px;right:126px;max-width:calc(100vw - 380px);z-index:2147482950;pointer-events:none;-webkit-app-region:no-drag";
    var sh = dockHost.attachShadow({ mode: "open" });
    var st = document.createElement("style");
    st.textContent = [
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".dock{display:flex;align-items:center;gap:4px;pointer-events:auto;-webkit-app-region:no-drag;padding:2px 4px;border-radius:999px;background:rgba(12,12,20,.68);border:1px solid rgba(255,255,255,.1);backdrop-filter:blur(16px);overflow-x:auto;scrollbar-width:none}",
      ".dock::-webkit-scrollbar{display:none}",
      ".dbtn{border:0;background:rgba(255,255,255,.07);color:#eef0fa;border-radius:999px;padding:3px 8px;font-size:10.5px;font-weight:500;cursor:pointer;transition:background .15s;white-space:nowrap;-webkit-app-region:no-drag}",
      ".dbtn:hover{background:rgba(255,255,255,.18)}",
      ".dbtn.pri{background:var(--linerify-accent,#a78bfa);color:#110b22;font-weight:600}"
    ].join("");
    var bar = document.createElement("div");
    bar.className = "dock";
    sh.append(st, bar);
    document.body.appendChild(dockHost);
    renderDock();
  }

  function mountUi() {
    if (!document.body) return;
    buildPanel();
    buildDock();
    togglePanel(false);
    window.addEventListener(
      "keydown",
      function (event) {
        if (event.ctrlKey && event.altKey && (event.key === "l" || event.key === "L")) {
          event.preventDefault();
          togglePanel();
        } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && (event.key === "k" || event.key === "K")) {
          event.preventDefault();
          togglePalette();
        } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === "p" || event.key === "P")) {
          event.preventDefault();
          togglePalette();
        } else if (event.key === "Escape" && paletteOpen) {
          event.preventDefault();
          closePalette();
        } else if (event.key === "Escape" && panelOpen) {
          event.preventDefault();
          togglePanel(false);
        }
      },
      true
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    // Defer: with <script defer>, readyState is already "interactive" here, but the
    // plugin chunks concatenated after this runtime in bundle.js have not run yet.
    // A macrotask delay lets them register before boot activates the enabled set.
    setTimeout(boot, 0);
  }
})();
