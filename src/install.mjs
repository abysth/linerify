import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { modsDir } from "./paths.mjs";
import { ID_RE, validateCode, validateMod } from "./validate.mjs";

const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_CODE_BYTES = 1_500_000;

/*
 * Stable JSON serialization used to verify signed marketplace indexes.
 * Sign with: crypto.sign(null, Buffer.from(canonicalJson(indexWithoutSignature)), privateKey)
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return (
      "{" +
      Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}

export function verifyIndex(index, publicKeyPem) {
  if (!index || typeof index !== "object" || Array.isArray(index)) {
    return { ok: false, signed: false, error: "index must be a JSON object" };
  }
  if (!index.signature) return { ok: true, signed: false };
  if (!publicKeyPem) {
    return { ok: false, signed: true, error: "index is signed but no public key was provided" };
  }
  const payload = Object.assign({}, index);
  delete payload.signature;
  try {
    const valid = crypto.verify(
      null,
      Buffer.from(canonicalJson(payload), "utf8"),
      publicKeyPem,
      Buffer.from(String(index.signature), "base64")
    );
    return valid ? { ok: true, signed: true } : { ok: false, signed: true, error: "invalid index signature" };
  } catch (error) {
    return { ok: false, signed: true, error: "signature check failed: " + error.message };
  }
}

export function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export async function readIndex(source, publicKey) {
  const { text, url } = await readText(source, MAX_MANIFEST_BYTES);
  let index;
  try {
    index = JSON.parse(text);
  } catch (error) {
    throw new Error("Invalid index JSON: " + error.message);
  }
  const verified = verifyIndex(index, publicKey);
  if (!verified.ok) throw new Error(verified.error);
  return { index, url, signed: verified.signed };
}

async function readText(source, maxBytes) {
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source, { redirect: "follow" });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${source}`);
    const length = Number(response.headers.get("content-length"));
    if (Number.isFinite(length) && length > maxBytes) throw new Error(`file too large: ${source}`);
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) throw new Error(`file too large: ${source}`);
    return { text, url: response.url || source };
  }
  const text = await fsp.readFile(source, "utf8");
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw new Error(`file too large: ${source}`);
  return { text, url: path.resolve(source) };
}

function isUrl(value) {
  return /^https?:\/\//i.test(value);
}

async function loadManifest(source, options = {}) {
  let location = source;
  if (isUrl(location) && location.endsWith("/")) {
    try {
      location += "mod.json";
      return await loadManifestFile(location, options);
    } catch (error) {
      if (!/HTTP 404/.test(error.message)) throw error;
      return await loadManifestFile(location.replace(/mod\.json$/, "theme.json"), options);
    }
  }
  if (!isUrl(location)) {
    let stat;
    try {
      stat = await fsp.stat(location);
    } catch {
      throw new Error("Source not found: " + location);
    }
    if (stat.isDirectory()) {
      const mod = path.join(location, "mod.json");
      const theme = path.join(location, "theme.json");
      if (fs.existsSync(mod)) location = mod;
      else if (fs.existsSync(theme)) location = theme;
      else throw new Error("No mod.json or theme.json in " + location);
    }
  }
  return loadManifestFile(location, options);
}

async function loadManifestFile(location, options = {}) {
  const { text, url } = await readText(location, MAX_MANIFEST_BYTES);
  let meta;
  try {
    meta = JSON.parse(text);
  } catch (error) {
    throw new Error("Invalid JSON metadata: " + error.message);
  }

  let base;
  let filename;
  if (isUrl(url)) {
    const parsed = new URL(url);
    filename = parsed.pathname.split("/").pop() || "";
    base = new URL(".", url).href;
  } else {
    filename = path.basename(url);
    base = path.dirname(url);
  }

  let type = options.type || null;
  if (!type) {
    if (filename === "theme.json" || meta.kind === "theme") type = "theme";
    else type = "plugin";
  }
  if (!["theme", "plugin"].includes(type)) {
    throw new Error('--type must be "plugin" or "theme"');
  }
  return { meta, base, type, url, filename };
}

function codeLocation(meta, base, type) {
  const codeName = type === "theme" ? "theme.css" : "plugin.js";
  return isUrl(base) ? new URL(codeName, base).href : path.join(base, codeName);
}

function validateSource(meta, type, code, options = {}) {
  const errors = validateMod(meta, {
    id: options.expectedId || undefined,
    kind: type === "theme" ? "theme" : "plugin",
  });
  if (typeof meta.id !== "string" || !ID_RE.test(meta.id)) {
    errors.push("refusing to install a mod without a valid id");
  }
  if (options.expectedId && meta.id !== options.expectedId) {
    errors.push(`manifest id "${meta.id}" does not match index id "${options.expectedId}"`);
  }
  errors.push(...validateCode(type, meta.id, code));
  return errors;
}

function modType(type) {
  return type === "theme" ? "themes" : "plugins";
}

async function resolveIndex(source, options) {
  const { index, url: indexUrl } = await readIndex(options.index, options.publicKey);
  const items = Array.isArray(index.items) ? index.items : Array.isArray(index.mods) ? index.mods : [];
  const item = items.find((entry) => entry && entry.id === source);
  if (!item) throw new Error(`"${source}" is not in the marketplace index`);
  if (typeof item.url !== "string" || !item.url.trim()) {
    throw new Error("index item is missing its url");
  }

  let itemSource = item.url;
  if (isUrl(itemSource)) {
    /* already absolute */
  } else if (isUrl(indexUrl)) {
    itemSource = new URL(itemSource, indexUrl).href;
  } else {
    itemSource = path.resolve(path.dirname(indexUrl), itemSource);
  }

  return {
    item,
    source: itemSource,
    expectedId: item.id,
    expectedSha256: typeof item.sha256 === "string" ? item.sha256.toLowerCase() : null,
  };
}

