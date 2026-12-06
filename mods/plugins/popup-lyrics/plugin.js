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

    shadow.innerHTML = [
      "<style>",
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".box{position:fixed;left:24px;bottom:92px;width:340px;height:380px;display:none;flex-direction:column;border-radius:16px;background:rgba(15,15,24,.88);border:1px solid rgba(255,255,255,.12);color:#eef0fa;box-shadow:0 24px 60px rgba(0,0,0,.55);backdrop-filter:blur(22px);z-index:2147482450;overflow:hidden}",
      ".box.open{display:flex}",
      ".bar{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,.08);cursor:move;user-select:none}",
      ".ttl{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}",
      ".x{border:0;background:transparent;color:#aaa;font-size:16px;cursor:pointer}",
      ".body{flex:1;overflow-y:auto;padding:14px;font-size:13.5px;line-height:1.75;color:rgba(238,240,250,.65)}",
      ".line{padding:3px 0;transition:color .2s,transform .2s}",
      ".line.active{color:#fff;font-weight:600;transform:scale(1.02)}",
      "</style>",
      "<div class='box'>",
      "  <div class='bar'><span class='ttl'>Paroles</span><button class='x'>×</button></div>",
      "  <div class='body'>Appuyez sur Alt+Y avec un morceau en lecture.</div>",
      "</div>"
    ].join("");
    document.body.appendChild(host);

    var box = shadow.querySelector(".box");
    var bar = shadow.querySelector(".bar");
    var ttl = shadow.querySelector(".ttl");
    var body = shadow.querySelector(".body");

    var drag = null;
    bar.addEventListener("mousedown", function (e) {
      if (e.target.classList.contains("x")) return;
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
      if (!items.length) {
        body.textContent = "Paroles introuvables pour ce morceau.";
        return;
      }
      items.forEach(function (it, idx) {
        var div = document.createElement("div");
        div.className = "line";
        div.dataset.idx = String(idx);
        div.textContent = synced ? it.text : it;
        body.appendChild(div);
      });
    }

    function loadTrack(track) {
      if (!track || !track.title) {
        ttl.textContent = "Paroles";
        body.textContent = "Aucun morceau en cours.";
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
      body.textContent = "Recherche des paroles…";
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
          body.textContent = "Impossible de charger les paroles (hors ligne ou API indisponible).";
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
      if (visible) loadTrack(api.track());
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
