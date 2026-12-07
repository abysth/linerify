import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { defaultEnabled, listMods, loadConfig, saveConfig } from "./config.mjs";
import { apply, restore, status, isOurs, TOOL_VERSION } from "./inject.mjs";
import { dev } from "./dev.mjs";
import { install, readIndex } from "./install.mjs";
import { reloadLiner, readRuntimeSelection } from "./cdp.mjs";
import { readLooks } from "./build.mjs";
import { validateCode, validateMod } from "./validate.mjs";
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

// Writing into a closed pipe (`linerify status | head`) must not crash.
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
});

function slugify(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function fail(message) {
  line(red("error") + " " + message);
  process.exitCode = 1;
}

function activeLabel(active) {
  if (active.kind === "linerify") return green("Linerify");
  if (active.kind === "external") return yellow("official bundle");
  return dim("built-in renderer (asar)");
}

function printStatus() {
  const info = status();
  if (!info.install) {
    fail("Liner not found (app.asar not found).");
    return;
  }

  line(bold("Liner") + "  " + info.install.dir + dim("  v" + (info.appVersion || "?")));
  line("Engine  " + activeLabel(info.active) + (info.active.version ? dim("  v" + info.active.version) : ""));
  line("Build   " + (info.installed ? green("present") : dim("absent")) + (info.installed ? (info.patched ? dim("  patched") : red("  not patched")) : ""));
  line("Theme   " + (info.config.theme || dim("—")));
  const enabled = Array.isArray(info.config.enabled) ? info.config.enabled : defaultEnabled(info.plugins);
  line("Plugins " + (enabled.length ? enabled.join(", ") : dim("none")));
  if (info.config.appliedAt) {
    line(dim("Applied on " + new Date(info.config.appliedAt).toLocaleString("en-GB")));
  }
  if (info.drift) {
    line(yellow("Liner was updated (" + info.appVersion + ") since the last apply: run `linerify apply` again."));
  }
}

function printList() {
  const themes = listMods("themes");
  const plugins = listMods("plugins");
  const config = loadConfig();
  const enabled = new Set(Array.isArray(config.enabled) ? config.enabled : defaultEnabled(plugins));

  line(bold("Themes"));
  if (!themes.length) line(dim("  none"));
  for (const theme of themes) {
    const mark = theme.id === config.theme ? cyan("*") : " ";
    line(` ${mark} ${theme.name} ${dim("(" + theme.id + ")")}`);
    if (theme.description) line(`     ${dim(theme.description)}`);
  }

  const extList = plugins.filter((p) => p.kind === "extension");
  const plugList = plugins.filter((p) => p.kind !== "extension");

  line("");
  line(bold("Plugins"));
  if (!plugList.length) line(dim("  none"));
  for (const plugin of plugList) {
    const on = enabled.has(plugin.id);
    line(` ${on ? green("[x]") : dim("[ ]")} ${plugin.name} ${dim("(" + plugin.id + ")")}`);
    if (plugin.description) line(`     ${dim(plugin.description)}`);
  }

  line("");
  line(bold("Extensions"));
  if (!extList.length) line(dim("  none"));
  for (const ext of extList) {
    const on = enabled.has(ext.id);
    line(` ${on ? green("[x]") : dim("[ ]")} ${ext.name} ${dim("(" + ext.id + ")")}`);
    if (ext.description) line(`     ${dim(ext.description)}`);
  }
}

async function hotReload() {
  try {
    await reloadLiner(9333);
    line(dim("   Liner reloaded automatically."));
  } catch {
    /* Liner is not running with --remote-debugging-port=9333. */
  }
}

async function printApply(options) {
  let config = loadConfig();
  if (options.theme) {
    const themes = listMods("themes");
    if (!themes.some((theme) => theme.id === options.theme)) {
      fail(`Unknown theme: ${options.theme}`);
      return;
    }
    config.theme = options.theme;
    saveConfig(config);
  }

  /*
   * A plain `apply` (rebuild after editing files) keeps what the user picked
   * in the live panel. Explicit `theme` / `enable` / `disable` commands win.
   */
  if (options.sync) {
    try {
      const runtime = await readRuntimeSelection();
      const themes = listMods("themes");
      const plugins = listMods("plugins");
      if (runtime && runtime.theme && themes.some((theme) => theme.id === runtime.theme)) {
        config.theme = runtime.theme;
      }
      if (runtime && Array.isArray(runtime.enabled)) {
        config.enabled = runtime.enabled.filter((id) => plugins.some((plugin) => plugin.id === id));
      }
      saveConfig(config);
    } catch {
      /* Liner is not running with CDP: keep config.json as-is. */
    }
  }

  try {
    const result = await apply();
    line(green("ok") + " bundle generated " + dim(result.dist));
    line("   theme   " + result.config.theme);
    line("   plugins " + (result.config.enabled.length ? result.config.enabled.join(", ") : "none"));
    line("");
    await hotReload();
    line("Relaunch Liner" + dim(" or click Reload in the Ctrl+Alt+L panel."));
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
      fail(`Unknown plugin: ${id}`);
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
    fail(`Unknown theme: ${id}`);
    return;
  }
  const config = loadConfig();
  config.theme = id;
  saveConfig(config);
  await printApply({});
}

async function newTheme(name) {
  const id = slugify(name);
  if (!id) return fail("Invalid theme name.");
  const dir = path.join(modsDir(), "themes", id);
  if (fs.existsSync(dir)) return fail(`Theme ${id} already exists.`);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, "theme.json"),
    JSON.stringify({ id, name, description: "My Linerify theme" }, null, 2) + "\n",
    "utf8"
  );
  await fsp.writeFile(
    path.join(dir, "theme.css"),
    [
      `/* ${name} — every rule is scoped to this theme. */`,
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
  line(green("ok") + " theme created " + dim(dir));
  line("Edit theme.css then run `linerify apply`.");
}

async function newPlugin(name) {
  const id = slugify(name);
  if (!id) return fail("Invalid plugin name.");
  const dir = path.join(modsDir(), "plugins", id);
  if (fs.existsSync(dir)) return fail(`Plugin ${id} already exists.`);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, "mod.json"),
    JSON.stringify({ id, name, description: "My Linerify plugin", default: false }, null, 2) + "\n",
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
      "    api.log('enabled');",
      "    // api.addStyle(`...`);",
      "    // api.onTrack(function (track) { ... });",
      "    // api.waitFor('main').then(function (node) { ... });",
      "  },",
      "",
      "  teardown: function () {",
      "    // cleanup",
      "  }",
      "});",
      ""
    ].join("\n"),
    "utf8"
  );
  line(green("ok") + " plugin created " + dim(dir));
  line("Run `linerify enable " + id + "` then `linerify apply`.");
}

