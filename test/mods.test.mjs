import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { listMods, themeSwatch } from "../src/config.mjs";
import { validateCode, validateMod } from "../src/validate.mjs";

test("themeSwatch reads CSS variables", () => {
  const css = `
    html:root[data-linerify-theme="demo"] {
      --bg-canvas: #06050c;
      --linerify-accent: #b9a7ff;
      --accent-primary: #ff6fae;
    }
  `;
  assert.deepEqual(themeSwatch({}, css), ["#06050c", "#b9a7ff", "#ff6fae"]);
});

test("themeSwatch lets theme.json override the derived palette", () => {
  assert.deepEqual(themeSwatch({ swatch: ["#000", "#fff"] }, ""), ["#000", "#fff"]);
});

test("every theme is scoped, valid and has a swatch", () => {
  const themes = listMods("themes");
  assert.ok(themes.length >= 16);
  for (const theme of themes) {
    assert.equal(validateMod(JSON.parse(fs.readFileSync(theme.metaFile, "utf8")), {
      id: theme.id,
      kind: "theme",
    }).length, 0);
    const css = fs.readFileSync(theme.codeFile, "utf8");
    assert.deepEqual(validateCode("theme", theme.id, css), []);
    assert.equal(Array.isArray(theme.swatch) && theme.swatch.length, 3);
    assert.equal(path.basename(theme.dir), theme.id);
  }
});

test("every plugin has valid metadata and code", () => {
  const plugins = listMods("plugins");
  assert.ok(plugins.length >= 20);
  const ids = new Set();
  for (const plugin of plugins) {
    assert.equal(ids.has(plugin.id), false, "duplicate id " + plugin.id);
    ids.add(plugin.id);
    const meta = JSON.parse(fs.readFileSync(plugin.metaFile, "utf8"));
    const errors = validateMod(meta, { id: plugin.id, kind: "plugin" });
    assert.deepEqual(errors, [], plugin.id + ": " + errors.join("; "));
    const code = fs.readFileSync(plugin.codeFile, "utf8");
    assert.deepEqual(validateCode("plugin", plugin.id, code), []);
    assert.doesNotThrow(() => new Function(code), plugin.id);
    assert.equal(path.basename(plugin.dir), plugin.id);
  }
});
