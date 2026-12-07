Linerify.register({
  id: "visualizer",
  name: "Audio Visualizer",

  setup: function (api) {
    /*
     * cava-style spectrum (https://github.com/karlstav/cava), rendered on canvas:
     *  - log-spaced frequency bands over 50 Hz – 10 kHz (cava `lower`/`upper`)
     *  - per-band max sampling + "monstercat" neighbour smoothing
     *  - instant rise, gravity fall (frame-rate independent)
     *  - peak caps with hold + gravity fall
     *  - thin bars, horizontal gradient taken from the selected theme (--linerify-accent
     *    ramp, dark anchor left / light right; Studio accent or colorMode:"custom" override)
     * Live-tunable via window.__LINERIFY_VIS__.set({...}) — persisted in localStorage.
     */
    var LS_KEY = "linerify:viz";
    var DEFAULTS = {
      height: 72,        // px
      opacity: 0.36,
      fmin: 50,          // Hz
      fmax: 10000,       // Hz
      gain: 1.0,
      curve: 1.35,       // >1 = quieter lows, punchier highs
      gravity: 3.2,      // fall speed (accelerating, like cava)
      rise: 0.6,         // rise smoothing per 60fps frame
      peaks: true,
      peakHold: 0.35,    // s before a peak starts falling
      peakFall: 0.5,     // peaks/s while falling
      barPx: 5,          // bar width target
      gapPx: 2,          // gap between bars
      colorMode: "theme", // "theme" = follow the selected theme, "custom" = fixed colors below
      colors: ["#0ee683", "#ffd166", "#ff5470"]
    };

    function readCfg() {
      try {
        var raw = localStorage.getItem(LS_KEY);
        return Object.assign({}, DEFAULTS, raw ? JSON.parse(raw) : {});
      } catch (e) {
        return Object.assign({}, DEFAULTS);
      }
    }
    function writeCfg(next) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(next));
      } catch (e) { /* ignore */ }
    }
    var cfg = readCfg();

    var canvas = document.createElement("canvas");
    canvas.id = "linerify-visualizer";
    canvas.style.cssText = "position:fixed;left:84px;right:16px;bottom:78px;height:" + cfg.height +
      "px;width:calc(100% - 100px);pointer-events:none;z-index:2;opacity:" + cfg.opacity +
      ";border-radius:10px";
    document.body.appendChild(canvas);

    var ctx2d = canvas.getContext("2d");
    var raf = null;
    var N = 0;                 // bar count, derived from width
    var heights = [];          // current bar height, 0..1
    var peaks = [];            // peak cap height, 0..1
    var peakT = [];            // time since bar went below peak
    var bands = null;          // per-bar [binLo, binHi)
    var bandsDirty = true;
    var grad = null;           // cached horizontal gradient
    var DEFAULT_ACCENT = "#a78bfa";
    var audioCtx = null;
    var analyser = null;
    var freqData = null;
    var hookedAudio = null;
    var hookedStream = null;
    var lastSrc = null;
    var needRecapture = false;
    var lastHook = 0;
    var lastFrame = performance.now();
    var fakeUntil = 0;

    function resize() {
      canvas.width = Math.max(300, window.innerWidth - 100);
      canvas.height = cfg.height;
      canvas.style.height = cfg.height + "px";
      canvas.style.opacity = cfg.opacity;
      var step = Math.max(4, cfg.barPx + cfg.gapPx);
      N = Math.max(16, Math.min(300, Math.floor(canvas.width / step)));
      heights = new Array(N).fill(0);
      peaks = new Array(N).fill(0);
      peakT = new Array(N).fill(0);
      bandsDirty = true;
      grad = null;
    }
    resize();
    window.addEventListener("resize", resize);

    function computeBands() {
      if (!analyser) return;
      var binHz = audioCtx.sampleRate / (analyser.fftSize || 4096);
      var nb = analyser.frequencyBinCount;
      bands = new Array(N);
      for (var i = 0; i < N; i++) {
        var lo = cfg.fmin * Math.pow(cfg.fmax / cfg.fmin, i / N);
        var hi = cfg.fmin * Math.pow(cfg.fmax / cfg.fmin, (i + 1) / N);
        var b0 = Math.max(1, Math.floor(lo / binHz));
        var b1 = Math.min(nb - 1, Math.max(b0 + 1, Math.ceil(hi / binHz) - 1));
        bands[i] = [b0, b1];
      }
      bandsDirty = false;
    }

    function hexToRgb(s) {
      var m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(s || "").trim());
      if (!m) return null;
      var h = m[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    function shade(rgb, f) {
      // f < 0 -> toward black, f > 0 -> toward white
      var t = f < 0 ? 0 : 255, p = Math.abs(f);
      return [
        Math.round(rgb[0] + (t - rgb[0]) * p),
        Math.round(rgb[1] + (t - rgb[1]) * p),
        Math.round(rgb[2] + (t - rgb[2]) * p)
      ];
    }
    function css(rgb) { return "rgb(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + ")"; }

    // cava gradient built from the active theme accent (--linerify-accent follows the
    // selected theme; --accent-primary/secondary do NOT reliably follow it because the
    // app's own definitions win). Darker anchor on the left, lighter on the right.
    // An explicit Studio accent still overrides.
    function themeRamp() {
      try {
        var st = JSON.parse(localStorage.getItem("linerify:studio") || "{}");
        if (st && st.accent && hexToRgb(st.accent)) {
          var a = hexToRgb(st.accent);
          return [css(shade(a, -0.4)), st.accent, css(shade(a, 0.25))];
        }
      } catch (e) { /* ignore */ }
      var cs = getComputedStyle(document.documentElement);
      var acc = hexToRgb((cs.getPropertyValue("--linerify-accent") || "").trim()) || hexToRgb(DEFAULT_ACCENT);
      return [css(shade(acc, -0.4)), css(acc), css(shade(acc, 0.28))];
    }

    var gradKey = "";
    function currentGradient() {
      var cols = cfg.colorMode === "custom" && cfg.colors && cfg.colors.length
        ? cfg.colors.slice()
        : themeRamp();
      var key = cols.join(",");
      if (key !== gradKey || !grad) {
        gradKey = key;
        grad = ctx2d.createLinearGradient(0, 0, canvas.width, 0);
        for (var i = 0; i < cols.length; i++) {
          grad.addColorStop(cols.length === 1 ? 0 : i / (cols.length - 1), cols[i]);
        }
      }
      return grad;
    }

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
        an.fftSize = 4096;
        an.smoothingTimeConstant = 0.4; // light noise reduction; cava-style fall is ours
        src.connect(an);
        lastSrc = src;
        analyser = an;
        freqData = new Uint8Array(an.frequencyBinCount);
        hookedAudio = el;
        hookedStream = stream;
        bandsDirty = true;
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

    function sampleBars() {
      // cava-style band sampling: max over log-spaced bins, monstercat smoothing
      var raw = new Array(N).fill(0);
      for (var i = 0; i < N; i++) {
        var b = bands[i];
        var m = 0;
        for (var k = b[0]; k <= b[1]; k++) {
          if (freqData[k] > m) m = freqData[k];
        }
        var v = (m / 255) * cfg.gain;
        raw[i] = v > 1 ? 1 : Math.pow(v, cfg.curve);
      }
      for (var c = 0; c < N; c++) {
        var v0 = raw[c];
        if (!v0) continue;
        for (var d = 1; d <= 3; d++) {
          var spread = v0 * Math.pow(0.55, d);
          if (c - d >= 0 && raw[c - d] < spread) raw[c - d] = spread;
          if (c + d < N && raw[c + d] < spread) raw[c + d] = spread;
        }
      }
      return raw;
    }

    function draw() {
      raf = requestAnimationFrame(draw);
      var now = performance.now();
      var dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;

      var media = currentMedia();
      var playing = media && !media.paused;
      if (playing && (needRecapture || !streamAlive()) && now - lastHook > 400) {
        needRecapture = false;
        lastHook = now;
        hook(media);
      }
      if (audioCtx && audioCtx.state === "suspended") { try { audioCtx.resume(); } catch (e) {} }

      ctx2d.clearRect(0, 0, canvas.width, canvas.height);
      if (bandsDirty || !bands) computeBands();
      ctx2d.fillStyle = currentGradient();

      var hasData = false;
      var raw = null;
      if (playing && analyser && freqData && bands) {
        analyser.getByteFrequencyData(freqData);
        raw = sampleBars();
        hasData = true;
      } else if (now < fakeUntil) {
        // synthetic wave for render verification without audio
        raw = new Array(N);
        var amp = Math.max(0, (fakeUntil - now) / 2500) * 0.8;
        for (var j = 0; j < N; j++) raw[j] = amp * Math.abs(Math.sin(j * 0.55 + now / 180));
        hasData = true;
      }

      var step = canvas.width / N;
      var barW = Math.max(2, Math.min(cfg.barPx, step - 1));
      var H = canvas.height;
      for (var i = 0; i < N; i++) {
        var target = raw ? raw[i] : 0;
        var h = heights[i];
        if (hasData) {
          if (target > h) h += (target - h) * Math.min(1, cfg.rise * dt * 60);
          else h = Math.max(target, h - (0.5 + h * cfg.gravity) * dt);
        } else {
          h = h - (0.5 + h * cfg.gravity) * dt;
        }
        if (h < 0.001) h = 0;
        heights[i] = h;

        // peak caps: instant rise, hold, then gravity fall (cava 0.9 peaks)
        var p = peaks[i];
        if (h >= p) {
          peaks[i] = h;
          peakT[i] = 0;
        } else {
          peakT[i] += dt;
          if (peakT[i] > cfg.peakHold) {
            peaks[i] = Math.max(h, p - cfg.peakFall * dt);
          }
        }

        if (h > 0.002 || (!hasData && peaks[i] > 0.002)) {
          var x = i * step + (step - barW) * 0.5;
          var px = Math.max(2, h * (H - 4));
          ctx2d.fillRect(x, H - px, barW, px);
          if (cfg.peaks && peaks[i] > h + 0.01) {
            ctx2d.fillRect(x, Math.max(0, H - peaks[i] * (H - 4) - 4), barW, 2);
          }
        }
      }
    }
    raf = requestAnimationFrame(draw);

    api.on("theme", function () { gradKey = ""; });           // immediate rebuild on theme switch
    var colTimer = setInterval(function () { gradKey = ""; }, 700); // pick up theme/Studio accent changes

    window.__LINERIFY_VIS__ = {
      get: function () { return Object.assign({}, cfg); },
      set: function (patch) {
        cfg = Object.assign({}, cfg, patch || {});
        writeCfg(cfg);
        resize();
        return Object.assign({}, cfg);
      },
      reset: function () {
        cfg = Object.assign({}, DEFAULTS);
        writeCfg(cfg);
        resize();
        return Object.assign({}, cfg);
      },
      info: function () {
        return {
          bars: N,
          canvasW: canvas.width,
          canvasH: canvas.height,
          binHz: analyser && audioCtx ? audioCtx.sampleRate / analyser.fftSize : null,
          hooked: !!hookedStream && streamAlive(),
          playing: !!currentMedia() && !currentMedia().paused
        };
      },
      debugDraw: function () {
        // test hook: synthetic wave for ~2.5 s so bars animate without audio
        fakeUntil = performance.now() + 2500;
        return true;
      }
    };

    api._cleanup = function () {
      cancelAnimationFrame(raf);
      clearInterval(colTimer);
      window.removeEventListener("resize", resize);
      document.removeEventListener("playing", onMediaEvent, true);
      document.removeEventListener("ended", onMediaEvent, true);
      document.removeEventListener("emptied", onMediaEvent, true);
      if (lastSrc) { try { lastSrc.disconnect(); } catch (e) {} lastSrc = null; }
      if (audioCtx) {
        try { audioCtx.close(); } catch (e) {}
        audioCtx = null;
      }
      delete window.__LINERIFY_VIS__;
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var c = document.getElementById("linerify-visualizer");
    if (c) c.remove();
  }
});
