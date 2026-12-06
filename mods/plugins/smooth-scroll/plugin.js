Linerify.register({
  id: "smooth-scroll",
  name: "Butter Smooth Scroll",

  setup: function (api) {
    var A = "var(--linerify-accent, #a78bfa)";
    var style = api.addStyle([
      "html,",
      "html main,",
      "html aside,",
      "html [role='dialog'],",
      "html div {",
      "  scroll-behavior: smooth !important;",
      "}",
      "html main,",
      "html aside {",
      "  overscroll-behavior: contain;",
      "}",
      ""
    ].join("\n"));

    var barStyle = null;
    function applyBars() {
      var on = api.settings.get("thinBars") !== false;
      if (on && !barStyle) {
        barStyle = api.addStyle([
          "html *::-webkit-scrollbar{width:8px;height:8px}",
          "html *::-webkit-scrollbar-track{background:transparent}",
          "html *::-webkit-scrollbar-thumb{background:color-mix(in oklab," + A + " 42%,transparent);border-radius:99px;border:2px solid transparent;background-clip:padding-box}",
          "html *::-webkit-scrollbar-thumb:hover{background:color-mix(in oklab," + A + " 70%,transparent);background-clip:padding-box}",
          ""
        ].join("\n"));
      } else if (!on && barStyle) {
        barStyle();
        barStyle = null;
      }
    }
    applyBars();
    var off = api.on("settings", function (evt) {
      if (evt && evt.id === "smooth-scroll") applyBars();
    });

    api._cleanupScroll = function () {
      style();
      if (barStyle) barStyle();
      off();
    };
  },

  teardown: function (api) {
    if (api._cleanupScroll) api._cleanupScroll();
  }
});
