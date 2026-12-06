import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { defaultEnabled, listMods, loadConfig, saveConfig } from "./config.mjs";
import { apply, readState, restore, status, isOurs } from "./inject.mjs";
import { bundlesDir, buildDir, homeDir, modsDir } from "./paths.mjs";

const useColor = process.stdout.isTTY && !process.argv.includes("--no-color");
const color = (code) => (text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
const bold = color("1");
const dim = color("2");
const green = color("32");
const red = color("31");
const yellow = color("33");
const cyan = color("36");

function line(text = "") {
  process.stdout.write(text + "\n");
}

function slugify(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function fail(message) {
  line(red("erreur") + " " + message);
  process.exitCode = 1;
}

function activeLabel(active) {
  if (active.kind === "linerify") return green("Linerify");
  if (active.kind === "external") return yellow("bundle officiel");
  return dim("renderer intégré (asar)");
}

function printStatus() {
  const info = status();
  if (!info.install) {
    fail("Liner introuvable (app.asar non trouvé).");
    return;
  }

  line(bold("Liner") + "  " + info.install.dir + dim("  v" + (info.appVersion || "?")));
  line("Moteur  " + activeLabel(info.active) + (info.active.version ? dim("  v" + info.active.version) : ""));
  line("Build   " + (info.installed ? green("présent") : dim("absent")) + (info.installed ? (info.patched ? dim("  patché") : red("  non patché")) : ""));
  line("Thème   " + (info.config.theme || dim("—")));
  const enabled = Array.isArray(info.config.enabled) ? info.config.enabled : defaultEnabled(info.plugins);
  line("Plugins " + (enabled.length ? enabled.join(", ") : dim("aucun")));
  if (info.config.appliedAt) {
    line(dim("Appliqué le " + new Date(info.config.appliedAt).toLocaleString("fr-FR")));
  }
  if (info.drift) {
    line(yellow("Liner a été mis à jour (" + info.appVersion + ") depuis le dernier apply: relance `linerify apply`."));
  }
}

function printList() {
  const themes = listMods("themes");
  const plugins = listMods("plugins");
  const config = loadConfig();
  const enabled = new Set(Array.isArray(config.enabled) ? config.enabled : defaultEnabled(plugins));

  line(bold("Thèmes"));
  if (!themes.length) line(dim("  aucun"));
  for (const theme of themes) {
    const mark = theme.id === config.theme ? cyan("*") : " ";
    line(` ${mark} ${theme.name} ${dim("(" + theme.id + ")")}`);
    if (theme.description) line(`     ${dim(theme.description)}`);
  }

  const extList = plugins.filter((p) => p.kind === "extension");
  const plugList = plugins.filter((p) => p.kind !== "extension");

  line("");
  line(bold("Plugins"));
  if (!plugList.length) line(dim("  aucun"));
  for (const plugin of plugList) {
    const on = enabled.has(plugin.id);
    line(` ${on ? green("[x]") : dim("[ ]")} ${plugin.name} ${dim("(" + plugin.id + ")")}`);
    if (plugin.description) line(`     ${dim(plugin.description)}`);
  }

  line("");
  line(bold("Extensions"));
  if (!extList.length) line(dim("  aucune"));
  for (const ext of extList) {
    const on = enabled.has(ext.id);
    line(` ${on ? green("[x]") : dim("[ ]")} ${ext.name} ${dim("(" + ext.id + ")")}`);
    if (ext.description) line(`     ${dim(ext.description)}`);
  }
}

async function printApply(options) {
  const config = loadConfig();
  if (options.theme) {
    const themes = listMods("themes");
    if (!themes.some((theme) => theme.id === options.theme)) {
      fail(`Thème inconnu: ${options.theme}`);
      return;
    }
    config.theme = options.theme;
    saveConfig(config);
  }

  try {
    const result = await apply();
    line(green("ok") + " bundle généré " + dim(result.dist));
    line("   thème   " + result.config.theme);
    line("   plugins " + (result.config.enabled.length ? result.config.enabled.join(", ") : "aucun"));
    line("");
    line("Ferme puis relance Liner" + dim(" (ou bouton Recharger dans le panneau Ctrl+Alt+L si l'app tourne déjà sous Linerify)."));
  } catch (error) {
    fail(error.message);
  }
}

async function setEnabled(ids, value) {
  const plugins = listMods("plugins");
  const config = loadConfig();
  const enabled = new Set(Array.isArray(config.enabled) ? config.enabled : defaultEnabled(plugins));

  for (const id of ids) {
    if (!plugins.some((plugin) => plugin.id === id)) {
      fail(`Plugin inconnu: ${id}`);
      return;
    }
    if (value) enabled.add(id);
    else enabled.delete(id);
  }

  config.enabled = Array.from(enabled);
  saveConfig(config);
  await printApply({});
}

async function setTheme(id) {
  const themes = listMods("themes");
  if (!themes.some((theme) => theme.id === id)) {
    fail(`Thème inconnu: ${id}`);
    return;
  }
  const config = loadConfig();
  config.theme = id;
  saveConfig(config);
  await printApply({});
}

async function newTheme(name) {
  const id = slugify(name);
  if (!id) return fail("Nom de thème invalide.");
  const dir = path.join(modsDir(), "themes", id);
  if (fs.existsSync(dir)) return fail(`Le thème ${id} existe déjà.`);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, "theme.json"),
    JSON.stringify({ id, name, description: "Mon thème Linerify" }, null, 2) + "\n",
    "utf8"
  );
  await fsp.writeFile(
    path.join(dir, "theme.css"),
    [
      `/* ${name} — toutes les règles sont limitées à ce thème. */`,
      "",
      `html:root[data-linerify-theme="${id}"] {`,
      "  --bg-canvas: #0b0b12;",
      "  --bg-primary: #101019;",
      "  --text-primary: #f5f5ff;",
      "  --accent-brand: #a78bfa;",
      "  --accent-brand-text: #c4b5fd;",
      "  --linerify-accent: #a78bfa;",
      "}",
      "",
      `html:root[data-linerify-theme="${id}"] main {`,
      "  border-radius: 16px !important;",
      "}",
      ""
    ].join("\n"),
    "utf8"
  );
  line(green("ok") + " thème créé " + dim(dir));
  line("Édite theme.css puis lance `linerify apply`.");
}

