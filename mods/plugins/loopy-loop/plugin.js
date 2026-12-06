Linerify.register({
  id: "loopy-loop",
  name: "Loopy Loop",

  setup: function (api) {
    var host = document.createElement("div");
    host.id = "linerify-loopy-host";
    var shadow = host.attachShadow({ mode: "open" });
    var startA = null;
    var endB = null;
    var active = false;
    var open = false;

    shadow.innerHTML = [
      "<style>",
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".pill{position:fixed;left:50%;bottom:92px;transform:translateX(-50%);display:none;align-items:center;gap:8px;padding:8px 12px;border-radius:999px;background:rgba(15,15,24,.9);border:1px solid rgba(255,255,255,.14);color:#f4f4fa;box-shadow:0 16px 40px rgba(0,0,0,.5);backdrop-filter:blur(18px);z-index:2147482460;font-size:12px}",
      ".pill.open{display:flex}",
      "button{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:#fff;border-radius:999px;padding:4px 10px;font-size:11.5px;cursor:pointer}",
      "button:hover{background:rgba(255,255,255,.16)}",
      "button.on{background:#a78bfa;color:#110b22;border-color:transparent;font-weight:600}",
      "</style>",
      "<div class='pill'>",
      "  <span>Loopy</span>",
      "  <button id='setA'>A: --</button>",
      "  <button id='setB'>B: --</button>",
      "  <button id='tog'>Boucle: OFF</button>",
      "  <button id='rst'>Reset</button>",
      "</div>"
    ].join("");
    document.body.appendChild(host);

    var pill = shadow.querySelector(".pill");
    var btnA = shadow.getElementById("setA");
    var btnB = shadow.getElementById("setB");
    var btnTog = shadow.getElementById("tog");

    function fmt(sec) {
      if (sec === null || isNaN(sec)) return "--";
      var m = Math.floor(sec / 60);
      var s = Math.floor(sec % 60);
      return m + ":" + (s < 10 ? "0" + s : s);
    }

    function syncUi() {
      btnA.textContent = "A: " + fmt(startA);
      btnB.textContent = "B: " + fmt(endB);
      btnTog.textContent = "Boucle: " + (active ? "ON" : "OFF");
      btnTog.classList.toggle("on", active);
    }

    btnA.addEventListener("click", function () {
      var m = document.querySelector("audio,video");
      if (m) { startA = m.currentTime; syncUi(); }
    });
    btnB.addEventListener("click", function () {
      var m = document.querySelector("audio,video");
      if (m) { endB = m.currentTime; syncUi(); }
    });
    btnTog.addEventListener("click", function () {
      active = !active;
      syncUi();
    });
    shadow.getElementById("rst").addEventListener("click", function () {
      startA = null;
      endB = null;
      active = false;
      syncUi();
    });

    var timer = setInterval(function () {
      if (!active || startA === null || endB === null || endB <= startA) return;
      var m = document.querySelector("audio,video");
      if (m && m.currentTime >= endB) m.currentTime = startA;
    }, 150);

    if (api.addAction) api.addAction({ label: "Loopy", title: "Loopy Loop A-B (Alt+B)", onClick: function () { open = !open; pill.classList.toggle("open", open); } });
    function onKey(e) {
      if (e.altKey && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        open = !open;
        pill.classList.toggle("open", open);
      }
    }
    window.addEventListener("keydown", onKey, true);
    api.onTrack(function () { startA = null; endB = null; active = false; syncUi(); });
    api._cleanup = function () {
      clearInterval(timer);
      window.removeEventListener("keydown", onKey, true);
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var host = document.getElementById("linerify-loopy-host");
    if (host) host.remove();
  }
});
