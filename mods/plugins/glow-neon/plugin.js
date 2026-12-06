Linerify.register({
  id: "glow-neon",
  name: "Neon Glow",

  setup: function (api) {
    var A = "var(--linerify-accent, #a78bfa)";
    var style = api.addStyle([
      "html [class*='aspect-square'] img,",
      "html aside img,",
      "html main img {",
      "  box-shadow: 0 0 16px color-mix(in oklab, " + A + " 38%, transparent),",
      "              0 0 44px color-mix(in oklab, " + A + " 18%, transparent) !important;",
      "}",
      "html [class*='h-[66px]'] {",
      "  box-shadow: 0 -6px 34px color-mix(in oklab, " + A + " 16%, transparent) !important;",
      "}",
      "html main button:hover,",
      "html aside button:hover {",
      "  box-shadow: 0 0 18px color-mix(in oklab, " + A + " 30%, transparent) !important;",
      "}",
      "html [class*='h-[66px]'] [class*='rounded-full'][style*='background'],",
      "html [class*='h-[66px]'] button[class*='bg-'] {",
      "  box-shadow: 0 0 22px color-mix(in oklab, " + A + " 55%, transparent) !important;",
      "}",
      "html main input:focus,",
      "html aside input:focus {",
      "  box-shadow: 0 0 0 1px color-mix(in oklab, " + A + " 55%, transparent),",
      "              0 0 20px color-mix(in oklab, " + A + " 28%, transparent) !important;",
      "}",
      "html .app-shell-enter {",
      "  --linerify-neon-pulse: 0%;",
      "}",
      "@keyframes linerify-neon-pulse {",
      "  0%,100% { filter: drop-shadow(0 0 6px color-mix(in oklab, " + A + " 30%, transparent)); }",
      "  50%     { filter: drop-shadow(0 0 22px color-mix(in oklab, " + A + " 60%, transparent)); }",
      "}",
      ""
    ].join("\n"));

    var pulseStyle = null;
    function applyPulse() {
      var on = api.settings.get("pulsate") !== false;
      if (on && !pulseStyle) {
        pulseStyle = api.addStyle(
          "html aside img, html [class*='aspect-square'] img { animation: linerify-neon-pulse 3.4s ease-in-out infinite; }"
        );
      } else if (!on && pulseStyle) {
        pulseStyle();
        pulseStyle = null;
      }
    }
    applyPulse();

    api._cleanupGlow = function () {
      style();
      if (pulseStyle) pulseStyle();
    };
  },

  teardown: function (api) {
    if (api._cleanupGlow) api._cleanupGlow();
  }
});
