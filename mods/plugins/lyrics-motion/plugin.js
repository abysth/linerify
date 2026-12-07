Linerify.register({
  id: "lyrics-motion",
  name: "Lyrics Motion",

  setup: function (api) {
    var STYLE_ID = "linerify-lyrics-motion-css";
    var HOSTS = ["linerify-fad-host", "linerify-lyrics-host"];
    var pending = false;

    api.addStyle([
      "@keyframes lnlm-breathe{",
      "  0%,100%{transform:scale(1.02)}",
      "  50%{transform:scale(1.055)}",
      "}",
      "@keyframes lnlm-sweep{",
      "  0%{background-position:130% 50%}",
      "  100%{background-position:-130% 50%}",
      "}"
    ].join("\n"));

    function rules() {
      var sweep = api.settings.get("sweep") !== false;
      var breathe = api.settings.get("breathe") !== false;
      var speed = Number(api.settings.get("speed"));
      if (!isFinite(speed)) speed = 2.6;
      speed = Math.max(1.2, Math.min(6, speed));
      document.documentElement.style.setProperty("--lnlm-speed", speed + "s");

      var css = [
        "@keyframes lnlm-breathe{0%,100%{transform:scale(1.02)}50%{transform:scale(1.055)}}",
        "@keyframes lnlm-sweep{0%{background-position:130% 50%}100%{background-position:-130% 50%}}"
      ];
      if (sweep) {
        css.push(
          ".l-line.active,.line.active{",
          "  background-image:linear-gradient(100deg,var(--linerify-accent,#a78bfa) 0%,#fff 30%,#fff 50%,var(--linerify-accent,#a78bfa) 70%,var(--linerify-accent,#a78bfa) 100%);",
          "  background-size:240% 100%;",
          "  -webkit-background-clip:text;background-clip:text;",
          "  color:transparent !important;-webkit-text-fill-color:transparent !important;",
          "  animation:lnlm-sweep var(--lnlm-speed,2.6s) linear infinite;",
          "  filter:drop-shadow(0 0 14px color-mix(in oklab,var(--linerify-accent,#a78bfa) 45%,transparent));",
          "}"
        );
      }
      if (breathe) {
        css.push(
          ".l-line.active{",
          "  animation:" + (sweep ? "lnlm-sweep var(--lnlm-speed,2.6s) linear infinite," : "") +
            "lnlm-breathe 3.4s ease-in-out infinite;",
          "}"
        );
      }
      return css.join("\n");
    }

    function apply() {
      var text = rules();
      HOSTS.forEach(function (id) {
        var host = document.getElementById(id);
        var root = host && host.shadowRoot;
        if (!root) return;
        var node = root.getElementById ? root.getElementById(STYLE_ID) : root.querySelector("#" + STYLE_ID);
        if (!node) {
          node = document.createElement("style");
          node.id = STYLE_ID;
          root.appendChild(node);
        }
        if (node.textContent !== text) node.textContent = text;
      });
    }

    function schedule() {
      if (pending) return;
      pending = true;
      setTimeout(function () {
        pending = false;
        apply();
      }, 120);
    }

    apply();
    var observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: false });
    var timer = setInterval(apply, 1500);
    api.on("theme", schedule);

    window.__LINERIFY_LYRICS_MOTION__ = { apply: apply, rules: rules };
  },

  onSetting: function (api) {
    if (window.__LINERIFY_LYRICS_MOTION__) window.__LINERIFY_LYRICS_MOTION__.apply();
  },

  teardown: function () {
    document.documentElement.style.removeProperty("--lnlm-speed");
    ["linerify-fad-host", "linerify-lyrics-host"].forEach(function (id) {
      var host = document.getElementById(id);
      var root = host && host.shadowRoot;
      if (!root) return;
      var node = root.getElementById
        ? root.getElementById("linerify-lyrics-motion-css")
        : root.querySelector("#linerify-lyrics-motion-css");
      if (node) node.remove();
    });
    delete window.__LINERIFY_LYRICS_MOTION__;
  }
});
