Linerify.register({
  id: "rain",
  name: "Digital Rain",

  setup: function (api) {
    var canvas = document.createElement("canvas");
    canvas.id = "linerify-rain";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText =
      "position:fixed;inset:0;z-index:9991;pointer-events:none;mix-blend-mode:screen;opacity:.75";
    document.body.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var CHARS = "01<>[]{}/\\|=+*#7%&";
    var SPEEDS = { slow: 14, normal: 30, fast: 58 };
    var W = 0;
    var H = 0;
    var fontSize = 15;
    var columns = 0;
    var drops = [];
    var raf = 0;
    var last = performance.now();

    function clamp(value, min, max) {
      value = Number(value);
      if (!isFinite(value)) return min;
      return Math.max(min, Math.min(max, value));
    }

    function accent() {
      var v = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim();
      return v || "#a78bfa";
    }

    function glypSize() {
      return Math.round(clamp(api.settings.get("size"), 10, 26));
    }

    function fallSpeed() {
      return SPEEDS[api.settings.get("speed")] || SPEEDS.normal;
    }

    function resetDrops() {
      columns = Math.ceil(W / fontSize);
      drops = [];
      for (var i = 0; i < columns; i++) drops.push(Math.random() * H);
    }

    function resize() {
      W = Math.max(320, window.innerWidth);
      H = Math.max(240, window.innerHeight);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fontSize = glypSize();
      resetDrops();
    }
    resize();
    window.addEventListener("resize", resize);

    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (document.hidden) {
        last = now;
        return;
      }
      var dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      /* Fade previous glyphs out so each column keeps a short trail. */
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,0.09)";
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";

      var step = fallSpeed() * fontSize * 0.22 * dt * 60;
      ctx.font = fontSize + "px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textBaseline = "top";

      for (var i = 0; i < columns; i++) {
        var x = i * fontSize;
        var y = drops[i];
        var bright = Math.random() > 0.93;
        ctx.fillStyle = bright && api.settings.get("glow") !== false ? "#ffffff" : accent();
        ctx.globalAlpha = bright ? 0.95 : 0.65;
        ctx.fillText(CHARS[(Math.random() * CHARS.length) | 0], x, y);
        drops[i] += step;
        if (drops[i] > H && Math.random() > 0.975) drops[i] = -fontSize * 2;
      }
      ctx.globalAlpha = 1;
    }
    raf = requestAnimationFrame(frame);

    var off = api.on("settings", function (evt) {
      if (!evt || evt.id !== "rain") return;
      if (evt.key === "size") {
        fontSize = glypSize();
        resetDrops();
        resize();
      }
    });

    api._cleanup = function () {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      off();
      canvas.remove();
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
  }
});
