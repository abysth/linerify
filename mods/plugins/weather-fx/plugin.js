Linerify.register({
  id: "weather-fx",
  name: "Seasonal Overlay",

  setup: function (api) {
    var canvas = document.createElement("canvas");
    canvas.id = "linerify-weather";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9992";
    document.body.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var W = 0;
    var H = 0;
    var parts = [];
    var raf = null;
    var last = performance.now();

    function mode() {
      var value = api.settings.get("mode");
      return value === "petals" || value === "fireflies" ? value : "snow";
    }

    function count() {
      var value = Number(api.settings.get("count"));
      if (!isFinite(value)) value = 140;
      return Math.max(30, Math.min(320, Math.round(value)));
    }

    function speed() {
      var value = Number(api.settings.get("speed"));
      if (!isFinite(value)) value = 1;
      return Math.max(0.3, Math.min(2, value));
    }

    function glow() {
      return api.settings.get("glow") !== false;
    }

    function accent() {
      var value = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim();
      return value || "#a78bfa";
    }

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      canvas.style.mixBlendMode = mode() === "petals" ? "normal" : "screen";
    }

    function particle(kind, anywhere) {
      var r = Math.random();
      var p = {
        x: Math.random() * W,
        y: anywhere ? Math.random() * H : -20 - Math.random() * 60,
        phase: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 1.4
      };
      if (kind === "snow") {
        p.r = 0.8 + r * 2.4;
        p.vx = (Math.random() - 0.5) * 0.4;
        p.vy = 0.35 + Math.random() * 0.9;
        p.alpha = 0.45 + Math.random() * 0.45;
      } else if (kind === "petals") {
        p.r = 3.5 + r * 5.5;
        p.vx = (Math.random() - 0.5) * 0.9;
        p.vy = 0.5 + Math.random() * 1.1;
        p.rot = Math.random() * Math.PI;
        p.alpha = 0.55 + Math.random() * 0.4;
      } else {
        p.r = 1.4 + r * 2.2;
        p.vx = (Math.random() - 0.5) * 0.4;
        p.vy = (Math.random() - 0.5) * 0.3;
        p.alpha = 0.4 + Math.random() * 0.6;
      }
      return p;
    }

    function init() {
      resize();
      parts = [];
      var kind = mode();
      for (var i = 0; i < count(); i++) parts.push(particle(kind, true));
    }

    function draw() {
      raf = requestAnimationFrame(draw);
      var now = performance.now();
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      var kind = mode();
      var mul = speed();
      var color = accent();

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = kind === "snow" ? "rgba(255,255,255,.92)" : color;

      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];

        if (kind === "fireflies") {
          p.vx += (Math.random() - 0.5) * 0.03;
          p.vy += (Math.random() - 0.5) * 0.03;
          p.vx = Math.max(-0.3, Math.min(0.3, p.vx));
          p.vy = Math.max(-0.3, Math.min(0.3, p.vy));
          p.x += p.vx * mul * 60 * dt;
          p.y += p.vy * mul * 60 * dt;
          if (p.x < -10) p.x = W + 10;
          if (p.x > W + 10) p.x = -10;
          if (p.y < -10) p.y = H + 10;
          if (p.y > H + 10) p.y = -10;

          var pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(now / 700 + p.phase));
          ctx.globalAlpha = p.alpha * pulse;
          if (glow()) {
            ctx.shadowBlur = 14;
            ctx.shadowColor = color;
          } else {
            ctx.shadowBlur = 0;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          continue;
        }

        p.x += (p.vx + Math.sin(now / 1400 + p.phase) * (kind === "petals" ? 0.6 : 0.25)) * mul * 60 * dt;
        p.y += p.vy * mul * 60 * dt;

        if (p.y > H + 20) {
          parts[i] = particle(kind, false);
          continue;
        }
        if (p.x < -20) p.x = W + 20;
        if (p.x > W + 20) p.x = -20;

        if (kind === "snow") {
          ctx.globalAlpha = p.alpha;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          p.rot += p.spin * dt * mul;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.r, p.r * 0.42, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    }

    function refresh() {
      init();
    }

    init();
    api._weatherRefresh = refresh;
    api.on("theme", function () { canvas.style.mixBlendMode = mode() === "petals" ? "normal" : "screen"; });
    api.on("enabled", function () { refresh(); });
    window.addEventListener("resize", resize);
    raf = requestAnimationFrame(draw);

    window.__LINERIFY_WEATHER__ = {
      mode: mode,
      count: function () { return parts.length; },
      refresh: refresh
    };

    api._cleanup = function () {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      canvas.remove();
      delete window.__LINERIFY_WEATHER__;
    };
  },

  onSetting: function (api) {
    if (api._weatherRefresh) api._weatherRefresh();
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var canvas = document.getElementById("linerify-weather");
    if (canvas) canvas.remove();
  }
});
