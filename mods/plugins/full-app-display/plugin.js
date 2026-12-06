Linerify.register({
  id: "full-app-display",
  name: "Full App Display",

  setup: function (api) {
    var host = document.createElement("div");
    host.id = "linerify-fad-host";
    var shadow = host.attachShadow({ mode: "open" });
    var open = false;

    shadow.innerHTML = [
      "<style>",
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".fad{position:fixed;inset:0;z-index:2147482500;display:none;flex-direction:column;align-items:center;justify-content:center;background:#07070c;color:#f5f5ff;overflow:hidden}",
      ".fad.open{display:flex}",
      ".bg{position:absolute;inset:-10%;background-size:cover;background-position:center;filter:blur(72px) saturate(1.5) brightness(.42);transform:scale(1.1);transition:background-image .6s ease}",
      ".vignette{position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,transparent 20%,rgba(5,5,10,.82) 85%)}",
      ".card{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;text-align:center;max-width:560px;padding:32px}",
      ".cover{width:min(360px,56vw);height:min(360px,56vw);border-radius:20px;object-fit:cover;box-shadow:0 30px 90px rgba(0,0,0,.75);border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05)}",
      ".title{margin-top:28px;font-size:28px;font-weight:700;letter-spacing:-.02em;line-height:1.2}",
      ".artist{margin-top:8px;font-size:17px;color:rgba(245,245,255,.72);font-weight:500}",
      ".album{margin-top:4px;font-size:13px;color:rgba(245,245,255,.45)}",
      ".controls{margin-top:26px;display:flex;align-items:center;gap:14px}",
      ".cbtn{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.08);color:#fff;border-radius:999px;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer;backdrop-filter:blur(12px)}",
      ".cbtn:hover{background:rgba(255,255,255,.18)}",
      ".close{position:absolute;top:24px;right:24px;z-index:2;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.08);color:#fff;border-radius:999px;padding:8px 14px;font-size:12px;cursor:pointer}",
      ".trigger{position:fixed;right:44px;bottom:19px;z-index:2147482400;border:1px solid rgba(255,255,255,.14);background:rgba(16,16,24,.72);color:#ececf4;border-radius:999px;padding:4px 10px;font-size:11px;cursor:pointer;backdrop-filter:blur(12px);opacity:.45;transition:opacity .18s}",
      ".trigger:hover{opacity:1}",
      "</style>",
      "<button class='trigger' title='Full App Display (Alt+F)'>FAD</button>",
      "<div class='fad' role='dialog' aria-label='Full App Display'>",
      "  <div class='bg'></div><div class='vignette'></div>",
      "  <button class='close'>Fermer (Esc)</button>",
      "  <div class='card'>",
      "    <img class='cover' alt='' />",
      "    <div class='title'>Aucun morceau</div>",
      "    <div class='artist'>Liner</div>",
      "    <div class='album'></div>",
      "    <div class='controls'>",
      "      <button class='cbtn' data-act='prev'>⏮ Précédent</button>",
      "      <button class='cbtn' data-act='play'>⏯ Lecture / Pause</button>",
      "      <button class='cbtn' data-act='next'>Suivant ⏭</button>",
      "    </div>",
      "  </div>",
      "</div>"
    ].join("");

    document.body.appendChild(host);

    var fad = shadow.querySelector(".fad");
    var bg = shadow.querySelector(".bg");
    var cover = shadow.querySelector(".cover");
    var title = shadow.querySelector(".title");
    var artist = shadow.querySelector(".artist");
    var album = shadow.querySelector(".album");

    function render(track) {
      var blur = api.settings.get("blurBackdrop") !== false;
      bg.style.display = blur ? "block" : "none";
      if (!track) {
        title.textContent = "Aucun morceau";
        artist.textContent = "Liner";
        album.textContent = "";
        cover.removeAttribute("src");
        bg.style.backgroundImage = "";
        return;
      }
      title.textContent = track.title || "Sans titre";
      artist.textContent = track.artist || "";
      album.textContent = track.album || "";
      if (track.art) {
        var safe = String(track.art).replace(/["\\]/g, "");
        cover.src = safe;
        bg.style.backgroundImage = 'url("' + safe + '")';
      }
    }

    function setOpen(next) {
      open = next === undefined ? !open : !!next;
      fad.classList.toggle("open", open);
      if (open) render(api.track());
    }

    function clickMediaBtn(patterns) {
      var buttons = Array.prototype.slice.call(document.querySelectorAll("button,[role='button']"));
      for (var i = 0; i < buttons.length; i++) {
        var label = (buttons[i].getAttribute("aria-label") || buttons[i].title || "").toLowerCase();
        for (var j = 0; j < patterns.length; j++) {
          if (label.indexOf(patterns[j]) !== -1) {
            buttons[i].click();
            return true;
          }
        }
      }
      return false;
    }

    shadow.querySelector(".trigger").addEventListener("click", function () { setOpen(true); });
    shadow.querySelector(".close").addEventListener("click", function () { setOpen(false); });
    shadow.querySelector("[data-act='play']").addEventListener("click", function () {
      if (!clickMediaBtn(["pause", "play", "lecture", "lire"])) {
        var media = document.querySelector("audio,video");
        if (media) media.paused ? media.play() : media.pause();
      }
    });
    shadow.querySelector("[data-act='prev']").addEventListener("click", function () {
      clickMediaBtn(["prev", "précédent", "previous"]);
    });
    shadow.querySelector("[data-act='next']").addEventListener("click", function () {
      clickMediaBtn(["next", "suivant"]);
    });

    function onKey(e) {
      if (e.altKey && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        setOpen();
      } else if (open && e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKey, true);
    api._cleanupKey = function () { window.removeEventListener("keydown", onKey, true); };

    render(api.track());
    api.onTrack(render);
  },

  teardown: function (api) {
    if (api._cleanupKey) api._cleanupKey();
    var host = document.getElementById("linerify-fad-host");
    if (host) host.remove();
  }
});
