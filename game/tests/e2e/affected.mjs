// Which e2e tests a change needs, from the files it touches and covers.json.
//   node tests/e2e/affected.mjs [base] [--no-smoke]  base: a branch or tag (default origin/main)
// Compares <base>...HEAD plus anything not committed yet. Prints one line per test with the files that chose it,
// then the last line: ONLY="a|b|c" (the tests plus the smoke set), FULL (run the whole suite) or NONE (no e2e).
// A base that does not exist prints one line and FULL.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const loadMap = () => JSON.parse(fs.readFileSync(path.join(HERE, "covers.json"), "utf8"));

/** A covers.json path: one ending in "/" covers everything under it, any other names one file. */
export const matches = (entry, file) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry);

export const RUN_SH = "game/tests/e2e/run.sh";
/** A job line of run.sh's lists: "<name> <low|full> <script>.mjs". */
const JOB = /^([a-z0-9-]+)\s+(?:low|full)\s+\S+\.mjs\s*$/;

/**
 * The changed lines of run.sh (a `git diff -U0` of it) -> { added: [job names], other: true when anything but
 * job lines and comment lines changed }. Removed job lines need nothing run.
 */
export function runShChange(diff) {
  const added = [];
  let other = false;
  for (const l of diff.split("\n")) {
    if (!/^[+-]/.test(l) || /^(\+\+\+|---) /.test(l)) continue;
    // a comment line runs nothing
    if (/^\s*#/.test(l.slice(1))) continue;
    const job = JOB.exec(l.slice(1));
    if (!job) other = true;
    else if (l[0] === "+") added.push(job[1]);
  }
  return { added, other };
}

/**
 * files: changed paths from the repository root. flags: lower-case flag names whose line in flags.ts changed.
 * scripts: test job -> its script source (to find which tests import a changed helper).
 * runSh: runShChange() of run.sh's diff; without it a changed run.sh means the full suite.
 * Returns { full: [reasons], tests: Map(name -> [reasons]), unmapped: [files] }.
 */
export function affected(files, map, { flags = [], scripts = {}, runSh = null, smoke = true } = {}) {
  const full = [];
  const tests = new Map();
  const unmapped = [];
  const add = (name, why) => {
    if (!tests.has(name)) tests.set(name, []);
    if (!tests.get(name).includes(why)) tests.get(name).push(why);
  };
  const ignore = map.ignore.map((r) => new RegExp(r));
  let code = false;
  for (const f of files) {
    if (ignore.some((r) => r.test(f))) continue;
    code = true;
    if (map.full.some((e) => matches(e, f))) {
      full.push(f);
      continue;
    }
    if (f === RUN_SH) {
      if (!runSh || runSh.other) full.push(f);
      else for (const name of runSh.added) add(name, `${f} (job added)`);
      continue;
    }
    const shared = Object.keys(map.shared).find((e) => matches(e, f));
    if (shared) {
      if (smoke) for (const s of map.smoke) add(s, `${f} (shared: smoke)`);
      for (const name of map.shared[shared]) add(name, `${f} (shared)`);
      continue;
    }
    let hit = false;
    const test = /^game\/tests\/e2e\/tests\/(.+)$/.exec(f);
    const helper = /^game\/tests\/e2e\/helpers\/(.+)$/.exec(f);
    for (const [name, t] of Object.entries(map.tests)) {
      if ((test && t.script === test[1]) || (helper && (scripts[name] ?? "").includes(`helpers/${helper[1]}`)) || t.covers.some((e) => matches(e, f))) {
        add(name, f);
        hit = true;
      }
    }
    if (!hit) unmapped.push(f);
  }
  for (const fl of flags) for (const name of map.flags[fl] ?? []) add(name, `flag ${fl}`);
  if (code && smoke) for (const s of map.smoke) add(s, "smoke");
  return { full, tests, unmapped };
}

const git = (args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const lines = (s) => (s ? s.split("\n").filter(Boolean) : []);

function main() {
  const base = process.argv[2] ?? "origin/main";
  const smoke = !process.argv.slice(3).includes("--no-smoke");
  process.chdir(git(["rev-parse", "--show-toplevel"]));
  let from;
  try {
    // the fork point: what the base gained since then is not this change's
    from = execFileSync("git", ["merge-base", base, "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    console.log(`no such base: ${base} (try git fetch, or name a branch or tag that exists)`);
    console.log("FULL");
    return;
  }
  const files = [
    ...new Set([
      ...lines(git(["diff", "--name-only", "--no-renames", from])), // the fork point against the working tree: commits and uncommitted edits
      ...lines(git(["ls-files", "--others", "--exclude-standard"])),
    ]),
  ];
  const flagDiff = git(["diff", "-U0", "--no-renames", from, "--", "game/src/flags.ts"]);
  const flags = [...new Set([...flagDiff.matchAll(/^[+-]export const ([A-Z_]+)_ENABLED/gm)].map((m) => m[1].toLowerCase()))];
  const map = loadMap();
  const scripts = {};
  for (const [name, t] of Object.entries(map.tests)) {
    const p = path.join(HERE, "tests", t.script);
    if (fs.existsSync(p)) scripts[name] = fs.readFileSync(p, "utf8");
  }
  const runSh = runShChange(git(["diff", "-U0", "--no-renames", from, "--", RUN_SH]));
  const r = affected(files, map, { flags, scripts, runSh, smoke });
  console.log(`${files.length} files changed since ${base}`);
  for (const fl of flags) if (!map.flags[fl]?.length) console.log(`flag ${fl}: no e2e test covers it`);
  for (const f of r.unmapped) console.log(`not in covers.json: ${f} (no e2e test maps it: smoke only)`);
  if (r.full.length) {
    console.log(`full suite, because of: ${r.full.join(" ")}`);
    console.log("FULL");
    return;
  }
  const width = Math.max(0, ...[...r.tests.keys()].map((n) => n.length));
  for (const [name, why] of r.tests) console.log(`${name.padEnd(width)}  ${why.slice(0, 4).join(", ")}${why.length > 4 ? `, +${why.length - 4} more` : ""}`);
  console.log(r.tests.size ? `ONLY="${[...r.tests.keys()].join("|")}"` : "NONE");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
