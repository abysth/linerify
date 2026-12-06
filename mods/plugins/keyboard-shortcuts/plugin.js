Linerify.register({
  id: "keyboard-shortcuts",
  name: "Keyboard Shortcuts",

  setup: function (api) {
    var modal = null;

    function isTyping(target) {
      if (!target) return false;
      var tag = (target.tagName || "").toLowerCase();
      return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
    }

    function clickByKind(kind) {
      var bar = document.querySelector("[class*='h-[66px]']");
      if (!bar) return false;
      var btns = bar.querySelectorAll("button");
      var matchers = {
        play: [/^pause$/i, /^play$/i, /^lecture$/i, /^lire$/i],
        prev: [/previous track/i, /^previous$/i, /^précédent$/i],
        next: [/next track/i, /^next$/i, /^suivant$/i],
        mute: [/^volume$/i, /mute/i, /muet/i]
      }[kind] || [];
      for (var i = 0; i < btns.length; i++) {
        var lbl = (btns[i].getAttribute("aria-label") || btns[i].title || "").trim();
        for (var j = 0; j < matchers.length; j++) {
          if (matchers[j].test(lbl)) {
            btns[i].click();
            return true;
          }
        }
      }
      return false;
    }

    function toggleHelp() {
      if (modal) {
        modal.remove();
        modal = null;
        return;
      }
      modal = document.createElement("div");
      modal.id = "linerify-keys-help";
      modal.style.cssText = "position:fixed;inset:0;z-index:2147482800;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);backdrop-filter:blur(8px);font-family:Inter,system-ui,sans-serif";
      modal.innerHTML = [
        "<div style='background:#14141e;color:#f4f4fa;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:20px 24px;width:360px;box-shadow:0 24px 60px rgba(0,0,0,.6)'>",
        "<div style='display:flex;justify-content:space-between;align-items:center;margin-bottom:12px'>",
        "<strong style='font-size:14px'>Linerify Shortcuts</strong>",
        "<button id='lk-close' style='border:0;background:transparent;color:#aaa;font-size:18px;cursor:pointer'>×</button></div>",
        "<div style='font-size:12.5px;line-height:1.9;color:#cbd5e1'>",
        "<div><code>Space</code> / <code>K</code> — Play / Pause</div>",
        "<div><code>J</code> / <code>L</code> — Previous / Next</div>",
        "<div><code>M</code> — Mute / Unmute</div>",
        "<div><code>/</code> — Focus Search</div>",
        "<div><code>Alt+F</code> — Full App Display</div>",
        "<div><code>Alt+Y</code> — Popup Lyrics</div>",
        "<div><code>Alt+B</code> — Loopy Loop</div>",
        "<div><code>Alt+M</code> — Bookmarks</div>",
        "<div><code>Alt+Shift+M</code> — Marketplace</div>",
        "<div><code>Ctrl+Alt+L</code> — Linerify Panel</div>",
        "</div></div>"
      ].join("");
      modal.addEventListener("click", function (e) {
        if (e.target === modal || e.target.id === "lk-close") toggleHelp();
      });
      document.body.appendChild(modal);
    }

    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e.target)) return;

      if (e.key === "?" || (e.shiftKey && e.key === "/")) {
        e.preventDefault();
        toggleHelp();
        return;
      }
      if (e.key === "Escape" && modal) {
        toggleHelp();
        return;
      }
      if ((e.key === " " && api.settings.get("spacePlay") !== false) || e.key === "k" || e.key === "K") {
        e.preventDefault();
        if (!clickByKind("play")) {
          var media = document.querySelector("audio,video");
          if (media) media.paused ? media.play() : media.pause();
        }
      } else if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        clickByKind("prev");
      } else if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        clickByKind("next");
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        var m = document.querySelector("audio,video");
        if (m) m.muted = !m.muted;
        else clickByKind("mute");
      } else if (e.key === "/") {
        var inp = document.querySelector("input[type='search'],input[placeholder*='Recherch'],input[placeholder*='Search']");
        if (inp) {
          e.preventDefault();
          inp.focus();
        }
      }
    }

    window.addEventListener("keydown", onKey, false);
    api._offKey = function () {
      window.removeEventListener("keydown", onKey, false);
      if (modal) modal.remove();
    };
  },

  teardown: function (api) {
    if (api._offKey) api._offKey();
  }
});
