# Plugin API

A plugin is a `mods/plugins/<id>/plugin.js` file loaded into the Liner renderer
after the runtime. It calls `Linerify.register(...)` at load time.

Plugins can also be written directly in the app: `Ctrl+Alt+L` → **Dev**,
then **Save & Run**. Those live in `localStorage` (`linerify:user-plugins`),
can be exported to `.js` and moved into `mods/plugins/<id>/plugin.js`.

`setup` is called on activation, `teardown` on deactivation, `onSetting` on
every plugin setting change.

## Metadata — mod.json

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "kind": "plugin",
  "description": "One line shown in the panel",
  "default": false,
  "settings": [
    { "key": "force", "label": "Stronger effect", "type": "boolean", "default": true },
    { "key": "intensity", "label": "Intensity", "type": "number", "min": 0, "max": 10, "step": 1, "default": 5 },
    { "key": "mode", "label": "Mode", "type": "select", "options": ["soft", "strong"], "default": "soft" }
  ]
}
```

`kind` is `"plugin"` (Apps & Plugins tab in the Marketplace) or `"extension"`
(Extensions tab). Settings support `boolean` (checkbox), `number` (slider
when `min`/`max` are set, numeric input otherwise), `select` and `string`.
They are rendered in the Linerify panel and persisted in `localStorage`
(`linerify:options`). `linerify doctor` validates ids, settings and code
before an install/build.

## Available methods

| Method | Role |
| --- | --- |
| `api.addStyle(css)` | adds a `<style>`, removed on teardown |
| `api.on(event, fn)` | listens to an event, returns an unsubscribe function |
| `api.onTrack(fn)` | shortcut for the `track` event |
| `api.waitFor(selector, ms?)` | promise resolved when the element exists |
| `api.q(sel)` / `api.qa(sel)` | `querySelector` / `querySelectorAll` |
| `api.addAction({label,title,onClick})` | adds a button to the top dock bar |
| `api.settings.get(k)` / `.set(k,v)` / `.all()` | plugin settings |
| `api.storage.get(k, fb)` / `.set(k,v)` / `.remove(k)` | JSON persisted per plugin |
| `api.every(ms, fn)` | interval paused while the window is hidden, auto-cleared |
| `api.buildId` | current build id (changes after every `linerify apply`) |
| `api.snippets` | shared CSS snippet catalog (`{ id, name, desc, css }`) |
| `api.lyrics.load(track)` | shared LRCLIB lookup, cached and deduplicated |
| `api.lyrics.parseLrc(text)` | parse `[mm:ss.xx]` lyrics |
| `api.lyrics.style.read()` / `.write(patch)` | lyrics display settings (`linerify:lyrics`) |
| `api.track()` | current track (`{title, artist, album, art}` or `null`) |
| `api.log(...)` | prefixed log |

### Events

- `ready`: runtime initialized, DOM ready.
- `track`: `{ title, artist, album, art }` or `null`. Detected via
  `navigator.mediaSession.metadata`, so it is independent of Liner's DOM.
- `theme`: id of the applied theme.
- `settings`: `{ id, key, value }` when a plugin setting changes.
- `enabled`: `{ id, value }` when a plugin is enabled/disabled.
- `lyricsstyle`: shared lyrics display settings changed (Full App / Popup).
- `route`: `location.hash` changed.
- `look`: a curated or saved look was just applied (normalized snapshot).

## Commands, looks and pulse

Plugins can contribute entries to the `Ctrl+K` command palette. The returned
function unregisters the command on teardown:

```js
var off = Linerify.commands.add({
  id: "my-plugin:party",
  title: "My plugin: party mode",
  group: "Custom",
  keywords: "fun colours",
  run: function () { /* ... */ }
});
api._cleanup = off;
```

The full runtime API is also available for automation, Dev-tab snippets and
future integrations:

```js
Linerify.looks.builtin();              // the 7 curated looks
Linerify.looks.list();                 // saved looks
Linerify.looks.get("builtin:neon-nights");
Linerify.looks.apply("builtin:neon-nights");
Linerify.looks.snapshot();             // current state as a look
Linerify.looks.save("My look");        // snapshot of the current state
Linerify.looks.remove(id);
Linerify.looks.code("builtin:rainy-day"); // "LNR1.…" share code
Linerify.looks.decode(code);
Linerify.looks.import(code);

