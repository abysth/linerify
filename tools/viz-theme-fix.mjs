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

// 1) repair theme state (previous test left a double-encoded theme -> CSS 404)
//    and drop the gray Studio accent (#757575) so theme colors show through
const fixed = await ev(`(() => {
  const out = {};
  const st = JSON.parse(localStorage.getItem('linerify:studio') || '{}');
  out.oldStudio = Object.assign({}, st);
  delete st.accent;                       // keep radius etc.
  localStorage.setItem('linerify:studio', JSON.stringify(st));
  window.Linerify.setTheme('catppuccin'); // clean single-encoded write + link + dataset
  out.themeNow = window.Linerify.currentTheme();
  out.studioNow = localStorage.getItem('linerify:studio');
  return out;
})()`);
console.log("FIX:", JSON.stringify(fixed));

await send("Page.reload");
await sleep(4500);

// 2) probe: ramp colors under catppuccin (expect mauve #cba6f7 family)
const probe = `(() => {
  window.__LINERIFY_VIS__.debugDraw();
  return new Promise(res => setTimeout(() => {
    const c = document.getElementById('linerify-visualizer');
    const d = c.getContext('2d').getImageData(0, c.height - 2, c.width, 1).data;
    function px(x) { const i = x * 4; return d[i + 3] > 8 ? [d[i], d[i+1], d[i+2]] : null; }
    res({
      theme: document.documentElement.dataset.linerifyTheme,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--linerify-accent').trim(),
      left: px(4), mid: px(Math.floor(c.width / 2)), right: px(c.width - 6)
    });
  }, 500));
})()`;

const t1 = await ev(probe);
console.log("CATPPUCCIN:", JSON.stringify(t1));

// 3) switch to noir (expect near-white #fafafa ramp) then back
await ev(`window.Linerify.setTheme('noir')`);
await sleep(1500);
const t2 = await ev(probe);
console.log("NOIR:", JSON.stringify(t2));

await ev(`window.Linerify.setTheme('catppuccin')`);
await sleep(1200);
const t3 = await ev(`({ theme: window.Linerify.currentTheme(), accent: getComputedStyle(document.documentElement).getPropertyValue('--linerify-accent').trim(), studio: localStorage.getItem('linerify:studio') })`);
console.log("RESTORED:", JSON.stringify(t3));

const shot = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync("C:/temp/linerify-live/viz-theme-final.png", Buffer.from(shot.data, "base64"));
console.log("SHOT: viz-theme-final.png");
console.log("LIVE-ERRORS:", JSON.stringify(errors.slice(0, 20)));
ws.close();
