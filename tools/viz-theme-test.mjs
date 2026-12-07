import fs from "node:fs";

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
    errors.push("EXC " + String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || "").slice(0, 200));
  } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
    errors.push("ERR " + m.params.args.map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 200));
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
await send("Page.reload");
await sleep(5000);

const probeColors = `(() => {
  const c = document.getElementById('linerify-visualizer');
  if (!c) return null;
  const ctx = c.getContext('2d');
  window.__LINERIFY_VIS__.debugDraw();
  return new Promise(res => setTimeout(() => {
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    function topPixel(x) {
      for (let y = 0; y < c.height; y++) {
        const i = (y * c.width + x) * 4;
        if (d[i + 3] > 8) return [d[i], d[i + 1], d[i + 2]];
      }
      return null;
    }
    let left = null, mid = null, right = null;
    for (let dx = 0; dx < 40 && !left; dx += 2) left = topPixel(2 + dx);
    for (let dx = 0; dx < 40 && !mid; dx += 2) mid = topPixel(Math.floor(c.width * 0.5) + dx);
    for (let dx = 0; dx >= -40 && !right; dx -= 2) right = topPixel(c.width - 4 + dx);
    const cs = getComputedStyle(document.documentElement);
    res({
      theme: document.documentElement.dataset.linerifyTheme,
      accentPrimary: cs.getPropertyValue('--accent-primary').trim(),
      accentTertiary: cs.getPropertyValue('--accent-tertiary').trim(),
      left, mid, right
    });
  }, 500));
})()`;

const original = await ev(`localStorage.getItem('linerify:theme')`);
console.log("ORIGINAL THEME:", original);

const t1 = await ev(probeColors);
console.log("THEME1:", JSON.stringify(t1));

await ev(`window.Linerify.setTheme('noir')`);
await sleep(1600);
const t2 = await ev(probeColors);
console.log("THEME2 (noir):", JSON.stringify(t2));

await ev(`window.Linerify.setTheme(${JSON.stringify(original || "aurora")})`);
await sleep(1200);
const t3 = await ev(`({ theme: document.documentElement.dataset.linerifyTheme, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent-primary').trim() })`);
console.log("RESTORED:", JSON.stringify(t3));

const shot = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync("C:/temp/linerify-live/viz-theme-colors.png", Buffer.from(shot.data, "base64"));
console.log("SHOT: viz-theme-colors.png");
console.log("LIVE-ERRORS:", JSON.stringify(errors.slice(0, 20)));
ws.close();
