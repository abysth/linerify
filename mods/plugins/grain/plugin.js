Linerify.register({
  id: "grain",
  name: "Grain",
  description: "Texture argentique discrète sur l'interface",

  setup: function () {
    if (document.getElementById("linerify-grain")) return;
    var noise =
      "data:image/svg+xml;utf8," +
      encodeURIComponent(
        "<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'>" +
          "<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/>" +
          "<feColorMatrix type='saturate' values='0'/></filter>" +
          "<rect width='100%25' height='100%25' filter='url(%23n)' opacity='0.55'/></svg>"
      );

    var layer = document.createElement("div");
    layer.id = "linerify-grain";
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:2147482000",
      "pointer-events:none",
      "opacity:0.045",
      "mix-blend-mode:overlay",
      "background-image:url(\"" + noise + "\")",
      "background-size:160px 160px"
    ].join(";");
    document.body.appendChild(layer);
  },

  teardown: function () {
    var layer = document.getElementById("linerify-grain");
    if (layer) layer.remove();
  }
});
