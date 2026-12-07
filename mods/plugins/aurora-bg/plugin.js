Linerify.register({
  id: "aurora-bg",
  name: "Aurora Background",

  setup: function (api) {
    var layer = document.createElement("div");
    layer.id = "linerify-aurora";
    layer.setAttribute("aria-hidden", "true");
    layer.innerHTML =
      "<div class='ab ab1'></div>" +
      "<div class='ab ab2'></div>" +
      "<div class='ab ab3'></div>";
    document.body.appendChild(layer);

    var style = api.addStyle([
      "#linerify-aurora{position:fixed;inset:-12%;z-index:0;pointer-events:none;overflow:hidden;mix-blend-mode:screen;opacity:.8}",
      "#linerify-aurora .ab{position:absolute;border-radius:50%;will-change:transform,opacity}",
      "#linerify-aurora .ab1{width:58vmax;height:58vmax;left:-14%;top:-20%;background:radial-gradient(circle at 38% 38%,color-mix(in oklab,var(--linerify-accent,#a78bfa) 52%,transparent),transparent 62%);filter:blur(80px);animation:linerify-a1 30s ease-in-out infinite alternate}",
      "#linerify-aurora .ab2{width:48vmax;height:48vmax;right:-16%;top:8%;background:radial-gradient(circle at 60% 40%,color-mix(in oklab,var(--accent-primary,var(--linerify-accent,#a78bfa)) 42%,transparent),transparent 60%);filter:blur(86px);animation:linerify-a2 38s ease-in-out infinite alternate}",
      "#linerify-aurora .ab3{width:52vmax;height:52vmax;left:22%;bottom:-26%;background:radial-gradient(circle at 50% 55%,color-mix(in oklab,var(--accent-brand,var(--linerify-accent,#a78bfa)) 36%,transparent),transparent 62%);filter:blur(92px);animation:linerify-a3 44s ease-in-out infinite alternate}",
      "@keyframes linerify-a1{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(9vw,7vh,0) scale(1.18)}}",
      "@keyframes linerify-a2{from{transform:translate3d(0,0,0) scale(1.1)}to{transform:translate3d(-8vw,10vh,0) scale(.92)}}",
      "@keyframes linerify-a3{from{transform:translate3d(0,0,0) scale(.95)}to{transform:translate3d(-6vw,-9vh,0) scale(1.15)}}",
      /* Optional: let the aurora shine through the panels a bit more */
      "html[data-linerify-aurora-dim='on'] .app-shell-enter{background-color:rgba(10,10,18,.52)!important}",
      "html[data-linerify-aurora-dim='on'] main{background-color:rgba(12,11,20,.55)!important}",
      ""
    ].join("\n"));

    function applyDim() {
      document.documentElement.dataset.linerifyAuroraDim = api.settings.get("dimUI") !== false ? "on" : "off";
    }
    applyDim();
    var off = api.on("settings", function (evt) {
      if (evt && evt.id === "aurora-bg") applyDim();
    });

    api._cleanupAurora = function () {
      style();
      off();
      layer.remove();
      delete document.documentElement.dataset.linerifyAuroraDim;
    };
  },

  teardown: function (api) {
    if (api._cleanupAurora) api._cleanupAurora();
  }
});
