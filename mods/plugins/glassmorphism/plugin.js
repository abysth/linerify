Linerify.register({
  id: "glassmorphism",
  name: "Glassmorphism",

  setup: function (api) {
    function css(strong) {
      var panel = strong ? "38%" : "62%";
      var blur = strong ? "34px" : "20px";
      return [
        "html .app-shell-enter,",
        "html main,",
        "html aside,",
        "html [class*='h-[66px]'],",
        "html [role='dialog'],",
        "html [class*='rounded-panel'] {",
        "  background-color: color-mix(in oklab, var(--bg-panel, #12121c) " + panel + ", transparent) !important;",
        "  backdrop-filter: blur(" + blur + ") saturate(1.35) !important;",
        "  -webkit-backdrop-filter: blur(" + blur + ") saturate(1.35) !important;",
        "}",
        "html main,",
        "html aside,",
        "html [class*='h-[66px]'] {",
        "  border-color: rgba(255,255,255,.09) !important;",
        "}",
        "html main img,",
        "html aside img {",
        "  border-radius: 14px;",
        "}",
        ""
      ].join("\n");
    }

    var cur = null;
    function apply() {
      if (cur) cur();
      cur = api.addStyle(css(!!api.settings.get("strong")));
    }
    apply();

    var off = api.on("settings", function (evt) {
      if (evt && evt.id === "glassmorphism") apply();
    });

    api._cleanupGlass = function () {
      if (cur) cur();
      off();
    };
  },

  teardown: function (api) {
    if (api._cleanupGlass) api._cleanupGlass();
  }
});
