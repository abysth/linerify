Linerify.register({
  id: "liquid-glass",
  name: "Liquid Glass",

  setup: function (api) {
    document.documentElement.classList.add("linerify-liquid-glass");

    api.addStyle([
      "html.linerify-liquid-glass main,",
      "html.linerify-liquid-glass aside,",
      "html.linerify-liquid-glass [class*='h-[66px]']{",
      "  backdrop-filter:blur(var(--lng-blur,26px)) saturate(1.4);",
      "  -webkit-backdrop-filter:blur(var(--lng-blur,26px)) saturate(1.4);",
      "}",
      "html.linerify-liquid-glass main{",
      "  border:1px solid rgba(255,255,255,.05) !important;",
      "  box-shadow:",
      "    inset 0 0 0 1px rgba(255,255,255,.03),",
      "    0 26px 80px rgba(0,0,0,.42) !important;",
      "}",
      "html.linerify-liquid-glass [class*='h-[66px]']{",
      "  box-shadow:",
      "    inset 0 1px 0 rgba(255,255,255,.16),",
      "    inset 0 -1px 0 rgba(255,255,255,.04),",
      "    0 -10px 44px rgba(0,0,0,.38) !important;",
      "}",
      "html.linerify-liquid-glass.lng-shine main{",
      "  background-image:linear-gradient(135deg,",
      "    rgba(255,255,255,.085) 0%,",
      "    rgba(255,255,255,0) 30%,",
      "    rgba(255,255,255,.035) 52%,",
      "    rgba(255,255,255,0) 70%,",
      "    rgba(255,255,255,.05) 100%) !important;",
      "}",
      "html.linerify-liquid-glass.lng-shine [class*='h-[66px]']{",
      "  background-image:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,0) 46%) !important;",
      "}",
      "html.linerify-liquid-glass button{",
      "  backdrop-filter:blur(10px) saturate(1.2);",
      "}"
    ].join("\n"));

    function apply() {
      var blur = Number(api.settings.get("blur"));
      if (!isFinite(blur)) blur = 26;
      blur = Math.max(8, Math.min(48, blur));
      document.documentElement.style.setProperty("--lng-blur", blur + "px");
      document.documentElement.classList.toggle("lng-shine", api.settings.get("shine") !== false);
    }

    apply();
    window.__LINERIFY_LIQUID_GLASS__ = {
      blur: function () {
        return getComputedStyle(document.documentElement).getPropertyValue("--lng-blur").trim();
      }
    };
  },

  onSetting: function (api) {
    var blur = Number(api.settings.get("blur"));
    if (!isFinite(blur)) blur = 26;
    blur = Math.max(8, Math.min(48, blur));
    document.documentElement.style.setProperty("--lng-blur", blur + "px");
    document.documentElement.classList.toggle("lng-shine", api.settings.get("shine") !== false);
  },

  teardown: function () {
    document.documentElement.classList.remove("linerify-liquid-glass", "lng-shine");
    document.documentElement.style.removeProperty("--lng-blur");
    delete window.__LINERIFY_LIQUID_GLASS__;
  }
});
