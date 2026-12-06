import fs from "node:fs";

const OUT = "C:/temp/linerify-live";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
console.log("TARGETS:", JSON.stringify(targets.filter((t) => t.type === "page").map((t) => ({ url: t.url, title: t.title }))));
const page = targets.find((t) => t.type === "page" && t.url.includes("index.html"));
if (!page) throw new Error("no page target");

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 1;
const pending = new Map();
const errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
    return;
  }
  if (m.method === "Runtime.exceptionThrown") {
    errors.push("EXC " + String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || "").slice(0, 300));
  } else if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) {
    errors.push(m.params.type.toUpperCase() + " " + m.params.args.map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 300));
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = id++;
  pending.set(mid, { resolve, reject });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;

await send("Runtime.enable");
await send("Page.enable");

// capture boot-time console.error / uncaught errors across the reload
const hook = `(() => {
  window.__liErrs = [];
  const orig = console.error;
  console.error = function () {
    try { window.__liErrs.push("E " + Array.from(arguments).map((a) => (a && a.stack) ? String(a.stack).slice(0, 300) : String(a)).join(" | ").slice(0, 300)); } catch {}
    return orig.apply(this, arguments);
  };
  window.addEventListener("error", (e) => { try { window.__liErrs.push("U " + String((e.error && e.error.stack) || e.message).slice(0, 300)); } catch {} });
  window.addEventListener("unhandledrejection", (e) => { try { window.__liErrs.push("P " + String((e.reason && e.reason.stack) || e.reason).slice(0, 300)); } catch {} });
})()`;
await send("Page.addScriptToEvaluateOnNewDocument", { source: hook });

const pre = await ev(`(() => ({
  href: location.href,
  linerifyRes: performance.getEntriesByType("resource").map((r) => r.name).filter((n) => n.includes("linerify")).slice(0, 8),
  version: window.Linerify && window.Linerify.version,
  enabled: window.Linerify ? window.Linerify.enabled() : null,
  canvas: !!document.getElementById("linerify-visualizer"),
  ls: localStorage.getItem("linerify:enabled")
}))()`);
console.log("PRE:", JSON.stringify(pre));

await send("Page.reload");
await sleep(5000);

const post = await ev(`(() => {
  const c = document.getElementById("linerify-visualizer");
  const l = window.Linerify;
  const viz = l && l.get ? l.get("visualizer") : null;
  return {
    href: location.href,
    linerifyRes: performance.getEntriesByType("resource").map((r) => r.name).filter((n) => n.includes("linerify")).slice(0, 8),
    version: l && l.version,
    enabled: l ? l.enabled() : null,
    canvas: !!c,
    canvasH: c ? c.height : null,
    panel: !!document.getElementById("linerify-panel-host"),
    themeLink: !!document.getElementById("linerify-theme"),
    ls: localStorage.getItem("linerify:enabled"),
    lsTheme: localStorage.getItem("linerify:theme"),
    getVizKeys: viz ? Object.keys(viz) : null,
    cfgPlugins: (window.__LINERIFY_CONFIG__ && window.__LINERIFY_CONFIG__.plugins || []).map((p) => p.id).length,
    hasBarMaxMarker: (() => { try { return !!document.currentScript; } catch { return null; } })(),
    errs: window.__liErrs || "hook-missing"
  };
})()`);
console.log("POST:", JSON.stringify(post));

const manual = await ev(`(async () => {
  const l = window.Linerify;
  if (!l || !l.enable) return { ok: false, why: "no Linerify.enable" };
  try { l.enable("visualizer"); } catch (e) { return { ok: false, why: String((e && e.stack) || e).slice(0, 300) }; }
  await new Promise((r) => setTimeout(r, 800));
  const c = document.getElementById("linerify-visualizer");
  return { ok: true, canvas: !!c, canvasH: c ? c.height : null, enabled: l.enabled(), errs: window.__liErrs };
})()`);
console.log("MANUAL:", JSON.stringify(manual));

fs.writeFileSync(OUT + "/diag-result.json", JSON.stringify({ pre, post, manual, liveErrors: errors.slice(0, 20) }, null, 2));
console.log("LIVE-ERRORS:", JSON.stringify(errors.slice(0, 20)));
ws.close();
