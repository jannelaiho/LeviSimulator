// Pictures of rooms, drawn by the game's own render passes without starting the game (about a second each); see the look skill.
//   node tests/e2e/rooms.mjs <out dir> --room v12 --room "v40@hour=23&from=0,2,2&to=0,2,-7" [--gfx high,low] [--style kunta] [--empty] [--size 800x450] [--flags a,b]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { createServer } from "vite";
import { GPU_ARGS } from "./lib.mjs";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    room: { type: "string", multiple: true },
    gfx: { type: "string", default: "high" },
    style: { type: "string" },
    size: { type: "string", default: "800x450" },
    flags: { type: "string", default: "" },
    empty: { type: "boolean", default: false },
  },
});
const [out] = positionals;
if (!out || !opt.room)
  throw new Error(
    'usage: node tests/e2e/rooms.mjs <out dir> --room "v12@from=2,1.9,4&to=-1,1.2,-3" [--gfx high,low] [--style kunta] [--empty] [--size 800x450] [--flags a,b]',
  );
const [width, height] = opt.size.split("x").map(Number);

const root = path.resolve(import.meta.dirname, "../..");
const server = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0, hmr: false },
});
await server.listen();
const browser = await chromium.launch({ args: GPU_ARGS });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => (m.type() === "error" || m.text().startsWith("[flags] unknown")) && errors.push(m.text().slice(0, 600)));
  const query = new URLSearchParams({ ...(opt.style && { style: opt.style }), ...(opt.flags && { flags: opt.flags }) });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/rooms.html?${query}`);
  await Promise.race([
    page.waitForSelector("body[data-ready]", { state: "attached", timeout: 60000 }),
    page.waitForEvent("pageerror", { timeout: 60000 }).then((e) => Promise.reject(e)),
  ]);
  mkdirSync(out, { recursive: true });
  for (const tier of opt.gfx.split(",")) {
    for (const [i, spec] of opt.room.entries()) {
      const at = spec.indexOf("@");
      const room = at < 0 ? spec : spec.slice(0, at);
      const ask = `room=${room}&gfx=${tier}${opt.empty ? "&people=0" : ""}${at < 0 ? "" : `&${spec.slice(at + 1)}`}`;
      const { info, png } = await page.evaluate((q) => ({ info: window.__rooms.draw(q), png: window.__rooms.png() }), ask);
      const shot = path.join(out, `${i + 1}-${room}-${tier}.png`);
      writeFileSync(shot, Buffer.from(png.split(",")[1], "base64"));
      console.log(JSON.stringify({ shot, ...info }));
    }
  }
  if (errors.length) {
    console.log(JSON.stringify({ errors }));
    failed = true;
  }
} catch (e) {
  console.log(JSON.stringify({ error: e.message }));
  failed = true;
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
