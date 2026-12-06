Linerify.register({
  id: "playback-hud",
  name: "Now Playing HUD",

  setup: function (api) {
    var origTitle = document.title;
    var toast = document.createElement("div");
    toast.id = "linerify-np-toast";
    toast.style.cssText = [
      "position:fixed",
      "top:18px",
      "right:18px",
      "z-index:2147482480",
      "display:flex",
      "align-items:center",
      "gap:10px",
      "padding:8px 14px 8px 8px",
      "border-radius:14px",
      "background:rgba(15,15,24,.88)",
      "border:1px solid rgba(255,255,255,.14)",
      "color:#f4f4fa",
      "font-family:Inter,system-ui,sans-serif",
      "box-shadow:0 16px 40px rgba(0,0,0,.5)",
      "backdrop-filter:blur(20px)",
      "opacity:0",
      "transform:translateY(-8px)",
      "transition:opacity .25s ease,transform .25s ease",
      "pointer-events:none"
    ].join(";");
    document.body.appendChild(toast);

    var hideTimer = null;

    function onTrack(track) {
      if (!track || !track.title) return;
      if (api.settings.get("updateTitle") !== false) {
        document.title = track.title + (track.artist ? " — " + track.artist : "") + " · Liner";
      }
      if (api.settings.get("showToast") === false) return;
      toast.innerHTML = "";
      if (track.art) {
        var img = document.createElement("img");
        img.src = track.art;
        img.style.cssText = "width:38px;height:38px;border-radius:8px;object-fit:cover";
        toast.appendChild(img);
      }
      var info = document.createElement("div");
      var t = document.createElement("div");
      t.style.cssText = "font-size:12.5px;font-weight:600;max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
      t.textContent = track.title;
      var a = document.createElement("div");
      a.style.cssText = "font-size:11px;color:rgba(244,244,250,.65);max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
      a.textContent = track.artist || "";
      info.append(t, a);
      toast.appendChild(info);

      toast.style.opacity = "1";
      toast.style.transform = "translateY(0)";
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        toast.style.opacity = "0";
        toast.style.transform = "translateY(-8px)";
      }, 3600);
    }

    api._origTitle = origTitle;
    api._clear = function () { clearTimeout(hideTimer); };
    api.onTrack(onTrack);
  },

  teardown: function (api) {
    if (api._clear) api._clear();
    if (api._origTitle) document.title = api._origTitle;
    var el = document.getElementById("linerify-np-toast");
    if (el) el.remove();
  }
});
