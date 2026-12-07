import { spawn } from "node:child_process";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function listTargets(port = 9333, timeout = 1500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: controller.signal });
    if (!response.ok) throw new Error(`CDP HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function waitForLiner(port = 9333, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const targets = await listTargets(port, 1000);
      const page =
        targets.find((target) => target.type === "page" && target.url.includes("index.html")) ||
        targets.find((target) => target.type === "page");
      if (page) return page;
    } catch {
      /* Liner is not listening yet */
    }
    await sleep(350);
  }
  return null;
}

export async function connect(port = 9333) {
  if (typeof WebSocket === "undefined") {
    throw new Error("WebSocket is unavailable in this Node version (use Node 22+).");
  }
  const targets = await listTargets(port);
  const page =
    targets.find((target) => target.type === "page" && target.url.includes("index.html")) ||
    targets.find((target) => target.type === "page");
  if (!page) throw new Error("Liner page target not found.");

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  let nextId = 1;
  const pending = new Map();
  const events = [];

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
      return;
    }
    events.push(message);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return result.result ? result.result.value : undefined;
  };

  return {
    socket,
    target: page,
    send,
    evaluate,
    events,
    close: () => socket.close(),
  };
}

export async function reloadLiner(port = 9333) {
  const client = await connect(port);
  try {
    await client.send("Page.enable");
    await client.send("Page.reload");
  } finally {
    client.close();
  }
}

/*
 * Read the theme/plugins the user last picked in the running Liner panel, so a
 * plain `linerify apply` can keep them instead of reverting to config.json.
 */
export async function readRuntimeSelection(port = 9333) {
  const client = await connect(port);
  try {
    return await client.evaluate(`(() => {
      const read = (key) => {
        try {
          const record = JSON.parse(localStorage.getItem(key));
          return record && record.value !== undefined ? record.value : null;
        } catch (e) {
          return null;
        }
      };
      return {
        theme: read("linerify:theme"),
        enabled: read("linerify:enabled"),
        buildId: window.Linerify ? window.Linerify.buildId : null
      };
    })()`);
  } finally {
    client.close();
  }
}

export async function launchLiner(exe, port = 9333, timeout = 20000) {
  spawn(exe, [`--remote-debugging-port=${port}`], { detached: true, stdio: "ignore" }).unref();
  return waitForLiner(port, timeout);
}
