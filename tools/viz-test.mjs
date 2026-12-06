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
    errors.push("EXC " + String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || "").slice(0, 240));
  } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
    errors.push("CON " + m.params.args.map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 240));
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

// 1. diagnostic before restore
const diag0 = await ev(`(() => ({ ls: localStorage.getItem("linerify:enabled"), enabled: window.Linerify ? window.Linerify.enabled() : null, canvas: !!document.getElementById("linerify-visualizer") }))()`);
console.log("DIAG0:", JSON.stringify(diag0));

// 2. restore the user's own enabled set from the saved capture
const lsOrig = JSON.parse(fs.readFileSync(OUT + "/ls-original.json", "utf8"));
console.log("RESTORING LS:", JSON.stringify(lsOrig));
await ev(`localStorage.setItem("linerify:enabled", ${JSON.stringify(JSON.stringify(lsOrig))})`);
const diag1 = await ev(`localStorage.getItem("linerify:enabled")`);
console.log("LS-AFTER-SET:", diag1);

// 3. reload via CDP so the runtime reboots with the user's set + the NEW bundle code
await send("Page.reload");
await sleep(4500);

const diag2 = await ev(`(() => {
  const c = document.getElementById("linerify-visualizer");
  return { ls: localStorage.getItem("linerify:enabled"), enabled: window.Linerify ? window.Linerify.enabled() : null, canvas: !!c, canvasH: c ? c.height : null, canvasCssH: c ? getComputedStyle(c).height : null };
})()`);
console.log("DIAG2:", JSON.stringify(diag2));

// 4. ensure playback (bottom-bar play/pause), then sample canvas activity
const click = async (x, y) => {
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
};
const probe = async () => ev(`(() => {
  const out = [];
  document.querySelectorAll('button,[role="button"]').forEach((b) => {
    const label = (b.getAttribute("aria-label") || b.title || "").trim();
    if (/^(play|pause|lecture|next track|suivant)$/i.test(label)) {
      const r = b.getBoundingClientRect();
      if (r.width > 0 && r.y > window.innerHeight - 140) out.push({ label, x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) });
    }
  });
  const m = [...document.querySelectorAll("audio,video")].map((x) => ({ paused: x.paused }));
  return { controls: out.slice(0, 6), media: m };
})()`);
let p1 = await probe();
console.log("PROBE1:", JSON.stringify(p1));
if (p1.media.every((m) => m.paused)) {
  const play = (p1.controls || []).find((c) => /play|lecture/i.test(c.label));
  if (play) { console.log("click:", play.label, play.x, play.y); await click(play.x, play.y); await sleep(2500); p1 = await probe(); console.log("PROBE1B:", JSON.stringify(p1)); }
  else console.log("NO BOTTOM PLAY BUTTON");
}
const playingNow = p1.media && p1.media.some((m) => !m.paused);
console.log("playingNow:", playingNow);

const sample = async () => ev(`(() => {
  const c = document.getElementById("linerify-visualizer");
  if (!c) return null;
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let activity = 0, maxAlpha = 0, painted = 0;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] > 0) { painted++; activity += d[i]; if (d[i] > maxAlpha) maxAlpha = d[i]; }
  }
  return { activity: Math.round(activity / 255), painted, maxAlpha };
})()`);
const s1 = await sample();
await sleep(700);
const s2 = await sample();
console.log("samples-playing:", JSON.stringify([s1, s2]));
const shot1 = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(OUT + "/viz-playing.png", Buffer.from(shot1.data, "base64"));

// 5. track change WITHOUT re-toggle, then sample again
let afterNext = [null, null];
const nextBtn = (p1.controls || []).find((c) => /next|suivant/i.test(c.label));
if (nextBtn && playingNow) {
  console.log("click next:", nextBtn.x, nextBtn.y);
  await click(nextBtn.x, nextBtn.y);
  await sleep(3200);
  afterNext[0] = await sample();
  await sleep(700);
  afterNext[1] = await sample();
  console.log("samples-after-next:", JSON.stringify(afterNext));
}
const shot2 = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(OUT + "/viz-after-next.png", Buffer.from(shot2.data, "base64"));

const alive = (a, b) => !!(a && b && a.painted > 800 && (Math.abs(a.activity - b.activity) > 150 || Math.abs(a.maxAlpha - b.maxAlpha) > 8));
const result = { playingNow, canvasNewCode: diag2?.canvasH === 60, playingAlive: alive(s1, s2), afterNextAlive: alive(afterNext[0], afterNext[1]), afterNextMaxAlpha: afterNext[0]?.maxAlpha ?? null, errors: errors.slice(0, 12) };
fs.writeFileSync(OUT + "/viz-result.json", JSON.stringify(result, null, 2));
console.log("RESULT:", JSON.stringify(result));
ws.close();
