import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  buildRuntimeConfig,
  patchIndex,
  readSnippets,
  resolveSelection,
  writeModFiles,
} from "../src/build.mjs";

const themeCss = 'html:root[data-linerify-theme="demo"] { --bg-canvas: #010203; }\n';
const pluginJs = "Linerify.register({ id: 'demo-plugin', setup: function () {} });\n";

function themeEntry() {
  return {
    id: "demo",
    name: "Demo",
    description: "Demo theme",
    meta: {},
    swatch: ["#010203", "#a78bfa", "#38bdf8"],
  };
}

function pluginEntry(codeFile) {
  return {
    id: "demo-plugin",
    name: "Demo Plugin",
    description: "Demo plugin",
    kind: "plugin",
    settings: [
      { key: "force", type: "boolean", default: true },
      { key: "level", type: "number", default: 3 },
    ],
    codeFile,
  };
}

test("resolveSelection filters unknown ids and falls back to the first theme", () => {
  const themes = [{ id: "a" }, { id: "b" }];
  const plugins = [{ id: "p1", default: true }, { id: "p2", default: false }];
  assert.deepEqual(resolveSelection({ theme: "nope", enabled: ["p2", "ghost"] }, themes, plugins), {
    theme: "a",
    enabled: ["p2"],
  });
  assert.deepEqual(resolveSelection({ theme: "b", enabled: null }, themes, plugins), {
    theme: "b",
    enabled: ["p1"],
  });
});

test("buildRuntimeConfig embeds swatches, settings and snippets", async () => {
  const snippets = await readSnippets();
  assert.ok(snippets.length >= 10);
  assert.ok(snippets.some((item) => item.id === "hide-scrollbars"));

  const config = buildRuntimeConfig({
    theme: "demo",
    enabled: ["demo-plugin"],
    themes: [themeEntry()],
    plugins: [pluginEntry("plugin.js")],
    snippets,
    version: "1.2.3",
    buildId: "build-1",
  });

  assert.equal(config.buildId, "build-1");
  assert.deepEqual(config.themes[0].swatch, ["#010203", "#a78bfa", "#38bdf8"]);
  assert.equal(config.snippets.length, snippets.length);
  assert.deepEqual(config.plugins[0].defaults, { force: true, level: 3 });
});

test("writeModFiles writes a runnable bundle and scoped theme CSS", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "linerify-build-"));
  const themeDir = path.join(root, "theme");
  await fs.mkdir(themeDir, { recursive: true });
  const themeFile = path.join(themeDir, "theme.css");
  const pluginFile = path.join(themeDir, "plugin.js");
  await fs.writeFile(themeFile, themeCss);
  await fs.writeFile(pluginFile, pluginJs);

  const theme = Object.assign(themeEntry(), { codeFile: themeFile });
  const plugin = pluginEntry(pluginFile);
  const dist = path.join(root, "dist");
  await fs.mkdir(dist, { recursive: true });

  const { runtimeConfig, bundle } = await writeModFiles(dist, {
    config: { theme: "demo", enabled: ["demo-plugin"] },
    themes: [theme],
    plugins: [plugin],
    version: "1.2.3",
  });

  assert.equal(runtimeConfig.theme, "demo");
  assert.match(bundle, /window\.__LINERIFY_CONFIG__/);
  assert.match(bundle, /plugin: demo-plugin/);
  assert.match(bundle, /Linerify\.register/);
  assert.equal(
    await fs.readFile(path.join(dist, "linerify", "themes", "demo.css"), "utf8"),
    themeCss
  );
});

test("patchIndex is idempotent", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "linerify-index-"));
  const index = path.join(root, "index.html");
  await fs.writeFile(index, "<html><head><title>x</title></head><body></body></html>");

  const first = await patchIndex(root, { theme: "demo", enabled: ["a", "b"], version: "1" });
  const second = await patchIndex(root, { theme: "demo", enabled: ["a", "b"], version: "1" });
  const html = await fs.readFile(index, "utf8");

  assert.equal(first, second);
  assert.equal(html.match(/<!-- linerify:start -->/g).length, 1);
  assert.match(html, /linerify\/themes\/demo\.css/);
  assert.match(html, /linerify\/bundle\.js/);
});

test("patchIndex refuses an unexpected index.html", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "linerify-index-"));
  await fs.writeFile(path.join(root, "index.html"), "<html><body>no head</body></html>");
  await assert.rejects(
    () => patchIndex(root, { theme: "demo", enabled: [], version: "1" }),
    /<\/head>/
  );
});
