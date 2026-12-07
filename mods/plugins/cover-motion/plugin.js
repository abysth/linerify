Linerify.register({
  id: "cover-motion",
  name: "Living Cover",

  setup: function (api) {
    document.documentElement.classList.add("linerify-cover-motion");

    api.addStyle([
      "html.linerify-cover-motion .lncm-vinyl{",
      "  border-radius:50% !important;",
      "  transition:border-radius .5s ease,box-shadow .5s ease,transform .5s ease !important;",
      "  box-shadow:0 0 0 2px rgba(255,255,255,.10),0 10px 26px rgba(0,0,0,.55) !important;",
      "}",
      "html.linerify-cover-motion.lncm-spin[data-linerify-track='on'] .lncm-vinyl{",
      "  animation:lncm-spin 20s linear infinite;",
      "}",
      "@keyframes lncm-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}",
      "html.linerify-cover-motion.lncm-hover img[class*='group-hover:brightness']{",
      "  transition:transform .5s cubic-bezier(.2,.7,.3,1),filter .3s ease,box-shadow .5s ease !important;",
      "}",
      "html.linerify-cover-motion.lncm-hover img[class*='group-hover:brightness']:hover{",
      "  transform:scale(1.055);",
      "  box-shadow:0 16px 36px rgba(0,0,0,.45);",
      "}"
    ].join("\n"));

    function settings() {
      document.documentElement.classList.toggle("lncm-spin", api.settings.get("spin") !== false);
      document.documentElement.classList.toggle("lncm-hover", api.settings.get("hover") !== false);
    }

    function markVinyl() {
      var bar = document.querySelector("[class*='h-[66px]']");
      if (!bar) return;
      var best = null;
      var bestArea = 0;
      var imgs = bar.querySelectorAll("img");
      for (var i = 0; i < imgs.length; i++) {
        var rect = imgs[i].getBoundingClientRect();
        var area = rect.width * rect.height;
        if (area > bestArea) {
          bestArea = area;
          best = imgs[i];
        }
      }
      for (var j = 0; j < imgs.length; j++) {
        if (imgs[j] !== best) imgs[j].classList.remove("lncm-vinyl");
      }
      if (best && bestArea > 900) best.classList.add("lncm-vinyl");
    }

    settings();
    markVinyl();
    api.onTrack(markVinyl);
    /* The player bar is re-rendered by Liner (track change, navigation). */
    api.every(1500, markVinyl);

    window.__LINERIFY_COVER_MOTION__ = {
      vinyl: function () {
        var node = document.querySelector(".lncm-vinyl");
        if (!node) return null;
        var style = getComputedStyle(node);
        return {
          radius: style.borderRadius,
          animation: style.animationName,
          duration: style.animationDuration
        };
      }
    };
  },

  onSetting: function (api) {
    var root = document.documentElement;
    root.classList.toggle("lncm-spin", api.settings.get("spin") !== false);
    root.classList.toggle("lncm-hover", api.settings.get("hover") !== false);
  },

  teardown: function () {
    document.documentElement.classList.remove("linerify-cover-motion", "lncm-spin", "lncm-hover");
    Array.prototype.forEach.call(document.querySelectorAll(".lncm-vinyl"), function (node) {
      node.classList.remove("lncm-vinyl");
    });
    delete window.__LINERIFY_COVER_MOTION__;
  }
});
