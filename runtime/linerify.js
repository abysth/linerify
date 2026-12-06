/*
 * Linerify runtime — injected into the Liner renderer.
 * API globale: window.Linerify
 */
(function () {
  "use strict";

  var CFG = window.__LINERIFY_CONFIG__ || { themes: [], plugins: [], theme: "aurora", enabled: [] };
  var VERSION = CFG.version || "0.0.0";
  var LS = {
    enabled: "linerify:enabled",
    theme: "linerify:theme",
    options: "linerify:options",
    studio: "linerify:studio"
  };

  var registry = new Map();
  var active = new Map();
  var listeners = new Map();
  var lastTrackKey = "";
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

  function makeApi(def) {
    var cleanups = [];
    var options = read(LS.options, {});
    var values = Object.assign({}, def.defaults || {}, options[def.id] || {});

    var api = {
      id: def.id,
      version: VERSION,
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
      get usesAppFont() {
        return true;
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
    record.cleanups.forEach(function (cleanup) {
      try {
        cleanup();
      } catch (e) {
        /* ignore */
      }
    });
    record.cleanups.length = 0;
  }

  function enabledSet() {
    var stored = read(LS.enabled, null);
    if (Array.isArray(stored)) return new Set(stored);
    return new Set(CFG.enabled || []);
  }

  function setEnabled(id, value) {
    var set = enabledSet();
    if (value) set.add(id);
    else set.delete(id);
    write(LS.enabled, Array.from(set));
    if (value) {
      var def = registry.get(id);
      if (def) activate(def);
    } else {
      deactivate(id);
    }
    emit("enabled", { id: id, value: value });
  }

  function applyTheme(id) {
    var theme = id || read(LS.theme, CFG.theme) || (CFG.themes[0] && CFG.themes[0].id);
    if (!theme) return;
    var link = document.getElementById("linerify-theme");
    if (link) link.setAttribute("href", "./linerify/themes/" + theme + ".css");
    document.documentElement.dataset.linerifyTheme = theme;
    write(LS.theme, theme);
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

  function boot() {
    if (ready) return;
    ready = true;
    var set = enabledSet();
    CFG.plugins.forEach(function (meta) {
      var def = registry.get(meta.id);
      if (!def) return;
      if (set.has(def.id)) activate(def);
    });
    applyTheme();
    applyStudio();
    watchMediaSession();
    window.addEventListener("hashchange", function () {
      emit("route", location.hash);
    });
    document.documentElement.dataset.linerify = VERSION;
    emit("ready", { version: VERSION });
    mountUi();
  }

  window.Linerify = {
    version: VERSION,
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
    ".wrap{position:fixed;right:16px;bottom:16px;width:340px;max-height:min(640px,80vh);display:flex;flex-direction:column;border-radius:16px;overflow:hidden;color:#ececf4;background:rgba(16,16,24,.86);border:1px solid rgba(255,255,255,.1);box-shadow:0 24px 60px rgba(0,0,0,.55);backdrop-filter:blur(24px) saturate(1.3);z-index:2147483000}",
    ".head{display:flex;align-items:center;gap:8px;padding:14px 16px 10px}",
    ".dot{width:8px;height:8px;border-radius:50%;background:var(--accent,#a78bfa);box-shadow:0 0 12px var(--accent,#a78bfa)}",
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
    ".on .switch{background:var(--accent,#a78bfa)}",
    ".on .switch::after{transform:translateX(14px)}",
    "select{appearance:none;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;border-radius:9px;padding:7px 9px;font-size:12px;width:100%;cursor:pointer}",
    ".field{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 8px 7px 30px}",
    ".field label{font-size:12px;color:rgba(236,236,244,.72)}",
    "input[type=checkbox]{accent-color:var(--accent,#a78bfa)}",
    ".foot{display:flex;gap:8px;padding:10px 12px 14px;border-top:1px solid rgba(255,255,255,.07)}",
    ".btn{flex:1;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;border-radius:10px;padding:9px 10px;font-size:12px;font-weight:500;cursor:pointer;transition:background .15s}",
    ".btn:hover{background:rgba(255,255,255,.12)}",
    ".btn.primary{background:var(--accent,#a78bfa);color:#0d0b14;border-color:transparent}",
    ".fab{position:fixed;right:22px;bottom:22px;width:12px;height:12px;border-radius:50%;background:var(--accent,#a78bfa);opacity:.28;cursor:pointer;z-index:2147482999;transition:all .2s;box-shadow:0 0 0 rgba(0,0,0,0)}",
    ".fab:hover{opacity:1;transform:scale(1.4);box-shadow:0 0 18px var(--accent,#a78bfa)}",
    ".hint{font-size:10.5px;color:rgba(236,236,244,.35);padding:0 10px 8px;line-height:1.5}",
    ".search{width:100%;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:inherit;border-radius:9px;padding:7px 10px;font-size:12px;outline:none;margin-bottom:8px}",
    ".search:focus{border-color:var(--accent,#a78bfa)}",
    ".tabs{display:flex;gap:4px;margin-bottom:8px}",
    ".tab{flex:1;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);color:rgba(236,236,244,.65);border-radius:8px;padding:5px 6px;font-size:11px;font-weight:500;cursor:pointer;text-align:center;transition:all .15s}",
    ".tab:hover{background:rgba(255,255,255,.08)}",
    ".tab.active{background:var(--accent,#a78bfa);color:#0d0b14;border-color:transparent;font-weight:600}",
    ".badge{font-size:9.5px;padding:2px 6px;border-radius:999px;background:rgba(255,255,255,.08);color:rgba(236,236,244,.65);margin-left:6px;vertical-align:middle;text-transform:uppercase;letter-spacing:.05em}",
    ".theme-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px}",
    ".theme-card{border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);border-radius:10px;padding:8px 10px;cursor:pointer;transition:all .15s;text-align:left;color:inherit}",
    ".theme-card:hover{background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.18)}",
    ".theme-card.active{border-color:var(--accent,#a78bfa);background:rgba(167,139,250,.14)}",
    ".theme-card .tname{font-size:12px;font-weight:600}",
    ".theme-card .tdesc{font-size:10px;color:rgba(236,236,244,.48);margin-top:2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",
    ".studio-box{display:none;flex-direction:column;gap:10px;padding:4px 4px 8px}",
    ".studio-row{display:flex;align-items:center;justify-content:space-between;gap:8px}",
    ".studio-lbl{font-size:11.5px;color:rgba(236,236,244,.82);font-weight:500}",
    ".studio-val{font-size:11px;color:rgba(236,236,244,.48);min-width:34px;text-align:right}",
    "input[type=range]{flex:1;accent-color:var(--accent,#a78bfa);cursor:pointer}",
    "input[type=color]{width:32px;height:24px;border:1px solid rgba(255,255,255,.15);border-radius:6px;background:transparent;cursor:pointer;padding:0}",
    ".s-inp{flex:1;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:inherit;border-radius:8px;padding:6px 8px;font-size:11.5px;outline:none}",
    ".s-btn{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:inherit;border-radius:8px;padding:5px 9px;font-size:11px;cursor:pointer}",
    ".s-btn:hover{background:rgba(255,255,255,.14)}",
    ".s-chips{display:flex;flex-wrap:wrap;gap:5px}",
    ".s-area{width:100%;min-height:74px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:inherit;border-radius:8px;padding:7px 8px;font-family:monospace;font-size:11px;resize:vertical;outline:none}"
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
    var close = document.createElement("button");
    close.className = "close";
    close.type = "button";
    close.textContent = "\u00d7";
    close.addEventListener("click", function () {
      togglePanel(false);
    });
    head.append(dot, title, ver, close);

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
      { id: "extensions", label: "Extensions" },
      { id: "plugins", label: "Plugins" },
      { id: "studio", label: "Studio" }
    ];
    var tabBtns = new Map();
    tabDefs.forEach(function (t) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab" + (t.id === currentTab ? " active" : "");
      btn.textContent = t.label;
      btn.addEventListener("click", function () {
        currentTab = t.id;
        tabBtns.forEach(function (b, k) {
          b.classList.toggle("active", k === currentTab);
        });
        renderFilter();
      });
      tabBtns.set(t.id, btn);
      tabs.appendChild(btn);
    });
    body.append(search, tabs);

    var themeSection = document.createElement("div");
    var themeGroup = document.createElement("div");
    themeGroup.className = "group";
    themeGroup.textContent = "Themes (" + CFG.themes.length + ")";
    var themeGrid = document.createElement("div");
    themeGrid.className = "theme-grid";
    var themeCards = [];
    var currentThemeId = read(LS.theme, CFG.theme);
    CFG.themes.forEach(function (theme) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "theme-card" + (theme.id === currentThemeId ? " active" : "");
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
          var field = document.createElement("div");
          field.className = "field";
          var label = document.createElement("label");
          label.textContent = setting.label || setting.key;
          if (setting.type === "boolean") {
            var input = document.createElement("input");
            input.type = "checkbox";
            var stored = (read(LS.options, {})[meta.id] || {})[setting.key];
            input.checked = stored === undefined ? setting.default !== false : !!stored;
            input.addEventListener("change", function () {
              var values = read(LS.options, {});
              values[meta.id] = Object.assign({}, values[meta.id] || {}, { [setting.key]: input.checked });
              write(LS.options, values);
              var def = registry.get(meta.id);
              if (def && typeof def.onSetting === "function") {
                try {
                  def.onSetting(active.get(meta.id) ? active.get(meta.id).api : makeApi(def).api, setting.key, input.checked);
                } catch (e) {
                  console.error(e);
                }
              }
            });
            field.append(label, input);
          } else {
            field.appendChild(label);
          }
          itemWrap.appendChild(field);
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

    function renderFilter() {
      var isStudio = currentTab === "studio";
      search.style.display = isStudio ? "none" : "";
      studioSection.style.display = isStudio ? "flex" : "none";
      if (isStudio) {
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
    hint.textContent = "Ctrl+Alt+L opens this panel. Alt+Shift+M opens Marketplace.";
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
    if (panelOpen) applyTheme(read(LS.theme, CFG.theme));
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
