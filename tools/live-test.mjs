import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

const OUTDIR = "C:/temp/linerify-live";
const CONFIG = path.join(process.env.APPDATA, "linerify", "config.json");
const ORIGINAL = path.join(OUTDIR, "original-config.json");
const REPO = process.cwd();
const LINER = path.join(process.env.LOCALAPPDATA, "Programs", "liner", "liner.exe");
const PORT = 9333;

const ids = process.argv.slice(2);
if (!ids.length) { console.error("usage: node tools/live-test.mjs <pluginId...>"); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

fs.mkdirSync(OUTDIR, { recursive: true });
if (!fs.existsSync(ORIGINAL)) {
  fs.copyFileSync(CONFIG, ORIGINAL);
  log("saved original config ->", ORIGINAL);
}

function killLiner() {
  try { execFileSync("taskkill", ["/F", "/IM", "liner.exe", "/T"], { stdio: "ignore" }); } catch {}
  return sleep(1200);
}

async function cdpReady(timeoutMs = 25000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = targets.find((t) => t.type === "page" && t.url.includes("index.html")) || targets.find((t) => t.type === "page");
      if (page) return page;
    } catch {}
    await sleep(400);
  }
  return null;
}

async function runTest(id) {
  const rec = { id, ok: false, state: null, exceptions: [], console: [], logs: [], shots: [] };
  await killLiner();
  const cfg = JSON.parse(fs.readFileSync(ORIGINAL, "utf8"));
  cfg.enabled = [id];
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + "\n");
  const apply = execFileSync(process.execPath, ["bin/linerify.mjs", "apply"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  rec.applyTail = String(apply || "").split(/\r?\n/).filter(Boolean).slice(-1).join("").slice(0, 160);
  spawn(LINER, ["--remote-debugging-port=" + PORT], { detached: true, stdio: "ignore" }).unref();
  const page = await cdpReady();
  if (!page) { rec.reason = "cdp-timeout"; return rec; }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 1;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = nextId++;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
      return;
    }
    if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) {
      rec.console.push(m.params.args.map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 300));
    } else if (m.method === "Runtime.exceptionThrown") {
      rec.exceptions.push(String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || "").slice(0, 400));
    } else if (m.method === "Log.entryAdded" && m.params.entry?.level === "error") {
      rec.logs.push(String(m.params.entry.text || "").slice(0, 300));
    }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  await send("Runtime.enable").catch(() => {});
  await send("Log.enable").catch(() => {});
  await send("Page.enable").catch(() => {});
  await send("Page.reload").catch(() => {});
  await sleep(4200);
  try {
    const evalRes = await send("Runtime.evaluate", {
      returnByValue: true,
      expression: `(() => ({ linerify: document.documentElement.dataset.linerify || null, api: typeof window.Linerify, enabled: window.Linerify && typeof window.Linerify.enabled === "function" ? window.Linerify.enabled() : null, cfg: window.__LINERIFY_CONFIG__ ? (window.__LINERIFY_CONFIG__.plugins || []).map((p) => p.id) : null, theme: document.documentElement.dataset.linerifyTheme || null, hash: location.hash }))()`,
    });
    rec.state = evalRes.result ? evalRes.result.value : null;
  } catch (e) { rec.stateError = String(e.message || e).slice(0, 200); }
  await sleep(700);
  try {
    const shot = await send("Page.captureScreenshot", { format: "png" });
    const file = path.join(OUTDIR, `${id}.png`);
    fs.writeFileSync(file, Buffer.from(shot.data, "base64"));
    rec.shots.push(file);
  } catch (e) { rec.shotError = String(e.message || e).slice(0, 200); }
  rec.ok = !!(rec.state && Array.isArray(rec.state.enabled) && rec.state.enabled[0] === id && rec.shots.length === 1);
  ws.close();
  return rec;
}

const results = [];
for (const id of ids) {
  try {
    const rec = await runTest(id);
    results.push(rec);
    const noise = (c) => !/ERR_|Autofill|DevTools|font|Font/i.test(c);
    log(id.padEnd(18), rec.ok ? "OK " : "CHECK", `exc=${rec.exceptions.length} consoleErr=${rec.console.filter(noise).length} logErr=${rec.logs.length}`);
    if (rec.exceptions.length) log("   exc:", rec.exceptions[0].split("\n")[0].slice(0, 160));
  } catch (e) {
    results.push({ id, ok: false, reason: String((e && e.message) || e).slice(0, 300) });
    log(id.padEnd(18), "FAIL", String((e && e.message) || e).slice(0, 160));
  }
}
fs.writeFileSync(path.join(OUTDIR, `results-${ids.length}.json`), JSON.stringify(results, null, 2));
log("batch done:", `${results.filter((r) => r.ok).length}/${results.length}`, "ok");
