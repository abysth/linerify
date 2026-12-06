Linerify.register({
  id: "cover-backdrop",
  name: "Fond pochette",
  description: "La pochette du morceau, floutée en arrière-plan",

  setup: function (api) {
    var layer = document.getElementById("linerify-backdrop");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "linerify-backdrop";
      layer.setAttribute("aria-hidden", "true");
      document.body.insertBefore(layer, document.body.firstChild);
    }

    document.documentElement.classList.add("linerify-backdrop");

    function paint(track) {
      if (!track || !track.art) return;
      var url = String(track.art).replace(/["\\]/g, "");
      layer.style.backgroundImage = 'url("' + url + '")';
    }

    paint(api.track());
    api.onTrack(paint);
  },

  teardown: function () {
    document.documentElement.classList.remove("linerify-backdrop");
    var layer = document.getElementById("linerify-backdrop");
    if (layer) layer.style.backgroundImage = "";
  }
});
