Linerify.register({
  id: "css-snippets",
  name: "CSS Snippets",

  onSetting: function (api) {
    if (api._refresh) api._refresh();
  },

  setup: function (api) {
    var styleNode = null;

    function buildCss() {
      var parts = [];
      if (api.settings.get("hideScrollbars") !== false) {
        parts.push("* { scrollbar-width: none !important; } *::-webkit-scrollbar { width: 0 !important; height: 0 !important; }");
      }
      if (api.settings.get("roundCovers")) {
        parts.push("main img, [class*='aspect-square'] { border-radius: 16px !important; }");
      }
      if (api.settings.get("compactSidebar")) {
        parts.push("aside { max-width: 210px !important; }");
      }
      if (api.settings.get("smoothHover") !== false) {
        parts.push("main [class*='group']:hover { transform: translateY(-2px); transition: transform 0.2s cubic-bezier(0.22,1,0.36,1); }");
      }
      return parts.join("\n");
    }

    function refresh() {
      if (!styleNode) {
        styleNode = document.createElement("style");
        styleNode.id = "linerify-snippets-style";
        document.head.appendChild(styleNode);
      }
      styleNode.textContent = buildCss();
    }

    api._refresh = refresh;
    refresh();
  },

  teardown: function () {
    var el = document.getElementById("linerify-snippets-style");
    if (el) el.remove();
  }
});
