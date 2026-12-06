Linerify.register({
  id: "visualizer",
  name: "Audio Visualizer",

  setup: function (api) {
    var HEIGHT = 60;
    var BAR_BASE = 3;
    var BAR_MAX = 54;

    var canvas = document.createElement("canvas");
    canvas.id = "linerify-visualizer";
    canvas.style.cssText = "position:fixed;left:84px;right:16px;bottom:78px;height:" + HEIGHT + "px;width:calc(100% - 100px);pointer-events:none;z-index:2;opacity:0.36;border-radius:10px";
    document.body.appendChild(canvas);

    var ctx2d = canvas.getContext("2d");
    var raf = null;
    var bars = 48;
    var heights = new Array(bars).fill(2);
    var audioCtx = null;
    var analyser = null;
    var freqData = null;
    var hookedAudio = null;
    var hookedStream = null;
    var lastSrc = null;
    var needRecapture = false;
    var lastHook = 0;

    function resize() {
      canvas.width = Math.max(300, window.innerWidth - 100);
      canvas.height = HEIGHT;
    }
    resize();
    window.addEventListener("resize", resize);

    function streamAlive() {
      if (!hookedStream) return false;
      var tracks = hookedStream.getAudioTracks();
      for (var i = 0; i < tracks.length; i++) {
        if (tracks[i].readyState === "live") return true;
      }
      return false;
    }

    function hook(el) {
      if (!el || typeof el.captureStream !== "function") return;
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === "suspended") audioCtx.resume();
        var stream = el.captureStream();
        if (!stream || !stream.getAudioTracks().length) return;
        if (lastSrc) { try { lastSrc.disconnect(); } catch (e) {} }
        var src = audioCtx.createMediaStreamSource(stream);
        var an = audioCtx.createAnalyser();
        an.fftSize = 128;
        an.smoothingTimeConstant = 0.78;
        src.connect(an);
        lastSrc = src;
        analyser = an;
        freqData = new Uint8Array(an.frequencyBinCount);
        hookedAudio = el;
        hookedStream = stream;
      } catch (e) {
        analyser = null;
        hookedStream = null;
      }
    }

    function currentMedia() {
      var list = document.querySelectorAll("audio,video");
      for (var i = 0; i < list.length; i++) {
        if (!list[i].paused) return list[i];
      }
      return list[0] || null;
    }

    function onMediaEvent(e) {
      var t = e.target;
      if (t && (t.tagName === "AUDIO" || t.tagName === "VIDEO")) needRecapture = true;
    }
    document.addEventListener("playing", onMediaEvent, true);
    document.addEventListener("ended", onMediaEvent, true);
    document.addEventListener("emptied", onMediaEvent, true);

    function draw() {
      raf = requestAnimationFrame(draw);
      var media = currentMedia();
      var playing = media && !media.paused;
      var now = Date.now();
      if (playing && (needRecapture || !streamAlive()) && now - lastHook > 400) {
        needRecapture = false;
        lastHook = now;
        hook(media);
      }
      if (audioCtx && audioCtx.state === "suspended") { try { audioCtx.resume(); } catch (e) {} }
      ctx2d.clearRect(0, 0, canvas.width, canvas.height);
      var accent = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim() || "#a78bfa";
      ctx2d.fillStyle = accent;

      if (analyser && freqData && playing) {
        analyser.getByteFrequencyData(freqData);
      }

      var gap = canvas.width / bars;
      var w = Math.max(2, gap * 0.56);
      for (var i = 0; i < bars; i++) {
        var target = 2;
        if (playing && analyser && freqData) {
          var bin = Math.min(freqData.length - 1, Math.floor((i / bars) * (freqData.length * 0.75)));
          var v = Math.pow(freqData[bin] / 255, 0.85);
          target = BAR_BASE + v * BAR_MAX;
        }
        heights[i] += (target - heights[i]) * 0.28;
        var h = heights[i];
        var x = i * gap + (gap - w) * 0.5;
        ctx2d.fillRect(x, canvas.height - h, w, h);
      }
    }
    raf = requestAnimationFrame(draw);

    api._cleanup = function () {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("playing", onMediaEvent, true);
      document.removeEventListener("ended", onMediaEvent, true);
      document.removeEventListener("emptied", onMediaEvent, true);
      if (lastSrc) { try { lastSrc.disconnect(); } catch (e) {} lastSrc = null; }
      if (audioCtx) {
        try { audioCtx.close(); } catch (e) {}
        audioCtx = null;
      }
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var c = document.getElementById("linerify-visualizer");
    if (c) c.remove();
  }
});
