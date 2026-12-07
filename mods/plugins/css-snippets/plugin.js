Linerify.register({
  id: "css-snippets",
  name: "CSS Snippets",

  onSetting: function (api) {
    if (api._refresh) api._refresh();
  },

  setup: function (api) {
    var styleNode = null;
    var catalog = {};
    ((window.Linerify && window.Linerify.snippets) || []).forEach(function (snippet) {
      catalog[snippet.id] = snippet.css;
    });
    var SETTINGS = [
      { key: "hideScrollbars", snippet: "hide-scrollbars", fallback: true },
      { key: "roundCovers", snippet: "rounded-covers", fallback: false },
      { key: "compactSidebar", snippet: "compact-sidebar", fallback: false },
      { key: "smoothHover", snippet: "hover-lift", fallback: true }
    ];

    function buildCss() {
      var parts = [];
      SETTINGS.forEach(function (item) {
        var value = api.settings.get(item.key);
        if (value === undefined) value = item.fallback;
        if (value && catalog[item.snippet]) parts.push(catalog[item.snippet]);
      });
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
