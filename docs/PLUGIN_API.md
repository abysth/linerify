# Plugin API

A plugin is a `mods/plugins/<id>/plugin.js` file loaded into the Liner renderer
after the runtime. It calls `Linerify.register(...)` at load time.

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
    { "key": "force", "label": "Stronger effect", "type": "boolean", "default": true }
  ]
}
```

`kind` is `"plugin"` (Apps & Plugins tab in the Marketplace) or `"extension"`
(Extensions tab). Boolean settings are shown as checkboxes in the Linerify
panel and persisted in `localStorage` (`linerify:options`).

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
| `api.track()` | current track (`{title, artist, album, art}` or `null`) |
| `api.log(...)` | prefixed log |

### Events

- `ready`: runtime initialized, DOM ready.
- `track`: `{ title, artist, album, art }` or `null`. Detected via
  `navigator.mediaSession.metadata`, so it is independent of Liner's DOM.
- `theme`: id of the applied theme.
- `settings`: `{ id, key, value }` when a plugin setting changes.
- `enabled`: `{ id, value }` when a plugin is enabled/disabled.

## Good practices

- Do not change the layout (display, size, position): prefer
  colors, filters, shadows and blur.
- Prefix your CSS rules to avoid global collisions.
- Clean everything up in `teardown` (styles via `api.addStyle`, created
  elements, listeners). Returns of `api.on` and `api.waitFor` are cleaned
  automatically if you store them on `api._cleanup`.
- Plugins are concatenated into a single file: avoid global variables
  (prefix or IIFE) and `import`s.
- `fetch`, `localStorage` and `document.fonts` availability depend on the
  host; always provide a fallback.

## Debugging

- `node bin/linerify.mjs apply` then click **Reload** in the panel
  (Ctrl+Alt+L), or relaunch Liner.
- DevTools: Liner menu → View → Toggle Developer Tools; look for
  `[Linerify:<id>]` logs.
- If Liner runs with `--remote-debugging-port=9333`, use
  `node tools/cdp-check.mjs 9333 out.png` for a headless check + screenshot.
