Linerify.register({
  id: "playback-speed",
  name: "Playback Speed",

  setup: function (api) {
    var rate = 1.0;
    var open = false;
    var host = document.createElement("div");
    host.id = "linerify-speed-host";
    var shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = [
      "<style>",
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".pill{position:fixed;right:24px;bottom:92px;display:none;align-items:center;gap:6px;padding:8px 12px;border-radius:999px;background:rgba(15,15,24,.9);border:1px solid rgba(255,255,255,.14);color:#f4f4fa;box-shadow:0 16px 40px rgba(0,0,0,.5);backdrop-filter:blur(18px);z-index:2147482465;font-size:12px}",
      ".pill.open{display:flex}",
      "button{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:#fff;border-radius:999px;padding:4px 9px;font-size:11.5px;cursor:pointer}",
      "button.on{background:#a78bfa;color:#110b22;border-color:transparent;font-weight:600}",
      "</style>",
      "<div class='pill'><span>Vitesse</span></div>"
    ].join("");
    document.body.appendChild(host);

    var pill = shadow.querySelector(".pill");
    var btns = [];
    [0.75, 1.0, 1.25, 1.5, 2.0].forEach(function (v) {
      var b = document.createElement("button");
      b.textContent = v + "x";
      b.classList.toggle("on", v === rate);
      b.addEventListener("click", function () {
        rate = v;
        btns.forEach(function (x) { x.el.classList.toggle("on", x.v === rate); });
        applyRate();
      });
      btns.push({ el: b, v: v });
      pill.appendChild(b);
    });

    function applyRate() {
      var m = document.querySelector("audio,video");
      if (!m) return;
      if (m.defaultPlaybackRate !== rate) m.defaultPlaybackRate = rate;
      if (m.playbackRate !== rate) m.playbackRate = rate;
    }
    var timer = setInterval(applyRate, 150);
    if (api.addAction) api.addAction({ label: "Vitesse", title: "Playback Speed (Alt+V)", onClick: function () { open = !open; pill.classList.toggle("open", open); } });
    function onKey(e) {
      if (e.altKey && (e.key === "v" || e.key === "V")) {
        e.preventDefault();
        open = !open;
        pill.classList.toggle("open", open);
      }
    }
    window.addEventListener("keydown", onKey, true);
    api._cleanup = function () {
      clearInterval(timer);
      window.removeEventListener("keydown", onKey, true);
      var m = document.querySelector("audio,video");
      if (m) m.playbackRate = 1.0;
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var h = document.getElementById("linerify-speed-host");
    if (h) h.remove();
  }
});
