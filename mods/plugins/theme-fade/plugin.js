Linerify.register({
  id: "theme-fade",
  name: "Theme Fade",

  setup: function (api) {
    document.documentElement.classList.add("linerify-theme-fade");

    api.addStyle([
      "html.linerify-theme-fade body,",
      "html.linerify-theme-fade main,",
      "html.linerify-theme-fade aside,",
      "html.linerify-theme-fade [class*='h-[66px]'],",
      "html.linerify-theme-fade [class*='rounded-panel'],",
      "html.linerify-theme-fade [class*='bg-bg-']{",
      "  transition:",
      "    background-color var(--lnfade,.45s) ease,",
      "    border-color var(--lnfade,.45s) ease,",
      "    color calc(var(--lnfade,.45s) * .7) ease,",
      "    box-shadow var(--lnfade,.45s) ease !important;",
      "}",
      "html.linerify-theme-fade button,",
      "html.linerify-theme-fade a,",
      "html.linerify-theme-fade input,",
      "html.linerify-theme-fade svg{",
      "  transition:",
      "    background-color calc(var(--lnfade,.45s) * .8) ease,",
      "    border-color calc(var(--lnfade,.45s) * .8) ease,",
      "    color calc(var(--lnfade,.45s) * .6) ease,",
      "    fill calc(var(--lnfade,.45s) * .6) ease,",
      "    stroke calc(var(--lnfade,.45s) * .6) ease !important;",
      "}"
    ].join("\n"));

    function apply() {
      var duration = Number(api.settings.get("duration"));
      if (!isFinite(duration)) duration = 0.45;
      duration = Math.max(0.2, Math.min(1.2, duration));
      document.documentElement.style.setProperty("--lnfade", duration + "s");
    }

    apply();
    window.__LINERIFY_THEME_FADE__ = {
      duration: function () {
        return getComputedStyle(document.documentElement).getPropertyValue("--lnfade").trim();
      },
      mainTransition: function () {
        var node = document.querySelector("main");
        return node ? getComputedStyle(node).transitionDuration : null;
      }
    };

    /* The stylesheet swaps instantly; a short opacity dip hides gradient jumps. */
    api.on("theme", function () {
      var main = document.querySelector("main");
      if (!main) return;
      main.style.transition = "opacity .22s ease";
      main.style.opacity = "0.82";
      setTimeout(function () {
        main.style.opacity = "";
        setTimeout(function () {
          main.style.transition = "";
        }, 260);
      }, 60);
    });
  },

  onSetting: function (api) {
    var duration = Number(api.settings.get("duration"));
    if (!isFinite(duration)) duration = 0.45;
    duration = Math.max(0.2, Math.min(1.2, duration));
    document.documentElement.style.setProperty("--lnfade", duration + "s");
  },

  teardown: function () {
    document.documentElement.classList.remove("linerify-theme-fade");
    document.documentElement.style.removeProperty("--lnfade");
    var main = document.querySelector("main");
    if (main) {
      main.style.opacity = "";
      main.style.transition = "";
    }
    delete window.__LINERIFY_THEME_FADE__;
  }
});
