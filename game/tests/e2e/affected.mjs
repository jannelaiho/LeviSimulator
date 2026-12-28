// Which e2e tests a change needs, from the files it touches and covers.json.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { scanJobs } from "./jobs.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const loadMap = (jobs = scanJobs()) => {
  const map = JSON.parse(fs.readFileSync(path.join(HERE, "covers.json"), "utf8"));
  map.tests = {};
  map.flags = {};
  const shared = Object.fromEntries(map.shared.map((p) => [p, []]));
  for (const j of jobs.filter((j) => j.name)) {
    map.tests[j.name] = { script: j.script, covers: j.covers };
    for (const f of j.flags) (map.flags[f] ??= []).push(j.name);
    for (const p of j.shared) (shared[p] ??= []).push(j.name);
  }
  map.shared = shared;
  return map;
};

export const matches = (entry, file) => (entry.endsWith("/") ? file.startsWith(entry) : file === entry);

/** The harness: a new helper for step files is passed on by a line here. */
export const HARNESS = "game/tests/e2e/lib.mjs";
const PASSED_ON = /^(import|export)\s+(\*(\s+as\s+\w+)?|\{[^{}]*\}|\w+)\s+from\s+"[^"\n]+";$/gm;

/** Whether a diff (`-U0`) only adds whole `import … from` and `export … from` statements. */
export function onlyPassesOn(diff) {
  const changed = diff.split("\n").filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l));
  if (!changed.length || changed.some((l) => l.startsWith("-"))) return false;
  const added = changed.map((l) => l.slice(1)).join("\n");
  return !added.replace(PASSED_ON, "").trim();
}

export function affected(files, map, { flags = [], scripts = {}, smoke = true, cap = map.cap ?? null, passesOn = false } = {}) {
  const full = [];
  const tests = new Map();
  const named = new Set();
  const score = new Map();
  const dropped = [];
  const unmapped = [];
  const add = (name, why, byFile = false) => {
    if (!byFile) named.add(name);
    if (!tests.has(name)) tests.set(name, []);
    if (!tests.get(name).includes(why)) tests.get(name).push(why);
  };
  const ignore = map.ignore.map((r) => new RegExp(r));
  let code = false;
  for (const f of files) {
    if (ignore.some((r) => r.test(f))) continue;
    code = true;
    if (passesOn && f === HARNESS) continue;
    if (map.full.some((e) => matches(e, f))) {
      full.push(f);
      continue;
    }
    if (smoke && map.netSmoke.covers.some((e) => matches(e, f))) for (const n of map.netSmoke.tests) add(n, `${f} (net smoke)`);
    const shared = Object.keys(map.shared).find((e) => matches(e, f));
    if (shared) {
      if (smoke) for (const s of map.smoke) add(s, `${f} (shared: smoke)`);
      for (const name of map.shared[shared]) add(name, `${f} (shared)`);
      continue;
    }
    let hit = false;
    const test = /^game\/tests\/e2e\/tests\/(.+)$/.exec(f);
    const helper = /^game\/tests\/e2e\/helpers\/(.+)$/.exec(f);
    const byFile = [];
    for (const [name, t] of Object.entries(map.tests)) {
      if ((test && t.script === test[1]) || (helper && (scripts[name] ?? "").includes(`helpers/${helper[1]}`))) {
        add(name, f);
        hit = true;
      } else if (t.covers.some((e) => matches(e, f))) {
        byFile.push(name);
        hit = true;
      }
    }
    for (const name of byFile) {
      add(name, f, true);
      score.set(name, (score.get(name) ?? 0) + 1 / byFile.length);
    }
    if (!hit) unmapped.push(f);
  }
  for (const fl of flags) for (const name of map.flags[fl] ?? []) add(name, `flag ${fl}`);
  if (code && smoke) for (const s of map.smoke) add(s, "smoke");
  if (cap != null && !full.length) {
    const ranked = [...tests.keys()].filter((n) => !named.has(n)).sort((a, b) => score.get(b) - score.get(a) || (a < b ? -1 : 1));
    const room = Math.max(0, cap - [...named].filter((n) => !map.smoke.includes(n) && !map.netSmoke.tests.includes(n)).length);
    for (const name of ranked.slice(room)) {
      tests.delete(name);
      dropped.push(name);
    }
  }
  return { full, tests, unmapped, dropped };
}

const git = (args) => execFileSync("git", args, { encoding: "utf8" }).trim();

// Without this a stale origin/main makes every file main gained since look changed.
const quiet = (cwd) => (args) => execFileSync("git", args, { encoding: "utf8", cwd, stdio: ["ignore", "pipe", "ignore"] }).trim();

