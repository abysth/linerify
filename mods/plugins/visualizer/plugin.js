Linerify.register({
  id: "visualizer",
  name: "Audio Visualizer",

  setup: function (api) {
    var canvas = document.createElement("canvas");
    canvas.id = "linerify-visualizer";
    canvas.style.cssText = "position:fixed;left:84px;right:16px;bottom:78px;height:44px;width:calc(100% - 100px);pointer-events:none;z-index:2;opacity:0.36;border-radius:10px";
    document.body.appendChild(canvas);

    var ctx = canvas.getContext("2d");
    var raf = null;
    var bars = 48;
    var heights = new Array(bars).fill(2);
    var audioCtx = null;
    var analyser = null;
    var hookedAudio = null;
    var freqData = null;

    function resize() {
      canvas.width = Math.max(300, window.innerWidth - 100);
      canvas.height = 44;
    }
    resize();
    window.addEventListener("resize", resize);

    function ensureAnalyser() {
      var audio = document.querySelector("audio");
      if (!audio || audio === hookedAudio) return;
      if (typeof audio.captureStream !== "function") return;
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === "suspended") audioCtx.resume();
        var stream = audio.captureStream();
        if (!stream || !stream.getAudioTracks().length) return;
        var src = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;
        src.connect(analyser);
        freqData = new Uint8Array(analyser.frequencyBinCount);
        hookedAudio = audio;
      } catch (e) {
        analyser = null;
      }
    }

    function draw() {
      raf = requestAnimationFrame(draw);
      ensureAnalyser();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      var accent = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim() || "#a78bfa";
      ctx.fillStyle = accent;

      var media = document.querySelector("audio,video");
      var playing = media && !media.paused;
      if (analyser && freqData && playing) {
        analyser.getByteFrequencyData(freqData);
      }

      var gap = canvas.width / bars;
      var w = Math.max(2, gap * 0.56);
      for (var i = 0; i < bars; i++) {
        var target = 2;
        if (playing && analyser && freqData) {
          var bin = Math.min(freqData.length - 1, Math.floor((i / bars) * (freqData.length * 0.75)));
          target = 3 + (freqData[bin] / 255) * 38;
        }
        heights[i] += (target - heights[i]) * 0.28;
        var h = heights[i];
        var x = i * gap + (gap - w) * 0.5;
        ctx.fillRect(x, canvas.height - h, w, h);
      }
    }
    raf = requestAnimationFrame(draw);

    api._cleanup = function () {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      if (audioCtx) {
        try { audioCtx.close(); } catch (e) {}
      }
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var c = document.getElementById("linerify-visualizer");
    if (c) c.remove();
  }
});
