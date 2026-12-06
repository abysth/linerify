import fs from "node:fs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
const page = targets.find((t) => t.type === "page" && t.url.includes("index.html"));
if (!page) throw new Error("no page target");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 1;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = id++;
  pending.set(mid, { resolve, reject });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;

await sleep(1500);
const s1 = await ev(`(() => {
  const c = document.getElementById('linerify-visualizer');
  if (!c) return null;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let cols = 0, maxH = 0, sum = 0;
  for (let x = 0; x < c.width; x += 2) {
    for (let y = 0; y < c.height; y++) {
      if (d[(y * c.width + x) * 4 + 3] > 8) { cols++; sum += c.height - y; if (c.height - y > maxH) maxH = c.height - y; break; }
    }
  }
  return { info: window.__LINERIFY_VIS__ ? window.__LINERIFY_VIS__.info() : null, cols, maxH, avg: cols ? Math.round(sum / cols) : 0 };
})()`);
console.log("REAL1:", JSON.stringify(s1));
await sleep(900);
const s2 = await ev(`(() => {
  const c = document.getElementById('linerify-visualizer');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let cols = 0, maxH = 0, sum = 0;
  for (let x = 0; x < c.width; x += 2) {
    for (let y = 0; y < c.height; y++) {
      if (d[(y * c.width + x) * 4 + 3] > 8) { cols++; sum += c.height - y; if (c.height - y > maxH) maxH = c.height - y; break; }
    }
  }
  return { cols, maxH, avg: cols ? Math.round(sum / cols) : 0 };
})()`);
console.log("REAL2:", JSON.stringify(s2));

const shot = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync("C:/temp/linerify-live/viz-cava-real.png", Buffer.from(shot.data, "base64"));
console.log("SHOT: viz-cava-real.png");
ws.close();
