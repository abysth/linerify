# Linerify

Thèmes et plugins pour **Liner**, sur le modèle de Spicetify pour Spotify.

Linerify n'altère pas `app.asar` : il construit un bundle de rendu à partir du
`dist` officiel, y injecte un socle CSS + un runtime JS, puis le déclare comme
bundle actif. `linerify restore` remet l'état d'origine.

## Ce que ça donne

- **16 thèmes** (inspirés de Spicetify Marketplace) : **Aurora**, **Noir**, **Synthwave**, **Comfy**, **Fluent**, **Catppuccin Mocha**, **Bloom**, **Lucid**, **Gruvify**, **StarryNight**, **Dribbblish**, **Tokyo Night**, **Dracula**, **Nord**, **Midnight**, **One Dark**.
- **6 plugins** : **Linerify Marketplace** (`Alt+Shift+M` — store 4 onglets Thèmes / Extensions / Snippets CSS / Apps), **Fond pochette** (`cover-backdrop`), **Fond personnalisé** (`custom-background` — image locale, URL ou presets + flou/opacité), **Accent dynamique** (`dynamic-accent`), **Grain** (`grain`), **CSS Snippets** (`css-snippets`).
- **10 extensions** (inspirées de Spicetify) : **Full App Display** (`Alt+F`), **Keyboard Shortcuts** (`Space`, `J`/`K`/`L`, `M`, `/`, `?`), **Popup Lyrics** (`Alt+Y`), **Loopy Loop** (`Alt+B`), **Shuffle+** (`Alt+S`), **Bookmark** (`Alt+M`), **Now Playing HUD**, **Playback Speed** (`Alt+V`), **Sleep Timer** (`Alt+T`), **Audio Visualizer**.
- Panneau façon Marketplace & **Studio** dans l'app : `Ctrl+Alt+L` (recherche, filtres, image de fond, couleur d'accent, arrondis, police, CSS personnalisé en direct).
- Changement de thème/plugins à chaud, sans redémarrer l'app (le panneau écrit dans le build ; « Recharger » recharge le renderer).

## Installation

```powershell
cd C:\Users\abysth\linerify
npm install
node bin/linerify.mjs apply
```

Puis ferme et relance Liner.

Optionnel : `npm link` pour utiliser `linerify` partout.

## Commandes

| Commande | Effet |
| --- | --- |
| `linerify status` | état (version, moteur actif, thème, plugins, dérive) |
| `linerify list` | thèmes et plugins disponibles |
| `linerify apply` | (re)génère le bundle et l'active |
| `linerify theme <id>` | change de thème + apply |
| `linerify enable <id...>` / `disable <id...>` | active/désactive des plugins + apply |
| `linerify new-theme <nom>` | squelette de thème |
| `linerify new-plugin <nom>` | squelette de plugin |
| `linerify restore` | revient au rendu d'origine |
| `linerify doctor` | diagnostics |
| `linerify open themes` | ouvre le dossier des thèmes |

## Comment ça marche

1. Lecture du `dist` du renderer actif (bundle officiel s'il existe, sinon
   extraction de `dist/` depuis `app.asar`).
2. Copie dans `%APPDATA%\@liner\client\bundles\linerify-bundle\dist`.
3. Génération de `dist/linerify/` : `base.css`, `themes/*.css`, `bundle.js`
   (runtime + plugins concaténés).
4. Injection dans `index.html` de deux liens CSS et d'un script `defer`.
5. Écriture de `active_bundle.json` (sauvegarde de l'original dans
   `%APPDATA%\linerify\state-backup.json`).

Le renderer est chargé en `file://`, la CSP autorise les fichiers du même
dossier : aucun contournement de sécurité n'est nécessaire.

### Mises à jour de Liner

Le bundle Linerify est épinglé (`999.0.0`) pour ne pas être écrasé par les
bundles officiels. Après une mise à jour de l'app, `linerify status` signale une
dérive : relance `linerify apply` pour repartir du nouveau `dist`.

## Créer un thème

`linerify new-theme "Mon thème"` crée `mods/themes/mon-theme/`.

```css
html:root[data-linerify-theme="mon-theme"] {
  --bg-canvas: #0b0b12;
  --bg-primary: #101019;
  --text-primary: #f5f5ff;
  --accent-brand: #a78bfa;
  --linerify-accent: #a78bfa;
}
```

Toutes les règles doivent être préfixées par
`html:root[data-linerify-theme="<id>"]` pour rester cantonnées au thème.
Tokens utiles : `--bg-canvas`, `--bg-primary`, `--bg-surface`, `--bg-elevated`,
`--bg-panel`, `--bg-glass`, `--border-primary`, `--text-primary`,
`--text-secondary`, `--text-tertiary`, `--accent-brand`, `--accent-brand-text`,
`--accent-primary`, `--fill`, `--fill-hover`.

Sélecteurs structurants : `.app-shell-enter`, `main`, `aside`,
`[class*="h-[66px]"]` (barre de lecture), `[class*="rounded-panel"]`,
`[role="dialog"]`, `[role="menu"]`.

Puis `linerify apply` (ou sélection dans le panneau).

## Créer un plugin

`linerify new-plugin "Mon plugin"` crée `mods/plugins/mon-plugin/`.
Voir [docs/PLUGIN_API.md](docs/PLUGIN_API.md).

```js
Linerify.register({
  id: "mon-plugin",
  setup(api) {
    api.addStyle(`main { outline: 1px solid red }`);
    api.onTrack((track) => api.log(track?.title));
  },
  teardown() {}
});
```

Activation : `linerify enable mon-plugin` ou panneau.

## Sécurité et retour arrière

- Aucune modification de `app.asar` ni du dossier d'installation.
- Sauvegarde automatique du `active_bundle.json` d'origine au premier `apply`.
- `linerify restore` supprime le bundle Linerify et restaure l'état sauvegardé.
- En cas de renderer cassé : `restore` puis relance Liner.

## Structure

```
linerify/
  bin/linerify.mjs        CLI
  src/                    détection, build, injection, commandes
  runtime/linerify.js     runtime injecté (API, panneau, événements)
  runtime/base.css        socle commun
  mods/themes/<id>/       theme.json + theme.css
  mods/plugins/<id>/      mod.json + plugin.js
  tools/cdp-check.mjs     vérification via Chrome DevTools Protocol
```

## Limites

- Windows uniquement pour l'instant (chemins Electron/Liner).
- Le panneau est propre à Linerify, il ne s'intègre pas au menu Réglages.
- Les plugins dépendent du DOM de Liner : une grosse refonte de l'UI peut
  casser des sélecteurs.
