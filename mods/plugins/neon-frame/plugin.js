Linerify.register({
  id: "neon-frame",
  name: "Neon Frame",

  setup: function (api) {
    var el = document.createElement("div");
    el.id = "linerify-neon-frame";
    el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el);

    var style = api.addStyle([
      "#linerify-neon-frame{position:fixed;inset:0;z-index:9995;pointer-events:none;border-radius:16px;" +
        "border:var(--lnf-w,4px) solid transparent;" +
        "background-color:var(--linerify-accent,#a78bfa);" +
        "background-image:linear-gradient(115deg,transparent 0%,rgba(255,255,255,.85) 28%,#ffffff 50%,rgba(255,255,255,.85) 72%,transparent 100%);" +
        "background-size:280% 100%;" +
        "-webkit-mask:linear-gradient(#000 0 0) padding-box,linear-gradient(#000 0 0);" +
        "-webkit-mask-composite:xor;mask-composite:exclude;" +
        "animation:linerify-neon-flow var(--lnf-d,11s) linear infinite;" +
        "transition:border-width .2s ease}",
      "#linerify-neon-frame.lnf-rainbow{background-image:linear-gradient(115deg,#ff5f6d,#ffc371,#47e5bc,#4f8cff,#c471ff,#ff5f6d);background-size:300% 100%}",
      "#linerify-neon-frame.lnf-glow{filter:drop-shadow(0 0 8px var(--linerify-accent,#a78bfa)) drop-shadow(0 0 24px var(--linerify-accent,#a78bfa))}",
      "@keyframes linerify-neon-flow{from{background-position:0% 50%}to{background-position:280% 50%}}",
      ""
    ].join("\n"));

    var SPEEDS = { slow: "22s", normal: "11s", fast: "5.5s" };

    function clamp(value, min, max, fallback) {
      value = Number(value);
      if (!isFinite(value)) return fallback;
      return Math.max(min, Math.min(max, value));
    }

    function apply() {
      var width = Math.round(clamp(api.settings.get("width"), 1, 12, 3));
      el.style.setProperty("--lnf-w", width + "px");
      el.style.setProperty("--lnf-d", SPEEDS[api.settings.get("speed")] || SPEEDS.normal);
      el.classList.toggle("lnf-rainbow", api.settings.get("mode") === "rainbow");
      el.classList.toggle("lnf-glow", api.settings.get("glow") !== false);
    }
    apply();

    var off = api.on("settings", function (evt) {
      if (evt && evt.id === "neon-frame") apply();
    });

    api._cleanup = function () {
      off();
      style();
      el.remove();
    };
  },

  teardown: function (api) {
    if (api._cleanup) api._cleanup();
  }
});
