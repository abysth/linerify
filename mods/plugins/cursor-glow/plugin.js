Linerify.register({
  id: "cursor-glow",
  name: "Cursor Glow",

  setup: function (api) {
    var el = document.createElement("div");
    el.id = "linerify-cursor-glow";
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:fixed;left:50%;top:50%;pointer-events:none;z-index:9997;" +
      "border-radius:50%;mix-blend-mode:screen;opacity:0;" +
      "transform:translate(-50%,-50%);will-change:left,top;";
    document.body.appendChild(el);

    function clamp(value, min, max) {
      value = Number(value);
      if (!isFinite(value)) return min;
      return Math.max(min, Math.min(max, value));
    }

    function size() {
      return Math.round(clamp(api.settings.get("size"), 120, 640));
    }

    function intensity() {
      return clamp(api.settings.get("intensity"), 0.05, 0.8);
    }

    function apply() {
      var s = size();
      el.style.width = s + "px";
      el.style.height = s + "px";
      el.style.background =
        "radial-gradient(circle, var(--linerify-accent, #a78bfa) 0%, transparent 68%)";
      el.style.transition =
        api.settings.get("ease") === "instant"
          ? "opacity .18s linear"
          : "left .09s linear, top .09s linear, opacity .22s ease";
    }
    apply();

    function move(event) {
      el.style.left = event.clientX + "px";
      el.style.top = event.clientY + "px";
      el.style.opacity = String(intensity());
    }

    function hide() {
      el.style.opacity = "0";
    }

    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", hide);
    document.addEventListener("pointerdown", move, { passive: true });
    window.addEventListener("blur", hide);

    /* Debug hook used by tools/cdp.mjs checks. */
    window.__LINERIFY_CURSOR_GLOW__ = {
      move: function (x, y) { move({ clientX: x, clientY: y }); },
      hide: hide
    };

    var off = api.on("settings", function (evt) {
      if (evt && evt.id === "cursor-glow") apply();
    });

    api._cleanup = function () {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", hide);
      document.removeEventListener("pointerdown", move);
      window.removeEventListener("blur", hide);
      off();
      delete window.__LINERIFY_CURSOR_GLOW__;
      el.remove();
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
  }
});