Linerify.pulse.stats();                // local listening summary
Linerify.pulse.clear();
Linerify.pulse.card("stats");          // promise of a 1080×1350 PNG data URL
Linerify.pulse.download("stats");      // renders + downloads ("now" for the track)
Linerify.pulse.export();               // pretty JSON backup string
Linerify.pulse.import(json);           // replace the local history, returns stats; throws on bad input
Linerify.toast("Saved", "ok");         // "ok" / "err" / undefined
Linerify.studio.read();                // { accent, radius, font, css? }
Linerify.studio.apply();               // re-apply Studio accent/radius/font
```

Applying a look merges plugin options, replaces the enabled list (Studio CSS
is preserved), stores the theme/accent/radius/font/background snapshot and
events `look`. Pulse counts a play after 20 seconds of playback (5 s tick) and
keeps at most 240 plays, 60 artists, 120 tracks and 365 days of daily totals —
all strictly local. Share-card covers fall back to a gradient when the
artwork is blocked by CORS.

`Linerify.commands.list()` returns the built-in palette entries plus plugin
commands; built-ins have stable ids (`open-panel`, `open-pulse`, `export-pulse`,
`import-pulse`, `look:<id>`, `theme:<id>`, `mod-toggle:<id>`) and `builtin:
true`. `run(id)` resolves both built-ins and plugin commands, `open()` opens
the palette. `import-pulse` opens a file picker and asks for confirmation
before replacing the history.
`Linerify.commands.add` returns an unregister function; you can assign it to
`api._cleanup` so the entry disappears on teardown.

## Good practices

- Do not change the layout (display, size, position): prefer
  colors, filters, shadows and blur.
- Prefix your CSS rules to avoid global collisions.
- Clean everything up in `teardown` (styles via `api.addStyle`, created
  elements, listeners). Returns of `api.on` and `api.waitFor` are cleaned
  automatically; an extra `api._cleanup = function () { ... }` is also called
  once at teardown, even if your `teardown` calls it first.
- `onSetting` is only called while the plugin is active; a disabled plugin
  setting is just persisted and applied on next activation.
- Plugins are concatenated into a single file: avoid global variables
  (prefix or IIFE) and `import`s.
- `fetch`, `localStorage` and `document.fonts` availability depend on the
  host; always provide a fallback.

## Shared lyrics

`Full App Display` and `Popup Lyrics` use the runtime service instead of
duplicating LRCLIB code:

```js
api.lyrics.load(api.track()).then(function (result) {
  // result = { items: [{ time, text }] | string[], synced: boolean }
});

api.on("lyricsstyle", function (style) {
  // style = { size, spacing, align, font, glow, blur, bold }
});
api.lyrics.style.write({ size: 34 });
```

The request is deduplicated while in flight, cached per track, and the style
settings are shared by every lyrics view.

## Debugging

- `linerify dev` watches `mods/` and rebuilds after every change. Add
  `--launch` to start Liner with CDP, or `--no-reload` to only rebuild.
- `node bin/linerify.mjs apply` then click **Reload** in the panel
  (Ctrl+Alt+L), or relaunch Liner.
- DevTools: Liner menu → View → Toggle Developer Tools; look for
  `[Linerify:<id>]` logs.
- If Liner runs with `--remote-debugging-port=9333`:
  `node tools/cdp.mjs check 9333 out.png` (inspect + screenshot),
  `node tools/cdp.mjs eval "location.hash"` or `node tools/cdp.mjs reload`.
- Run `npm test` for metadata, build and installer checks.
