import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readLooks } from "../src/build.mjs";
import { listMods } from "../src/config.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test("curated looks only reference existing themes, plugins and settings", async () => {
  const looks = await readLooks();
  assert.ok(looks.length >= 6, "expected at least six curated looks");

  const themes = new Set(listMods("themes").map((theme) => theme.id));
  const plugins = new Map(listMods("plugins").map((plugin) => [plugin.id, plugin]));
  const seen = new Set();

  for (const look of looks) {
    assert.equal(seen.has(look.id), false, "duplicate look id " + look.id);
    seen.add(look.id);
    assert.equal(typeof look.name, "string");
    assert.ok(look.name.length > 0);
    assert.ok(themes.has(look.snap.theme), `${look.id}: unknown theme ${look.snap.theme}`);
    assert.equal(look.snap.bg, null, `${look.id}: looks must not embed private backgrounds`);

    for (const id of look.snap.enabled) {
      assert.ok(plugins.has(id), `${look.id}: unknown plugin ${id}`);
    }

    for (const [id, values] of Object.entries(look.snap.options)) {
      assert.ok(look.snap.enabled.includes(id), `${look.id}: options for disabled plugin ${id}`);
      const plugin = plugins.get(id);
      for (const key of Object.keys(values)) {
        assert.ok(
          plugin.settings.some((setting) => setting.key === key),
          `${look.id}: unknown setting ${id}.${key}`
        );
      }
    }
  }
});

test("runtime compiles and exposes the looks, pulse and command APIs", () => {
  const code = fs.readFileSync(path.join(root, "runtime", "linerify.js"), "utf8");
  assert.doesNotThrow(() => new Function(code));
  for (const token of [
    "looks: {",
    "pulse: {",
    "commands: {",
    "openPalette",
    "snapshotLook",
    "applyLook",
    "downloadPulseCard",
  ]) {
    assert.ok(code.includes(token), "runtime is missing " + token);
  }
});
