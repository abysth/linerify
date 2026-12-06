import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { distCacheDir } from "./paths.mjs";

const require = createRequire(import.meta.url);

let asarModule = null;

function loadAsar() {
  if (!asarModule) {
    try {
      asarModule = require("@electron/asar");
    } catch {
      throw new Error(
        "Dépendance @electron/asar absente. Lance `npm install` dans le dossier linerify."
      );
    }
  }
  return asarModule;
}

export function appVersion(asarPath) {
  try {
    const asar = loadAsar();
    const raw = asar.extractFile(asarPath, "package.json");
    const pkg = JSON.parse(raw.toString("utf8"));
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function normalize(entry) {
  return entry.replace(/\\/g, "/").replace(/^\/+/, "");
}

export async function ensureDistFromAsar(asarPath, version) {
  const target = distCacheDir(version);
  const index = path.join(target, "index.html");
  if (fs.existsSync(index)) return target;

  const asar = loadAsar();
  const entries = asar.listPackage(asarPath).map((entry) => entry.replace(/^[\\/]+/, ""));
  const dirs = new Set();
  for (const entry of entries) {
    const pattern = /[\\/]/g;
    let match;
    while ((match = pattern.exec(entry))) {
      if (match.index > 0) dirs.add(entry.slice(0, match.index));
    }
  }
  const distEntries = entries.filter(
    (entry) =>
      (entry === "dist" || entry.startsWith("dist\\") || entry.startsWith("dist/")) &&
      !dirs.has(entry)
  );

  await fsp.mkdir(target, { recursive: true });

  let files = 0;
  for (const relative of distEntries) {
    const inside = relative.replace(/^dist[\\/]/, "");
    if (!inside) continue;
    const destination = path.join(target, inside);
    let buffer;
    try {
      buffer = asar.extractFile(asarPath, relative);
    } catch (error) {
      throw new Error(`Extraction impossible de ${relative}: ${error.message}`);
    }
    if (!Buffer.isBuffer(buffer)) continue;
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.writeFile(destination, buffer);
    files++;
  }

  if (!fs.existsSync(index)) {
    throw new Error(
      "dist/index.html introuvable dans app.asar. Vérifie l'installation de Liner."
    );
  }
  return target;
}
