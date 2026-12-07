# Linerify

Themes, extensions and plugins for **Liner**, modeled after Spicetify for Spotify.

Linerify never touches `app.asar`: it builds a renderer bundle from the official
`dist`, injects a CSS base + JS runtime into it, then registers it as the active
bundle. `linerify restore` brings back the original state.

## What you get

- **16 themes** (inspired by the Spicetify Marketplace): **Aurora**, **Noir**, **Synthwave**, **Comfy**, **Fluent**, **Catppuccin Mocha**, **Bloom**, **Lucid**, **Gruvify**, **StarryNight**, **Dribbblish**, **Tokyo Night**, **Dracula**, **Nord**, **Midnight**, **One Dark**.
- **24 plugins**: **Linerify Marketplace** (`Alt+Shift+M` — 4-tab store: Themes / Extensions / CSS Snippets / Apps & Plugins), **Cover Backdrop** (`cover-backdrop`), **Custom Background** (`custom-background` — local image, URL or presets + blur/opacity/vignette), **Dynamic Accent** (`dynamic-accent`), **Grain** (`grain`), **CSS Snippets** (`css-snippets`), **Neon Glow** (`glow-neon`), **Glassmorphism** (`glassmorphism`), **Liquid Glass** (`liquid-glass`), **Aurora Background** (`aurora-bg`), **Floating Particles** (`particles`), **Starfield** (`starfield`), **Rain** (`rain`), **Seasonal Overlay** (`weather-fx` — snow, petals, fireflies), **Ambilight** (`ambilight`), **Living Cover** (`cover-motion`), **Lyrics Motion** (`lyrics-motion`), **Theme Fade** (`theme-fade`), **Cursor Glow** (`cursor-glow`), **Ripple** (`ripple`), **Neon Frame** (`neon-frame`), **3D Tilt Cards** (`tilt-cards`), **Butter Smooth Scroll** (`smooth-scroll`), **Night Light** (`night-light`, `Alt+N`).
- **10 extensions** (inspired by Spicetify): **Full App Display** (`Alt+F` — Apple Music-style layout, synced lyrics + a **Lyrics Settings menu**), **Keyboard Shortcuts** (`Space`, `J`/`K`/`L`, `M`, `/`, `?`), **Popup Lyrics** (`Alt+Y`), **Loopy Loop** (`Alt+B`), **Shuffle+** (`Alt+S`), **Bookmark** (`Alt+M`), **Now Playing HUD**, **Playback Speed** (`Alt+V`), **Sleep Timer** (`Alt+T`), **Audio Visualizer** (bars, wave or a ring around the player-bar cover).
- Marketplace-style panel & **Studio** tab inside the app: `Ctrl+Alt+L` (search, filters, background image, accent color, corner radius, font, live custom CSS).
- **Looks** tab: 7 curated scenes (Aurora Dreams, Neon Nights, Midnight Focus…) that switch theme, plugins, settings, accent and background in one click. Every card shows a color preview of its mood, and applying a look cross-fades the app instead of snapping. Save your own look and share it as a compact `LNR1.` code — no account, no server.
- **Pulse** tab: local listening stats (minutes, plays, artists, day streak, 7-day chart, top artists, recent plays) plus beautiful 1080×1350 **PNG share cards** for your stats or the current track. Backup or move your history with **JSON export/import** (`Ctrl+K` → Export/Import listening data). All data stays on the device.
- **Command palette** (`Ctrl+K` / `Ctrl+Shift+P`): fuzzy search across themes, looks, plugins and actions. Plugins can register their own commands through `Linerify.commands.add`.
- **Dev** tab: write, run, edit and export your own plugins live (Windhawk-style), no restart or CLI needed.
- Hot-swappable themes/plugins without restarting the app. Panel and
  Marketplace choices are kept across Reloads, and `linerify apply` syncs
  them into `config.json` before rebuilding.

## Looks and Pulse

