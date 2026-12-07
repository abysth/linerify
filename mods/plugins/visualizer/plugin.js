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
    var CFG_VERSION = 2;
    var DEFAULTS = {
      v: CFG_VERSION,
      shape: "bars",     // "bars" | "wave" | "ring" (around the player-bar cover)
      height: 84,        // px
      opacity: 0.92,
      fmin: 50,          // Hz
      fmax: 10000,       // Hz
      gain: 1.0,
      curve: 1.15,       // >1 = quieter lows, punchier highs
      gravity: 2.4,      // fall speed (accelerating, like cava)
      rise: 1.0,         // rise smoothing per 60fps frame
      peaks: true,
      peakHold: 0.25,    // s before a peak starts falling
      peakFall: 0.5,     // peaks/s while falling
      barPx: 4,          // bar width target
      gapPx: 2,          // gap between bars
      colorMode: "theme", // "theme" = follow the selected theme, "custom" = fixed colors below
      colors: ["#0ee683", "#ffd166", "#ff5470"]
    };

    function readCfg() {
      try {
        var raw = localStorage.getItem(LS_KEY);
        var saved = raw ? JSON.parse(raw) : {};
        var cfg = Object.assign({}, DEFAULTS, saved);
        if (!saved || saved.v !== CFG_VERSION) {
          /* Old builds were nearly invisible (2px z-index, 0.36 opacity). */
          cfg = Object.assign({}, cfg, {
            v: CFG_VERSION,
            height: DEFAULTS.height,
            opacity: DEFAULTS.opacity,
            barPx: DEFAULTS.barPx,
            gapPx: DEFAULTS.gapPx,
            curve: DEFAULTS.curve,
            rise: DEFAULTS.rise,
            gravity: DEFAULTS.gravity
          });
          try { localStorage.setItem(LS_KEY, JSON.stringify(cfg)); } catch (e) { /* ignore */ }
        }
        return cfg;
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
    /* The panel stores settings in diagram options; keep both stores aligned. */
    var optionShape = api.settings.get("shape");
    if (optionShape && optionShape !== cfg.shape) {
      cfg.shape = optionShape;
      writeCfg(cfg);
    }
    var tuned = false;
    [["gain", 0.4, 2.5], ["height", 48, 160]].forEach(function (pair) {
      var saved = Number(api.settings.get(pair[0]));
      if (!isFinite(saved) || saved <= 0) return;
      var clamped = Math.min(pair[2], Math.max(pair[1], saved));
      if (cfg[pair[0]] !== clamped) {
        cfg[pair[0]] = clamped;
        tuned = true;
      }
    });
    var savedPeaks = api.settings.get("peaks");
    if (savedPeaks !== undefined && savedPeaks !== null && !!savedPeaks !== cfg.peaks) {
      cfg.peaks = !!savedPeaks;
      tuned = true;
    }
    if (tuned) writeCfg(cfg);

    var canvas = document.createElement("canvas");
    canvas.id = "linerify-visualizer";
    /* z-index must beat the app content, which otherwise paints over the bars. */
    canvas.style.cssText = "position:fixed;left:84px;right:16px;bottom:78px;height:" + cfg.height +
      "px;width:calc(100% - 100px);pointer-events:none;z-index:9999;opacity:" + cfg.opacity +
      ";border-radius:10px;mix-blend-mode:screen";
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

    var ringGeom = null;  // {inner, span} in px, measured against the real cover
    var lastRing = null;  // last applied ring placement, so polls don't clear the canvas

    function coverCenter() {
      var bar = document.querySelector("[class*='h-[66px]']");
      var best = null;
      var area = 0;
      var artProbe = "";
      try {
        var md = navigator.mediaSession && navigator.mediaSession.metadata;
        if (md && md.artwork && md.artwork.length) {
          artProbe = String(md.artwork[md.artwork.length - 1].src || "").split("?")[0].split("/").pop().toLowerCase();
        }
      } catch (e) { /* ignore */ }
      if (bar) {
        var imgs = bar.querySelectorAll("img");
        for (var i = 0; i < imgs.length; i++) {
          var rect = imgs[i].getBoundingClientRect();
          if (rect.width < 40 || rect.height < 40) continue;
          if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
          if (rect.right < 0 || rect.left > window.innerWidth) continue;
          /* Prefer the image that matches the playing track's artwork. */
          if (artProbe && String(imgs[i].currentSrc || imgs[i].src || "").toLowerCase().indexOf(artProbe) !== -1) {
            best = rect;
            break;
          }
          var size = rect.width * rect.height;
          if (size > area) {
            area = size;
            best = rect;
          }
        }
      }
      if (best) {
        return {
          x: best.x + best.width / 2,
          y: best.y + best.height / 2,
          radius: best.width / 2,
          size: Math.max(100, Math.min(170, best.width * 2.4))
        };
      }
      /* No cover image: anchor on the player bar's cover slot instead of a guess. */
      if (bar) {
        var br = bar.getBoundingClientRect();
        return { x: br.x + 42, y: br.y + br.height / 2, radius: 25, size: Math.max(100, Math.min(170, br.height * 2.2)) };
      }
      return { x: 104, y: window.innerHeight - 110, radius: 25, size: 110 };
    }

    function placeRing(force) {
      var point = coverCenter();
      var size = Math.round(point.size);
      var left = Math.max(0, Math.round(point.x - size / 2));
      var top = Math.max(0, Math.round(point.y - size / 2));
      if (force || !lastRing || lastRing.size !== size) {
        canvas.width = size;
        canvas.height = size;
        N = 64;
        heights = new Array(N).fill(0);
        peaks = new Array(N).fill(0);
        peakT = new Array(N).fill(0);
        bandsDirty = true;
        grad = null;
      }
      /* Hug the cover: the ring starts just outside the artwork, short bars. */
      var inner = Math.round(point.radius + 4);
      var span = Math.round(Math.max(12, Math.min(26, point.radius * 0.6)));
      ringGeom = { inner: inner, span: span };
      canvas.style.left = left + "px";
      canvas.style.top = top + "px";
      canvas.style.right = "auto";
      canvas.style.bottom = "auto";
      canvas.style.width = size + "px";
      canvas.style.height = size + "px";
      canvas.style.borderRadius = "50%";
      lastRing = { x: left, y: top, size: size };
    }

    function resize() {
      canvas.style.opacity = cfg.opacity;
      if (cfg.shape === "ring") {
        placeRing(true);
        return;
      }
      lastRing = null;
      ringGeom = null;
      canvas.style.left = "84px";
      canvas.style.right = "16px";
      canvas.style.top = "auto";
      canvas.style.bottom = "78px";
      canvas.style.width = "calc(100% - 100px)";
      canvas.style.height = cfg.height + "px";
      canvas.style.borderRadius = "10px";
      canvas.width = Math.max(300, window.innerWidth - 100);
      canvas.height = cfg.height;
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
    var gradCols = [];
    function currentGradient() {
      var cols = cfg.colorMode === "custom" && cfg.colors && cfg.colors.length
        ? cfg.colors.slice()
        : themeRamp();
      gradCols = cols;
      var key = cols.join(",") + "@" + canvas.height + "@" + canvas.width;
      if (key !== gradKey || !grad) {
        gradKey = key;
        /* Vertical gradient: quiet/short bars keep the dark anchor, loud peaks
         * reach the bright accent (the classic cava look). */
        grad = ctx2d.createLinearGradient(0, canvas.height, 0, 0);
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
      }

      if (cfg.shape === "ring") {
        var cx = canvas.width / 2;
        var cy = canvas.height / 2;
        var geom = ringGeom || { inner: canvas.width * 0.30, span: canvas.width * 0.17 };
        var inner = geom.inner;
        var span = geom.span;
        var ring = ctx2d.createRadialGradient(cx, cy, inner, cx, cy, inner + span);
        var cols = gradCols.length ? gradCols : ["#a78bfa"];
        for (var c = 0; c < cols.length; c++) {
          ring.addColorStop(cols.length === 1 ? 0 : c / (cols.length - 1), cols[c]);
        }
        ctx2d.strokeStyle = ring;
        ctx2d.lineWidth = Math.max(2, cfg.barPx * 0.75);
        ctx2d.lineCap = "round";
        for (var r = 0; r < N; r++) {
          var len = heights[r] * span;
          if (len < 0.5) continue;
          var angle = (r / N) * Math.PI * 2 - Math.PI / 2;
          var co = Math.cos(angle);
          var si = Math.sin(angle);
          ctx2d.beginPath();
          ctx2d.moveTo(cx + co * inner, cy + si * inner);
          ctx2d.lineTo(cx + co * (inner + len), cy + si * (inner + len));
          ctx2d.stroke();
        }
        return;
      }

      var step = canvas.width / N;
      if (cfg.shape === "wave") {
        var pts = [];
        for (var w = 0; w < N; w++) {
          pts.push([w * step + step / 2, H - 4 - heights[w] * (H - 4)]);
        }
        ctx2d.beginPath();
        ctx2d.moveTo(0, H);
        for (var q = 0; q < pts.length; q++) ctx2d.lineTo(pts[q][0], pts[q][1]);
        ctx2d.lineTo(canvas.width, H);
        ctx2d.closePath();
        ctx2d.globalAlpha = 0.16;
        ctx2d.fill();
        ctx2d.globalAlpha = 1;
        ctx2d.beginPath();
        ctx2d.moveTo(pts[0][0], pts[0][1]);
        for (var k = 1; k < pts.length; k++) ctx2d.lineTo(pts[k][0], pts[k][1]);
        ctx2d.lineWidth = 2;
        ctx2d.lineJoin = "round";
        ctx2d.strokeStyle = currentGradient();
        ctx2d.stroke();
        return;
      }

      var barW = Math.max(2, Math.min(cfg.barPx, step - 1));
      for (var b = 0; b < N; b++) {
        var bh = heights[b];
        if (bh > 0.002 || (!hasData && peaks[b] > 0.002)) {
          var x = b * step + (step - barW) * 0.5;
          var px = Math.max(2, bh * (H - 4));
          ctx2d.fillRect(x, H - px, barW, px);
          if (cfg.peaks && peaks[b] > bh + 0.01) {
            ctx2d.fillRect(x, Math.max(0, H - peaks[b] * (H - 4) - 4), barW, 2);
          }
        }
      }
    }
    raf = requestAnimationFrame(draw);

    api.on("theme", function () { gradKey = ""; });           // immediate rebuild on theme switch
    var colTimer = setInterval(function () { gradKey = ""; }, 700); // pick up theme/Studio accent changes
    /* The ring follows the cover: track changes, layout shifts, window resizes. */
    var ringTimer = setInterval(function () {
      if (cfg.shape === "ring") placeRing(false);
    }, 1500);
    api.on("track", function () {
      if (cfg.shape === "ring") setTimeout(function () { placeRing(false); }, 350);
    });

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
      clearInterval(ringTimer);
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

  onSetting: function (api, key, value) {
    var vis = window.__LINERIFY_VIS__;
    if (!vis) return;
    if (key === "shape") {
      vis.set({ shape: value });
    } else if (key === "peaks") {
      vis.set({ peaks: !!value });
    } else if (key === "gain" || key === "height") {
      var num = Number(value);
      if (isFinite(num) && num > 0) {
        var patch = {};
        patch[key] = num;
        vis.set(patch);
      }
    }
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
    var c = document.getElementById("linerify-visualizer");
    if (c) c.remove();
  }
});
