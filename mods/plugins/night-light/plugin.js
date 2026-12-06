Linerify.register({
  id: "night-light",
  name: "Night Light",

  setup: function (api) {
    var overlay = document.createElement("div");
    overlay.id = "linerify-nightlight";
    overlay.setAttribute("aria-hidden", "true");
    document.body.appendChild(overlay);

    var style = api.addStyle([
      "#linerify-nightlight{position:fixed;inset:0;z-index:2147482400;pointer-events:none;mix-blend-mode:multiply;background:rgba(255,147,41,.16);opacity:0;transition:opacity .6s ease}",
      "html[data-linerify-nl='on'] #linerify-nightlight{opacity:1}",
      "html[data-linerify-nl-strong='on'] #linerify-nightlight{background:rgba(255,128,20,.3)}",
      ""
    ].join("\n"));

    function apply() {
      var on = api.settings.get("strong") === true;
      document.documentElement.dataset.linerifyNlStrong = on ? "on" : "off";
    }
    apply();
    var off = api.on("settings", function (evt) {
      if (evt && evt.id === "night-light") apply();
    });

    if (api.addAction) {
      api.addAction({
        label: "Night",
        title: "Toggle Night Light (Alt+N)",
        onClick: function () { toggleNL(); }
      });
    }

    function toggleNL() {
      var el = document.documentElement;
      el.dataset.linerifyNl = el.dataset.linerifyNl === "on" ? "off" : "on";
      api.log("Night Light", el.dataset.linerifyNl);
    }

    function onKey(e) {
      if (e.altKey && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        toggleNL();
      }
    }
    window.addEventListener("keydown", onKey, true);

    api._cleanupNL = function () {
      style();
      off();
      window.removeEventListener("keydown", onKey, true);
      overlay.remove();
      delete document.documentElement.dataset.linerifyNl;
      delete document.documentElement.dataset.linerifyNlStrong;
    };
  },

  teardown: function (api) {
    if (api._cleanupNL) api._cleanupNL();
  }
});