A **look** is a snapshot of the theme, enabled mods, their settings, the
Studio accent/radius/font and the custom background. Curated looks live in
`mods/shared/looks.json`, so anyone can add a scene without touching the
runtime. An optional `preview` object (`{"from","to","glow","glow2"}` colors)
gives the card its look; saved looks fall back to a palette derived from their
accent. User looks are stored in `localStorage` (`linerify:looks`) and can be
exported as a share code:

```js
const code = Linerify.looks.code("builtin:neon-nights"); // "LNR1...."
Linerify.looks.import(code);
Linerify.looks.apply("builtin:rainy-day");
```

**Pulse** only records local playback (track, artist, seconds). It never
uploads anything and can be cleared from the panel. Cards are rendered with
Canvas in the renderer and downloaded as PNG:

```js
Linerify.pulse.stats();
Linerify.pulse.download("stats");   // or "now"
Linerify.pulse.export();            // pretty JSON backup string
Linerify.pulse.import(json);        // replaces the local history (validated)
```

Imports are replace-only and every field is validated and clamped (types,
lengths, date ranges, URL schemes), so a hand-edited or hostile file can only
produce sane stats.

## Installation

```powershell
cd C:\Users\abysth\linerify
npm install
node bin/linerify.mjs apply
```

Then close and relaunch Liner.

Optional: `npm link` to use `linerify` from anywhere.

## Commands

| Command | Effect |
| --- | --- |
| `linerify status` | state (version, active engine, theme, plugins, drift) |
| `linerify list` | available themes and plugins |
| `linerify apply` | (re)builds the bundle and activates it |
| `linerify dev` | watches `mods/` and rebuilds (live reload via CDP 9333) |
| `linerify theme <id>` | switch theme + apply |
| `linerify enable <id...>` / `disable <id...>` | enable/disable plugins + apply |
| `linerify new-theme <name>` | theme skeleton |
| `linerify new-plugin <name>` | plugin skeleton |
| `linerify install <id\|url\|folder>` | validate and install a mod (`--index`, `--key`, `--force`) |
| `linerify catalog --index <url>` | list a (signed) marketplace index |
| `linerify restore` | back to the original renderer |
| `linerify doctor` | diagnostics (metadata, code, theme scoping, snippets) |
| `linerify open themes` | open the themes folder |

Panel/Marketplace choices (theme, enabled mods) are stored locally for the
current build and survive **Reload**; any `linerify apply` / `enable` /
`disable` / `theme` command rebuilds the bundle and makes `config.json`
authoritative again.

### Live development

```powershell
# start Liner with --remote-debugging-port=9333 first, or let dev do it
linerify dev --launch
```

Every change in `mods/` triggers a rebuild and a CDP `Page.reload`.
`--no-reload` only rebuilds; `--port 9334` changes the CDP port.

### Installing a mod

```powershell
linerify install .\some-mod-folder
linerify install https://example.com/my-mod/mod.json
linerify catalog --index https://example.com/index.json
linerify install my-plugin --index https://example.com/index.json
```

Metadata, settings and code size are validated before anything is written;
the install is swapped in atomically and refuses to overwrite without
`--force`. A marketplace index may be signed with Ed25519:

```json
{
  "items": [{ "id": "my-plugin", "url": "my-plugin/mod.json", "sha256": "…" }],
  "signature": "base64…"
}
```

Pass the public key with `--key pub.pem` or
`LINERIFY_MARKETPLACE_PUBKEY`. The signature covers the canonical JSON of the
index without its `signature` field; `sha256` covers the downloaded code.

## How it works

1. Reads the active renderer's `dist` (official bundle if present, otherwise
   `dist/` extracted from `app.asar`).
2. Copies it to `%APPDATA%\@liner\client\bundles\linerify-bundle\dist`.
3. Generates `dist/linerify/`: `base.css`, `themes/*.css`, `bundle.js`
   (runtime + concatenated plugins).
4. Injects two CSS links and one `defer` script into `index.html`.
5. Writes `active_bundle.json` (original saved in
   `%APPDATA%\linerify\state-backup.json`).

