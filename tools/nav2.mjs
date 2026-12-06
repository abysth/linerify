const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
const page = targets.find(t=>t.url.includes("index.html"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id=1; const pending=new Map();
ws.addEventListener("message",e=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}});
const send=(method,params={})=>new Promise(res=>{const c=id++;pending.set(c,res);ws.send(JSON.stringify({id:c,method,params}))});
await new Promise(r=>ws.addEventListener("open",r,{once:true}));
const ev=async expression=>(await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true})).result.result?.value;
console.log(JSON.stringify(await ev(`(() => {
  const el = document.elementFromPoint(16,16);
  const overlay = document.querySelector('[class*="z-[70]"]');
  const buttons = [...(overlay?overlay.querySelectorAll('button'):[])].slice(0,12).map(b=>({label:b.getAttribute('aria-label'),title:b.title,cls:b.className.slice(0,80),rect:(()=>{const r=b.getBoundingClientRect();return [r.x|0,r.y|0,r.width|0,r.height|0]})()}));
  return { atPoint: el? {tag:el.tagName, cls:el.className.slice(0,100), label:el.getAttribute('aria-label')}:null, buttons };
})()`),null,2));
ws.close();
