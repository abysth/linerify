import fs from "node:fs";

const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
const page = targets.find((t) => t.url.includes("index.html"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 1;
const pending = new Map();
const errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
    return;
  }
  if (m.method === "Runtime.exceptionThrown") {
    errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const current = id++;
    pending.set(current, resolve);
    ws.send(JSON.stringify({ id: current, method, params }));
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await new Promise((r) => ws.addEventListener("open", r, { once: true }));
await send("Runtime.enable");
await send("Page.enable");
await send("Page.reload");
await sleep(3500);

const evaluate = async (expression) => {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return result.result.result?.value;
};

const themes = process.argv.slice(2);
for (const theme of themes.length ? themes : ["aurora"]) {
  await evaluate(`window.Linerify.setTheme("${theme}")`);
  await sleep(1100);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  const file = `shot2-${theme}.png`;
  fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
  const meta = await evaluate(`({
    theme: document.documentElement.dataset.linerifyTheme,
    brand: getComputedStyle(document.documentElement).getPropertyValue('--accent-brand').trim(),
    accent: getComputedStyle(document.documentElement).getPropertyValue('--linerify-accent').trim(),
    bg: getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim(),
    plugins: window.Linerify.enabled()
  })`);
  console.log(file, fs.statSync(file).size, JSON.stringify(meta));
}

console.log("exceptions:", errors.length ? errors : "aucune");
ws.close();
