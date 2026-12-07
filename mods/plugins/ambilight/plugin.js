Linerify.register({
  id: "ambilight",
  name: "Ambilight",

  setup: function (api) {
    var layer = document.createElement("div");
    layer.id = "linerify-ambilight";
    layer.setAttribute("aria-hidden", "true");

    var back = document.createElement("div");
    back.className = "amb-layer";
    var front = document.createElement("div");
    front.className = "amb-layer";
    layer.append(back, front);
    document.body.appendChild(layer);

    api.addStyle([
      "html.linerify-ambilight #linerify-ambilight{",
      "  position:fixed;inset:0;z-index:9993;pointer-events:none;",
      "  mix-blend-mode:screen;overflow:hidden;opacity:var(--amb-intensity,.55);",
      "}",
      "html.linerify-ambilight #linerify-ambilight .amb-layer{",
      "  position:absolute;inset:-18%;opacity:0;background-size:cover;background-position:center;",
      "  filter:blur(68px) saturate(1.7) brightness(.92);transform:scale(1.14);",
      "  transition:opacity 1.1s ease;",
      "  -webkit-mask-image:radial-gradient(ellipse 76% 70% at 50% 50%,transparent 48%,#000 100%);",
      "  mask-image:radial-gradient(ellipse 76% 70% at 50% 50%,transparent 48%,#000 100%);",
      "}",
      "html.linerify-ambilight.amb-motion #linerify-ambilight .amb-layer{",
      "  animation:lnamb-drift 26s ease-in-out infinite alternate;",
      "}",
      "@keyframes lnamb-drift{",
      "  from{transform:scale(1.12) translate3d(-2%,-1.5%,0)}",
      "  to{transform:scale(1.2) translate3d(2%,1.5%,0)}",
      "}",
      "html.linerify-ambilight.amb-no-art #linerify-ambilight .amb-layer{",
      "  background-image:radial-gradient(circle at 50% 50%,var(--linerify-accent,#a78bfa),transparent 66%);",
      "}"
    ].join("\n"));

    document.documentElement.classList.add("linerify-ambilight");

    var showingBack = true;

    function intensity() {
      var value = Number(api.settings.get("intensity"));
      if (!isFinite(value)) value = 0.55;
      value = Math.max(0.15, Math.min(1, value));
      document.documentElement.style.setProperty("--amb-intensity", String(value));
      return value;
    }

    function motion() {
      document.documentElement.classList.toggle("amb-motion", api.settings.get("motion") !== false);
    }

    function accentGradient() {
      var accent = getComputedStyle(document.documentElement).getPropertyValue("--linerify-accent").trim() || "#a78bfa";
      return "radial-gradient(circle at 50% 50%, " + accent + ", transparent 66%)";
    }

    var hasArt = false;
    function swap(image) {
      var next = showingBack ? front : back;
      var cur = showingBack ? back : front;
      next.style.backgroundImage = image;
      next.style.opacity = "1";
      cur.style.opacity = "0";
      showingBack = !showingBack;
    }

    function paint(track) {
      var url = track && track.art ? String(track.art).replace(/["\\]/g, "") : "";
      hasArt = !!url;
      document.documentElement.classList.toggle("amb-no-art", !hasArt);
      swap(url ? 'url("' + url + '")' : accentGradient());
    }

    intensity();
    motion();
    paint(api.track());
    api.onTrack(paint);
    api.on("theme", function () {
      if (!hasArt) swap(accentGradient());
    });

    window.__LINERIFY_AMBILIGHT__ = {
      layers: function () {
        return [back, front].map(function (node) {
          return {
            opacity: node.style.opacity,
            image: node.style.backgroundImage.slice(0, 80)
          };
        });
      }
    };
  },

  onSetting: function (api) {
    var value = Number(api.settings.get("intensity"));
    if (!isFinite(value)) value = 0.55;
    document.documentElement.style.setProperty("--amb-intensity", String(Math.max(0.15, Math.min(1, value))));
    document.documentElement.classList.toggle("amb-motion", api.settings.get("motion") !== false);
  },

  teardown: function () {
    document.documentElement.classList.remove("linerify-ambilight", "amb-motion", "amb-no-art");
    document.documentElement.style.removeProperty("--amb-intensity");
    var layer = document.getElementById("linerify-ambilight");
    if (layer) layer.remove();
    delete window.__LINERIFY_AMBILIGHT__;
  }
});
