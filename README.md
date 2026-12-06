# Linerify

Themes, extensions and plugins for **Liner**, modeled after Spicetify for Spotify.

Linerify never touches `app.asar`: it builds a renderer bundle from the official
`dist`, injects a CSS base + JS runtime into it, then registers it as the active
bundle. `linerify restore` brings back the original state.

## What you get

- **16 themes** (inspired by the Spicetify Marketplace): **Aurora**, **Noir**, **Synthwave**, **Comfy**, **Fluent**, **Catppuccin Mocha**, **Bloom**, **Lucid**, **Gruvify**, **StarryNight**, **Dribbblish**, **Tokyo Night**, **Dracula**, **Nord**, **Midnight**, **One Dark**.
- **13 plugins**: **Linerify Marketplace** (`Alt+Shift+M` — 4-tab store: Themes / Extensions / CSS Snippets / Apps & Plugins), **Cover Backdrop** (`cover-backdrop`), **Custom Background** (`custom-background` — local image, URL or presets + blur/opacity/vignette), **Dynamic Accent** (`dynamic-accent`), **Grain** (`grain`), **CSS Snippets** (`css-snippets`), **Neon Glow** (`glow-neon`), **Glassmorphism** (`glassmorphism`), **Aurora Background** (`aurora-bg`), **Floating Particles** (`particles`), **3D Tilt Cards** (`tilt-cards`), **Butter Smooth Scroll** (`smooth-scroll`), **Night Light** (`night-light`, `Alt+N`).
- **10 extensions** (inspired by Spicetify): **Full App Display** (`Alt+F` — Apple Music-style layout, synced lyrics + a **Lyrics Settings menu**), **Keyboard Shortcuts** (`Space`, `J`/`K`/`L`, `M`, `/`, `?`), **Popup Lyrics** (`Alt+Y`), **Loopy Loop** (`Alt+B`), **Shuffle+** (`Alt+S`), **Bookmark** (`Alt+M`), **Now Playing HUD**, **Playback Speed** (`Alt+V`), **Sleep Timer** (`Alt+T`), **Audio Visualizer**.
- Marketplace-style panel & **Studio** tab inside the app: `Ctrl+Alt+L` (search, filters, background image, accent color, corner radius, font, live custom CSS).
- Hot-swappable themes/plugins without restarting the app (the panel writes to the build; "Reload" refreshes the renderer).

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
| `linerify theme <id>` | switch theme + apply |
| `linerify enable <id...>` / `disable <id...>` | enable/disable plugins + apply |
| `linerify new-theme <name>` | theme skeleton |
| `linerify new-plugin <name>` | plugin skeleton |
| `linerify restore` | back to the original renderer |
| `linerify doctor` | diagnostics |
| `linerify open themes` | open the themes folder |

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

## Lyrics Settings

The Full App Display (`Alt+F`) has a **gear button** next to Close. It opens a
menu that customizes the lyrics view: font size, line spacing, alignment
(left/center), bold, active-line glow, blur on inactive lines and font family.
Settings persist in `localStorage` (`linerify:lyrics`) and are shared with the
Popup Lyrics window.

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
  tools/cdp-check.mjs     checks through the Chrome DevTools Protocol
```

## Limits

- Windows only for now (Electron/Liner paths).
- The panel is Linerify-specific; it does not integrate into Liner's Settings.
- Plugins depend on Liner's DOM: a big UI redesign may break selectors.
