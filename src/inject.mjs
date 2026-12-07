import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import {
  BUNDLE_VERSION,
  activeStatePath,
  buildDir,
  bundlesDir,
  findInstall,
  homeDir,
  stateBackupPath,
  userDataDir,
} from "./paths.mjs";
import { defaultEnabled, listMods, loadConfig, saveConfig } from "./config.mjs";
import { ensureDistFromAsar, appVersion } from "./asar-dist.mjs";
import { MARK_START, patchIndex, resolveSelection, writeModFiles } from "./build.mjs";

const require = createRequire(import.meta.url);
const TOOL_VERSION = require("../package.json").version;

export function readState() {
  try {
    return JSON.parse(fs.readFileSync(activeStatePath(), "utf8"));
  } catch {
    return null;
  }
}

export function isOurs(state) {
  return !!state && (state.linerify === true || state.bundleDir === buildDir());
}

function readBackup() {
  try {
    return JSON.parse(fs.readFileSync(stateBackupPath(), "utf8"));
  } catch {
    return null;
  }
}

function saveBackup(state) {
  if (readBackup()) return;
  if (isOurs(state)) return;
  fs.mkdirSync(homeDir(), { recursive: true });
  const backup = state
    ? { existed: true, content: JSON.stringify(state, null, 2), savedAt: new Date().toISOString() }
    : { existed: false, savedAt: new Date().toISOString() };
  fs.writeFileSync(stateBackupPath(), JSON.stringify(backup, null, 2) + "\n", "utf8");
}

export function status() {
  const install = findInstall();
  const state = readState();
  const config = loadConfig();
  const themes = listMods("themes");
  const plugins = listMods("plugins");

  let version = null;
  if (install) {
    try {
      version = appVersion(install.asar);
    } catch {
      version = null;
    }
  }

  let active = { kind: "builtin", version: null, dir: null };
  if (state && state.bundleDir && fs.existsSync(path.join(state.bundleDir, "dist", "index.html"))) {
    const ours = isOurs(state);
    active = {
      kind: ours ? "linerify" : "external",
      version: state.bundleVersion || null,
      dir: state.bundleDir || null,
    };
  }

  const target = buildDir();
  const index = path.join(target, "dist", "index.html");
  const installed = fs.existsSync(index);
  const patched = installed ? fs.readFileSync(index, "utf8").includes(MARK_START) : false;

  return {
    install,
    appVersion: version,
    state,
    active,
    installed,
    patched,
    config,
    themes,
    plugins,
    drift: !!(config.appliedAppVersion && version && config.appliedAppVersion !== version),
  };
}

async function resolveDistSource(install, version) {
  const state = readState();
  if (state && !isOurs(state) && state.bundleDir) {
    const candidate = path.join(state.bundleDir, "dist");
    if (fs.existsSync(path.join(candidate, "index.html"))) return candidate;
  }
  return ensureDistFromAsar(install.asar, version);
}

export async function apply(options = {}) {
  const install = findInstall();
  if (!install) {
    throw new Error(
      "Liner installation not found. Expected: %LOCALAPPDATA%\\Programs\\liner\\resources\\app.asar"
    );
  }

  const version = appVersion(install.asar);
  const config = loadConfig();
  const themes = listMods("themes");
  const plugins = listMods("plugins");

  if (!themes.length) throw new Error("No themes found in mods/themes.");

  const selection = resolveSelection(config, themes, plugins);
  if (config.enabled === null) config.enabled = defaultEnabled(plugins);
  const nextConfig = Object.assign({}, config, {
    theme: selection.theme,
    enabled: selection.enabled,
    appliedAppVersion: version,
    appliedAt: new Date().toISOString(),
    toolVersion: TOOL_VERSION,
  });

  const sourceDist = await resolveDistSource(install, version);

  await fsp.mkdir(bundlesDir(), { recursive: true });
  const target = buildDir();
  const staging = `${target}.tmp`;

  await fsp.rm(staging, { recursive: true, force: true });
  await fsp.mkdir(staging, { recursive: true });
  await fsp.cp(sourceDist, path.join(staging, "dist"), { recursive: true });

  const distDir = path.join(staging, "dist");
  const { runtimeConfig } = await writeModFiles(distDir, {
    config: nextConfig,
    themes,
    plugins,
    version: TOOL_VERSION,
  });
  runtimeConfig.enabled = selection.enabled;

  const sha256 = await patchIndex(distDir, {
    theme: selection.theme,
    enabled: selection.enabled,
    version: TOOL_VERSION,
  });

  saveBackup(readState());

  /*
   * Swap in two renames and roll back if the second one fails, so a failed
   * apply never leaves the user without a working bundle.
   */
  const previous = `${target}.old`;
  await fsp.rm(previous, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  if (fs.existsSync(target)) await fsp.rename(target, previous);
  try {
    await fsp.rename(staging, target);
  } catch (error) {
    if (fs.existsSync(previous) && !fs.existsSync(target)) {
      await fsp.rename(previous, target);
    }
    throw error;
  }
  await fsp.rm(previous, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });

  const state = {
    bundleVersion: BUNDLE_VERSION,
    bundleDir: target,
    installedAt: new Date().toISOString(),
    sha256,
    minAppVersion: "0.0.0",
    linerify: true,
    theme: selection.theme,
    tool: TOOL_VERSION,
  };

  await fsp.writeFile(activeStatePath(), JSON.stringify(state, null, 2) + "\n", "utf8");
  saveConfig(nextConfig);

  return { install, version, state, config: nextConfig, themes, plugins, dist: path.join(target, "dist") };
}

export async function restore() {
  const backup = readBackup();
  const target = buildDir();
  for (const dir of [target, `${target}.old`, `${target}.tmp`]) {
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }

  const statePath = activeStatePath();
  if (backup) {
    if (backup.existed) fs.writeFileSync(statePath, backup.content, "utf8");
    else {
      try {
        fs.unlinkSync(statePath);
      } catch {
        /* already absent */
      }
    }
    fs.rmSync(stateBackupPath(), { force: true });
  } else {
    const state = readState();
    if (isOurs(state)) {
      try {
        fs.unlinkSync(statePath);
      } catch {
        /* already absent */
      }
    }
  }

  const config = loadConfig();
  config.appliedAppVersion = null;
  config.appliedAt = null;
  saveConfig(config);
  return { restoredBackup: !!backup, statePath };
}

export function requireInstall() {
  const install = findInstall();
  if (!install) throw new Error("Liner installation not found.");
  return install;
}

export { TOOL_VERSION, BUNDLE_VERSION, userDataDir };
