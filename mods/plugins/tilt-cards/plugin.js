Linerify.register({
  id: "tilt-cards",
  name: "3D Tilt Cards",

  setup: function (api) {
    var current = null;
    var rafPending = false;
    var lastEvent = null;
    var MAX = 7; /* degrees */

    function reset(el) {
      if (!el) return;
      el.style.transform = "";
      el.style.transition = "";
      el.style.willChange = "";
    }

    function onMove(e) {
      lastEvent = e;
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(function () {
        rafPending = false;
        var e = lastEvent;
        if (!e) return;
        var card = e.target && e.target.closest && e.target.closest("main [class*='group']");
        if (!card || !card.isConnected) {
          if (current) { reset(current); current = null; }
          return;
        }
        if (card !== current) {
          if (current) reset(current);
          current = card;
          card.style.willChange = "transform";
        }
        var rect = card.getBoundingClientRect();
        var px = (e.clientX - rect.left) / rect.width - 0.5;
        var py = (e.clientY - rect.top) / rect.height - 0.5;
        var lift = api.settings.get("lift") !== false ? -4 : 0;
        card.style.transition = "transform .18s ease-out";
        card.style.transform =
          "perspective(900px) rotateX(" + (-py * MAX).toFixed(2) + "deg) rotateY(" + (px * MAX).toFixed(2) + "deg) translateY(" + lift + "px)";
      });
    }

    function onLeave() {
      if (current) { reset(current); current = null; }
    }

    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave, { passive: true });

    api._cleanupTilt = function () {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      onLeave();
    };
  },

  teardown: function (api) {
    if (api._cleanupTilt) api._cleanupTilt();
  }
});