The renderer loads over `file://`, and the CSP allows same-folder files: no
security bypass needed.

### Liner updates

The Linerify bundle is pinned (`999.0.0`) so official bundles never overwrite
it. After an app update, `linerify status` reports a drift: run
`linerify apply` again to rebuild from the new `dist`.

## Create a theme

`linerify new-theme "My theme"` creates `mods/themes/my-theme/`.

```css
html:root[data-linerify-theme="my-theme"] {
  --bg-canvas: #0b0b12;
  --bg-primary: #101019;
  --text-primary: #f5f5ff;
  --accent-brand: #a78bfa;
  --linerify-accent: #a78bfa;
}
```

Every rule must be prefixed with
`html:root[data-linerify-theme="<id>"]` to stay scoped to the theme.
Useful tokens: `--bg-canvas`, `--bg-primary`, `--bg-surface`, `--bg-elevated`,
`--bg-panel`, `--bg-glass`, `--border-primary`, `--text-primary`,
`--text-secondary`, `--text-tertiary`, `--accent-brand`, `--accent-brand-text`,
`--accent-primary`, `--fill`, `--fill-hover`.

Structural selectors: `.app-shell-enter`, `main`, `aside`,
`[class*="h-[66px]"]` (player bar), `[class*="rounded-panel"]`,
`[role="dialog"]`, `[role="menu"]`.

Then `linerify apply` (or pick the theme in the panel).

## Create a plugin

`linerify new-plugin "My plugin"` creates `mods/plugins/my-plugin/`.
See [docs/PLUGIN_API.md](docs/PLUGIN_API.md).

```js
Linerify.register({
  id: "my-plugin",
  setup(api) {
    api.addStyle(`main { outline: 1px solid red }`);
    api.onTrack((track) => api.log(track?.title));
  },
  teardown() {}
});
```

Enable it with `linerify enable my-plugin` or from the panel.

### From the app (Dev tab)

`Ctrl+Alt+L` → **Dev** → **New**: write the code, click **Save & Run**.
User plugins are stored in `localStorage` (`linerify:user-plugins`), survive
reloads and `linerify apply`, and can be toggled, edited, exported to `.js` or
deleted. The `Plugin API` block lists the available `api.*` helpers.

## Lyrics Settings

The Full App Display (`Alt+F`) has a **gear button** next to Close. It opens a
menu that customizes the lyrics view: font size, line spacing, alignment
(left/center), bold, active-line glow, blur on inactive lines and font family.
The Popup Lyrics window (`Alt+Y`) exposes the same settings. Both use the
runtime's shared LRCLIB cache/loader and stay in sync live; settings persist in
`localStorage` (`linerify:lyrics`).

Uploaded wallpapers are stored as IndexedDB assets (`linerify` / `assets`) so
they do not eat the ~5 MB `localStorage` quota.

## Safety & rollback

- `app.asar` and the install folder are never modified.
- The original `active_bundle.json` is automatically backed up on first `apply`.
- `linerify restore` removes the Linerify bundle and restores the saved state.
- If the renderer breaks: `restore`, then relaunch Liner.

## Structure

```
linerify/
  bin/linerify.mjs        CLI
  src/                    detection, build, injection, commands
  runtime/linerify.js     injected runtime (API, panel, events)
  runtime/base.css        common base layer
  mods/themes/<id>/       theme.json + theme.css
  mods/plugins/<id>/      mod.json + plugin.js
  mods/shared/            shared snippet catalog
  src/cdp.mjs             Chrome DevTools Protocol helper
  tools/cdp.mjs           inspect/screenshot/reload through CDP
  test/                   node --test (metadata, build, installer)
```

Run the checks with:

```powershell
npm test
linerify doctor
```

## Limits

- Windows only for now (Electron/Liner paths).
- The panel is Linerify-specific; it does not integrate into Liner's Settings.
- Plugins depend on Liner's DOM: a big UI redesign may break selectors.