async function newPlugin(name) {
  const id = slugify(name);
  if (!id) return fail("Nom de plugin invalide.");
  const dir = path.join(modsDir(), "plugins", id);
  if (fs.existsSync(dir)) return fail(`Le plugin ${id} existe déjà.`);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, "mod.json"),
    JSON.stringify({ id, name, description: "Mon plugin Linerify", default: false }, null, 2) + "\n",
    "utf8"
  );
  await fsp.writeFile(
    path.join(dir, "plugin.js"),
    [
      "Linerify.register({",
      `  id: "${id}",`,
      `  name: "${name}",`,
      "",
      "  setup: function (api) {",
      "    api.log('activé');",
      "    // api.addStyle(`...`);",
      "    // api.onTrack(function (track) { ... });",
      "    // api.waitFor('main').then(function (node) { ... });",
      "  },",
      "",
      "  teardown: function () {",
      "    // nettoyage",
      "  }",
      "});",
      ""
    ].join("\n"),
    "utf8"
  );
  line(green("ok") + " plugin créé " + dim(dir));
  line("Lance `linerify enable " + id + "` puis `linerify apply`.");
}

function doctor() {
  const info = status();
  const checks = [];
  checks.push(["Node >= 20", Number(process.versions.node.split(".")[0]) >= 20]);
  checks.push(["Liner installé", !!info.install]);
  if (info.install) {
    checks.push(["app.asar lisible", fs.existsSync(info.install.asar)]);
    checks.push(["package.json lisible", !!info.appVersion]);
  }
  checks.push(["Dossier de données", fs.existsSync(bundlesDir()) || fs.existsSync(homeDir())]);
  checks.push(["Config", fs.existsSync(path.join(homeDir(), "config.json"))]);
  checks.push(["Thèmes", info.themes.length > 0]);
  checks.push(["Plugins", info.plugins.length > 0]);
  if (info.installed) {
    checks.push(["Index patché", info.patched]);
    checks.push(["Bundle actif", isOurs(info.state)]);
  }
  if (info.themes.length) {
    checks.push(["Thème sélectionné existe", info.themes.some((theme) => theme.id === info.config.theme)]);
  }
  if (Array.isArray(info.config.enabled)) {
    checks.push([
      "Plugins activés connus",
      info.config.enabled.every((id) => info.plugins.some((plugin) => plugin.id === id)),
    ]);
  }
  checks.push(["Pas de dérive de version", !info.drift]);

  for (const [label, ok] of checks) {
    line((ok ? green("✓") : red("✗")) + " " + label);
  }
  const failed = checks.filter(([, ok]) => !ok).length;
  line("");
  line(failed ? yellow(failed + " point(s) à corriger.") : green("Tout est en ordre."));
}

