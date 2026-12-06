const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
const page = targets.find(t=>t.url.includes("index.html"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id=1; const pending=new Map();
ws.addEventListener("message",e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}});
const send=(method,params={})=>new Promise(res=>{const c=id++;pending.set(c,res);ws.send(JSON.stringify({id:c,method,params}))});
await new Promise(r=>ws.addEventListener("open",r,{once:true}));
const ev=async expression=>(await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true})).result.result?.value;
for (const type of ["keyDown","keyUp"]) {
  await send("Input.dispatchKeyEvent",{type,key:"Escape",code:"Escape",windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
}
await new Promise(r=>setTimeout(r,900));
console.log(await ev(`({fullscreen: !!document.querySelector('[class*="z-[70]"]'), h: location.hash})`));
ws.close();
