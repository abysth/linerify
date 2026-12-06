import fs from "node:fs";

const port = Number(process.argv[2] || 9333);
const out = process.argv[3] || "preview.png";

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((target) => target.type === "page");
if (!page) throw new Error("no page target");

const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 1;
const pending = new Map();
const events = [];

ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
    return;
  }
  if (message.method === "Runtime.consoleAPICalled") {
    events.push({
      type: "console",
      level: message.params.type,
      text: message.params.args.map((a) => a.value ?? a.description ?? a.type).join(" "),
    });
  }
  if (message.method === "Runtime.exceptionThrown") {
    events.push({
      type: "exception",
      text: message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text,
    });
  }
});

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

await send("Runtime.enable");
await send("Log.enable");

const expression = `(() => {
  const html = document.documentElement;
  const theme = document.getElementById("linerify-theme");
  const main = document.querySelector("main");
  return {
    url: location.href,
    readyState: document.readyState,
    linerify: html.dataset.linerify || null,
    themeAttr: html.dataset.linerifyTheme || null,
    themeHref: theme ? theme.getAttribute("href") : null,
    api: typeof window.Linerify,
    config: window.__LINERIFY_CONFIG__ ? {
      version: window.__LINERIFY_CONFIG__.version,
      theme: window.__LINERIFY_CONFIG__.theme,
      plugins: window.__LINERIFY_CONFIG__.plugins.map(p => p.id)
    } : null,
    backdrop: !!document.getElementById("linerify-backdrop"),
    panel: !!document.getElementById("linerify-panel-host"),
    activePlugins: window.Linerify ? window.Linerify.enabled() : [],
    rootBg: getComputedStyle(html).backgroundColor,
    shellBg: document.querySelector(".app-shell-enter") ? getComputedStyle(document.querySelector(".app-shell-enter")).backgroundImage.slice(0, 120) : null,
    mainBg: main ? getComputedStyle(main).backgroundColor : null,
    mainRadius: main ? getComputedStyle(main).borderRadius : null,
    accent: getComputedStyle(html).getPropertyValue("--linerify-accent").trim(),
    brand: getComputedStyle(html).getPropertyValue("--accent-brand").trim()
  };
})()`;

const evaluated = await send("Runtime.evaluate", { expression, returnByValue: true });
console.log(JSON.stringify(evaluated.result.value, null, 2));

await new Promise((resolve) => setTimeout(resolve, 1200));
const shot = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(out, Buffer.from(shot.data, "base64"));
console.log("screenshot:", out, fs.statSync(out).size, "bytes");

console.log("events:", JSON.stringify(events.slice(0, 20), null, 2));
ws.close();