function openFolder(target) {
  const dir =
    target === "themes"
      ? path.join(modsDir(), "themes")
      : target === "plugins"
        ? path.join(modsDir(), "plugins")
        : target === "build"
          ? buildDir()
          : homeDir();
  if (!fs.existsSync(dir)) return fail(`Dossier absent: ${dir}`);
  if (process.platform === "win32") {
    spawn("explorer.exe", [dir], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn(process.platform === "darwin" ? "open" : "xdg-open", [dir], { detached: true, stdio: "ignore" }).unref();
  }
  line(green("ok") + " " + dir);
}

function help() {
  line(bold("linerify") + " — thèmes et plugins pour Liner");
  line("");
  line(bold("Commandes"));
  line("  status                  état de l'installation et du moteur");
  line("  list                    thèmes et plugins disponibles");
  line("  apply [--theme <id>]    génère et injecte le bundle");
  line("  restore                 revient au renderer d'origine");
  line("  theme <id>              change de thème (apply inclus)");
  line("  enable <id...>          active des plugins (apply inclus)");
  line("  disable <id...>         désactive des plugins (apply inclus)");
  line("  new-theme <nom>         crée un thème vide");
  line("  new-plugin <nom>        crée un plugin vide");
  line("  doctor                  diagnostics");
  line("  open [themes|plugins|build|home]");
  line("");
  line(dim("Raccourci dans Liner: Ctrl+Alt+L ouvre le panneau Linerify."));
}

export async function run(argv) {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case undefined:
      case "help":
      case "--help":
      case "-h":
        help();
        break;
      case "status":
        printStatus();
        break;
      case "list":
        printList();
        break;
      case "apply": {
        const themeIndex = rest.indexOf("--theme");
        await printApply({ theme: themeIndex >= 0 ? rest[themeIndex + 1] : null });
        break;
      }
      case "restore": {
        const result = await restore();
        line(green("ok") + " renderer d'origine restauré" + (result.restoredBackup ? dim(" (sauvegarde réappliquée)") : ""));
        line("Relance Liner.");
        break;
      }
      case "theme":
        if (!rest[0]) fail("Usage: linerify theme <id>");
        else await setTheme(rest[0]);
        break;
      case "enable":
        if (!rest.length) fail("Usage: linerify enable <id...>");
        else await setEnabled(rest, true);
        break;
      case "disable":
        if (!rest.length) fail("Usage: linerify disable <id...>");
        else await setEnabled(rest, false);
        break;
      case "new-theme":
        await newTheme(rest.join(" ") || "Mon thème");
        break;
      case "new-plugin":
        await newPlugin(rest.join(" ") || "Mon plugin");
        break;
      case "doctor":
        doctor();
        break;
      case "open":
        openFolder(rest[0] || "home");
        break;
      default:
        fail(`Commande inconnue: ${command}`);
        help();
    }
  } catch (error) {
    fail(error.message);
  }
}
