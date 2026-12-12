// The E2E job list, read from the test scripts instead of a shared file, so two branches that each add a test touch
// different files and never conflict. A script declares itself in its leading `//` comment block, one fact per line:
//   // e2e: <job name> <low|full>      required; low = logic test (low graphics), full = visual test
//   // covers: <path>                  a file (or a folder ending in /) the test covers; repeat the line per path
//   // flag: <name>                    runs when src/flags.ts gains <NAME>_ENABLED
//   // shared: <path>                  runs (with the smoke set) when this shared file changes
// Order is the measured time, longest first, from a cache file written after a run (never committed); a test with no
// measurement yet comes after the measured ones, by name.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TESTS_DIR = path.join(HERE, "tests");
export const TIMES = process.env.E2E_TIMES ?? path.join(HERE, "../../node_modules/.cache/e2e-times.txt");

const KEY = /^\/\/ (e2e|covers|flag|shared): *(.+?) *$/;

export function parseHeader(text, script) {
  const job = { script, name: null, gfx: null, covers: [], flags: [], shared: [] };
  for (const line of text.split("\n")) {
    if (!line.startsWith("//")) break;
    const m = KEY.exec(line);
    if (!m) continue;
    if (m[1] === "e2e") {
      const [name, gfx, ...extra] = m[2].split(/\s+/);
      if (!/^[a-z0-9-]+$/.test(name ?? "") || !["low", "full"].includes(gfx) || extra.length) throw new Error(`${script}: bad "// e2e:" line: ${line}`);
      job.name = name;
      job.gfx = gfx;
    } else if (m[1] === "covers") job.covers.push(m[2]);
    else if (m[1] === "flag") job.flags.push(m[2]);
    else job.shared.push(m[2]);
  }
  return job;
}

// Every script in tests/ with its declared job (a script with no "// e2e:" line gets name null).
export function scanJobs(dir = TESTS_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".mjs"))
    .sort()
    .map((f) => parseHeader(fs.readFileSync(path.join(dir, f), "utf8"), f));
}

export function readTimes(file = TIMES) {
  const t = new Map();
  try {
    for (const l of fs.readFileSync(file, "utf8").split("\n")) {
      const [n, s] = l.split(" ");
      if (n && Number(s) >= 0) t.set(n, Number(s));
    }
  } catch {}
  return t;
}

export function ordered(jobs, times) {
  return [...jobs].sort((a, b) => (times.get(b.name) ?? -1) - (times.get(a.name) ?? -1) || (a.name < b.name ? -1 : 1));
}

// Merge the seconds of a run (run.sh's times.txt lines "<name> rc=<rc> <secs>s tries=<n>") into the cache. A test that
// did not run keeps its old time; a run that crashed is not a measurement.
export function remember(timesTxt, file = TIMES) {
  const t = readTimes(file);
  for (const l of fs.readFileSync(timesTxt, "utf8").split("\n")) {
    const m = /^([a-z0-9-]+) rc=(\d+) (\d+)s tries=1$/.exec(l);
    if (m && m[2] === "0") t.set(m[1], Number(m[3]));
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, [...t].map(([n, s]) => `${n} ${s}`).join("\n") + "\n");
}

function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "list") {
    const jobs = scanJobs();
    const bad = jobs.filter((j) => !j.name).map((j) => j.script);
    if (bad.length) throw new Error(`no "// e2e: <name> <low|full>" line in: ${bad.join(" ")}`);
    const names = jobs.map((j) => j.name);
    const dup = names.filter((n, i) => names.indexOf(n) !== i);
    if (dup.length) throw new Error(`job name used twice: ${dup.join(" ")}`);
    for (const j of ordered(jobs, readTimes())) console.log(`${j.name} ${j.gfx} ${j.script}`);
  } else if (cmd === "remember") remember(arg);
  else {
    console.error("usage: node jobs.mjs list | remember <times.txt>");
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
