// Pictures of rooms, drawn by the game's own render passes without starting the game (about a second each); see the look skill.
//   node tests/e2e/rooms.mjs <out dir> --room v12 --room "v40@hour=23&from=0,2,2&to=0,2,-7" [--gfx high,low] [--style kunta]... [--empty] [--size 800x450] [--flags a,b]
//                            [--before <commit>]: the same rooms from that commit too, beside them in sheet-<style>.png
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
    style: { type: "string", multiple: true },
    before: { type: "string" },
    size: { type: "string", default: "800x450" },
    flags: { type: "string", default: "" },
    empty: { type: "boolean", default: false },
  },
});
const [out] = positionals;
if (!out || !opt.room)
  throw new Error(
    'usage: node tests/e2e/rooms.mjs <out dir> --room "v12@from=2,1.9,4&to=-1,1.2,-3" [--gfx high,low] [--style kunta]... [--empty] [--size 800x450] [--flags a,b] [--before <commit>]',
  );
const [width, height] = opt.size.split("x").map(Number);

const styles = opt.style ?? [""];
const game = path.resolve(import.meta.dirname, "../..");
const git = (...args) => execFileSync("git", ["-C", game, ...args], { encoding: "utf8" }).trim();

/** Draws every room as the game tree at `root` has it, in one style; returns the shots' paths. */
async function shoot(root, style, dir, cacheDir) {
  // the commit before may not know a flag that this tree adds
  const fault = (m) => m.type() === "error" || (root === game && m.text().startsWith("[flags] unknown"));
  const server = await createServer({
    root,
    configFile: path.join(root, "vite.config.ts"),
    cacheDir,
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  const page = await browser.newPage({ viewport: { width, height } });
  const shots = [];
  try {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => fault(m) && errors.push(m.text().slice(0, 600)));
    const query = new URLSearchParams({ ...(style && { style }), ...(opt.flags && { flags: opt.flags }) });
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/rooms.html?${query}`);
    await Promise.race([
      page.waitForSelector("body[data-ready]", { state: "attached", timeout: 60000 }),
      page.waitForEvent("pageerror", { timeout: 60000 }).then((e) => Promise.reject(e)),
    ]);
    mkdirSync(dir, { recursive: true });
    for (const tier of opt.gfx.split(",")) {
      for (const [i, spec] of opt.room.entries()) {
        const at = spec.indexOf("@");
        const room = at < 0 ? spec : spec.slice(0, at);
        const ask = `room=${room}&gfx=${tier}${opt.empty ? "&people=0" : ""}${at < 0 ? "" : `&${spec.slice(at + 1)}`}`;
        const { info, png } = await page.evaluate((q) => ({ info: window.__rooms.draw(q), png: window.__rooms.png() }), ask);
        const shot = path.join(dir, `${i + 1}-${room}-${tier}${styles.length > 1 ? `-${style}` : ""}.png`);
        writeFileSync(shot, Buffer.from(png.split(",")[1], "base64"));
        shots.push(shot);
        console.log(JSON.stringify({ shot, ...info }));
      }
    }
    if (errors.length) {
      console.log(JSON.stringify({ errors }));
      failed = true;
    }
  } finally {
    await page.close();
    await server.close();
  }
  return shots;
}

/** Before on the left, after on the right, one row a picture. */
async function sheet(before, after, file) {
  const img = (shot) => `<img src="data:image/png;base64,${readFileSync(shot).toString("base64")}">`;
  const rows = after.map((shot, i) => `<p>${path.basename(shot, ".png")}</p><div>${img(before[i])}${img(shot)}</div>`);
  const page = await browser.newPage({ viewport: { width: width * 2 + 8, height } });
  await page.setContent(
    `<style>body{margin:0;background:#111;color:#fff;font:16px sans-serif}div{display:flex;gap:8px}p,h2{margin:6px 8px}h2{width:${width - 16}px}img{width:${width}px}</style><div><h2>before (${opt.before.replace(/[<&]/g, "")})</h2><h2>after</h2></div>${rows.join("")}`,
  );
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
  console.log(JSON.stringify({ sheet: file }));
}

const browser = await chromium.launch({ args: GPU_ARGS });
let failed = false;
let temp;
const removeTemp = () => {
  if (!temp) return;
  rmSync(temp, { recursive: true, force: true });
  git("worktree", "prune");
  temp = undefined;
};
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    removeTemp();
    process.exit(130);
  });
try {
  let old;
  if (opt.before) {
    const commit = git("rev-parse", "--verify", `${opt.before}^{commit}`);
    temp = mkdtempSync(path.join(tmpdir(), "rooms-before-"));
    const tree = path.join(temp, "tree");
    git("worktree", "add", "--quiet", "--detach", tree, commit);
    old = path.join(tree, path.relative(git("rev-parse", "--show-toplevel"), game));
    symlinkSync(path.join(game, "node_modules"), path.join(old, "node_modules"));
  }
  for (const style of styles) {
    const before = old && (await shoot(old, style, path.join(out, "before"), path.join(temp, "vite")));
    const after = await shoot(game, style, out);
    if (before) await sheet(before, after, path.join(out, `sheet-${style || "default"}.png`));
  }
} catch (e) {
  console.log(JSON.stringify({ error: e.message }));
  failed = true;
} finally {
  await browser.close();
  removeTemp();
}
process.exit(failed ? 1 : 0);
