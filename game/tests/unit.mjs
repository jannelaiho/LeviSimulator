import { spawn } from "node:child_process";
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
const args = process.argv.slice(2);
const count = args.find((a) => /^\d+$/.test(a));
const names = args.filter((a) => a !== count);
const found = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith("-unit.mjs") && (!names.length || names.some((n) => f.includes(n))))
  .sort();
// UNIT_PART=2/3 runs the second third of them, for checks that are split over several machines
const part = process.env.UNIT_PART;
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

const preload = ["shortStacks.mjs", "ordinaryDay.mjs"].flatMap((f) => ["--import", path.join(dir, "helpers", f)]);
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

const results = new Array(files.length);
let next = 0;
const worker = async () => {
  while (next < files.length) {
    const i = next++;
    results[i] = await run(files[i]);
  }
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
  `unit: ${files.length - failed.length} of ${files.length} passed${part ? ` (part ${part})` : ""} in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${jobs} at once`,
);
for (const r of failed) console.log(`UNIT FAILED: ${r.f}`);
// not process.exit: on a pipe it drops the output not yet written, and the failed names are last
process.exitCode = failed.length ? 1 : 0;