function modIssues(info) {
  const issues = [];
  const seen = new Map();
  for (const mod of [...info.themes, ...info.plugins]) {
    const kind = info.themes.includes(mod) ? "theme" : "plugin";
    if (seen.has(mod.id)) issues.push(`${mod.id}: duplicate id`);
    seen.set(mod.id, true);

    let meta;
    try {
      meta = JSON.parse(fs.readFileSync(mod.metaFile, "utf8"));
    } catch (error) {
      issues.push(`${mod.id}: unreadable metadata (${error.message})`);
      continue;
    }
    let code = "";
    try {
      code = fs.readFileSync(mod.codeFile, "utf8");
    } catch (error) {
      issues.push(`${mod.id}: unreadable code (${error.message})`);
      continue;
    }

    const errors = validateMod(meta, { id: mod.id, kind }).concat(validateCode(kind, mod.id, code));
    if (kind === "plugin") {
      try {
        new Function(code);
      } catch (error) {
        errors.push("syntax error: " + error.message);
      }
    }
    if (errors.length) issues.push(`${mod.id}: ${errors[0]}`);
  }
  return issues;
}

function doctor() {
  const info = status();
  const checks = [];
  const notes = [];
  checks.push(["Node >= 20", Number(process.versions.node.split(".")[0]) >= 20]);
  checks.push(["Liner installed", !!info.install]);
  if (info.install) {
    checks.push(["app.asar readable", fs.existsSync(info.install.asar)]);
    checks.push(["package.json readable", !!info.appVersion]);
  }
  checks.push(["Data folder", fs.existsSync(bundlesDir()) || fs.existsSync(homeDir())]);
  checks.push(["Config", fs.existsSync(path.join(homeDir(), "config.json"))]);
  checks.push(["Themes", info.themes.length > 0]);
  checks.push(["Plugins", info.plugins.length > 0]);
  if (info.installed) {
    checks.push(["Index patched", info.patched]);
    checks.push(["Active bundle", isOurs(info.state)]);
  }
  if (info.themes.length) {
    checks.push(["Selected theme exists", info.themes.some((theme) => theme.id === info.config.theme)]);
  }
  if (Array.isArray(info.config.enabled)) {
    checks.push([
      "Enabled plugins known",
      info.config.enabled.every((id) => info.plugins.some((plugin) => plugin.id === id)),
    ]);
  }
  checks.push(["No version drift", !info.drift]);

  const issues = modIssues(info);
  checks.push(["Mod metadata & code valid", issues.length === 0]);
  for (const issue of issues.slice(0, 8)) notes.push(issue);

  let snippetsOk = false;
  try {
    const snippets = JSON.parse(fs.readFileSync(path.join(modsDir(), "shared", "snippets.json"), "utf8"));
    snippetsOk =
      Array.isArray(snippets) &&
      snippets.length > 0 &&
      snippets.every((item) => item && typeof item.id === "string" && typeof item.css === "string");
  } catch {
    snippetsOk = false;
  }
  checks.push(["Snippet catalog", snippetsOk]);

  const unscoped = info.themes.filter((theme) => {
    try {
      return !fs.readFileSync(theme.codeFile, "utf8").includes(`data-linerify-theme="${theme.id}"`);
    } catch {
      return true;
    }
  });
  checks.push(["Theme CSS scoped", unscoped.length === 0]);
  if (unscoped.length) notes.push("Unscoped theme CSS: " + unscoped.map((theme) => theme.id).join(", "));

  const mismatched = [...info.themes, ...info.plugins].filter((mod) => path.basename(mod.dir) !== mod.id);
  checks.push(["Folders match mod ids", mismatched.length === 0]);
  if (mismatched.length) notes.push("Folder/id mismatch: " + mismatched.map((mod) => path.basename(mod.dir) + " -> " + mod.id).join(", "));

  for (const [label, ok] of checks) {
    line((ok ? green("✓") : red("✗")) + " " + label);
  }
  for (const note of notes) line(dim("  " + note));
  const failed = checks.filter(([, ok]) => !ok).length;
  line("");
  line(failed ? yellow(failed + " item(s) to fix.") : green("All good."));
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
  if (!fs.existsSync(dir)) return fail(`Folder missing: ${dir}`);
  if (process.platform === "win32") {
    spawn("explorer.exe", [dir], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn(process.platform === "darwin" ? "open" : "xdg-open", [dir], { detached: true, stdio: "ignore" }).unref();
  }
  line(green("ok") + " " + dir);
}

function publicKey(value) {
  const key = value || process.env.LINERIFY_MARKETPLACE_PUBKEY || null;
  if (!key) return null;
  try {
    if (fs.existsSync(key)) return fs.readFileSync(key, "utf8");
  } catch {
    /* not a path */
  }
  return key;
}

async function installMod(args) {
  const positional = [];
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--index") options.index = args[++index];
    else if (arg === "--key") options.publicKey = args[++index];
    else if (arg === "--type") options.type = args[++index];
    else if (arg === "--force") options.force = true;
    else if (arg.startsWith("-")) return fail(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  if (!positional.length) {
    return fail("Usage: linerify install <id|url|folder> [--index <url>] [--key <pem>] [--force]");
  }

  try {
    const result = await install(
      positional[0],
      Object.assign({}, options, { publicKey: publicKey(options.publicKey) })
    );
    line(green("ok") + ` installed ${result.id} ` + dim(`(${result.type}${result.replaced ? ", replaced" : ""})`));
    line("   " + result.dir);
    line(
      result.type === "theme"
        ? `   Activate with: linerify theme ${result.id}`
        : `   Activate with: linerify enable ${result.id}`
    );
  } catch (error) {
    fail(error.message);
  }
}

async function printCatalog(args) {
  const positional = [];
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--index") options.index = args[++index];
    else if (arg === "--key") options.publicKey = args[++index];
    else if (arg.startsWith("-")) return fail(`Unknown option: ${arg}`);
    else positional.push(arg);
  }
  const source = options.index || process.env.LINERIFY_MARKETPLACE_INDEX;
  if (!source) return fail("Usage: linerify catalog --index <url> [query] [--key <pem>]");

  try {
    const { index, signed } = await readIndex(source, publicKey(options.publicKey));
    const items = Array.isArray(index.items) ? index.items : Array.isArray(index.mods) ? index.mods : [];
    const query = positional.join(" ").trim().toLowerCase();
    const hits = items.filter(
      (item) =>
        item &&
        (!query ||
          `${item.id} ${item.name || ""} ${item.description || ""}`.toLowerCase().includes(query))
    );
    line(bold("Catalog") + " " + dim(source) + (signed ? green("  signed") : dim("  unsigned")));
    if (!hits.length) line(dim("  no match"));
    for (const item of hits) {
      line(` ${item.id} ${dim("(" + (item.kind || "plugin") + ")")} ${item.name || ""}`);
      if (item.description) line("   " + dim(item.description));
    }
    line("");
    line(dim("Install with: linerify install <id> --index " + source));
  } catch (error) {
    fail(error.message);
  }
}

function help() {
  line(bold("linerify") + " — themes and plugins for Liner");
  line("");
  line(bold("Commands"));
  line("  status                  installation and engine state");
  line("  list                    available themes and plugins");
  line("  apply [--theme <id>]    build and inject the bundle");
  line("  dev [--port 9333]       watch mods, rebuild and reload Liner");
  line("  restore                 restore the original renderer");
  line("  theme <id>              switch theme (apply included)");
  line("  enable <id...>          enable plugins (apply included)");
  line("  disable <id...>         disable plugins (apply included)");
  line("  new-theme <name>        create an empty theme");
  line("  new-plugin <name>       create an empty plugin");
  line("  install <id|url|dir>    install a validated mod (--index, --key, --force)");
  line("  catalog --index <url>   list a (signed) marketplace index");
  line("  doctor                  diagnostics");
  line("  open [themes|plugins|build|home]");
  line("");
  line(dim("Shortcut in Liner: Ctrl+Alt+L opens the Linerify panel."));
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
      case "--version":
      case "-v":
        line(TOOL_VERSION);
        break;
      case "status":
        printStatus();
        break;
      case "list":
        printList();
        break;
      case "apply": {
        const themeIndex = rest.indexOf("--theme");
        await printApply({
          theme: themeIndex >= 0 ? rest[themeIndex + 1] : null,
          sync: themeIndex < 0,
        });
        break;
      }
      case "dev": {
        const portIndex = rest.indexOf("--port");
        await dev({
          port: portIndex >= 0 ? Number(rest[portIndex + 1]) || 9333 : 9333,
          reload: !rest.includes("--no-reload"),
          launch: rest.includes("--launch"),
          once: rest.includes("--once"),
        });
        break;
      }
      case "restore": {
        const result = await restore();
        line(green("ok") + " original renderer restored" + (result.restoredBackup ? dim(" (backup reapplied)") : ""));
        line("Relaunch Liner.");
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
        await newTheme(rest.join(" ") || "My theme");
        break;
      case "new-plugin":
        await newPlugin(rest.join(" ") || "My plugin");
        break;
      case "install":
        await installMod(rest);
        break;
      case "catalog":
        await printCatalog(rest);
        break;
      case "doctor":
        doctor();
        break;
      case "open":
        openFolder(rest[0] || "home");
        break;
      default:
        fail(`Unknown command: ${command}`);
        help();
    }
  } catch (error) {
    fail(error.message);
  }
}
