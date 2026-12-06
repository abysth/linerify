Linerify.register({
  id: "visualizer",
  name: "Audio Visualizer",

  setup: function (api) {
    var canvas = document.createElement("canvas");
    canvas.id = "linerify-visualizer";
    canvas.style.cssText = "position:fixed;left:80px;right:16px;bottom:78px;height:42px;width:calc(100% - 96px);pointer-events:none;z-index:2;opacity:0.26;border-radius:10px";
    document.body.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    var raf = null;
    var bars = 56;
    var heights = new Array(bars).fill(4);

    function resize() {
      canvas.width = Math.max(300, window.innerWidth - 96);
      canvas.height = 42;
    }
    resize();
    window.addEventListener("resize", resize);

    function draw(now) {
      raf = requestAnimationFrame(draw);
      var media = document.querySelector("audio,video");
      var playing = media ? !media.paused : !!api.track();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      var accent = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim() || "#a78bfa";
      ctx.fillStyle = accent;
      var gap = canvas.width / bars;
      var w = Math.max(2, gap * 0.55);
      for (var i = 0; i < bars; i++) {
        var target = playing
          ? 5 + Math.abs(Math.sin(now * 0.0045 + i * 0.45) * Math.cos(now * 0.002 + i * 0.2)) * 32
          : 2;
        heights[i] += (target - heights[i]) * 0.16;
        var h = heights[i];
        var x = i * gap + (gap - w) * 0.5;
        ctx.fillRect(x, canvas.height - h, w, h);
      }
    }
    raf = requestAnimationFrame(draw);

    api._cleanup = function () {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var c = document.getElementById("linerify-visualizer");
    if (c) c.remove();
  }
});
