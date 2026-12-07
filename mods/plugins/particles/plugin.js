Linerify.register({
  id: "particles",
  name: "Floating Particles",

  setup: function (api) {
    var canvas = document.createElement("canvas");
    canvas.id = "linerify-particles";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "position:fixed;inset:0;z-index:9998;pointer-events:none;opacity:.6;mix-blend-mode:screen";
    document.body.appendChild(canvas);
    var ctx = canvas.getContext("2d");

    var parts = [];
    var raf = 0;
    var running = true;
    var SPEEDS = { calm: 0.55, normal: 1, fast: 1.7 };

    function speedFactor() {
      return SPEEDS[api.settings.get("speed")] || SPEEDS.normal;
    }

    function particleCount() {
      var value = Number(api.settings.get("count"));
      if (!isFinite(value) || value <= 0) value = 60;
      return Math.max(10, Math.min(160, Math.round(value)));
    }

    function accent() {
      var v = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim();
      return v || "#a78bfa";
    }
    var color = accent();

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    resize();
    window.addEventListener("resize", resize);

    function spawn() {
      var n = particleCount();
      var factor = speedFactor();
      parts = [];
      for (var i = 0; i < n; i++) {
        parts.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: 0.8 + Math.random() * 2.4,
          vy: (0.12 + Math.random() * 0.4) * factor,
          sway: Math.random() * Math.PI * 2,
          swaySpeed: 0.002 + Math.random() * 0.004,
          swayAmp: 8 + Math.random() * 26,
          a: 0.25 + Math.random() * 0.5,
          tw: Math.random() * Math.PI * 2
        });
      }
    }
    spawn();

    var twinkle = api.settings.get("twinkle") !== false;
    var off = api.on("settings", function (evt) {
      if (evt && evt.id === "particles") {
        twinkle = api.settings.get("twinkle") !== false;
        spawn();
      }
    });

    function frame(t) {
      if (!running) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = color;
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.y -= p.vy;
        p.sway += p.swaySpeed * 16;
        var x = p.x + Math.sin(p.sway) * p.swayAmp;
        if (p.y < -10) { p.y = canvas.height + 10; p.x = Math.random() * canvas.width; }
        if (x < -10) x = canvas.width + 10;
        if (x > canvas.width + 10) x = -10;
        var alpha = p.a;
        if (twinkle) alpha = p.a * (0.65 + 0.35 * Math.sin(t * 0.001 + p.tw));
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        /* soft halo */
        ctx.globalAlpha = alpha * 0.25;
        ctx.beginPath();
        ctx.arc(x, p.y, p.r * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    api.onTrack(function () { color = accent(); });
    /* Theme changes must recolor the field immediately, not on the next track. */
    api.on("theme", function () { color = accent(); });
    api.every(1500, function () { color = accent(); });

    api._cleanupParticles = function () {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      off();
      canvas.remove();
    };
  },

  teardown: function (api) {
    if (api._cleanupParticles) api._cleanupParticles();
  }
});
