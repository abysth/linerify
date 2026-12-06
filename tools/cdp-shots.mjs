import fs from "node:fs";

const port = Number(process.argv[2] || 9333);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((target) => target.type === "page" && target.url.includes("index.html"));
if (!page) throw new Error("page Liner introuvable");

const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 1;
const pending = new Map();
const errors = [];

ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
    return;
  }
  if (message.method === "Runtime.exceptionThrown") {
    errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  }
});

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

await send("Runtime.enable");
await sleep(1500);

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return result.result.value;
}

async function shot(name) {
  const result = await send("Page.captureScreenshot", { format: "png" });
  const file = name + ".png";
  fs.writeFileSync(file, Buffer.from(result.data, "base64"));
  console.log("shot", file, fs.statSync(file).size);
}

const info = await evaluate(`({
  url: location.href,
  theme: document.documentElement.dataset.linerifyTheme,
  linerify: document.documentElement.dataset.linerify,
  player: !!document.querySelector('[class*="h-[66px]"]'),
  art: !!document.querySelector('#linerify-backdrop')?.style.backgroundImage,
  accent: getComputedStyle(document.documentElement).getPropertyValue('--linerify-accent').trim(),
  brand: getComputedStyle(document.documentElement).getPropertyValue('--accent-brand').trim(),
  main: (() => { const m = document.querySelector('main'); if (!m) return null; const s = getComputedStyle(m); return { bg: s.backgroundColor, img: s.backgroundImage.slice(0,80), r: s.borderRadius }; })(),
  playerBg: (() => { const p = document.querySelector('[class*="h-[66px]"]'); if (!p) return null; const s = getComputedStyle(p); return { bg: s.backgroundColor, r: s.borderRadius, blur: s.backdropFilter }; })()
})`);
console.log(JSON.stringify(info, null, 2));

await shot("shot-aurora");

for (const theme of ["noir", "synthwave", "aurora"]) {
  await evaluate(`window.Linerify.setTheme("${theme}")`);
  await sleep(900);
  const check = await evaluate(`({ theme: document.documentElement.dataset.linerifyTheme, href: document.getElementById('linerify-theme').getAttribute('href') })`);
  console.log(theme, check);
  await shot("shot-" + theme);
}

console.log("exceptions:", errors.length ? errors : "aucune");
ws.close();
