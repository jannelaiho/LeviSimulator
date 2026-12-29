import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unitPart } from "./helpers/unitPart.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const LIMIT_MS = 120000;
const TIMES = path.join(dir, "..", "node_modules", ".cache", "unit-times.json");
// slowest tests start first so the pool does not end waiting on one long test
let last = {};
try {
  last = JSON.parse(fs.readFileSync(TIMES, "utf8"));
} catch {}
// node tests/unit.mjs [jobs] [name]...   the names run only the tests whose file name contains one of them
// --random 0.999 (from 0 up to, not including, 1) makes Math.random always give that number
const args = process.argv.slice(2);
const randomAt = args.indexOf("--random");
const random = randomAt < 0 ? undefined : (args.splice(randomAt, 2)[1] ?? "");
if (random !== undefined && !/^0(\.\d+)?$/.test(random)) {
  console.log(`UNIT FAILED: --random takes a number from 0 up to, not including, 1, such as 0.999, not "${random}"`);
  process.exit(2);
}
const count = args.find((a) => /^\d+$/.test(a));
const names = args.filter((a) => a !== count);
const found = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith("-unit.mjs") && (!names.length || names.some((n) => f.includes(n))))
  .sort();
// UNIT_PART=2/3 runs the second third of them, for checks that are split over several machines
const part = process.env.UNIT_PART;
// a test may start this file again
delete process.env.UNIT_PART;
if (part && names.length) {
  console.log("UNIT FAILED: UNIT_PART goes with no test names");
  process.exit(2);
}
const files = unitPart(found, part).sort((a, b) => (last[b] ?? Infinity) - (last[a] ?? Infinity));
const unmatched = names.filter((n) => !found.some((f) => f.includes(n)));
if (unmatched.length) {
  console.log(`UNIT FAILED: no test file name contains ${unmatched.join(", ")}`);
  process.exit(2);
}
// UNIT_JOBS leaves cores free for the browser tests run beside, which time out when starved
const jobs = Math.max(1, Number(count) || Math.min(8, Number(process.env.UNIT_JOBS) || os.availableParallelism()));

const helpers = ["shortStacks.mjs", "ordinaryDay.mjs"];
if (random !== undefined) {
  helpers.push("fixedRandom.mjs");
  process.env.UNIT_RANDOM = random;
}
const preload = helpers.flatMap((f) => ["--import", path.join(dir, "helpers", f)]);
const run = (f) =>
  new Promise((done) => {
    const out = [];
    const t0 = Date.now();
    const p = spawn(process.execPath, [...preload, path.join(dir, f)], { cwd: path.join(dir, "..") });
    p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => out.push(d));
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      p.kill("SIGKILL");
    }, LIMIT_MS);
    p.on("close", (code) => {
      clearTimeout(timer);
      if (late) out.push(Buffer.from(`FAIL still running after ${LIMIT_MS / 1000} s: stopped\n`));
      done({ f, code: late ? 124 : code, out: Buffer.concat(out).toString(), s: (Date.now() - t0) / 1000 });
    });
  });

// the tests that only read the built village take turns in one process, which builds it once
const runTogether = (group) =>
  new Promise((finish) => {
    const waiting = [...group];
    const done = [];
    let out = "";
    let t0 = Date.now();
    let timer;
    let built = false;
    let ended = false;
    const p = spawn(process.execPath, [...preload, path.join(dir, "helpers", "villageRun.mjs"), ...group.map((f) => path.join(dir, f))], {
      cwd: path.join(dir, ".."),
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    const settle = (code) => {
      done.push({ f: waiting.shift(), code, out, s: (Date.now() - t0) / 1000 });
      out = "";
      t0 = Date.now();
    };
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        out += `FAIL still running after ${LIMIT_MS / 1000} s: stopped\n`;
        p.kill("SIGKILL");
      }, LIMIT_MS);
    };
    watch();
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("message", (m) => {
      built ||= m.built === true;
      ended ||= m.ended === true;
      if (m.out !== undefined) out += m.out;
      if (m.done === undefined) return;
      settle(m.code);
      watch();
    });
    // the last messages can arrive after the process has closed
    const messagesRead = once(p, "disconnect");
    p.on("close", async (code, signal) => {
      await messagesRead;
      clearTimeout(timer);
      if (!built) {
        const why = `${out}FAIL not run: the shared village was not built\n`;
        while (waiting.length) {
          out = why;
          settle(code || 1);
        }
      }
      if (waiting.length && !ended) {
        out += `FAIL not finished: its process ended (${signal ?? `exit ${code}`})\n`;
        settle(code || 1);
      }
      // a test that crashed, changed the village or left something running ends the process: the rest get a new one
      finish(waiting.length ? [...done, ...(await runTogether(waiting))] : done);
    });
  });
const readsVillage = files.filter((f) => /^(?:import|const) \{ readVillage \}/m.test(fs.readFileSync(path.join(dir, f), "utf8"))).sort();
const together = readsVillage.length > 1 ? readsVillage : [];
const tasks = files.filter((f) => !together.includes(f)).map((f) => async () => [await run(f)]);
if (together.length) tasks.unshift(() => runTogether(together));

const results = [];
let next = 0;
const worker = async () => {
  while (next < tasks.length) results.push(...(await tasks[next++]()));
};
const t0 = Date.now();
await Promise.all(Array.from({ length: jobs }, worker));
const failed = results.filter((r) => r.code !== 0);
try {
  fs.mkdirSync(path.dirname(TIMES), { recursive: true });
  fs.writeFileSync(TIMES, JSON.stringify({ ...last, ...Object.fromEntries(results.map((r) => [r.f, r.s])) }));
} catch (e) {
  console.log(`unit: could not record the test times (${e.message}); next run starts them in name order`);
}
for (const r of [...results].sort((a, b) => (a.f < b.f ? -1 : 1)))
  process.stdout.write(`--- ${r.f} (${r.s.toFixed(1)} s${r.code ? `, exit ${r.code}` : ""})\n${r.out}`);
console.log(
  `unit: ${files.length - failed.length} of ${files.length} passed${part ? ` (part ${part})` : ""}${random === undefined ? "" : ` with Math.random at ${random}`} in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${jobs} at once`,
);
for (const r of failed) console.log(`UNIT FAILED: ${r.f}`);
// not process.exit: on a pipe it drops the output not yet written, and the failed names are last
process.exitCode = failed.length ? 1 : 0;
