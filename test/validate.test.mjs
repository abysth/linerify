import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { validateCode, validateMod } from "../src/validate.mjs";
import { canonicalJson, install, sha256, verifyIndex } from "../src/install.mjs";

const baseMeta = {
  id: "demo-plugin",
  name: "Demo Plugin",
  kind: "plugin",
  default: false,
  settings: [
    { key: "force", label: "Force", type: "boolean", default: true },
    { key: "level", label: "Level", type: "number", min: 0, max: 10, step: 1, default: 5 },
    {
      key: "mode",
      label: "Mode",
      type: "select",
      options: ["a", { value: "b", label: "B" }],
      default: "a",
    },
  ],
};

const pluginCode = "Linerify.register({ id: 'demo-plugin', setup: function () {} });\n";
const themeCode = 'html:root[data-linerify-theme="demo-theme"] { color: red; }\n';

test("validateMod accepts a complete plugin", () => {
  assert.deepEqual(validateMod(baseMeta, { kind: "plugin" }), []);
});

test("validateMod rejects unsafe ids and bad settings", () => {
  const errors = validateMod(
    {
      id: "../escape",
      name: "",
      settings: [
        { key: "dup", type: "boolean", default: "yes" },
        { key: "dup", type: "select", options: [] },
        { key: "n", type: "number", default: 99, max: 10 },
      ],
    },
    { kind: "plugin" }
  );
  assert.ok(errors.some((error) => error.includes("id must match")));
  assert.ok(errors.some((error) => error.includes("name")));
  assert.ok(errors.some((error) => error.includes("duplicated")));
  assert.ok(errors.some((error) => error.includes("non-empty array")));
  assert.ok(errors.some((error) => error.includes("above max")));
});

test("validateCode enforces the plugin and theme conventions", () => {
  assert.deepEqual(validateCode("plugin", "demo-plugin", pluginCode), []);
  assert.ok(validateCode("plugin", "demo-plugin", "import x from 'y';").length >= 1);
  assert.deepEqual(validateCode("theme", "demo-theme", themeCode), []);
  assert.ok(validateCode("theme", "demo-theme", "body { color: red }").length === 1);
});

test("canonicalJson is key-order independent", () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 4, c: 3 }] }), canonicalJson({ a: [2, { c: 3, d: 4 }], b: 1 }));
});

test("verifyIndex validates an Ed25519 signature", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const index = { items: [{ id: "demo-plugin", url: "./demo/mod.json" }] };
  const signature = crypto
    .sign(null, Buffer.from(canonicalJson(index), "utf8"), privateKey)
    .toString("base64");
  const signed = Object.assign({}, index, { signature });
  const pem = publicKey.export({ type: "spki", format: "pem" });

  assert.equal(verifyIndex(signed, pem).ok, true);
  assert.equal(verifyIndex(signed, null).ok, false);
  assert.equal(verifyIndex(Object.assign({}, signed, { items: [] }), pem).ok, false);
});

async function makePluginSource(root) {
  const source = path.join(root, "demo-plugin");
  await fs.mkdir(source, { recursive: true });
  await fs.writeFile(path.join(source, "mod.json"), JSON.stringify(baseMeta, null, 2));
  await fs.writeFile(path.join(source, "plugin.js"), pluginCode);
  return source;
}

test("install copies a valid local plugin atomically", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "linerify-install-"));
  const source = await makePluginSource(root);
  const modsRoot = path.join(root, "mods");

  const result = await install(source, { root: modsRoot });
  assert.equal(result.id, "demo-plugin");
  assert.equal(result.type, "plugin");
  assert.equal(
    await fs.readFile(path.join(modsRoot, "plugins", "demo-plugin", "plugin.js"), "utf8"),
    pluginCode
  );

  await assert.rejects(() => install(source, { root: modsRoot }), /already installed/);
  const replaced = await install(source, { root: modsRoot, force: true });
  assert.equal(replaced.replaced, true);
});

test("install refuses invalid metadata before writing", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "linerify-install-"));
  const source = path.join(root, "bad");
  await fs.mkdir(source, { recursive: true });
  await fs.writeFile(path.join(source, "mod.json"), JSON.stringify({ id: "../bad", name: "Bad" }));
  await fs.writeFile(path.join(source, "plugin.js"), pluginCode);

  await assert.rejects(() => install(source, { root: path.join(root, "mods") }), /invalid mod/);
  await assert.rejects(() => fs.stat(path.join(root, "mods", "plugins")), /ENOENT/);
});

test("install resolves and checksum-verifies a local index", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "linerify-index-"));
  const source = await makePluginSource(root);
  const code = await fs.readFile(path.join(source, "plugin.js"), "utf8");
  const indexPath = path.join(root, "index.json");
  await fs.writeFile(
    indexPath,
    JSON.stringify(
      {
        items: [
          {
            id: "demo-plugin",
            url: "demo-plugin/mod.json",
            sha256: sha256(code),
          },
        ],
      },
      null,
      2
    )
  );

  const modsRoot = path.join(root, "mods");
  const result = await install("demo-plugin", { index: indexPath, root: modsRoot });
  assert.equal(result.id, "demo-plugin");
  assert.ok(await fs.stat(path.join(modsRoot, "plugins", "demo-plugin", "mod.json")));

  await fs.writeFile(
    indexPath,
    JSON.stringify({
      items: [{ id: "demo-plugin", url: "demo-plugin/mod.json", sha256: "0".repeat(64) }],
    })
  );
  await assert.rejects(
    () => install("demo-plugin", { index: indexPath, root: modsRoot, force: true }),
    /checksum mismatch/
  );
});

test("install supports themes", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "linerify-theme-"));
  const source = path.join(root, "demo-theme");
  await fs.mkdir(source, { recursive: true });
  await fs.writeFile(
    path.join(source, "theme.json"),
    JSON.stringify({ id: "demo-theme", name: "Demo Theme" })
  );
  await fs.writeFile(path.join(source, "theme.css"), themeCode);

  const result = await install(source, { root: path.join(root, "mods") });
  assert.equal(result.type, "theme");
  assert.equal(
    await fs.readFile(path.join(root, "mods", "themes", "demo-theme", "theme.css"), "utf8"),
    themeCode
  );
});
