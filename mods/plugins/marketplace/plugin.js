Linerify.register({
  id: "marketplace",
  name: "Linerify Marketplace",

  setup: function (api) {
    var LS_SNIPPETS = "linerify:mp-snippets";
    var LS_CUSTOM_SNIPPETS = "linerify:mp-custom-snippets";
    var open = false;
    var activeTab = "themes";
    var onlyInstalled = false;
    var query = "";

    var SWATCH_FALLBACK = ["#121218", "#a78bfa", "#38bdf8"];

    var SNIPPETS = (window.Linerify && window.Linerify.snippets) || [];

    function readJson(k, fb) {
      try { var r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch (e) { return fb; }
    }
    function writeJson(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
    }

    function applySnippets() {
      var activeIds = readJson(LS_SNIPPETS, []);
      var customList = readJson(LS_CUSTOM_SNIPPETS, []);
      var all = SNIPPETS.concat(customList);
      var css = all.filter(function (s) { return activeIds.indexOf(s.id) !== -1; }).map(function (s) { return s.css; }).join("\n");
      var el = document.getElementById("linerify-mp-snippets");
      if (!el) {
        el = document.createElement("style");
        el.id = "linerify-mp-snippets";
        document.head.appendChild(el);
      }
      el.textContent = css;
    }
    applySnippets();

    var host = document.createElement("div");
    host.id = "linerify-marketplace-host";
    var shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = [
      "<style>",
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".backdrop{position:fixed;inset:0;z-index:2147482900;display:none;align-items:center;justify-content:center;background:rgba(4,4,10,.68);backdrop-filter:blur(12px)}",
      ".backdrop.open{display:flex}",
      ".store{width:min(1060px,92vw);height:min(760px,86vh);display:flex;flex-direction:column;border-radius:18px;background:rgba(15,15,24,.94);border:1px solid rgba(255,255,255,.12);color:#eef0fa;box-shadow:0 32px 90px rgba(0,0,0,.72);overflow:hidden}",
      ".top{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid rgba(255,255,255,.08)}",
      ".brand{font-size:15px;font-weight:700;letter-spacing:-.01em;display:flex;align-items:center;gap:8px}",
      ".dot{width:10px;height:10px;border-radius:50%;background:var(--linerify-accent,#a78bfa);box-shadow:0 0 14px var(--linerify-accent,#a78bfa)}",
      ".search{flex:1;max-width:340px;margin-left:auto;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:#fff;border-radius:10px;padding:8px 12px;font-size:12.5px;outline:none}",
      ".search:focus{border-color:#a78bfa}",
      ".chk{display:flex;align-items:center;gap:6px;font-size:12px;color:rgba(238,240,250,.72);cursor:pointer}",
      ".close{border:0;background:rgba(255,255,255,.08);color:#fff;border-radius:9px;width:30px;height:30px;font-size:17px;cursor:pointer}",
      ".tabs{display:flex;gap:6px;padding:12px 20px;border-bottom:1px solid rgba(255,255,255,.06)}",
      ".tab{border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.04);color:rgba(238,240,250,.7);border-radius:9px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer}",
      ".tab.active{background:#a78bfa;color:#110b22;border-color:transparent}",
      ".grid{flex:1;overflow-y:auto;padding:18px 20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;align-content:start}",
      ".card{display:flex;flex-direction:column;justify-content:space-between;gap:10px;padding:14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);transition:border-color .15s,background .15s}",
      ".card:hover{background:rgba(255,255,255,.065);border-color:rgba(255,255,255,.16)}",
      ".swatches{display:flex;height:36px;border-radius:8px;overflow:hidden;border:1px solid rgba(255,255,255,.1)}",
      ".swatches span{flex:1}",
      ".cname{font-size:13.5px;font-weight:600}",
      ".cdesc{font-size:11.5px;color:rgba(238,240,250,.58);line-height:1.45}",
      ".act{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.08);color:#fff;border-radius:9px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;width:100%}",
      ".act:hover{background:rgba(255,255,255,.15)}",
      ".act.on{background:#a78bfa;color:#110b22;border-color:transparent}",
      ".snip-add{grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap;padding:12px;border-radius:12px;background:rgba(255,255,255,.03);border:1px dashed rgba(255,255,255,.14)}",
      ".snip-add input{border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:#fff;border-radius:8px;padding:7px 10px;font-size:12px;flex:1;min-width:160px;outline:none}",
      "</style>",
      "<div class='backdrop' role='dialog' aria-label='Linerify Marketplace'>",
      "  <div class='store'>",
      "    <div class='top'>",
      "      <div class='brand'><span class='dot'></span>Linerify Marketplace</div>",
      "      <input class='search' type='search' placeholder='Search Marketplace…' />",
      "      <label class='chk'><input type='checkbox' class='only' />Installed</label>",
      "      <button class='close' title='Close (Esc)'>×</button>",
      "    </div>",
      "    <div class='tabs'>",
      "      <button class='tab active' data-tab='themes'>Themes</button>",
      "      <button class='tab' data-tab='extensions'>Extensions</button>",
      "      <button class='tab' data-tab='snippets'>CSS Snippets</button>",
      "      <button class='tab' data-tab='apps'>Apps & Plugins</button>",
      "    </div>",
      "    <div class='grid'></div>",
      "  </div>",
      "</div>"
    ].join("");
    document.body.appendChild(host);

    var backdrop = shadow.querySelector(".backdrop");
    var grid = shadow.querySelector(".grid");
    var searchInp = shadow.querySelector(".search");
    var onlyChk = shadow.querySelector(".only");

    function render() {
      grid.innerHTML = "";
      var q = query.trim().toLowerCase();
      var enabled = new Set(Linerify.enabled());
      var curTheme = Linerify.currentTheme();

      if (activeTab === "themes") {
        (Linerify.themes || []).forEach(function (t) {
          var isOn = t.id === curTheme;
          if (onlyInstalled && !isOn) return;
          if (q && (t.name + " " + t.description + " " + t.id).toLowerCase().indexOf(q) === -1) return;
          var card = document.createElement("div");
          card.className = "card";
          var sw = Array.isArray(t.swatch) && t.swatch.length >= 2 ? t.swatch : SWATCH_FALLBACK;
          var swEl = document.createElement("div");
          swEl.className = "swatches";
          sw.forEach(function (c) { var s = document.createElement("span"); s.style.background = c; swEl.appendChild(s); });
          var info = document.createElement("div");
          info.innerHTML = "<div class='cname'></div><div class='cdesc'></div>";
          info.querySelector(".cname").textContent = t.name;
          info.querySelector(".cdesc").textContent = t.description || "";
          var btn = document.createElement("button");
          btn.className = "act" + (isOn ? " on" : "");
          btn.textContent = isOn ? "Active ✓" : "Apply";
          btn.addEventListener("click", function () {
            Linerify.setTheme(t.id);
            render();
          });
          card.append(swEl, info, btn);
          grid.appendChild(card);
        });
      } else if (activeTab === "extensions" || activeTab === "apps") {
        var wantExt = activeTab === "extensions";
        (Linerify.plugins || []).forEach(function (p) {
          var isExt = p.kind === "extension";
          if (wantExt !== isExt) return;
          var isOn = enabled.has(p.id);
          if (onlyInstalled && !isOn) return;
          if (q && (p.name + " " + p.description + " " + p.id).toLowerCase().indexOf(q) === -1) return;
          var card = document.createElement("div");
          card.className = "card";
          var info = document.createElement("div");
          info.innerHTML = "<div class='cname'></div><div class='cdesc'></div>";
          info.querySelector(".cname").textContent = p.name;
          info.querySelector(".cdesc").textContent = p.description || "";
          var btn = document.createElement("button");
          btn.className = "act" + (isOn ? " on" : "");
          btn.textContent = isOn ? "Enabled ✓ (Disable)" : "Install / Enable";
          btn.addEventListener("click", function () {
            if (Linerify.isActive(p.id)) Linerify.disable(p.id);
            else Linerify.enable(p.id);
            render();
          });
          card.append(info, btn);
          grid.appendChild(card);
        });
      } else if (activeTab === "snippets") {
        var activeSnips = readJson(LS_SNIPPETS, []);
        var customSnips = readJson(LS_CUSTOM_SNIPPETS, []);
        var addBar = document.createElement("div");
        addBar.className = "snip-add";
        addBar.innerHTML = "<input class='sn-name' placeholder='Snippet name' /><input class='sn-css' placeholder='CSS (e.g. main { opacity: .95 })' /><button class='tab active sn-btn'>+ Add</button>";
        addBar.querySelector(".sn-btn").addEventListener("click", function () {
          var nm = addBar.querySelector(".sn-name").value.trim();
          var cs = addBar.querySelector(".sn-css").value.trim();
          if (!nm || !cs) return;
          var id = "custom-" + Date.now();
          customSnips.unshift({ id: id, name: nm, desc: "Custom snippet", css: cs });
          writeJson(LS_CUSTOM_SNIPPETS, customSnips);
          activeSnips.push(id);
          writeJson(LS_SNIPPETS, activeSnips);
          applySnippets();
          render();
        });
        grid.appendChild(addBar);

        SNIPPETS.concat(customSnips).forEach(function (s) {
          var isOn = activeSnips.indexOf(s.id) !== -1;
          if (onlyInstalled && !isOn) return;
          if (q && (s.name + " " + s.desc).toLowerCase().indexOf(q) === -1) return;
          var card = document.createElement("div");
          card.className = "card";
          var info = document.createElement("div");
          info.innerHTML = "<div class='cname'></div><div class='cdesc'></div>";
          info.querySelector(".cname").textContent = s.name;
          info.querySelector(".cdesc").textContent = s.desc;
          var btn = document.createElement("button");
          btn.className = "act" + (isOn ? " on" : "");
          btn.textContent = isOn ? "Enabled ✓" : "Enable";
          btn.addEventListener("click", function () {
            var cur = readJson(LS_SNIPPETS, []);
            var idx = cur.indexOf(s.id);
            if (idx === -1) cur.push(s.id);
            else cur.splice(idx, 1);
            writeJson(LS_SNIPPETS, cur);
            applySnippets();
            render();
          });
          card.append(info, btn);
          grid.appendChild(card);
        });
      }
    }

    shadow.querySelectorAll(".tab[data-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeTab = btn.dataset.tab;
        shadow.querySelectorAll(".tab[data-tab]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        render();
      });
    });
    searchInp.addEventListener("input", function () { query = searchInp.value; render(); });
    onlyChk.addEventListener("change", function () { onlyInstalled = onlyChk.checked; render(); });

    function toggle(next) {
      open = next === undefined ? !open : !!next;
      backdrop.classList.toggle("open", open);
      if (open) render();
    }
    shadow.querySelector(".close").addEventListener("click", function () { toggle(false); });
    backdrop.addEventListener("click", function (e) { if (e.target === backdrop) toggle(false); });

    /* A theme change from the Linerify panel must refresh the "Active" badge. */
    api.on("theme", function () { if (open) render(); });

    function onKey(e) {
      if (e.altKey && e.shiftKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        toggle();
      } else if (open && e.key === "Escape") {
        e.preventDefault();
        toggle(false);
      }
    }
    window.addEventListener("keydown", onKey, true);
    window.__LINERIFY_OPEN_MARKETPLACE__ = function () { toggle(true); };
    api._cleanup = function () {
      window.removeEventListener("keydown", onKey, true);
      delete window.__LINERIFY_OPEN_MARKETPLACE__;
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var h = document.getElementById("linerify-marketplace-host");
    if (h) h.remove();
    var s = document.getElementById("linerify-mp-snippets");
    if (s) s.remove();
  }
});
