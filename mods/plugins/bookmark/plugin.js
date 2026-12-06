Linerify.register({
  id: "bookmark",
  name: "Bookmark",

  setup: function (api) {
    var KEY = "linerify:bookmarks";
    var host = document.createElement("div");
    host.id = "linerify-bookmark-host";
    var shadow = host.attachShadow({ mode: "open" });
    var open = false;

    shadow.innerHTML = [
      "<style>",
      ":host{all:initial;font-family:'Inter',system-ui,sans-serif}",
      ".panel{position:fixed;right:20px;bottom:86px;width:320px;max-height:420px;display:none;flex-direction:column;border-radius:16px;background:rgba(15,15,24,.9);border:1px solid rgba(255,255,255,.12);color:#eef0fa;box-shadow:0 24px 60px rgba(0,0,0,.55);backdrop-filter:blur(22px);z-index:2147482470;overflow:hidden}",
      ".panel.open{display:flex}",
      ".head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.08)}",
      ".add{border:0;background:#a78bfa;color:#110b22;border-radius:8px;padding:5px 10px;font-size:11.5px;font-weight:600;cursor:pointer}",
      ".list{overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:6px}",
      ".item{display:flex;align-items:center;gap:8px;padding:8px;border-radius:10px;background:rgba(255,255,255,.04);cursor:pointer}",
      ".item:hover{background:rgba(255,255,255,.09)}",
      ".meta{flex:1;min-width:0}",
      ".t{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".a{font-size:11px;color:rgba(238,240,250,.55);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".del{border:0;background:transparent;color:#aaa;cursor:pointer;font-size:14px}",
      "</style>",
      "<div class='panel'>",
      "  <div class='head'><strong style='font-size:13px'>Bookmarks</strong><button class='add'>+ Marquer</button></div>",
      "  <div class='list'></div>",
      "</div>"
    ].join("");
    document.body.appendChild(host);

    var panel = shadow.querySelector(".panel");
    var list = shadow.querySelector(".list");

    function load() {
      try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; }
    }
    function save(items) {
      try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {}
    }

    function render() {
      var items = load();
      list.innerHTML = "";
      if (!items.length) {
        list.innerHTML = "<div style='padding:12px;font-size:12px;color:rgba(238,240,250,.5)'>Aucun favori enregistré.</div>";
        return;
      }
      items.forEach(function (it, idx) {
        var row = document.createElement("div");
        row.className = "item";
        var meta = document.createElement("div");
        meta.className = "meta";
        meta.innerHTML = "<div class='t'></div><div class='a'></div>";
        meta.querySelector(".t").textContent = it.title;
        meta.querySelector(".a").textContent = it.artist || it.hash || "";
        row.addEventListener("click", function (e) {
          if (e.target.classList.contains("del")) return;
          if (it.hash) location.hash = it.hash;
        });
        var del = document.createElement("button");
        del.className = "del";
        del.textContent = "×";
        del.addEventListener("click", function () {
          var next = load().filter(function (_, i) { return i !== idx; });
          save(next);
          render();
        });
        row.append(meta, del);
        list.appendChild(row);
      });
    }

    shadow.querySelector(".add").addEventListener("click", function () {
      var t = api.track();
      var items = load();
      items.unshift({
        title: (t && t.title) || document.title || "Page Liner",
        artist: (t && t.artist) || "",
        hash: location.hash || "",
        at: Date.now()
      });
      save(items.slice(0, 50));
      render();
    });

    function toggleBm() {
      open = !open;
      panel.classList.toggle("open", open);
      if (open) render();
    }
    if (api.addAction) api.addAction({ label: "Bookmarks", title: "Bookmarks (Alt+M)", onClick: toggleBm });
    function onKey(e) {
      if (e.altKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        toggleBm();
      }
    }
    window.addEventListener("keydown", onKey, true);
    api._off = function () { window.removeEventListener("keydown", onKey, true); };
  },

  teardown: function (api) {
    if (api._off) api._off();
    var host = document.getElementById("linerify-bookmark-host");
    if (host) host.remove();
  }
});
