Linerify.register({
  id: "sleep-timer",
  name: "Sleep Timer",

  setup: function (api) {
    var endAt = null;
    var open = false;
    var host = document.createElement("div");
    host.id = "linerify-sleep-host";
    var shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = [
      "<style>",
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".pill{position:fixed;right:24px;bottom:136px;display:none;align-items:center;gap:6px;padding:8px 12px;border-radius:999px;background:rgba(15,15,24,.9);border:1px solid rgba(255,255,255,.14);color:#f4f4fa;box-shadow:0 16px 40px rgba(0,0,0,.5);backdrop-filter:blur(18px);z-index:2147482466;font-size:12px}",
      ".pill.open{display:flex}",
      "button{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:#fff;border-radius:999px;padding:4px 9px;font-size:11.5px;cursor:pointer}",
      ".rem{font-size:11px;color:#a78bfa;min-width:42px;text-align:center}",
      "</style>",
      "<div class='pill'><span>Sleep</span><span class='rem'>--</span></div>"
    ].join("");
    document.body.appendChild(host);

    var pill = shadow.querySelector(".pill");
    var rem = shadow.querySelector(".rem");
    [15, 30, 45, 60].forEach(function (mins) {
      var b = document.createElement("button");
      b.textContent = mins + "m";
      b.addEventListener("click", function () {
        endAt = Date.now() + mins * 60000;
        update();
      });
      pill.appendChild(b);
    });
    var off = document.createElement("button");
    off.textContent = "Off";
    off.addEventListener("click", function () {
      endAt = null;
      update();
    });
    pill.appendChild(off);

    function pauseApp() {
      var m = document.querySelector("audio,video");
      if (m && !m.paused) m.pause();
      var btns = document.querySelectorAll("button,[role='button']");
      for (var i = 0; i < btns.length; i++) {
        var lbl = (btns[i].getAttribute("aria-label") || "").toLowerCase();
        if (lbl.indexOf("pause") !== -1) { btns[i].click(); break; }
      }
    }

    function update() {
      if (!endAt) { rem.textContent = "--"; return; }
      var left = Math.max(0, endAt - Date.now());
      if (left === 0) {
        endAt = null;
        rem.textContent = "0:00";
        pauseApp();
        return;
      }
      var s = Math.ceil(left / 1000);
      var m = Math.floor(s / 60);
      var r = s % 60;
      rem.textContent = m + ":" + (r < 10 ? "0" + r : r);
    }

    var timer = setInterval(update, 500);
    if (api.addAction) api.addAction({ label: "Sleep", title: "Sleep Timer (Alt+T)", onClick: function () { open = !open; pill.classList.toggle("open", open); } });
    function onKey(e) {
      if (e.altKey && (e.key === "t" || e.key === "T")) {
        e.preventDefault();
        open = !open;
        pill.classList.toggle("open", open);
      }
    }
    window.addEventListener("keydown", onKey, true);
    api._cleanup = function () {
      clearInterval(timer);
      window.removeEventListener("keydown", onKey, true);
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var h = document.getElementById("linerify-sleep-host");
    if (h) h.remove();
  }
});
