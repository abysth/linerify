import fs from "node:fs";
const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
const page = targets.find(t=>t.url.includes("index.html"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id=1; const pending=new Map();
ws.addEventListener("message",e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}});
const send=(method,params={})=>new Promise(res=>{const c=id++;pending.set(c,res);ws.send(JSON.stringify({id:c,method,params}))});
await new Promise(r=>ws.addEventListener("open",r,{once:true}));
const ev=async expression=>(await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true})).result.result?.value;
const key=async k=>{for(const type of ["keyDown","keyUp"]) await send("Input.dispatchKeyEvent",{type,key:k,code:k,windowsVirtualKeyCode:k==="Escape"?27:0,nativeVirtualKeyCode:k==="Escape"?27:0})};
await key("Escape");
await new Promise(r=>setTimeout(r,700));
for (const theme of ["aurora","noir","synthwave"]) {
  await ev(`window.Linerify.setTheme("${theme}")`);
  await new Promise(r=>setTimeout(r,1000));
  const shot = await send("Page.captureScreenshot",{format:"png"});
  fs.writeFileSync(`shot4-${theme}.png`, Buffer.from(shot.result.data,"base64"));
  console.log(theme, fs.statSync(`shot4-${theme}.png`).size);
}
await ev(`window.Linerify.setTheme("aurora"); window.Linerify.open()`);
await new Promise(r=>setTimeout(r,800));
const shot = await send("Page.captureScreenshot",{format:"png"});
fs.writeFileSync("shot4-panel.png", Buffer.from(shot.result.data,"base64"));
console.log("panel", fs.statSync("shot4-panel.png").size);
ws.close();
