import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { helperWatch } from "./e2e/helpers/helperWatch.mjs";
import { looksOf, pausedLine, phoneContext, sidewaysLater } from "./e2e/helpers/playerLooks.mjs";
import { runGroup } from "./e2e/helpers/runGroup.mjs";
import { shiftedClock } from "./e2e/helpers/shiftedClock.mjs";
import { dateTogether } from "./e2e/lib.mjs";
import { formatResult, pageFaults, RunStopped, stepLimit, stepRunner, stopWatch } from "./e2e/helpers/stepResult.mjs";

const PNG = [0x89, 0x50, 0x4e, 0x47];
const JPG = [0xff, 0xd8, 0xff];
const bytes = (start, length) => Buffer.concat([Buffer.from(start), Buffer.alloc(length - start.length, 7)]);
const pictures = mkdtempSync(path.join(tmpdir(), "levi-pictures-"));
const inPictures = (file) => path.join(pictures, file);
const png = bytes(PNG, 214 * 1024);
const jpg = new Uint8Array(bytes(JPG, 3 * 1024));
assert.equal(formatResult(undefined), '"done"');
assert.deepEqual(JSON.parse(formatResult({ a: [1, 2] })), { a: [1, 2] });

// tools/run-e2e.sh --players starts a copy of players.mjs from a folder beside helpers/, so its imports must resolve there
const players = readFileSync(new URL("./e2e/helpers/players.mjs", import.meta.url), "utf8");
const imports = [...players.matchAll(/(?: from |import\()"(\.[^"]+)"/g)];
assert.ok(imports.length > 5, "the imports are found");
for (const [, from] of imports) assert.ok(existsSync(new URL(from, new URL("./e2e/copy/", import.meta.url))), from);
const reports = [];
// from here on the runner takes every uncaught error, a failed check of this test included, and may keep it to itself
process.exitCode = 1;
const uncaught = [];
process.on("uncaughtExceptionMonitor", (e) => uncaught.push(e));
process.on("exit", (code) => code && console.log("FAIL the test did not reach its end; uncaught:", uncaught, "reports left:", reports));
const runStep = stepRunner((name, text) => reports.push([name, text]), pictures);
const soon = (ms) => new Promise((r) => setTimeout(r, ms));
await runStep("good", async () => 7);
assert.deepEqual(reports.pop(), ["good", "7"]);
await runStep("bad", async () => {
  throw new Error("in the step");
});
assert.match(reports.pop()[1], /^ERROR Error: in the step/);
await runStep("look", async () => png);
assert.deepEqual(reports.pop(), ["look", `"[picture, 214 kB: ${inPictures("look-1.png")}]"`]);
assert.deepEqual(readFileSync(inPictures("look-1.png")), png);
await runStep("sides", async () => ({ shots: [png, jpg], heights: new Uint8Array(2048), n: 3 }));
assert.deepEqual(JSON.parse(reports.pop()[1]), {
  shots: [`[picture, 214 kB: ${inPictures("sides-1.png")}]`, `[picture, 3 kB: ${inPictures("sides-2.jpg")}]`],
  heights: "[bytes, 2 kB]",
  n: 3,
});
assert.deepEqual(new Uint8Array(readFileSync(inPictures("sides-2.jpg"))), jpg);
const acts = [];
await runStep("forgotten", async () => {
  void Promise.reject(new Error("nobody waits"));
  await soon(50);
  acts.push("forgotten");
  return "played on";
});
await runStep("after", async () => acts.push("after"));
assert.deepEqual(acts, ["forgotten", "after"], "a step with a background error still ends before the next begins");
assert.deepEqual(reports.pop(), ["after", "2"]);
assert.equal(reports.length, 1, "a step is reported once");
assert.match(reports.pop()[1], /^ERROR in the background: Error: nobody waits[\s\S]*\n"played on"$/);
await runStep("timer", async () => {
  setTimeout(() => {
    throw new Error("too late");
  }, 20);
  return "done early";
});
assert.deepEqual(reports.pop(), ["timer", '"done early"']);
await runStep("innocent", async () => {
  await soon(60);
  return "fine";
});
assert.deepEqual(reports.pop(), ["innocent", '"fine"']);
const [name, text] = reports.pop();
assert.equal(name, "timer", "a late error goes to the step that caused it");
assert.match(text, /^ERROR in the background: Error: too late[\s\S]*\n"done early"$/);
assert.deepEqual(reports, []);
uncaught.length = 0;

await runStep(
  "paused",
  async () => 1,
  async () => "WARNING paused",
);
assert.deepEqual(reports.pop(), ["paused", "WARNING paused\n1"]);

await runStep("flood", async () => `shot: ${"A".repeat(8_000_000)}`);
const [, flood] = reports.pop();
assert.ok(flood.length < 3000, "a long result is cut");
assert.match(flood, /^"shot: AAA[\s\S]*\nCUT: 8000 kB in all, the first 2 kB shown, the rest is in /);
assert.equal(readFileSync(inPictures("flood-full.txt"), "utf8").length, 8_000_008);

const player = (paused, closed = false) => ({ isClosed: () => closed, evaluate: async () => paused });
assert.equal(await pausedLine([player(false), player(true, true)]), null);
assert.match(await pausedLine([player(true), player(false), player(true)]), /open for A, C:/);
const gone = { isClosed: () => false, evaluate: () => Promise.reject(new Error("navigating")) };
assert.match(await pausedLine([gone, player(true)]), /open for B:/);

assert.deepEqual(looksOf("phone+kunta,painted", 2), [
  { screen: "phone", style: "kunta" },
  { screen: "desktop", style: "painted" },
]);
assert.deepEqual(looksOf("desktop,", 2, "phone"), [
  { screen: "desktop", style: null },
  { screen: "phone", style: null },
]);
assert.equal(looksOf("", 3, "phone").length, 3);
assert.deepEqual(looksOf("phone-small+kunta", 1), [{ screen: "phone-small", style: "kunta" }]);
assert.deepEqual(phoneContext("webkit").viewport, { width: 844, height: 390 });
assert.deepEqual(phoneContext("webkit").screen, { width: 844, height: 390 });
assert.deepEqual(phoneContext("chromium", "phone-small").viewport, { width: 667, height: 375 });
assert.equal(phoneContext("firefox").isMobile, undefined);
const sized = [];
const screenOf = (upright, width, height) => ({
  evaluate: async () => upright,
  viewportSize: () => ({ width, height }),
  setViewportSize: async (size) => sized.push(size),
});
assert.equal(await sidewaysLater(screenOf(false, 844, 390)), null);
const turn = await sidewaysLater(screenOf(true, 390, 844));
assert.equal(sized.length, 0, "no new size before the page has left the game");
await turn();
assert.deepEqual(sized.pop(), { width: 844, height: 390 });
assert.throws(() => looksOf("phone", 2), /names 1 players, the run has 2/);
assert.throws(() => looksOf("kunta&x=1", 1), /not a screen or a style/);

const faults = pageFaults();
faults.add("A", "warning", "[events] hook dropped TypeError: x is undefined\n    at frame");
faults.add("A", "warning", "[events] hook dropped TypeError: x is undefined\n    at later");
faults.add("B", "log", "Error: only logged");
faults.add("B", "warning", "a warning with no fault");
faults.add("B", "pageerror", "boom");
assert.equal(faults.take(), "PAGE A: [events] hook dropped TypeError: x is undefined\nPAGE B: boom");
assert.equal(faults.take(), null);

const limit = stepLimit(20);
assert.equal(
  await limit.run(
    "quick",
    soon(1).then(() => 3),
  ),
  3,
);
assert.equal(limit.line(), null);
let end;
await assert.rejects(limit.run("slow", new Promise((r) => (end = r))), /took more than/);
assert.match(limit.line(), /still running after its time limit: slow\./);
await limit.run("slow", soon(1));
assert.match(limit.line(), /slow/, "a rerun of the same step does not clear the first one");
end();
await soon(1);
assert.equal(limit.line(), null);

let stopAsked = false;
const stopping = stopWatch(() => stopAsked, 5);
assert.equal(await stopping.race(soon(1).then(() => "ended")), "ended");
let closeBrowser;
const endless = runStep("endless", () =>
  stopping.race(
    new Promise((_, no) => {
      closeBrowser = () => {
        no(new Error("the browser has been closed"));
        void Promise.reject(new Error("a forgotten click"));
      };
    }),
  ),
);
await soon(20);
assert.deepEqual(reports, []);
assert.equal(stopping.signal.aborted, false);
stopAsked = true;
await Promise.race([endless, soon(2000)]);
assert.deepEqual(reports, [["endless", "CUT OFF: the run was stopped before this ended"]]);
assert.equal(stopping.signal.aborted, true);
closeBrowser();
await soon(20);
assert.equal(reports.length, 1, "what fails because the browser closes is not reported");
await assert.rejects(stopping.race(new Promise(() => {})), RunStopped);

assert.equal((await runGroup("sh", ["-c", "echo built"])).stdout, "built\n");
await assert.rejects(runGroup("sh", ["-c", "echo a type error; exit 2"]), { stdout: "a type error\n", message: /ended with exit 2$/ });
await assert.rejects(runGroup("levi-no-such-command", []), { code: "ENOENT" });
const orphan = path.join(pictures, "orphan");
writeFileSync(inPictures("inner.sh"), 'touch "$1.started"; sleep 1; touch "$1"\n');
writeFileSync(inPictures("outer.sh"), 'sh "$(dirname "$0")/inner.sh" "$1"; true\n');
const { href } = new URL("./e2e/helpers/runGroup.mjs", import.meta.url);
const leave = `import { runGroup } from "${href}"; void runGroup("sh", process.argv.slice(1)); setTimeout(() => process.exit(0), 400);`;
const left = spawnSync(process.execPath, ["--input-type=module", "-e", leave, inPictures("outer.sh"), orphan]);
assert.equal(left.status, 0, String(left.stderr));
assert.ok(existsSync(`${orphan}.started`));
await soon(1200);
assert.equal(existsSync(orphan), false, "what a command started ends with the run");

const helperDir = path.join(pictures, "helpers");
mkdirSync(path.join(helperDir, "node_modules"), { recursive: true });
const inHelpers = (file) => path.join(helperDir, file);
writeFileSync(inHelpers("inner.mjs"), "export const n = 1;\n");
writeFileSync(inHelpers("outer.mjs"), 'export { n } from "./inner.mjs";\n');
writeFileSync(inHelpers("step.mjs"), 'export { n } from "./outer.mjs";\n');
writeFileSync(inHelpers("node_modules/package.mjs"), "export const n = 1;\n");
writeFileSync(inHelpers("route.mjs"), "export const n = 1;\n");
writeFileSync(inHelpers("play.mjs"), 'export { n } from "./route.mjs";\n');
writeFileSync(inHelpers("ownplay.mjs"), 'export { n } from "./play.mjs";\n');
const helpers = helperWatch({ renewable: ["play.mjs", "route.mjs"].map(inHelpers) });
const load = (file, query = "") => import(pathToFileURL(inHelpers(file)).href + query);
const step = async (at) => {
  helpers.reload();
  return (await load("step.mjs", `?at=${at}`)).n;
};
assert.equal(await step(1), 1);
writeFileSync(inHelpers("old.cjs"), "exports.n = 1;\n");
writeFileSync(inHelpers("common.mjs"), 'import old from "./old.cjs";\nexport const n = old.n;\n');
const shared = new URL("./e2e/helpers/part.mjs", import.meta.url).href;
writeFileSync(inHelpers("borrow.mjs"), `export * as part from "${shared}";\n`);
assert.equal((await load("borrow.mjs", "?at=1")).part, await import(shared), "a step gets the run's own copy of a shared helper");
assert.equal((await load("common.mjs", "?at=1")).n, 1);
await load("node_modules/package.mjs");
writeFileSync(inHelpers("kept.mjs"), "export const n = 1;\n");
await load("kept.mjs");
assert.equal(helpers.line(), null);
writeFileSync(inHelpers("inner.mjs"), "export const n = 2;\n");
assert.equal(await step(2), 2, "a step run again gets a helper changed below the one it imports");
writeFileSync(inHelpers("old.cjs"), "exports.n = 2;\n");
helpers.reload();
assert.equal((await load("common.mjs", "?at=2")).n, 2, "a CommonJS helper is loaded again too");
for (const file of ["kept.mjs", "node_modules/package.mjs"]) writeFileSync(inHelpers(file), "export const n = 2;\n");
assert.match(helpers.line(), /since this run loaded it: \S*kept\.mjs\. The run keeps/);
writeFileSync(inHelpers("kept.mjs"), "export const n = 1;\n");
assert.equal(helpers.line(), null, "a module put back as it was is no trouble");

const run = await load("play.mjs");
const viaOwn = async (at) => (await load("ownplay.mjs", `?at=${at}`)).n;
assert.equal(await viaOwn(1), 1);
helpers.reload();
assert.equal(helpers.renewed(), null, "the run's own play helpers serve until one is edited");
writeFileSync(inHelpers("route.mjs"), "export const n = 2;\n");
helpers.reload();
assert.equal(helpers.line(), null, "play helpers loaded again are not reported as old");
assert.equal((await import(helpers.renewed())).n, 2, "an edit below play.mjs reaches the next step");
assert.equal(await viaOwn(2), 2, "a step's own helper gets the new play helpers too");
assert.equal(await load("play.mjs"), run, "the run itself keeps its copy");
const once = helpers.renewed();
helpers.reload();
assert.equal(helpers.renewed(), once, "nothing is loaded again without an edit");
writeFileSync(inHelpers("route.mjs"), "export const n = 3;\n");
helpers.reload();
assert.equal((await import(helpers.renewed())).n, 3, "a second edit counts too");

const clockDir = mkdtempSync(path.join(tmpdir(), "levi-clock-"));
process.on("exit", () => {
  for (const made of [clockDir, pictures]) rmSync(made, { recursive: true, force: true });
});
const clockFile = path.join(clockDir, "clock");
writeFileSync(clockFile, "0\n");
const clock = shiftedClock(clockFile);
await assert.rejects(clock.set("not a time", []), /not a time/);
await assert.rejects(clock.set(new Date(Date.now() - 86_400_000).toISOString(), []), /behind the clock/);
await assert.rejects(clock.set(new Date(Date.now() + 3 * 86_400_000).toISOString(), []), /too far to step through.*reload: true/);
assert.equal(readFileSync(clockFile, "utf8"), "0\n", "a refused jump moves nothing");

const DAY = Date.parse("2026-12-31T21:00:00Z");
const SLOWEST_HEARD_MS = 8500;
const jump = async (seconds, { evaluateMs = 40, reloadMs = null } = {}) => {
  writeFileSync(clockFile, "0\n");
  let wall = DAY;
  let told = -Infinity;
  const steps = [];
  const page = {
    evaluate: async (_, [, ms]) => {
      steps.push(ms / 1000);
      wall += evaluateMs;
      told = wall;
    },
    waitForFunction: async () => {
      wall = Math.max(wall, told + SLOWEST_HEARD_MS);
    },
  };
  const reload = async (_, whileAway) => {
    whileAway();
    wall += reloadMs;
  };
  const fake = shiftedClock(clockFile, {
    now: () => wall,
    sleep: async (ms) => {
      wall += ms + 15;
    },
  });
  const late = await fake.set(new Date(DAY + seconds * 1000).toISOString(), [page, page], reloadMs === null ? null : reload);
  const offset = Number(readFileSync(clockFile, "utf8"));
  assert.equal(offset, steps.at(-1) ?? 0, "server and pages end on the same offset");
  assert.ok(Number.isInteger(offset), "the Worker's clock reads whole seconds only");
  assert.ok(
    steps.every((s, i) => s >= (steps[i - 1] ?? 0)),
    "never backwards",
  );
  return { steps, late, past: (wall + offset * 1000 - DAY) / 1000 - seconds };
};
for (const seconds of [0, 3, 6.5, 7, 30, 61, 66, 67, 73, 599.4, 600]) {
  const { steps, late, past } = await jump(seconds);
  assert.ok(past >= 0 && past < 0.5, `a jump of ${seconds} s ends ${past} s past the time asked for`);
  assert.ok(Math.abs(late - past) < 0.001, "and says so");
  assert.ok(
    steps.every((s, i) => s - (steps[i - 1] ?? 0) <= 60),
    "in steps the room survives",
  );
}
assert.ok((await jump(600, { evaluateMs: 1000 })).past < 0.5, "slow pages do not make it late");
assert.ok((await jump(3 * 86_400, { reloadMs: 50_000 })).past < 0.5, "a reload lands early and steps the rest");
assert.ok((await jump(30, { reloadMs: 5000 })).past < 0.5, "a reload for a short jump does not go back");
const slowReload = await jump(3 * 86_400, { reloadMs: 200_000 });
assert.ok(slowReload.late > 79 && slowReload.late < 82, `a reload that takes too long says how late it is: ${slowReload.late}`);

await assert.rejects(dateTogether([{ evaluate: async () => false }], "2026-12-31T23:59:00"), /cannot read/);
const seasonPage = (follows) => {
  const waits = [];
  return {
    waits,
    evaluate: async () => true,
    waitForFunction: async (fn) => {
      waits.push(String(fn));
      if (!follows) throw new Error("Timeout 5000ms exceeded");
      return { jsonValue: async () => true };
    },
  };
};
const followed = seasonPage(true);
await dateTogether([followed], "2026-12-31T23:59");
assert.ok(followed.waits.length === 1 && /__leviSeason\.season !==/.test(followed.waits[0]), "a new date is waited for until the page's season has followed");
await assert.rejects(dateTogether([seasonPage(true), seasonPage(false)], "2026-12-31"), /did not follow/, "a page whose season stays says so");

process.exitCode = 0;
console.log("step result unit: ALL OK");
