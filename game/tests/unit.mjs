// Runs every tests/*-unit.mjs at once (no unit test shares a port or a file), prints each one's output whole, in
// name order, and exits 1 if any failed. A test still running after 120 s is stopped and fails.
//   node tests/unit.mjs [jobs]   (npm run test:unit)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const LIMIT_MS = 120000;
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith("-unit.mjs"))
  .sort();
const jobs = Math.max(1, Number(process.argv[2]) || Math.min(8, os.availableParallelism()));

const run = (f) =>
  new Promise((done) => {
    const out = [];
    const t0 = Date.now();
    const p = spawn(process.execPath, [path.join(dir, f)], { cwd: path.join(dir, "..") });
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
for (const r of results) process.stdout.write(`--- ${r.f} (${r.s.toFixed(1)} s${r.code ? `, exit ${r.code}` : ""})\n${r.out}`);
console.log(`unit: ${files.length - failed.length} of ${files.length} passed in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${jobs} at once`);
if (failed.length) console.log(`FAILED: ${failed.map((r) => r.f).join(" ")}`);
process.exit(failed.length ? 1 : 0);
