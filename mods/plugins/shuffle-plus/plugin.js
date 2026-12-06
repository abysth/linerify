Linerify.register({
  id: "shuffle-plus",
  name: "Shuffle+",

  setup: function (api) {
    function fisherYates(arr) {
      for (var i = arr.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    }

    function shufflePlay() {
      var rows = api.qa("main [role='row'], main [data-track-id], main [class*='track']");
      var clickable = rows.filter(function (el) {
        return el.offsetParent !== null;
      });
      if (!clickable.length) {
        api.log("Aucune piste visible à mélanger.");
        return;
      }
      fisherYates(clickable);
      var pick = clickable[0];
      pick.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      pick.click();
      api.log("Shuffle+ lancé sur", clickable.length, "pistes.");
    }

    if (api.addAction) api.addAction({ label: "Shuffle+", title: "Shuffle+ (Alt+S)", onClick: shufflePlay });
    function onKey(e) {
      if (e.altKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        shufflePlay();
      }
    }
    window.addEventListener("keydown", onKey, true);
    api._off = function () { window.removeEventListener("keydown", onKey, true); };
  },

  teardown: function (api) {
    if (api._off) api._off();
  }
});
