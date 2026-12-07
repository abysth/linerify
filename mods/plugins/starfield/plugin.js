Linerify.register({
  id: "starfield",
  name: "Starfield",

  setup: function (api) {
    var canvas = document.createElement("canvas");
    canvas.id = "linerify-starfield";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText =
      "position:fixed;inset:0;z-index:9990;pointer-events:none;mix-blend-mode:screen;opacity:.9";
    document.body.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var stars = [];
    var raf = 0;
    var last = performance.now();
    var W = 0;
    var H = 0;
    var cx = 0;
    var cy = 0;
    var focal = 1;

    var TINTS = { white: "#eef2ff", warm: "#ffd9a0" };
    var SPEEDS = { calm: 0.35, normal: 0.85, warp: 2.1 };

    function accent() {
      var v = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim();
      return v || "#a78bfa";
    }

    function density() {
      var n = Number(api.settings.get("density"));
      if (!isFinite(n)) n = 300;
      return Math.max(80, Math.min(800, Math.round(n)));
    }

    function speed() {
      return SPEEDS[api.settings.get("speed")] || SPEEDS.normal;
    }

    function star(initial) {
      return {
        x: (Math.random() * 2 - 1) * W,
        y: (Math.random() * 2 - 1) * H,
        z: initial ? Math.random() * W + 1 : W
      };
    }

    function seed() {
      var n = density();
      stars = [];
      for (var i = 0; i < n; i++) stars.push(star(true));
    }

    function resize() {
      W = Math.max(320, window.innerWidth);
      H = Math.max(240, window.innerHeight);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = W / 2;
      cy = H / 2;
      focal = Math.min(W, H) * 0.95;
      seed();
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

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = TINTS[api.settings.get("tint")] || accent();

      var velocity = speed() * 170 * dt;
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        s.z -= velocity;
        if (s.z <= 1) {
          stars[i] = star(false);
          continue;
        }
        var k = focal / s.z;
        var x = cx + s.x * k;
        var y = cy + s.y * k;
        if (x < -24 || x > W + 24 || y < -24 || y > H + 24) {
          stars[i] = star(false);
          continue;
        }
        var depth = 1 - Math.min(1, s.z / W);
        ctx.globalAlpha = 0.12 + depth * 0.88;
        ctx.beginPath();
        ctx.arc(x, y, 0.35 + depth * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    raf = requestAnimationFrame(frame);

    var off = api.on("settings", function (evt) {
      if (!evt || evt.id !== "starfield") return;
      if (evt.key === "density") seed();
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
