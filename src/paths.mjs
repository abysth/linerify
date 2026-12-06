import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BUILD_NAME = "linerify-bundle";
export const BUNDLE_VERSION = "999.0.0";

export function localAppData() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
}

export function roamingAppData() {
  return process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
}

export function homeDir() {
  return process.env.LINERIFY_HOME || path.join(roamingAppData(), "linerify");
}

export function projectsDir() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

export function installCandidates() {
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  return [
    path.join(localAppData(), "Programs", "liner"),
    path.join(localAppData(), "Programs", "Liner"),
    path.join(pf, "Liner"),
    path.join(pf86, "Liner"),
  ];
}

export function findInstall() {
  for (const dir of installCandidates()) {
    const asar = path.join(dir, "resources", "app.asar");
    if (fs.existsSync(asar)) {
      return {
        dir,
        asar,
        exe: path.join(dir, "liner.exe"),
        resources: path.join(dir, "resources"),
      };
    }
  }
  return null;
}

export function userDataDir() {
  return path.join(roamingAppData(), "@liner", "client");
}

export function bundlesDir() {
  return path.join(userDataDir(), "bundles");
}

export function activeStatePath() {
  return path.join(userDataDir(), "active_bundle.json");
}

export function buildDir() {
  return path.join(bundlesDir(), BUILD_NAME);
}

export function stateBackupPath() {
  return path.join(homeDir(), "state-backup.json");
}

export function configPath() {
  return path.join(homeDir(), "config.json");
}

export function distCacheDir(version) {
  const safe = String(version || "unknown").replace(/[^0-9A-Za-z._-]/g, "_");
  return path.join(homeDir(), "cache", `dist-${safe}`);
}

export function modsDir() {
  return path.join(projectsDir(), "mods");
}

export function runtimeDir() {
  return path.join(projectsDir(), "runtime");
}
