var __accentState = { update: null };

Linerify.register({
  id: "dynamic-accent",
  name: "Accent dynamique",
  description: "Couleur d'accent extraite de la pochette",

  onSetting: function (api) {
    if (__accentState.update) __accentState.update(api.track());
  },

  setup: function (api) {
    var root = document.documentElement;
    var cache = new Map();
    var current = null;

    function hashColor(text) {
      var hash = 0;
      for (var i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
      var hue = Math.abs(hash) % 360;
      return "hsl(" + hue + " 72% 64%)";
    }

    function clamp(value, min, max) {
      return Math.min(max, Math.max(min, value));
    }

    function extract(src) {
      if (cache.has(src)) return cache.get(src);
      var job = fetch(src, { mode: "cors" })
        .then(function (response) {
          if (!response.ok) throw new Error("http " + response.status);
          return response.blob();
        })
        .then(function (blob) {
          return createImageBitmap(blob);
        })
        .then(function (bitmap) {
          var size = 24;
          var canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          var ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(bitmap, 0, 0, size, size);
          if (bitmap.close) bitmap.close();
          var data = ctx.getImageData(0, 0, size, size).data;
          var red = 0;
          var green = 0;
          var blue = 0;
          var weight = 0;
          for (var i = 0; i < data.length; i += 4) {
            var r = data[i] / 255;
            var g = data[i + 1] / 255;
            var b = data[i + 2] / 255;
            var max = Math.max(r, g, b);
            var min = Math.min(r, g, b);
            var saturation = max === 0 ? 0 : (max - min) / max;
            var luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            var w = (0.15 + saturation * saturation) * (luminance > 0.08 ? 1 : 0.15);
            red += r * w;
            green += g * w;
            blue += b * w;
            weight += w;
          }
          if (!weight) throw new Error("pixels vides");
          return [red / weight, green / weight, blue / weight];
        })
        .catch(function () {
          return null;
        });
      cache.set(src, job);
      return job;
    }

    function rgbToHsl(rgb) {
      var max = Math.max(rgb[0], rgb[1], rgb[2]);
      var min = Math.min(rgb[0], rgb[1], rgb[2]);
      var lightness = (max + min) / 2;
      var delta = max - min;
      var hue = 0;
      var saturation = 0;
      if (delta > 0.0001) {
        saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
        if (max === rgb[0]) hue = ((rgb[1] - rgb[2]) / delta + (rgb[1] < rgb[2] ? 6 : 0)) / 6;
        else if (max === rgb[1]) hue = ((rgb[2] - rgb[0]) / delta + 2) / 6;
        else hue = ((rgb[0] - rgb[1]) / delta + 4) / 6;
      }
      return { h: Math.round(hue * 360), s: Math.round(saturation * 100), l: Math.round(lightness * 100) };
    }

    function applyHsl(hsl) {
      var accent = "hsl(" + hsl.h + " " + clamp(hsl.s, 46, 88) + "% " + clamp(hsl.l, 56, 70) + "%)";
      var brand = "hsl(" + hsl.h + " " + clamp(hsl.s, 34, 72) + "% 84%)";
      root.style.setProperty("--linerify-accent", accent);
      root.style.setProperty("--linerify-accent-soft", "color-mix(in oklab, " + accent + " 30%, transparent)");
      if (api.settings.get("brand")) {
        root.style.setProperty("--accent-brand", brand);
        root.style.setProperty("--accent-brand-text", brand);
      }
      current = { accent: accent, brand: brand, source: "cover" };
    }

    function applyFallback(track) {
      var seed = (track && (track.title + track.artist)) || "linerify";
      var accent = hashColor(seed);
      root.style.setProperty("--linerify-accent", accent);
      root.style.setProperty("--linerify-accent-soft", "color-mix(in oklab, " + accent + " 30%, transparent)");
      if (api.settings.get("brand")) {
        root.style.setProperty("--accent-brand", accent);
        root.style.setProperty("--accent-brand-text", accent);
      }
      current = { accent: accent, brand: accent, source: "title" };
    }

    function clearAccent() {
      root.style.removeProperty("--linerify-accent");
      root.style.removeProperty("--linerify-accent-soft");
      root.style.removeProperty("--accent-brand");
      root.style.removeProperty("--accent-brand-text");
    }

    function update(track) {
      if (Linerify.themeMeta() && Linerify.themeMeta().accent === false) {
        clearAccent();
        return;
      }
      if (!track) return;
      if (!track.art) {
        applyFallback(track);
        return;
      }
      extract(track.art).then(function (rgb) {
        if (rgb) applyHsl(rgbToHsl(rgb));
        else applyFallback(track);
      });
    }

    __accentState.update = update;
    update(api.track());
    api.onTrack(update);
    api.on("theme", function () {
      update(api.track());
    });
  },

  teardown: function () {
    var root = document.documentElement;
    ["--linerify-accent", "--linerify-accent-soft", "--accent-brand", "--accent-brand-text"].forEach(function (name) {
      root.style.removeProperty(name);
    });
  }
});
