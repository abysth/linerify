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

const probe = await ev(`(() => {
  const btns = Array.from(document.querySelectorAll("button, [role='button']"));
  const play = btns.filter(b => {
    const s = ((b.getAttribute("aria-label") || b.title || "") + " " + (b.dataset && b.dataset.testid ? b.dataset.testid : "")).toLowerCase();
    return s === "play";
  }).map((b, i) => ({ i, label: b.getAttribute("aria-label") || b.title || "", cls: String(b.className).slice(0, 80) }));
  return { total: btns.length, play, media: Array.from(document.querySelectorAll("audio,video")).map(a => ({ paused: a.paused, src: (a.src || "").slice(0, 60) })) };
})()`);
console.log("PROBE:", JSON.stringify(probe));

if (probe && probe.play && probe.play.length) {
  const clicked = await ev(`(() => {
    const btns = Array.from(document.querySelectorAll("button, [role='button']"));
    const cands = btns.filter(b => {
      const s = ((b.getAttribute("aria-label") || b.title || "") + " " + (b.dataset && b.dataset.testid ? b.dataset.testid : "")).toLowerCase();
      return ((b.getAttribute("aria-label") || b.title || "").toLowerCase()) === "play";
    });
    if (!cands.length) return { ok: false };
    cands[0].click();
    return { ok: true, label: cands[0].getAttribute("aria-label") || cands[0].title || "" };
  })()`);
  console.log("CLICK:", JSON.stringify(clicked));
  await sleep(3000);
  const st = await ev(`(async () => {
    await new Promise(r => setTimeout(r, 1200));
    const info = window.__LINERIFY_VIS__ ? window.__LINERIFY_VIS__.info() : null;
    const c = document.getElementById('linerify-visualizer');
    let cols = 0, maxH = 0;
    if (c) {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let x = 0; x < c.width; x += 2) {
        for (let y = 0; y < c.height; y++) {
          if (d[(y * c.width + x) * 4 + 3] > 8) { cols++; if (c.height - y > maxH) maxH = c.height - y; break; }
        }
      }
    }
    return { info, cols, maxH };
  })()`);
  console.log("REAL:", JSON.stringify(st));
}
ws.close();
