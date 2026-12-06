import fs from "node:fs";

const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
const page = targets.find((t) => t.url.includes("index.html"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 1;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const current = id++;
    pending.set(current, resolve);
    ws.send(JSON.stringify({ id: current, method, params }));
  });
await new Promise((r) => ws.addEventListener("open", r, { once: true }));

const expr = `(() => {
  const html = document.documentElement;
  const cs = getComputedStyle(html);
  const sheets = [...document.styleSheets].map(s => {
    let n = -1;
    try { n = s.cssRules.length } catch(e) { n = -2 }
    return { href: s.href, rules: n };
  });
  const aurora = [...document.styleSheets].find(s => (s.href||'').includes('aurora.css'));
  let auroraRules = null;
  if (aurora) { try { auroraRules = [...aurora.cssRules].map(r => r.selectorText || r.cssText.slice(0,60)); } catch(e) { auroraRules = 'ERR ' + e.message } }
  return {
    theme: html.dataset.linerifyTheme,
    themeHref: document.getElementById('linerify-theme')?.href,
    htmlClass: html.className,
    dataTheme: html.getAttribute('data-theme'),
    inlineStyle: html.getAttribute('style'),
    vars: {
      bgPrimary: cs.getPropertyValue('--bg-primary').trim(),
      bgCanvas: cs.getPropertyValue('--bg-canvas').trim(),
      textPrimary: cs.getPropertyValue('--text-primary').trim(),
      accentBrand: cs.getPropertyValue('--accent-brand').trim(),
      linerifyAccent: cs.getPropertyValue('--linerify-accent').trim()
    },
    main: (()=>{const m=document.querySelector('main');const s=getComputedStyle(m);return {bg:s.backgroundColor, color:s.color, radius:s.borderRadius}})(),
    sheets,
    auroraRules
  };
})()`;
const result = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
console.log(JSON.stringify(result.result.result.value, null, 2));
ws.close();
