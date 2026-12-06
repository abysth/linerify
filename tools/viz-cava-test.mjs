import fs from "node:fs";

const OUT = "C:/temp/linerify-live";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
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
  } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
    errors.push("ERR " + m.params.args.map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 300));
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
await send("Page.addScriptToEvaluateOnNewDocument", {
  source: `(() => { window.__liErrs = []; const o = console.error; console.error = function(){ try { window.__liErrs.push(String(Array.from(arguments).map(a => (a&&a.stack)?String(a.stack).slice(0,200):String(a)).join(' | ')).slice(0,300)); } catch{}; return o.apply(this,arguments); }; window.addEventListener('error', e => { try { window.__liErrs.push('U '+String((e.error&&e.error.stack)||e.message).slice(0,300)); } catch{} }); })()`
});

await send("Page.reload");
await sleep(5000);

const sample = `(() => {
  const c = document.getElementById('linerify-visualizer');
  if (!c) return null;
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let cols = 0, maxH = 0, sum = 0;
  for (let x = 0; x < c.width; x += 2) {
    let top = -1;
    for (let y = 0; y < c.height; y++) {
      if (d[(y * c.width + x) * 4 + 3] > 8) { top = c.height - y; break; }
    }
    if (top > 0) { cols++; sum += top; if (top > maxH) maxH = top; }
  }
  return { cols, maxH, avg: cols ? Math.round(sum / cols) : 0 };
})()`;

const state = await ev(`(() => {
  const c = document.getElementById('linerify-visualizer');
  const l = window.Linerify;
  return {
    version: l && l.version,
    enabled: l ? l.enabled() : null,
    canvas: !!c,
    canvasH: c ? c.height : null,
    vis: window.__LINERIFY_VIS__ ? window.__LINERIFY_VIS__.info() : null,
    errs: window.__liErrs || 'hook-missing'
  };
})()`);
console.log("STATE:", JSON.stringify(state));

// animation check: synthetic wave (only used if no real audio playing)
await ev(`window.__LINERIFY_VIS__ && window.__LINERIFY_VIS__.debugDraw()`);
await sleep(400);
const s1 = await ev(sample);
await sleep(700);
const s2 = await ev(sample);
console.log("PIX1:", JSON.stringify(s1));
console.log("PIX2:", JSON.stringify(s2));

// gradient direction check: hue at left vs right among drawn pixels
const grad = await ev(`(() => {
  const c = document.getElementById('linerify-visualizer');
  if (!c) return null;
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  function probe(x0) {
    for (let x = x0; x < c.width; x++) {
      for (let y = 0; y < c.height; y++) {
        const i = (y * c.width + x) * 4;
        if (d[i + 3] > 8) return [d[i], d[i + 1], d[i + 2]];
      }
    }
    return null;
  }
  return { left: probe(2), right: probe(Math.floor(c.width * 0.9)) };
})()`);
console.log("GRAD:", JSON.stringify(grad));

const shot = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(OUT + "/viz-cava.png", Buffer.from(shot.data, "base64"));
console.log("SHOT: saved viz-cava.png");
console.log("LIVE-ERRORS:", JSON.stringify(errors.slice(0, 20)));
ws.close();