// Parents (newest first) of the merges of main into this branch since `from`; another merged branch already holds this branch's own work.
export function mainParents(from, cwd = undefined) {
  const git = quiet(cwd);
  const mains = lines(git(["for-each-ref", "--format=%(refname)", "refs/remotes/*/main", "refs/heads/main"]));
  const isMain = (c) =>
    mains.some((m) => {
      try {
        git(["merge-base", "--is-ancestor", c, m]);
        return true;
      } catch {
        return false;
      }
    });
  return lines(git(["log", "--merges", "--first-parent", "--format=%P", `${from}..HEAD`]))
    .map((l) => l.split(" ")[1])
    .filter(Boolean)
    .filter((p) => isMain(p));
}

export function mergedFromMain(from, files, dirty = new Set(), cwd = undefined) {
  const git = quiet(cwd);
  const parents = mainParents(from, cwd);
  const same = (f, ref) => {
    try {
      return git(["rev-parse", `HEAD:${f}`]) === git(["rev-parse", `${ref}:${f}`]);
    } catch {
      return false;
    }
  };
  return new Set(files.filter((f) => !dirty.has(f) && parents.some((p) => same(f, p))));
}

export const flagsInDiff = (diff) => [...new Set([...diff.matchAll(/^[+-]export const ([A-Z][A-Z0-9_]*)_ENABLED/gm)].map((m) => m[1].toLowerCase()))];
const lines = (s) => (s ? s.split("\n").filter(Boolean) : []);

function main() {
  const base = process.argv[2] ?? "origin/main";
  const smoke = !process.argv.slice(3).includes("--no-smoke");
  const capped = !process.argv.slice(3).includes("--no-cap") && (process.argv[2] === undefined || /^origin\//.test(process.argv[2]));
  process.chdir(git(["rev-parse", "--show-toplevel"]));
  let from;
  try {
    from = execFileSync("git", ["merge-base", base, "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    console.log(`no such base: ${base} (try git fetch, or name a branch or tag that exists)`);
    console.log("FULL");
    return;
  }
  const dirty = new Set([...lines(git(["diff", "--name-only", "--no-renames", "HEAD"])), ...lines(git(["ls-files", "--others", "--exclude-standard"]))]);
  const changed = [...new Set([...lines(git(["diff", "--name-only", "--no-renames", from])), ...dirty])];
  const merged = mergedFromMain(from, changed, dirty);
  const files = changed.filter((f) => !merged.has(f));
  const ownBase = mainParents(from)[0] ?? from;
  const flags = flagsInDiff(git(["diff", "-U0", "--no-renames", ownBase, "--", "game/src/flags.ts"]));
  const passesOn = onlyPassesOn(git(["diff", "-U0", "--no-renames", ownBase, "--", HARNESS]));
  const map = loadMap();
  const scripts = {};
  for (const [name, t] of Object.entries(map.tests)) {
    const p = path.join(HERE, "tests", t.script);
    if (fs.existsSync(p)) scripts[name] = fs.readFileSync(p, "utf8");
  }
  const r = affected(files, map, { flags, scripts, smoke, passesOn, ...(capped ? {} : { cap: null }) });
  console.log(`${files.length} files changed since ${base}`);
  const flagsTs = fs.readFileSync("game/src/flags.ts", "utf8");
  const off = flags.filter((fl) => new RegExp(`^export const ${fl.toUpperCase()}_ENABLED: boolean = false;`, "m").test(flagsTs) && map.flags[fl]?.length);
  if (off.length) {
    console.log(`FLAGS=${off.join(",")}`);
    console.log(`FLAG_TESTS=${[...new Set(off.flatMap((fl) => map.flags[fl]))].join("|")}`);
  }
  for (const fl of flags) if (!map.flags[fl]?.length) console.log(`flag ${fl}: no e2e test covers it`);
  for (const f of r.unmapped) console.log(`not in covers.json: ${f} (no e2e test maps it: smoke only)`);
  if (r.full.length) {
    console.log(`full suite, because of: ${r.full.join(" ")}`);
    console.log(`FALLBACK="${[...r.tests.keys()].join("|")}"`);
    console.log("FULL");
    return;
  }
  const width = Math.max(0, ...[...r.tests.keys()].map((n) => n.length));
  for (const [name, why] of r.tests) console.log(`${name.padEnd(width)}  ${why.slice(0, 4).join(", ")}${why.length > 4 ? `, +${why.length - 4} more` : ""}`);
  if (r.dropped.length) console.log(`left out by the cap of ${map.cap} tests beyond the smoke set (add --no-cap to run them): ${r.dropped.join(" ")}`);
  console.log(r.tests.size ? `ONLY="${[...r.tests.keys()].join("|")}"` : "NONE");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
