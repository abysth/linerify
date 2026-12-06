Linerify.register({
  id: "popup-lyrics",
  name: "Popup Lyrics",

  setup: function (api) {
    var host = document.createElement("div");
    host.id = "linerify-lyrics-host";
    var shadow = host.attachShadow({ mode: "open" });
    var visible = false;
    var cache = new Map();
    var lines = [];
    var timer = null;
    var LS_LYRICS = "linerify:lyrics";
    var LDEF = { size: 30, spacing: 1.5, align: "left", font: "", glow: true, blur: true, bold: true };
    /* Popup uses a smaller base size than the Full App Display. */
    var POP_RATIO = 0.6;

    function readLyrics() {
      try {
        var raw = localStorage.getItem(LS_LYRICS);
        var val = raw ? JSON.parse(raw) : {};
        return Object.assign({}, LDEF, val && typeof val === "object" ? val : {});
      } catch (e) { return Object.assign({}, LDEF); }
    }
    function writeLyrics(s) {
      try { localStorage.setItem(LS_LYRICS, JSON.stringify(s)); } catch (e) { /* storage unavailable */ }
    }

    shadow.innerHTML = [
      "<style>",
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".box{position:fixed;left:24px;bottom:92px;width:340px;height:380px;display:none;flex-direction:column;border-radius:16px;background:rgba(15,15,24,.88);border:1px solid rgba(255,255,255,.12);color:#eef0fa;box-shadow:0 24px 60px rgba(0,0,0,.55);backdrop-filter:blur(22px);z-index:2147482450;overflow:hidden}",
      ".box.open{display:flex;animation:pIn .25s cubic-bezier(.22,1,.36,1) both}",
      "@keyframes pIn{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}",
      ".bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.08);cursor:move;user-select:none}",
      ".ttl{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:230px;flex:1}",
      ".barbtn{border:0;background:rgba(255,255,255,.08);color:#ccc;border-radius:7px;font-size:11px;cursor:pointer;padding:2px 8px;transition:background .15s}",
      ".barbtn:hover{background:rgba(255,255,255,.18);color:#fff}",
      ".x{border:0;background:transparent;color:#aaa;font-size:16px;cursor:pointer;padding:0 2px}",
      ".body{flex:1;overflow-y:auto;padding:14px;font-size:var(--p-size,14px);line-height:var(--p-spacing,1.75);text-align:var(--p-align,left);font-family:var(--p-font,'Inter',system-ui,sans-serif);color:rgba(238,240,250,.65)}",
      ".body::-webkit-scrollbar{width:6px}",
      ".body::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:6px}",
      ".line{padding:3px 0;transition:color .25s,transform .25s,filter .25s,opacity .25s;font-weight:var(--p-weight,600);cursor:pointer}",
      ".line:hover{color:rgba(255,255,255,.85)}",
      ".line.active{color:#fff;font-weight:var(--p-active-weight,700);transform:scale(1.02);transform-origin:left center}",
      ".box.p-center .line.active,.box.p-center .line{transform-origin:center}",
      ".box.p-glow .line.active{text-shadow:0 0 14px rgba(255,255,255,.4),0 0 34px var(--p-glowc,rgba(167,139,250,.35))}",
      ".box.p-blur.synced .line:not(.active):not(:hover){filter:blur(1.8px);opacity:.55}",
      ".box.p-bold .line.active{font-weight:800}",
      /* mini settings strip */
      ".set{display:none;flex-direction:column;gap:8px;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03)}",
      ".set.open{display:flex}",
      ".set-row{display:flex;align-items:center;gap:8px;font-size:10.5px;color:rgba(238,240,250,.7)}",
      ".set-row span.lbl{width:64px;flex:0 0 auto}",
      ".set-row input[type=range]{flex:1;accent-color:var(--linerify-accent,#a78bfa);cursor:pointer;min-width:0}",
      ".set-row .val{width:34px;text-align:right;color:rgba(238,240,250,.45);font-size:10px}",
      ".set-seg{display:flex;gap:5px;flex:1}",
      ".set-seg button{flex:1;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:rgba(238,240,250,.75);border-radius:7px;padding:3px 0;font-size:10px;cursor:pointer}",
      ".set-seg button.on{background:var(--linerify-accent,#a78bfa);color:#110b22;border-color:transparent;font-weight:600}",
      ".set-sw{width:28px;height:16px;border-radius:999px;background:rgba(255,255,255,.12);position:relative;cursor:pointer;flex:0 0 auto}",
      ".set-sw::after{content:'';position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#fff;transition:transform .18s}",
      ".set-sw.on{background:var(--linerify-accent,#a78bfa)}",
      ".set-sw.on::after{transform:translateX(12px)}",
      "</style>",
      "<div class='box'>",
      "  <div class='bar'><span class='ttl'>Lyrics</span><button class='barbtn setbtn' title='Lyrics settings'>Aa</button><button class='x' title='Close'>×</button></div>",
      "  <div class='set'>",
      "    <div class='set-row'><span class='lbl'>Size</span><input class='p-size-r' type='range' min='11' max='26' step='1' /><span class='val v-size'></span></div>",
      "    <div class='set-row'><span class='lbl'>Spacing</span><input class='p-spacing-r' type='range' min='1.2' max='2.4' step='0.05' /><span class='val v-spacing'></span></div>",
      "    <div class='set-row'><span class='lbl'>Align</span><div class='set-seg'><button class='p-align' data-a='left'>Left</button><button class='p-align' data-a='center'>Center</button></div></div>",
      "    <div class='set-row'><span class='lbl'>Glow</span><span class='set-sw w-glow'></span><span class='lbl' style='width:auto;flex:1'></span><span class='lbl' style='width:auto'>Blur</span><span class='set-sw w-blur'></span></div>",
      "  </div>",
      "  <div class='body'>Press Alt+Y while a track is playing.</div>",
      "</div>"
    ].join("");
    document.body.appendChild(host);

    var box = shadow.querySelector(".box");
    var bar = shadow.querySelector(".bar");
    var ttl = shadow.querySelector(".ttl");
    var body = shadow.querySelector(".body");
    var setStrip = shadow.querySelector(".set");

    var drag = null;
    bar.addEventListener("mousedown", function (e) {
      if (e.target.classList.contains("x") || e.target.classList.contains("setbtn")) return;
      var rect = box.getBoundingClientRect();
      drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    });
    function onMove(e) {
      if (!drag) return;
      box.style.left = Math.max(8, e.clientX - drag.dx) + "px";
      box.style.top = Math.max(8, e.clientY - drag.dy) + "px";
      box.style.bottom = "auto";
    }
    function onUp() { drag = null; }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);

    function applyStyle() {
      var s = readLyrics();
      box.classList.toggle("p-glow", !!s.glow);
      box.classList.toggle("p-blur", !!s.blur);
      box.classList.toggle("p-bold", !!s.bold);
      box.classList.toggle("p-center", s.align === "center");
      box.classList.toggle("synced", !!lines.length && typeof lines[0] === "object");
      box.style.setProperty("--p-size", Math.max(11, Math.round(s.size * POP_RATIO)) + "px");
      box.style.setProperty("--p-spacing", String(s.spacing + 0.25));
      box.style.setProperty("--p-align", s.align === "center" ? "center" : "left");
      box.style.setProperty("--p-font", s.font || "'Inter', system-ui, sans-serif");
      box.style.setProperty("--p-weight", s.bold ? "700" : "500");
      box.style.setProperty("--p-active-weight", s.bold ? "800" : "700");
    }

    function syncStrip() {
      var s = readLyrics();
      var popSize = Math.max(11, Math.round(s.size * POP_RATIO));
      shadow.querySelector(".p-size-r").value = String(popSize);
      shadow.querySelector(".v-size").textContent = popSize + "px";
      shadow.querySelector(".p-spacing-r").value = String(s.spacing);
      shadow.querySelector(".v-spacing").textContent = Number(s.spacing).toFixed(2) + "×";
      shadow.querySelectorAll(".p-align").forEach(function (b) { b.classList.toggle("on", b.dataset.a === s.align); });
      shadow.querySelector(".w-glow").classList.toggle("on", !!s.glow);
      shadow.querySelector(".w-blur").classList.toggle("on", !!s.blur);
    }

    shadow.querySelector(".setbtn").addEventListener("click", function () {
      var openNow = !setStrip.classList.contains("open");
      setStrip.classList.toggle("open", openNow);
      if (openNow) syncStrip();
    });
    shadow.querySelector(".p-size-r").addEventListener("input", function () {
      var s = readLyrics();
      s.size = Math.min(48, Math.max(18, Math.round(Number(this.value) / POP_RATIO)));
      writeLyrics(s); applyStyle();
      shadow.querySelector(".v-size").textContent = this.value + "px";
    });
    shadow.querySelector(".p-spacing-r").addEventListener("input", function () {
      var s = readLyrics(); s.spacing = Number(this.value); writeLyrics(s); applyStyle();
      shadow.querySelector(".v-spacing").textContent = s.spacing.toFixed(2) + "×";
    });
    shadow.querySelectorAll(".p-align").forEach(function (b) {
      b.addEventListener("click", function () {
        var s = readLyrics(); s.align = b.dataset.a; writeLyrics(s); applyStyle(); syncStrip();
      });
    });
    shadow.querySelector(".w-glow").addEventListener("click", function () {
      var s = readLyrics(); s.glow = !s.glow; writeLyrics(s); applyStyle(); syncStrip();
    });
    shadow.querySelector(".w-blur").addEventListener("click", function () {
      var s = readLyrics(); s.blur = !s.blur; writeLyrics(s); applyStyle(); syncStrip();
    });

    function parseLrc(lrc) {
      var out = [];
      lrc.split(/\r?\n/).forEach(function (row) {
        var m = row.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
        if (m) out.push({ time: Number(m[1]) * 60 + Number(m[2]), text: m[3] || "♪" });
      });
      return out;
    }

    function renderLines(items, synced) {
      lines = items;
      body.innerHTML = "";
      applyStyle();
      if (!items.length) {
        body.textContent = "No lyrics found for this track.";
        return;
      }
      items.forEach(function (it, idx) {
        var div = document.createElement("div");
        div.className = "line";
        div.dataset.idx = String(idx);
        div.textContent = synced ? it.text : it;
        if (synced) {
          div.addEventListener("click", function () {
            var m = document.querySelector("audio,video");
            if (m) m.currentTime = it.time;
          });
        }
        body.appendChild(div);
      });
    }

    function loadTrack(track) {
      if (!track || !track.title) {
        ttl.textContent = "Lyrics";
        body.textContent = "No track playing.";
        lines = [];
        return;
      }
      ttl.textContent = track.title + (track.artist ? " — " + track.artist : "");
      var key = track.artist + "::" + track.title;
      if (cache.has(key)) {
        var cached = cache.get(key);
        renderLines(cached.items, cached.synced);
        return;
      }
      body.textContent = "Searching lyrics…";
      var url = "https://lrclib.net/api/get?track_name=" + encodeURIComponent(track.title) + "&artist_name=" + encodeURIComponent(track.artist || "");
      fetch(url)
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (data && data.syncedLyrics) {
            var parsed = parseLrc(data.syncedLyrics);
            cache.set(key, { items: parsed, synced: true });
            renderLines(parsed, true);
          } else if (data && data.plainLyrics) {
            var plain = data.plainLyrics.split(/\r?\n/);
            cache.set(key, { items: plain, synced: false });
            renderLines(plain, false);
          } else {
            renderLines([], false);
          }
        })
        .catch(function () {
          body.textContent = "Could not load lyrics (offline or API unavailable).";
        });
    }

    timer = setInterval(function () {
      if (!visible || !lines.length || typeof lines[0] !== "object") return;
      var media = document.querySelector("audio,video");
      if (!media) return;
      var t = media.currentTime;
      var activeIdx = -1;
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].time <= t) activeIdx = i;
        else break;
      }
      var els = body.querySelectorAll(".line");
      els.forEach(function (el, idx) {
        var isAct = idx === activeIdx;
        el.classList.toggle("active", isAct);
        if (isAct && el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    }, 350);

    function toggle(next) {
      visible = next === undefined ? !visible : !!next;
      box.classList.toggle("open", visible);
      if (visible) {
        applyStyle();
        loadTrack(api.track());
      }
    }

    if (api.addAction) api.addAction({ label: "Lyrics", title: "Popup Lyrics (Alt+Y)", onClick: function () { toggle(); } });
    shadow.querySelector(".x").addEventListener("click", function () { toggle(false); });
    function onKey(e) {
      if (e.altKey && (e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", onKey, true);
    api.onTrack(function (t) { if (visible) loadTrack(t); });

    api._cleanup = function () {
      clearInterval(timer);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("keydown", onKey, true);
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var host = document.getElementById("linerify-lyrics-host");
    if (host) host.remove();
  }
});