/*
 * Install from a local folder, a mod.json URL, or an id in a (optionally
 * signed) marketplace index. Files are validated before anything is written,
 * then swapped in atomically so a failed install leaves the old mod intact.
 */
export async function install(source, options = {}) {
  if (typeof source !== "string" || !source.trim()) {
    throw new Error("Usage: linerify install <id|url|folder>");
  }

  let target = source.trim();
  let expectedId = options.expectedId || null;
  let expectedSha256 = null;
  if (options.index) {
    const resolved = await resolveIndex(target, options);
    target = resolved.source;
    expectedId = resolved.expectedId;
    expectedSha256 = resolved.expectedSha256;
  }

  const manifest = await loadManifest(target, options);
  const codeUrl = codeLocation(manifest.meta, manifest.base, manifest.type);
  const { text: code } = await readText(codeUrl, MAX_CODE_BYTES);

  if (expectedSha256 && sha256(code) !== expectedSha256) {
    throw new Error("checksum mismatch: downloaded code does not match the index");
  }

  const errors = validateSource(manifest.meta, manifest.type, code, { expectedId });
  if (errors.length) throw new Error("invalid mod:\n  - " + errors.join("\n  - "));

  const id = manifest.meta.id;
  const root = options.root || modsDir();
  const parent = path.join(root, modType(manifest.type));
  const destination = path.join(parent, id);
  const exists = fs.existsSync(destination);
  if (exists && !options.force) {
    throw new Error(`${id} is already installed (use --force to replace it)`);
  }

  await fsp.mkdir(parent, { recursive: true });
  const staging = path.join(parent, `.install-${id}-${process.pid}-${Date.now()}`);
  const backup = `${destination}.old`;
  const metaName = manifest.type === "theme" ? "theme.json" : "mod.json";
  const codeName = manifest.type === "theme" ? "theme.css" : "plugin.js";

  try {
    await fsp.mkdir(staging, { recursive: true });
    await fsp.writeFile(
      path.join(staging, metaName),
      JSON.stringify(manifest.meta, null, 2) + "\n",
      "utf8"
    );
    await fsp.writeFile(path.join(staging, codeName), code, "utf8");

    await fsp.rm(backup, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
    if (exists) await fsp.rename(destination, backup);
    try {
      await fsp.rename(staging, destination);
    } catch (error) {
      if (fs.existsSync(backup) && !fs.existsSync(destination)) {
        await fsp.rename(backup, destination);
      }
      throw error;
    }
    await fsp.rm(backup, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  } catch (error) {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw error;
  }

  return {
    id,
    type: manifest.type,
    dir: destination,
    replaced: exists,
    signed: !!options.index,
    source: target,
  };
}
