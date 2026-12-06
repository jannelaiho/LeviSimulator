// Which e2e tests a change needs, from the files it touches and covers.json.
//   node tests/e2e/affected.mjs [base]     base: a branch or tag (default origin/main; the last release tag for a release)
// Compares <base>...HEAD plus anything not committed yet. Prints one line per test with the files that chose it,
// then the last line: ONLY="a|b|c" (the tests plus the smoke set), FULL (run the whole suite) or NONE (no e2e).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const loadMap = () => JSON.parse(fs.readFileSync(path.join(HERE, "covers.json"), "utf8"));

/** A covers.json path: one ending in "/" covers everything under it, any other names one file. */
export const matches = (entry, file) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry);

/**
 * files: changed paths from the repository root. flags: lower-case flag names whose line in flags.ts changed.
 * scripts: test job -> its script source (to find which tests import a changed helper).
 * Returns { full: [reasons], tests: Map(name -> [reasons]), unmapped: [files] }.
 */
export function affected(files, map, { flags = [], scripts = {} } = {}) {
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
    if (map.shared.some((e) => matches(e, f))) {
      for (const s of map.smoke) add(s, `${f} (shared: smoke)`);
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
  if (code) for (const s of map.smoke) add(s, "smoke");
  return { full, tests, unmapped };
}

const git = (args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const lines = (s) => (s ? s.split("\n").filter(Boolean) : []);

function main() {
  const base = process.argv[2] ?? "origin/main";
  process.chdir(git(["rev-parse", "--show-toplevel"]));
  const files = [
    ...new Set([
      ...lines(git(["diff", "--name-only", `${base}...HEAD`])),
      ...lines(git(["diff", "--name-only", "HEAD"])),
      ...lines(git(["ls-files", "--others", "--exclude-standard"])),
    ]),
  ];
  const flagDiff = git(["diff", "-U0", base, "--", "game/src/flags.ts"]);
  const flags = [...new Set([...flagDiff.matchAll(/^[+-]export const ([A-Z_]+)_ENABLED/gm)].map((m) => m[1].toLowerCase()))];
  const map = loadMap();
  const scripts = {};
  for (const [name, t] of Object.entries(map.tests)) {
    const p = path.join(HERE, "tests", t.script);
    if (fs.existsSync(p)) scripts[name] = fs.readFileSync(p, "utf8");
  }
  const r = affected(files, map, { flags, scripts });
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
