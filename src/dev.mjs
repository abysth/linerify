import fs from "node:fs";
import path from "node:path";
import { apply } from "./inject.mjs";
import { findInstall, modsDir } from "./paths.mjs";
import { launchLiner, listTargets, reloadLiner } from "./cdp.mjs";

const IGNORED = /(?:^\.|\.(?:png|jpe?g|gif|webp|log|tmp|old|map)$)/i;

function shouldRebuild(filename) {
  if (!filename) return true;
  const name = String(filename);
  if (IGNORED.test(path.basename(name))) return false;
  return /\.(?:js|json|css)$/i.test(name);
}

function watchMods(onChange) {
  const handler = (event, filename) => {
    if (shouldRebuild(filename)) onChange(filename ? String(filename) : "");
  };
  try {
    return fs.watch(modsDir(), { recursive: true }, handler);
  } catch {
    /* Recursive watch is not available on every platform. */
    const watchers = [];
    const watchDir = (dir) => {
      try {
        watchers.push(fs.watch(dir, handler));
      } catch {
        /* directory disappeared */
      }
    };
    watchDir(modsDir());
    for (const sub of ["themes", "plugins", "shared"]) {
      const dir = path.join(modsDir(), sub);
      watchDir(dir);
      if (!fs.existsSync(dir)) continue;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) watchDir(path.join(dir, entry.name));
      }
    }
    return {
      close() {
        for (const watcher of watchers) watcher.close();
      },
    };
  }
}

export async function dev(options = {}) {
  const port = Number(options.port || 9333);
  const reload = options.reload !== false;
  let timer = null;
  let watcher = null;
  let building = false;
  let queued = false;
  let stopped = false;
  let reloadHintShown = false;

  async function update(reason) {
    if (building) {
      queued = true;
      return;
    }
    building = true;
    const started = Date.now();
    try {
      const result = await apply();
      const ms = Date.now() - started;
      console.log(
        `[linerify] rebuilt in ${ms}ms` +
          (reason ? ` (${reason})` : "") +
          ` — ${result.config.theme}, ${result.config.enabled.length} plugin(s)`
      );
      if (reload) {
        try {
          await reloadLiner(port);
          console.log(`[linerify] reloaded Liner (CDP ${port})`);
        } catch (error) {
          if (!reloadHintShown) {
            reloadHintShown = true;
            console.log(
              `[linerify] reload skipped: ${error.message}\n` +
                `           launch Liner with --remote-debugging-port=${port} to enable live reload.`
            );
          }
        }
      }
    } catch (error) {
      console.error("[linerify] build failed: " + error.message);
    } finally {
      building = false;
      if (queued && !stopped) {
        queued = false;
        await update("queued");
      }
    }
  }

  if (options.launch && reload) {
    try {
      await listTargets(port, 800);
    } catch {
      const install = findInstall();
      if (install && fs.existsSync(install.exe)) {
        console.log(`[linerify] launching Liner with CDP on ${port}…`);
        await launchLiner(install.exe, port);
      }
    }
  }

  await update("initial");

  if (options.once) return;

  watcher = watchMods((filename) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => update(filename || "change"), 250);
  });
  if (typeof watcher.on === "function") {
    watcher.on("error", (error) => {
      console.error("[linerify] watcher error: " + error.message);
    });
  }

  console.log(`[linerify] watching ${modsDir()} — Ctrl+C to stop.`);

  await new Promise((resolve) => {
    const stop = () => {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      if (watcher) watcher.close();
      resolve();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    if (watcher && typeof watcher.on === "function") watcher.on("close", stop);
  });
}
