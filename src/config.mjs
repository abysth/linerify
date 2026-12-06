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
      throw new Error(`Métadonnées invalides: ${metaFile} (${error.message})`);
    }
    entries.push({
      id: meta.id || name.name,
      name: meta.name || name.name,
      description: meta.description || "",
      kind: meta.kind || "plugin",
      default: meta.default === true,
      settings: Array.isArray(meta.settings) ? meta.settings : [],
      dir,
      codeFile,
      metaFile,
      meta,
    });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

export function defaultEnabled(plugins) {
  return plugins.filter((plugin) => plugin.default).map((plugin) => plugin.id);
}
