# API plugin Linerify

Un plugin est un fichier `mods/plugins/<id>/plugin.js` chargé dans le renderer
après le runtime. Il appelle `Linerify.register(...)` au chargement.

```js
Linerify.register({
  id: "mon-plugin",          // identique au dossier / mod.json
  setup(api) { },
  teardown(api) { },
  onSetting(api, key, value) { }
});
```

`setup` est appelé à l'activation, `teardown` à la désactivation, `onSetting`
quand une option change dans le panneau.

## Métadonnées — mod.json

```json
{
  "id": "mon-plugin",
  "name": "Mon plugin",
  "description": "Une ligne affichée dans le panneau",
  "default": false,
  "settings": [
    { "key": "force", "label": "Effet renforcé", "type": "boolean", "default": true }
  ]
}
```

`default` active le plugin au premier lancement. Les valeurs de `settings` sont
persistées dans `localStorage` (`linerify:options`).

## Objet `api`

| Membre | Description |
| --- | --- |
| `api.id` | identifiant du plugin |
| `api.version` | version de Linerify |
| `api.addStyle(css)` | ajoute un `<style>`, retiré au teardown |
| `api.on(event, fn)` | écoute un événement, renvoie un désabonnement |
| `api.onTrack(fn)` | raccourci pour l'événement `track` |
| `api.waitFor(selector, ms?)` | promesse résolue quand l'élément existe |
| `api.q(sel)` / `api.qa(sel)` | querySelector / querySelectorAll |
| `api.track()` | piste courante (MediaSession) |
| `api.settings.get/set/all` | options du plugin |
| `api.log(...)` | log préfixé |

### Événements

- `ready` : runtime initialisé, DOM prêt.
- `track` : `{ title, artist, album, art }` ou `null`. Détecté via
  `navigator.mediaSession.metadata`, donc indépendant du DOM de Liner.
- `theme` : id du thème appliqué.
- `route` : changement de hash.
- `enabled` : `{ id, value }` quand un plugin est activé/désactivé.
- `settings` : `{ id, key, value }`.

## Exemple complet

```js
Linerify.register({
  id: "cover-tint",
  name: "Teinte pochette",

  setup(api) {
    api.addStyle(`
      html { --linerify-backdrop-opacity: .7; }
      #linerify-backdrop { filter: blur(80px) saturate(1.6); }
    `);

    api.onTrack((track) => {
      document.documentElement.dataset.hasArt = track?.art ? "on" : "off";
    });

    api.waitFor("main").then((main) => {
      if (main) main.dataset.plugin = "cover-tint";
    });
  },

  teardown() {
    delete document.documentElement.dataset.hasArt;
  }
});
```

## Bonnes pratiques

- Ne modifie pas la mise en page (display, taille, position) : privilégie
  couleurs, ombres, rayons, filtres et transitions.
- Préfixe tes règles CSS pour éviter les collisions globales.
- Nettoie tout dans `teardown` (styles via `api.addStyle`, éléments créés,
  écouteurs). Les retours de `api.on` et `api.waitFor` sont nettoyés
  automatiquement.
- Les plugins sont concaténés dans un même fichier : évite les variables
  globales (préfixe ou IIFE) et les `import`.
- `fetch` d'images distantes : la CSP autorise `connect-src *`, mais le CORS
  dépend de l'hôte ; prévois toujours un fallback.

## Débogage

Dans Liner : `Ctrl+Shift+I` (DevTools). Le runtime logue `[Linerify] ...` en
cas d'erreur de plugin. Le panneau `Ctrl+Alt+L` indique les plugins actifs.
