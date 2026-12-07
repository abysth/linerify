import fs from "node:fs";
import path from "node:path";
import { configPath, homeDir, modsDir } from "./paths.mjs";

export const DEFAULT_CONFIG = {
  theme: "aurora",
  enabled: null,
  appliedAppVersion: null,
  appliedAt: null,
  toolVersion: null,
};

export function loadConfig() {
  try {
    const raw = fs.readFileSync(configPath(), "utf8");
    return Object.assign({}, DEFAULT_CONFIG, JSON.parse(raw));
  } catch {
    return Object.assign({}, DEFAULT_CONFIG);
  }
}

export function saveConfig(config) {
  fs.mkdirSync(homeDir(), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2) + "\n", "utf8");
}

export function listMods(type) {
  const root = path.join(modsDir(), type);
  if (!fs.existsSync(root)) return [];
  const entries = [];
  for (const name of fs.readdirSync(root, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const dir = path.join(root, name.name);
    const metaFile = path.join(dir, type === "themes" ? "theme.json" : "mod.json");
    const codeFile = path.join(dir, type === "themes" ? "theme.css" : "plugin.js");
    if (!fs.existsSync(metaFile) || !fs.existsSync(codeFile)) continue;
    let meta;
    try {
      meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
    } catch (error) {
      throw new Error(`Invalid metadata: ${metaFile} (${error.message})`);
    }
    let swatch = null;
    if (type === "themes") {
      let css = "";
      try {
        css = fs.readFileSync(codeFile, "utf8");
      } catch {
        /* unreadable theme, doctor reports it */
      }
      swatch = themeSwatch(meta, css);
    }
    entries.push({
      id: meta.id || name.name,
      name: meta.name || name.name,
      description: meta.description || "",
      kind: meta.kind || "plugin",
      default: meta.default === true,
      settings: Array.isArray(meta.settings) ? meta.settings : [],
      swatch,
      dir,
      codeFile,
      metaFile,
      meta,
    });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

function cssVariable(css, name) {
  const match = String(css).match(new RegExp(`--${name}\\s*:\\s*([^;]+);`));
  return match ? match[1].trim() : "";
}

/*
 * A 3-color preview derived from the theme CSS itself, so the marketplace
 * never needs a hand-maintained palette. theme.json may override it.
 */
export function themeSwatch(meta, css) {
  if (Array.isArray(meta && meta.swatch) && meta.swatch.length >= 2) {
    return meta.swatch.slice(0, 3).map(String);
  }
  const bg = cssVariable(css, "bg-canvas") || cssVariable(css, "bg-primary");
  const accent = cssVariable(css, "linerify-accent") || cssVariable(css, "accent-brand");
  const secondary = cssVariable(css, "accent-primary") || cssVariable(css, "accent-brand") || accent;
  return [bg || "#121218", accent || "#a78bfa", secondary || "#38bdf8"];
}

export function defaultEnabled(plugins) {
  return plugins.filter((plugin) => plugin.default).map((plugin) => plugin.id);
}
