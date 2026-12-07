Linerify.register({
  id: "ripple",
  name: "Click Ripple",

  setup: function (api) {
    var layer = document.createElement("div");
    layer.id = "linerify-ripple-layer";
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText =
      "position:fixed;inset:0;z-index:9996;pointer-events:none;overflow:hidden";
    document.body.appendChild(layer);

    var WEIGHTS = { thin: 2, normal: 3.5, thick: 6 };

    function clamp(value, min, max, fallback) {
      value = Number(value);
      if (!isFinite(value)) return fallback;
      return Math.max(min, Math.min(max, value));
    }

    function accent() {
      var v = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim();
      return v || "#a78bfa";
    }

    function fire(x, y) {
      if (!isFinite(x) || !isFinite(y)) return;
      var size = Math.round(clamp(api.settings.get("size"), 80, 600, 240));
      var duration = Math.round(clamp(api.settings.get("duration"), 300, 1800, 850));
      var weight = WEIGHTS[api.settings.get("weight")] || WEIGHTS.normal;
      var color = accent();

      var ring = document.createElement("span");
      ring.style.cssText =
        "position:absolute;left:" + x + "px;top:" + y + "px;" +
        "width:" + size + "px;height:" + size + "px;" +
        "margin:" + (-size / 2) + "px 0 0 " + (-size / 2) + "px;" +
        "border-radius:50%;box-sizing:border-box;will-change:transform,opacity;" +
        "border:" + weight + "px solid " + color + ";" +
        "box-shadow:0 0 24px " + color + ";opacity:.95";
      layer.appendChild(ring);

      var remove = function () {
        if (ring.parentNode) ring.remove();
      };

      if (typeof ring.animate === "function") {
        var animation = ring.animate(
          [
            { transform: "scale(.22)", opacity: 1 },
            { transform: "scale(1.15)", opacity: 0 }
          ],
          { duration: duration, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" }
        );
        animation.onfinish = remove;
        setTimeout(remove, duration + 400);
      } else {
        setTimeout(remove, duration);
      }
    }

    function onPointerDown(event) {
      if (event.button !== undefined && event.button !== 0) return;
      fire(event.clientX, event.clientY);
    }

    document.addEventListener("pointerdown", onPointerDown, true);
    window.__LINERIFY_RIPPLE__ = { trigger: fire };

    /* Debug helper so automated checks can verify the effect without a click. */
    api._cleanup = function () {
      document.removeEventListener("pointerdown", onPointerDown, true);
      delete window.__LINERIFY_RIPPLE__;
      layer.remove();
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
  }
});
