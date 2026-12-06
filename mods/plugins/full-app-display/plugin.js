Linerify.register({
  id: "full-app-display",
  name: "Full App Display",

  setup: function (api) {
    var host = document.createElement("div");
    host.id = "linerify-fad-host";
    var shadow = host.attachShadow({ mode: "open" });
    var open = false;
    var menuOpen = false;
    var lyricCache = new Map();
    var lines = [];
    var isSynced = false;
    var lastLoadedKey = "";
    var LS_LYRICS = "linerify:lyrics";
    var LDEF = { size: 30, spacing: 1.5, align: "left", font: "", glow: true, blur: true, bold: true };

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
      ".fad{position:fixed;inset:0;z-index:2147482500;display:none;background:#07070c;color:#f5f5ff;overflow:hidden}",
      ".fad.open{display:flex}",
      ".fad.open .layout{animation:lfadIn .55s cubic-bezier(.22,1,.36,1) both}",
      "@keyframes lfadIn{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}",
      ".bg{position:absolute;inset:-12%;background-size:cover;background-position:center;filter:blur(84px) saturate(1.6) brightness(.38);transform:scale(1.12);transition:background-image .7s ease}",
      ".vignette{position:absolute;inset:0;background:radial-gradient(circle at 30% 45%,transparent 15%,rgba(5,5,10,.78) 90%)}",
      ".topbtns{position:absolute;top:46px;right:24px;z-index:6;display:flex;gap:8px}",
      ".topbtn{border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.08);color:#fff;border-radius:999px;padding:7px 14px;font-size:12px;cursor:pointer;backdrop-filter:blur(12px);display:flex;align-items:center;gap:6px;transition:background .18s,transform .18s}",
      ".topbtn:hover{background:rgba(255,255,255,.18)}",
      ".topbtn:active{transform:scale(.96)}",
      ".topbtn.icon{padding:7px 10px;font-size:14px}",
      /* ---- lyrics settings menu ---- */
      ".menu{position:absolute;top:88px;right:24px;z-index:7;width:266px;max-height:calc(100vh - 130px);overflow-y:auto;display:none;flex-direction:column;gap:10px;border-radius:16px;padding:14px;background:rgba(14,13,22,.9);border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 70px rgba(0,0,0,.6);backdrop-filter:blur(24px) saturate(1.25);box-sizing:border-box}",
      ".menu.open{display:flex;animation:menuIn .22s cubic-bezier(.22,1,.36,1) both}",
      "@keyframes menuIn{from{opacity:0;transform:translateY(-6px) scale(.97)}to{opacity:1;transform:none}}",
      ".menu::-webkit-scrollbar{width:7px}",
      ".menu::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:8px}",
      ".m-head{display:flex;align-items:center;justify-content:space-between}",
      ".m-title{font-size:12.5px;font-weight:700;letter-spacing:.02em}",
      ".m-x{border:0;background:transparent;color:rgba(255,255,255,.55);font-size:15px;cursor:pointer;padding:0 2px}",
      ".m-x:hover{color:#fff}",
      ".m-group{font-size:9.5px;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.4);font-weight:700;margin:2px 2px 0}",
      ".m-row{display:flex;align-items:center;justify-content:space-between;gap:10px}",
      ".m-lbl{font-size:11.5px;color:rgba(245,245,255,.8);font-weight:500;flex:1}",
      ".m-val{font-size:10.5px;color:rgba(245,245,255,.45);min-width:38px;text-align:right}",
      ".m-row input[type=range]{flex:1.4;accent-color:var(--linerify-accent,#a78bfa);cursor:pointer;min-width:0}",
      ".m-seg{display:flex;gap:5px}",
      ".m-seg button{flex:1;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:rgba(245,245,255,.75);border-radius:8px;padding:5px 0;font-size:11px;cursor:pointer;transition:all .15s}",
      ".m-seg button:hover{background:rgba(255,255,255,.12)}",
      ".m-seg button.on{background:var(--linerify-accent,#a78bfa);color:#110b22;border-color:transparent;font-weight:600}",
      ".m-sw{width:32px;height:18px;border-radius:999px;background:rgba(255,255,255,.12);position:relative;transition:background .18s;flex:0 0 auto;cursor:pointer}",
      ".m-sw::after{content:'';position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;transition:transform .18s}",
      ".m-sw.on{background:var(--linerify-accent,#a78bfa)}",
      ".m-sw.on::after{transform:translateX(14px)}",
      ".m-select{flex:1.4;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:inherit;border-radius:8px;padding:5px 7px;font-size:11px;outline:none;cursor:pointer;min-width:0}",
      ".m-select option{background:#14131e;color:#eee}",
      ".m-reset{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:rgba(245,245,255,.85);border-radius:9px;padding:7px 0;font-size:11.5px;cursor:pointer;transition:background .15s}",
      ".m-reset:hover{background:rgba(255,255,255,.14)}",
      /* ---- layout ---- */
      ".layout{position:relative;z-index:1;display:grid;grid-template-columns:minmax(300px,420px) 1fr;gap:56px;align-items:center;width:min(1160px,90vw);height:100%;margin:0 auto;padding:64px 24px 60px;box-sizing:border-box}",
      "@media(max-width:860px){.layout{grid-template-columns:1fr;gap:24px;overflow-y:auto}.lyrics-col{max-height:42vh}}",
      ".left{display:flex;flex-direction:column;align-items:flex-start}",
      ".cover{width:min(360px,40vw);height:min(360px,40vw);border-radius:18px;object-fit:cover;box-shadow:0 28px 80px rgba(0,0,0,.72),0 0 0 1px rgba(255,255,255,.12),0 0 120px var(--linerify-glowc,rgba(167,139,250,.22));background:rgba(255,255,255,.05);transition:transform .45s cubic-bezier(.22,1,.36,1),box-shadow .45s}",
      ".cover:hover{transform:scale(1.015)}",
      ".meta{margin-top:22px;width:min(360px,40vw)}",
      ".title{font-size:22px;font-weight:700;letter-spacing:-.02em;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".artist{margin-top:4px;font-size:15px;color:rgba(245,245,255,.68);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".prog-wrap{margin-top:16px;width:min(360px,40vw)}",
      ".prog-bar{width:100%;height:5px;border-radius:999px;background:rgba(255,255,255,.18);cursor:pointer;position:relative;overflow:visible;transition:height .16s ease}",
      ".prog-bar:hover{height:8px}",
      ".prog-track{position:absolute;inset:0;border-radius:999px;overflow:hidden}",
      ".prog-fill{height:100%;width:0%;background:#fff;border-radius:999px;transition:width .15s linear}",
      ".prog-bar:hover .prog-fill{background:linear-gradient(90deg,#fff,var(--linerify-accent,#a78bfa))}",
      ".prog-tip{position:absolute;bottom:16px;transform:translateX(-50%);background:rgba(10,10,16,.92);border:1px solid rgba(255,255,255,.14);color:#fff;font-size:10.5px;font-weight:600;padding:3px 7px;border-radius:7px;opacity:0;pointer-events:none;transition:opacity .15s;white-space:nowrap}",
      ".prog-bar:hover .prog-tip{opacity:1}",
      ".times{display:flex;justify-content:space-between;font-size:11px;color:rgba(245,245,255,.5);margin-top:6px}",
      ".controls{margin-top:14px;width:min(360px,40vw);display:flex;align-items:center;justify-content:center;gap:16px}",
      ".cbtn{border:0;background:transparent;color:rgba(245,245,255,.85);border-radius:999px;width:40px;height:40px;font-size:16px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .15s,transform .15s}",
      ".cbtn:hover{background:rgba(255,255,255,.12);transform:scale(1.06)}",
      ".cbtn.play{background:#fff;color:#0d0b14;width:46px;height:46px;font-size:17px}",
      ".cbtn.play:hover{background:#ececff}",
      ".vol-row{margin-top:14px;width:min(360px,40vw);display:flex;align-items:center;gap:10px;color:rgba(245,245,255,.6);font-size:13px}",
      ".vol{flex:1;accent-color:#fff;cursor:pointer}",
      /* ---- lyrics column ---- */
      ".lyrics-col{height:76vh;overflow-y:auto;padding:24vh 12px;mask-image:linear-gradient(180deg,transparent 0%,#000 18%,#000 82%,transparent 100%);-webkit-mask-image:linear-gradient(180deg,transparent 0%,#000 18%,#000 82%,transparent 100%);scrollbar-width:none;font-size:var(--l-size,30px);line-height:var(--l-spacing,1.5);text-align:var(--l-align,left);font-family:var(--l-font,'Inter',system-ui,sans-serif)}",
      ".lyrics-col::-webkit-scrollbar{display:none}",
      ".l-line{font-weight:var(--l-weight,700);line-height:inherit;padding:calc(var(--l-size,30px) * .34) 0;color:rgba(255,255,255,.28);cursor:pointer;transition:color .28s ease,transform .28s ease,filter .28s ease,opacity .28s ease,text-shadow .28s ease;transform-origin:left center;transform:scale(.97)}",
      ".fad.l-center .l-line{transform-origin:center}",
      ".l-line:hover{color:rgba(255,255,255,.65);transform:scale(.99)}",
      ".l-line.active{color:#ffffff;transform:scale(1.03);text-shadow:0 0 28px rgba(255,255,255,.28)}",
      ".fad.l-glow .l-line.active{text-shadow:0 0 18px rgba(255,255,255,.45),0 0 52px var(--linerify-glowc,rgba(167,139,250,.4))}",
      ".fad.l-blur.synced .l-line:not(.active):not(:hover){filter:blur(3.2px);opacity:.55}",
      ".fad.l-bold .l-line{font-weight:800}",
      ".l-empty{font-size:18px;color:rgba(255,255,255,.42);font-weight:500}",
      ".hint{position:absolute;bottom:14px;left:0;right:0;z-index:2;text-align:center;font-size:10.5px;color:rgba(245,245,255,.34);letter-spacing:.04em;pointer-events:none}",
      ".hint b{color:rgba(245,245,255,.6);font-weight:600}",
      "</style>",
      "<div class='fad' role='dialog' aria-label='Full App Display'>",
      "  <div class='bg'></div><div class='vignette'></div>",
      "  <div class='topbtns'>",
      "    <button class='topbtn icon gear' title='Lyrics settings'>⚙</button>",
      "    <button class='topbtn close' title='Close (Esc)'>Close (Esc)</button>",
      "  </div>",
      "  <div class='menu'>",
      "    <div class='m-head'><span class='m-title'>Lyrics Settings</span><button class='m-x'>×</button></div>",
      "    <div class='m-group'>Text</div>",
      "    <div class='m-row'><span class='m-lbl'>Font size</span><input class='m-size' type='range' min='18' max='48' step='1' /><span class='m-val v-size'></span></div>",
      "    <div class='m-row'><span class='m-lbl'>Line spacing</span><input class='m-spacing' type='range' min='1.2' max='2.4' step='0.05' /><span class='m-val v-spacing'></span></div>",
      "    <div class='m-group'>Alignment</div>",
      "    <div class='m-seg'><button class='m-align' data-a='left'>Left</button><button class='m-align' data-a='center'>Center</button></div>",
      "    <div class='m-group'>Effects</div>",
      "    <div class='m-row'><span class='m-lbl'>Bold lyrics</span><span class='m-sw w-bold'></span></div>",
      "    <div class='m-row'><span class='m-lbl'>Active line glow</span><span class='m-sw w-glow'></span></div>",
      "    <div class='m-row'><span class='m-lbl'>Blur inactive lines</span><span class='m-sw w-blur'></span></div>",
      "    <div class='m-group'>Font family</div>",
      "    <div class='m-row'><select class='m-font'>",
      "      <option value=''>Default (Inter)</option>",
      "      <option value=\"'Georgia', serif\">Georgia (serif)</option>",
      "      <option value=\"'JetBrains Mono', monospace\">JetBrains Mono</option>",
      "      <option value='system-ui, sans-serif'>System UI</option>",
      "      <option value=\"'Segoe UI', sans-serif\">Segoe UI</option>",
      "    </select></div>",
      "    <button class='m-reset'>Reset to defaults</button>",
      "  </div>",
      "  <div class='layout'>",
      "    <div class='left'>",
      "      <img class='cover' alt='' />",
      "      <div class='meta'><div class='title'>No track</div><div class='artist'>Liner</div></div>",
      "      <div class='prog-wrap'><div class='prog-bar'><div class='prog-track'><div class='prog-fill'></div></div><div class='prog-tip'>0:00</div></div><div class='times'><span class='t-cur'>0:00</span><span class='t-dur'>0:00</span></div></div>",
      "      <div class='controls'>",
      "        <button class='cbtn' data-act='prev' title='Previous'>⏮</button>",
      "        <button class='cbtn play' data-act='play' title='Play / Pause'>▶</button>",
      "        <button class='cbtn' data-act='next' title='Next'>⏭</button>",
      "      </div>",
      "      <div class='vol-row'><span>🔊</span><input class='vol' type='range' min='0' max='1' step='0.02' value='1' /></div>",
      "    </div>",
      "    <div class='lyrics-col'></div>",
      "  </div>",
      "  <div class='hint'><b>Esc</b> Close&nbsp;&nbsp;·&nbsp;&nbsp;<b>Space</b> Play / Pause&nbsp;&nbsp;·&nbsp;&nbsp;<b>← →</b> Seek 5s&nbsp;&nbsp;·&nbsp;&nbsp;<b>Click a line</b> Seek to lyric</div>",
      "</div>"
    ].join("");

    document.body.appendChild(host);

    var fad = shadow.querySelector(".fad");
    var bg = shadow.querySelector(".bg");
    var cover = shadow.querySelector(".cover");
    var title = shadow.querySelector(".title");
    var artist = shadow.querySelector(".artist");
    var progBar = shadow.querySelector(".prog-bar");
    var progFill = shadow.querySelector(".prog-fill");
    var progTip = shadow.querySelector(".prog-tip");
    var tCur = shadow.querySelector(".t-cur");
    var tDur = shadow.querySelector(".t-dur");
    var vol = shadow.querySelector(".vol");
    var lyricsCol = shadow.querySelector(".lyrics-col");
    var playBtn = shadow.querySelector("[data-act='play']");
    var menu = shadow.querySelector(".menu");

    /* ---------- lyrics style ---------- */
    function applyLyricsStyle() {
      var s = readLyrics();
      fad.classList.toggle("l-glow", !!s.glow);
      fad.classList.toggle("l-blur", !!s.blur);
      fad.classList.toggle("l-bold", !!s.bold);
      fad.classList.toggle("l-center", s.align === "center");
      fad.style.setProperty("--l-size", s.size + "px");
      fad.style.setProperty("--l-spacing", String(s.spacing));
      fad.style.setProperty("--l-align", s.align === "center" ? "center" : "left");
      fad.style.setProperty("--l-weight", s.bold ? "800" : "600");
      fad.style.setProperty("--l-font", s.font || "'Inter', system-ui, sans-serif");
    }

    function syncMenuControls() {
      var s = readLyrics();
      shadow.querySelector(".m-size").value = String(s.size);
      shadow.querySelector(".v-size").textContent = s.size + "px";
      shadow.querySelector(".m-spacing").value = String(s.spacing);
      shadow.querySelector(".v-spacing").textContent = Number(s.spacing).toFixed(2) + "×";
      shadow.querySelectorAll(".m-align").forEach(function (b) { b.classList.toggle("on", b.dataset.a === s.align); });
      shadow.querySelector(".w-bold").classList.toggle("on", !!s.bold);
      shadow.querySelector(".w-glow").classList.toggle("on", !!s.glow);
      shadow.querySelector(".w-blur").classList.toggle("on", !!s.blur);
      shadow.querySelector(".m-font").value = s.font || "";
    }

    function toggleMenu(next) {
      menuOpen = next === undefined ? !menuOpen : !!next;
      menu.classList.toggle("open", menuOpen);
      if (menuOpen) syncMenuControls();
    }

    shadow.querySelector(".gear").addEventListener("click", function () { toggleMenu(); });
    shadow.querySelector(".m-x").addEventListener("click", function () { toggleMenu(false); });

    shadow.querySelector(".m-size").addEventListener("input", function () {
      var s = readLyrics(); s.size = Number(this.value); writeLyrics(s); applyLyricsStyle();
      shadow.querySelector(".v-size").textContent = s.size + "px";
    });
    shadow.querySelector(".m-spacing").addEventListener("input", function () {
      var s = readLyrics(); s.spacing = Number(this.value); writeLyrics(s); applyLyricsStyle();
      shadow.querySelector(".v-spacing").textContent = s.spacing.toFixed(2) + "×";
    });
    shadow.querySelectorAll(".m-align").forEach(function (b) {
      b.addEventListener("click", function () {
        var s = readLyrics(); s.align = b.dataset.a; writeLyrics(s); applyLyricsStyle(); syncMenuControls();
      });
    });
    [["w-bold", "bold"], ["w-glow", "glow"], ["w-blur", "blur"]].forEach(function (pair) {
      shadow.querySelector("." + pair[0]).addEventListener("click", function () {
        var s = readLyrics(); s[pair[1]] = !s[pair[1]]; writeLyrics(s); applyLyricsStyle(); syncMenuControls();
      });
    });
    shadow.querySelector(".m-font").addEventListener("change", function () {
      var s = readLyrics(); s.font = this.value; writeLyrics(s); applyLyricsStyle();
    });
    shadow.querySelector(".m-reset").addEventListener("click", function () {
      writeLyrics(Object.assign({}, LDEF)); applyLyricsStyle(); syncMenuControls();
    });

    function fmt(sec) {
      if (!sec || isNaN(sec)) return "0:00";
      var m = Math.floor(sec / 60);
      var s = Math.floor(sec % 60);
      return m + ":" + (s < 10 ? "0" + s : s);
    }

    function parseLrc(lrc) {
      var out = [];
      lrc.split(/\r?\n/).forEach(function (row) {
        var m = row.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
        if (m) out.push({ time: Number(m[1]) * 60 + Number(m[2]), text: m[3] || "♪" });
      });
      return out;
    }

    function renderLyrics(items, synced) {
      lines = items;
      isSynced = synced;
      lyricsCol.classList.toggle("synced", !!synced);
      lyricsCol.innerHTML = "";
      if (!items.length) {
        var empty = document.createElement("div");
        empty.className = "l-empty";
        empty.textContent = "No lyrics found for this track.";
        lyricsCol.appendChild(empty);
        return;
      }
      items.forEach(function (it, idx) {
        var div = document.createElement("div");
        div.className = "l-line" + (!synced ? " active" : "");
        div.dataset.idx = String(idx);
        div.textContent = synced ? it.text : it;
        if (synced) {
          div.addEventListener("click", function () {
            var m = document.querySelector("audio,video");
            if (m) m.currentTime = it.time;
          });
        }
        lyricsCol.appendChild(div);
      });
      lastActiveIdx = -1;
    }

    function loadLyrics(track) {
      if (!track || !track.title) {
        renderLyrics([], false);
        return;
      }
      var key = (track.artist || "") + "::" + track.title;
      if (key === lastLoadedKey) return;
      lastLoadedKey = key;
      if (lyricCache.has(key)) {
        var c = lyricCache.get(key);
        renderLyrics(c.items, c.synced);
        return;
      }
      lyricsCol.innerHTML = "<div class='l-empty'>Searching lyrics…</div>";
      var url = "https://lrclib.net/api/get?track_name=" + encodeURIComponent(track.title) + "&artist_name=" + encodeURIComponent(track.artist || "");
      fetch(url)
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (data && data.syncedLyrics) {
            var parsed = parseLrc(data.syncedLyrics);
            lyricCache.set(key, { items: parsed, synced: true });
            renderLyrics(parsed, true);
          } else if (data && data.plainLyrics) {
            var plain = data.plainLyrics.split(/\r?\n/);
            lyricCache.set(key, { items: plain, synced: false });
            renderLyrics(plain, false);
          } else {
            renderLyrics([], false);
          }
        })
        .catch(function () {
          lyricsCol.innerHTML = "<div class='l-empty'>Lyrics unavailable offline.</div>";
        });
    }

    function render(track) {
      var blur = api.settings.get("blurBackdrop") !== false;
      bg.style.display = blur ? "block" : "none";
      if (!track) {
        title.textContent = "No track";
        artist.textContent = "Liner";
        cover.removeAttribute("src");
        bg.style.backgroundImage = "";
        renderLyrics([], false);
        return;
      }
      title.textContent = track.title || "Untitled";
      artist.textContent = track.artist || "";
      if (track.art) {
        var safe = String(track.art).replace(/["\\]/g, "");
        cover.src = safe;
        bg.style.backgroundImage = 'url("' + safe + '")';
      }
      if (open) loadLyrics(track);
    }

    var lastActiveIdx = -1;
    var tickTimer = setInterval(function () {
      if (!open) return;
      var m = document.querySelector("audio,video");
      if (!m) return;
      var cur = m.currentTime || 0;
      var dur = m.duration || 0;
      tCur.textContent = fmt(cur);
      tDur.textContent = fmt(dur);
      progFill.style.width = dur > 0 ? Math.min(100, (cur / dur) * 100) + "%" : "0%";
      if (vol !== shadow.activeElement) vol.value = String(m.volume);
      var paused = !!m.paused;
      var icon = paused ? "▶" : "⏸";
      if (playBtn.textContent !== icon) playBtn.textContent = icon;

      if (isSynced && lines.length) {
        var activeIdx = -1;
        for (var i = 0; i < lines.length; i++) {
          if (lines[i].time <= cur) activeIdx = i;
          else break;
        }
        if (activeIdx !== lastActiveIdx) {
          lastActiveIdx = activeIdx;
          var els = lyricsCol.querySelectorAll(".l-line");
          els.forEach(function (el, idx) {
            var isAct = idx === activeIdx;
            el.classList.toggle("active", isAct);
            if (isAct) el.scrollIntoView({ block: "center", behavior: "smooth" });
          });
        }
      }
    }, 220);

    progBar.addEventListener("click", function (e) {
      var m = document.querySelector("audio,video");
      if (!m || !m.duration) return;
      var rect = progBar.getBoundingClientRect();
      var pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      m.currentTime = pct * m.duration;
    });
    progBar.addEventListener("mousemove", function (e) {
      var m = document.querySelector("audio,video");
      if (!m || !m.duration) { progTip.style.opacity = "0"; return; }
      var rect = progBar.getBoundingClientRect();
      var pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      progTip.textContent = fmt(pct * m.duration);
      progTip.style.left = Math.max(18, Math.min(rect.width - 18, e.clientX - rect.left)) + "px";
      progTip.style.opacity = "1";
    });
    progBar.addEventListener("mouseleave", function () { progTip.style.opacity = "0"; });

    vol.addEventListener("input", function () {
      var m = document.querySelector("audio,video");
      if (m) m.volume = Number(vol.value);
    });

    function setOpen(next) {
      open = next === undefined ? !open : !!next;
      fad.classList.toggle("open", open);
      if (!open && menuOpen) toggleMenu(false);
      if (open) {
        applyLyricsStyle();
        render(api.track());
      }
    }

    function clickMediaBtn(kind) {
      var bar = document.querySelector("[class*='h-[66px]']");
      if (!bar) return false;
      var buttons = Array.prototype.slice.call(bar.querySelectorAll("button"));
      var matchers = {
        play: [/^pause$/i, /^play$/i, /^lecture$/i, /^lire$/i],
        prev: [/previous track/i, /^previous$/i, /^précédent$/i],
        next: [/next track/i, /^next$/i, /^suivant$/i]
      }[kind] || [];
      for (var i = 0; i < buttons.length; i++) {
        var label = (buttons[i].getAttribute("aria-label") || buttons[i].title || "").trim();
        for (var j = 0; j < matchers.length; j++) {
          if (matchers[j].test(label)) {
            buttons[i].click();
            return true;
          }
        }
      }
      return false;
    }

    if (api.addAction) api.addAction({ label: "Full App", title: "Full App Display (Alt+F)", onClick: function () { setOpen(); } });
    shadow.querySelector(".close").addEventListener("click", function () { setOpen(false); });
    playBtn.addEventListener("click", function () {
      if (!clickMediaBtn("play")) {
        var media = document.querySelector("audio,video");
        if (media) media.paused ? media.play() : media.pause();
      }
    });
    shadow.querySelector("[data-act='prev']").addEventListener("click", function () {
      clickMediaBtn("prev");
    });
    shadow.querySelector("[data-act='next']").addEventListener("click", function () {
      clickMediaBtn("next");
    });

    function onKey(e) {
      if (e.altKey && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        setOpen();
      } else if (open && e.key === "Escape") {
        e.preventDefault();
        if (menuOpen) toggleMenu(false);
        else setOpen(false);
      } else if (open && !menuOpen && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        var m = document.querySelector("audio,video");
        if (m) {
          e.preventDefault();
          m.currentTime = Math.max(0, Math.min(m.duration || 0, (m.currentTime || 0) + (e.key === "ArrowRight" ? 5 : -5)));
        }
      } else if (
        open &&
        !menuOpen &&
        (e.key === " " || e.code === "Space") &&
        !(window.Linerify && window.Linerify.enabled && window.Linerify.enabled().indexOf("keyboard-shortcuts") !== -1)
      ) {
        var media = document.querySelector("audio,video");
        if (media) {
          e.preventDefault();
          media.paused ? media.play() : media.pause();
        }
      }
    }
    window.addEventListener("keydown", onKey, true);
    api._cleanupKey = function () {
      clearInterval(tickTimer);
      window.removeEventListener("keydown", onKey, true);
    };

    applyLyricsStyle();
    render(api.track());
    api.onTrack(render);
  },

  teardown: function (api) {
    if (api._cleanupKey) api._cleanupKey();
    var host = document.getElementById("linerify-fad-host");
    if (host) host.remove();
  }
});
