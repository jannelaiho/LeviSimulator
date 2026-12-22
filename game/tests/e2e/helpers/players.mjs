// Keeps online players open in one room and runs step files as they are saved: tools/run-e2e.sh --players N (docs/agent-testing-run.md).
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, devices, webkit } from "playwright";
import * as lib from "../lib.mjs";

const IDLE_MS = 30 * 60_000;
const STEP_MS = 10 * 60_000;
const dir = path.resolve(process.env.E2E_STEPS);
const count = Number(process.env.E2E_PLAYERS ?? 2);
const engine = process.env.E2E_WEBKIT ? webkit : chromium;
const PHONE =
  engine === webkit ? devices["iPhone 13 landscape"] : { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const view = process.env.E2E_PHONE ? PHONE : { viewport: { width: 1280, height: 720 } };
const query = `&noairport${lib.debugQuery(process.env.E2E_QUERY ?? "")}`;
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
const browser = await engine.launch(engine === chromium ? { args: lib.GPU_ARGS } : {});
try {
  const players = [];
  const join = async (options) => {
    const page = lib.watchErrors(await (await browser.newContext(options)).newPage());
    players.push(await lib.startQuiet(page, { online: true, query }));
    return page;
  };
  const openPhone = () => join(PHONE);
  for (let i = 0; i < count; i++) await join(view);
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
        const [A, B, C, D] = players;
        report(name, JSON.stringify((await timed(step({ A, B, C, D, players, browser, lib, openPhone }))) ?? "done", null, 1));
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
