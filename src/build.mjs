import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { runtimeDir } from "./paths.mjs";

export const MARK_START = "<!-- linerify:start -->";
export const MARK_END = "<!-- linerify:end -->";

export function resolveSelection(config, themes, plugins) {
  const enabledFromConfig = Array.isArray(config.enabled)
    ? config.enabled.filter((id) => plugins.some((plugin) => plugin.id === id))
    : plugins.filter((plugin) => plugin.default).map((plugin) => plugin.id);

  const theme = themes.some((item) => item.id === config.theme)
    ? config.theme
    : (themes[0] && themes[0].id) || null;

  return { theme, enabled: enabledFromConfig };
}

function pluginDefaults(plugin) {
  const defaults = {};
  for (const setting of plugin.settings) {
    if (Object.prototype.hasOwnProperty.call(setting, "default")) {
      defaults[setting.key] = setting.default;
    }
  }
  return defaults;
}

export function buildRuntimeConfig({ theme, enabled, themes, plugins, version }) {
  return {
    version,
    theme,
    enabled,
    themes: themes.map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description,
      accent: item.meta.accent !== false,
    })),
    plugins: plugins.map((plugin) => ({
      id: plugin.id,
      name: plugin.name,
      description: plugin.description,
      kind: plugin.kind || "plugin",
      settings: plugin.settings,
      defaults: pluginDefaults(plugin),
    })),
  };
}

export async function writeModFiles(distDir, { config, themes, plugins, version }) {
  const target = path.join(distDir, "linerify");
  await fsp.rm(target, { recursive: true, force: true });
  await fsp.mkdir(path.join(target, "themes"), { recursive: true });

  const baseCss = await fsp.readFile(path.join(runtimeDir(), "base.css"), "utf8");
  await fsp.writeFile(path.join(target, "base.css"), baseCss, "utf8");

  for (const theme of themes) {
    const css = await fsp.readFile(theme.codeFile, "utf8");
    await fsp.writeFile(path.join(target, "themes", `${theme.id}.css`), css, "utf8");
  }

  const runtime = await fsp.readFile(path.join(runtimeDir(), "linerify.js"), "utf8");
  const runtimeConfig = buildRuntimeConfig({ theme: config.theme, enabled: config.enabled, themes, plugins, version });

  const chunks = [];
  chunks.push(`window.__LINERIFY_CONFIG__ = ${JSON.stringify(runtimeConfig, null, 2)};`);
  chunks.push("/* --- runtime --- */");
  chunks.push(runtime);

  for (const plugin of plugins) {
    const code = await fsp.readFile(plugin.codeFile, "utf8");
    chunks.push(`/* --- plugin: ${plugin.id} --- */`);
    chunks.push("(function () {");
    chunks.push("  try {");
    chunks.push(code);
    chunks.push("  } catch (error) { console.error('[Linerify] plugin " + plugin.id + "', error); }");
    chunks.push("})();");
  }

  const bundle = chunks.join("\n");
  await fsp.writeFile(path.join(target, "bundle.js"), bundle, "utf8");

  return { runtimeConfig, bundle };
}

export async function patchIndex(distDir, { theme, enabled, version }) {
  const indexPath = path.join(distDir, "index.html");
  let html = await fsp.readFile(indexPath, "utf8");

  const escapedStart = MARK_START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = MARK_END.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  html = html.replace(new RegExp(`${escapedStart}[\\s\\S]*?${escapedEnd}\\s*`, "g"), "");

  if (!html.includes("</head>")) {
    throw new Error("index.html inattendu: balise </head> absente.");
  }

  const themeHref = theme ? `./linerify/themes/${theme}.css` : "./linerify/base.css";
  const block = [
    MARK_START,
    '<link rel="stylesheet" href="./linerify/base.css" />',
    `<link id="linerify-theme" rel="stylesheet" href="${themeHref}" />`,
    '<script src="./linerify/bundle.js" defer></script>',
    MARK_END,
    "",
  ].join("\n");

  html = html.replace("</head>", `${block}</head>`);
  await fsp.writeFile(indexPath, html, "utf8");

  return crypto
    .createHash("sha256")
    .update(html)
    .update(String(version))
    .update(enabled.join(","))
    .digest("hex");
}
