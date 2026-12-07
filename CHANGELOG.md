# Changelog

## 1.0.0 — 2026-12-07

The "make it yours" release: Linerify becomes a personalization platform on
top of themes and plugins.

### Added

- **Looks**: shareable scenes that bundle a theme, enabled mods, plugin
  settings, Studio accent/radius/font and the custom background. Seven
  curated looks ship in `mods/shared/looks.json`; user looks are saved locally
  and exported as compact `LNR1.` codes.
- **Pulse**: local listening insights — minutes, plays, artists, day streak,
  7-day chart, top artists and recent plays. Includes 1080×1350 PNG share
  cards for stats and now playing, rendered fully offline.
- **Command palette** (`Ctrl+K`, `Ctrl+Shift+P`) with fuzzy search over
  themes, looks, plugins and actions. Plugins can register commands with
  `Linerify.commands.add`.
- **Toast notifications** for look, card and import feedback.
- Public APIs: `Linerify.looks`, `Linerify.pulse`, `Linerify.commands`,
  `Linerify.toast`, `Linerify.studio`.
- Tests for the curated look catalog and the runtime surface.

### Improved

- New **Looks** and **Pulse** tabs, a two-row tab bar, a now-playing strip and
  a command-palette button in the panel header.
- Visualizer gains `bars`, `wave` and `ring` shapes (ring wraps the player-bar
  cover).
- Liquid Glass: softer top edge (no bright seam).
- `linerify list`, tests and docs updated for the new catalog.

### Fixed

- Curated looks are validated against real themes, plugins and setting keys.
- Applying a look restarts only plugins whose settings actually changed.
