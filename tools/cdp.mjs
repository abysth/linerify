import fs from "node:fs";
import { connect, listTargets, reloadLiner } from "../src/cdp.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const [command, ...args] = process.argv.slice(2);

function usage() {
  console.log(`Usage: node tools/cdp.mjs <command> [args]

  targets [port]                 list CDP targets
  check [port] [out.png]         inspect the Linerify runtime + optional screenshot
  shot <out.png> [port]          capture a screenshot
  eval <expression> [port]       evaluate JS in the Liner page
  reload [port]                  reload the Liner page
  themes <a,b> [prefix] [port]   apply themes and screenshot each

Liner must run with --remote-debugging-port=9333`);
}

async function main() {
  if (!command || command === "help" || command === "--help") {
    usage();
    return;
  }

  if (command === "targets") {
    const targets = await listTargets(Number(args[0]) || 9333);
    console.log(JSON.stringify(targets, null, 2));
    return;
  }

  if (command === "reload") {
    await reloadLiner(Number(args[0]) || 9333);
    console.log("reloaded");
    return;
  }

  const port = Number(args[args.length - 1]) > 1 ? Number(args[args.length - 1]) : 9333;
  const client = await connect(port);
  try {
    await client.send("Runtime.enable").catch(() => {});
    await client.send("Log.enable").catch(() => {});
    await client.send("Page.enable").catch(() => {});

    if (command === "eval") {
      if (!args[0]) throw new Error("eval needs an expression");
      console.log(JSON.stringify(await client.evaluate(args[0]), null, 2));
      return;
    }

    if (command === "shot") {
      if (!args[0]) throw new Error("shot needs an output file");
      const result = await client.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(args[0], Buffer.from(result.data, "base64"));
      console.log("screenshot:", args[0], fs.statSync(args[0]).size, "bytes");
      return;
    }

    if (command === "themes") {
      const themes = (args[0] || "aurora").split(",").filter(Boolean);
      const prefix = args[1] || "theme";
      for (const theme of themes) {
        await client.evaluate(`window.Linerify && window.Linerify.setTheme(${JSON.stringify(theme)})`);
        await sleep(900);
        const result = await client.send("Page.captureScreenshot", { format: "png" });
        const file = `${prefix}-${theme}.png`;
        fs.writeFileSync(file, Buffer.from(result.data, "base64"));
        console.log(file, fs.statSync(file).size, "bytes");
      }
      return;
    }

    const out = command === "check" ? args[1] : null;
    const info = await client.evaluate(`(() => {
      const html = document.documentElement;
      const theme = document.getElementById("linerify-theme");
      const main = document.querySelector("main");
      const player = document.querySelector("[class*='h-[66px]']");
      return {
        url: location.href,
        readyState: document.readyState,
        linerify: html.dataset.linerify || null,
        theme: html.dataset.linerifyTheme || null,
        themeHref: theme ? theme.getAttribute("href") : null,
        api: typeof window.Linerify,
        buildId: window.Linerify ? window.Linerify.buildId : null,
        enabled: window.Linerify ? window.Linerify.enabled() : null,
        panel: !!document.getElementById("linerify-panel-host"),
        activePlugins: window.Linerify && window.Linerify.enabled ? window.Linerify.enabled() : [],
        rootBg: getComputedStyle(html).backgroundColor,
        mainBg: main ? getComputedStyle(main).backgroundColor : null,
        mainRadius: main ? getComputedStyle(main).borderRadius : null,
        playerBg: player ? getComputedStyle(player).backgroundColor : null,
        accent: getComputedStyle(html).getPropertyValue("--linerify-accent").trim()
      };
    })()`);
    console.log(JSON.stringify(info, null, 2));

    if (out) {
      const result = await client.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(out, Buffer.from(result.data, "base64"));
      console.log("screenshot:", out, fs.statSync(out).size, "bytes");
    }

    const exceptions = client.events.filter((event) => event.method === "Runtime.exceptionThrown");
    if (exceptions.length) {
      console.log("exceptions:", JSON.stringify(exceptions.slice(0, 10), null, 2));
    }
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error("error:", error.message);
  process.exitCode = 1;
});
