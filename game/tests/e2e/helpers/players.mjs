// Keeps online players open in one room and runs step files as they are saved: tools/run-e2e.sh --players N (docs/agent-testing-run.md).
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import * as lib from "../lib.mjs";

const IDLE_MS = 30 * 60_000;
const STEP_MS = 10 * 60_000;
const dir = path.resolve(process.env.E2E_STEPS);
const count = Number(process.env.E2E_PLAYERS ?? 2);
const view = process.env.E2E_PHONE
  ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
  : { viewport: { width: 1280, height: 720 } };
const stop = path.join(dir, "stop");
const outFile = (name) => path.join(dir, `${name}.out`);
mkdirSync(dir, { recursive: true });

const report = (name, text) => {
  writeFileSync(`${outFile(name)}.part`, `${text}\n`);
  renameSync(`${outFile(name)}.part`, outFile(name));
  console.log(`players: ${name}: ${text}`);
};
const timed = (step) => {
  let timer;
  const late = new Promise((_, no) => {
    timer = setTimeout(() => no(new Error("the step took more than 10 minutes")), STEP_MS);
  });
  return Promise.race([step, late]).finally(() => clearTimeout(timer));
};
const stepFiles = () =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".mjs"))
    .sort();

// also when a step or the watchdog kills this process, so nobody waits for a dead run
process.on("exit", (code) => report("ready", `ended (exit ${code})`));
const browser = await chromium.launch({ args: lib.GPU_ARGS });
try {
  const players = [];
  for (let i = 0; i < count; i++) {
    const page = lib.watchErrors(await (await browser.newContext(view)).newPage());
    players.push(await lib.startQuiet(page, { online: true, query: "&noairport" }));
  }
  const [A, B, C, D] = players;
  lib.check(players.length === count, `${count} players online`);
  report("ready", `${count} online`);
  const ran = new Map();
  let lastStep = Date.now();
  while (browser.isConnected() && !existsSync(stop) && Date.now() - lastStep < IDLE_MS) {
    for (const file of stepFiles()) {
      if (existsSync(stop)) break;
      const full = path.join(dir, file);
      const at = statSync(full, { throwIfNoEntry: false })?.mtimeMs;
      if (at === undefined || ran.get(file) === at) continue;
      ran.set(file, at);
      const name = path.basename(file, ".mjs");
      rmSync(outFile(name), { force: true });
      try {
        const { default: step } = await import(`${pathToFileURL(full).href}?at=${at}`);
        report(name, JSON.stringify((await timed(step({ A, B, C, D, players, browser, lib }))) ?? "done", null, 1));
      } catch (e) {
        report(name, `ERROR ${e?.stack ?? e}`);
      }
      lastStep = Date.now();
    }
    await lib.sleep(300);
  }
  lib.check(browser.isConnected(), "the browser stayed open to the end");
} catch (e) {
  await lib.exception(e);
}
await lib.finish(browser);
