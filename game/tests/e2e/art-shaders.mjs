// Compiles the world's shaders, a person, vehicles and an animal in every art style and fails on a shader error.
//   node tests/e2e/art-shaders.mjs [--since <git ref>] [--style painted]
// With --since it runs only when a file that can change a style's shaders differs from that commit; test:pr runs it so.
// It waits for its browser slots by itself (gate.sh).
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { createServer } from "vite";
import { changedArtShader } from "../helpers/artShaders.mjs";
import { noteShadersPassed, shadersMark } from "../helpers/doneFor.mjs";
import { leftMainAt } from "./helpers/leftMain.mjs";
import { GPU_ARGS } from "./lib.mjs";

const { values: opt } = parseArgs({ options: { since: { type: "string" }, style: { type: "string" } } });
const root = path.resolve(import.meta.dirname, "../..");
const repo = path.dirname(root);

const gated = process.env.ART_SHADERS_GATED === "1";

if (opt.since && !gated) {
  const why = changedArtShader(repo, opt.since);
  if (!why) {
    console.log("art-shaders: skipped, no changed file can affect a style's shaders");
    process.exit(0);
  }
  console.log(`art-shaders: runs because of ${why}`);
}

if (!gated) {
  // same process group as this one, so that a caller which ends the group on a time limit ends the browsers too
  const run = spawnSync("sh", [path.join(import.meta.dirname, "gate.sh"), process.execPath, ...process.argv.slice(1)], {
    stdio: "inherit",
    env: { ...process.env, ART_SHADERS_GATED: "1" },
  });
  if (run.error) console.error(`art-shaders: FAILED: ${run.error.message}`);
  process.exit(run.status ?? 1);
}

/** What the change says about shaders now, so that tools/open-pr.sh does not ask for a check that passed. */
function markNow() {
  try {
    const since = opt.since ? execFileSync("git", ["-C", repo, "merge-base", opt.since, "HEAD"], { encoding: "utf8" }).trim() : leftMainAt(repo, "HEAD", null);
    return shadersMark(repo, since);
  } catch (e) {
    console.log(`art-shaders: tools/open-pr.sh will not know of this run: ${e.message}`);
    return "";
  }
}
const mark = opt.style ? "" : markNow();

/** Three prints a screenful per shader error; the reasons and the marked lines say it, and variants of a shader repeat them. */
function brief(message) {
  const lines = message.split("\n").filter((line) => /^(ERROR|> \d)/.test(line));
  return lines.length ? lines.map((line) => line.replace(/^ERROR: \d+:\d+:|^> \d+:/, " ").trim()).join("\n    ") : message.slice(0, 600);
}

const server = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  logLevel: "silent",
  server: { host: "127.0.0.1", port: 0, hmr: false },
});
await server.listen();

// Vite rebuilds its dependency cache while the first pages load, and a page that asked for the old one fails.
const STALE_DEPS = /Outdated Optimize Dep|Failed to fetch dynamically imported module/;

async function loadStyle(style) {
  // One browser per style: pages of one browser wait for each other's shader compiling.
  const browser = await chromium.launch({ args: GPU_ARGS });
  const errors = [];
  let programs = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 160, height: 90 } });
    page.on("console", (m) => m.type() === "error" && errors.push(brief(m.text())));
    const crashed = new Promise((_, reject) => {
      page.on("pageerror", reject);
      page.on("crash", () => reject(new Error("the page crashed")));
    });
    await Promise.race([
      crashed,
      page
        .goto(`http://127.0.0.1:${server.httpServer.address().port}/shaders.html?style=${style}`)
        .then(() => page.waitForSelector("body[data-ready]", { state: "attached", timeout: 180000 })),
    ]);
    programs = Number(await page.evaluate(() => document.body.dataset.programs));
    if (!programs) errors.push("no shader was compiled");
  } catch (e) {
    errors.push(e.message);
  } finally {
    await browser.close();
  }
  return { errors, programs };
}

async function errorsIn(style) {
  let { errors, programs } = await loadStyle(style);
  if (errors.some((e) => STALE_DEPS.test(e))) {
    console.log(`art-shaders: ${style}: loading again, Vite replaced its dependencies under the page`);
    ({ errors, programs } = await loadStyle(style));
  }
  if (!errors.length) console.log(`art-shaders: ${style}: OK, ${programs} shader programs`);
  for (const e of new Set(errors)) console.log(`art-shaders: ${style}: FAILED: ${e}`);
  return errors.length;
}

let failed = true;
try {
  const { ART_STYLES, NO_STYLE } = await server.ssrLoadModule("/src/art/styles.ts");
  const styles = [...ART_STYLES.map((s) => s.id), NO_STYLE].filter((id) => !opt.style || id === opt.style);
  if (!styles.length) throw new Error(`no art style "${opt.style}"`);
  const counts = await Promise.all(styles.map(errorsIn));
  failed = counts.some((n) => n > 0);
} finally {
  await server.close();
}
if (!failed && mark) {
  try {
    if (markNow() === mark) noteShadersPassed(repo, mark);
    else console.log("art-shaders: files changed during the run, so tools/open-pr.sh will ask for another one");
  } catch (e) {
    console.log(`art-shaders: tools/open-pr.sh will not know of this run: ${e.message}`);
  }
}
process.exit(failed ? 1 : 0);
