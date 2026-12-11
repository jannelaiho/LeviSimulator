// The E2E baseline of main: what the smoke set and the tests in known-failures.txt did on a recent commit of main,
// recorded on demand by .github/workflows/e2e-baseline.yml on the e2e-baseline branch. A pull request whose run
// fails compares its failures with it instead of running main again.
//   node baseline.mjs collect <out> <sha> <selection>  prints the baseline JSON of a finished run.sh output directory
//   node baseline.mjs compare <out>                    prints, for each test that failed in <out>, whether the same
//                                                      checks fail on main; never fails the caller (exit 0)
//   node baseline.mjs tests <list>                     prints the tests known-failures.txt names, as an ONLY= regex
// E2E_BASELINE_REPO names the repository that holds the baseline (default jannelaiho/LeviSimulator).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { failLines, knownIssues, parseKnown, unseen } from "./known.mjs";

export const BRANCH = "e2e-baseline";
const REPO = process.env.E2E_BASELINE_REPO || "jannelaiho/LeviSimulator";
const V = /^(\[[0-9.]+s\] )?/;
const DISPATCH = `gh api -X POST repos/${REPO}/actions/workflows/e2e-baseline.yml/dispatches -f ref=main`;

const read = (file) => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};
const lines = (log) => log.split("\n").map((l) => l.replace(V, ""));

/** The runs of each test in run.sh's times.txt (`<test> rc=<n> <s>s tries=<n>`), in order. */
export function parseTimes(text) {
  const runs = new Map();
  for (const line of text.split("\n")) {
    const m = /^(\S+) rc=(\d*) (\d+)s tries=(\d+)$/.exec(line.trim());
    if (!m) continue;
    if (!runs.has(m[1])) runs.set(m[1], []);
    runs.get(m[1]).push({ rc: m[2] === "" ? null : Number(m[2]), seconds: Number(m[3]), tries: Number(m[4]) });
  }
  return runs;
}

/**
 * One test's result, judged as run.sh judges it: pass, flaky (failed in the pool, passed alone), skip, known (failed
 * only in listed checks), fail (a FAIL line), crash (no FAIL line, non-zero exit) or no-verdict.
 */
export function testResult(entries, test, runs, log, try1) {
  const last = runs?.at(-1);
  const rc = last?.rc ?? null;
  const out = { result: "", rc, seconds: last?.seconds ?? null, tries: last?.tries ?? 0, fails: failLines(log) };
  const ran = lines(log);
  const issues = rc === 1 || rc === 124 ? knownIssues(entries, test, log) : null;
  if (!last) out.result = "not-run";
  else if (issues) Object.assign(out, { result: "known", issues });
  else if (out.fails.length > 0 || ran.includes("SOME FAILED")) out.result = "fail";
  else if (rc !== 0) out.result = "crash";
  // failed in the pool and skipped alone: the skip does not cancel the failure
  // (a pool run killed with no FAIL line was a crash)
  else if (ran.some((l) => l.startsWith("SKIP ")) && out.tries === 2) {
    const fails = failLines(try1);
    Object.assign(out, fails.length > 0 ? { result: "fail", fails } : { result: "crash", tail: try1.split("\n").slice(-12).join("\n") });
  } else if (ran.some((l) => l.startsWith("SKIP "))) out.result = "skip";
  else if (!ran.includes("ALL OK") || !ran.some((l) => l.startsWith("PASS "))) out.result = "no-verdict";
  else out.result = out.tries === 2 ? "flaky" : "pass";
  if (out.result === "flaky") out.firstFails = failLines(try1);
  if ((out.result === "crash" && !out.tail) || out.result === "no-verdict") out.tail = log.split("\n").slice(-12).join("\n");
  return out;
}

/** The test names of the jobs in a run (jobs-all.txt, `<test> <gfx> <script>` per line). */
const jobNames = (out) =>
  read(path.join(out, "jobs-all.txt"))
    .split("\n")
    .map((l) => l.split(" ")[0])
    .filter(Boolean);

export function collect(out, sha, selection, entries) {
  const runs = parseTimes(read(path.join(out, "times.txt")));
  const tests = {};
  const notSeen = [];
  for (const test of jobNames(out)) {
    const log = read(path.join(out, `${test}.log`));
    tests[test] = testResult(entries, test, runs.get(test), log, read(path.join(out, `${test}.try1.log`)));
    for (const e of unseen(entries, test, log)) notSeen.push(`${test}: /${e.source}/ (#${e.issue})`);
  }
  return {
    sha,
    recordedAt: new Date().toISOString(),
    selection,
    render: process.env.E2E_RENDER ?? (process.platform === "darwin" ? "gpu" : "software"),
    tests,
    knownNotSeen: notSeen,
  };
}

/** A FAIL line with its numbers taken out, so that "money 2500 → 2497" and "money 2500 → 2499" count as one check. */
export const checkOf = (fail) => fail.replace(/\d+(\.\d+)?/g, "#").trim();

/**
 * What the baseline says about each test that failed in this run: whether main failed the same checks, passed, or
 * was not run. Returns report lines; a test that passed, skipped or was known here is left out.
 */
export function compare(baseline, mine) {
  const out = [];
  const at = `main ${baseline.sha.slice(0, 7)}`;
  for (const [test, r] of Object.entries(mine)) {
    if (!["fail", "crash", "no-verdict"].includes(r.result)) continue;
    const b = baseline.tests[test];
    if (!b) {
      out.push(`${test}: not in the baseline of ${at}; compare by hand (the e2e skill)`);
      continue;
    }
    if (r.result !== "fail") {
      out.push(`${test}: ${r.result} here; on ${at} it was ${b.result}`);
      continue;
    }
    const theirs = new Set([...(b.fails ?? []), ...(b.firstFails ?? [])].map(checkOf));
    const same = r.fails.filter((f) => theirs.has(checkOf(f)));
    const fresh = r.fails.filter((f) => !theirs.has(checkOf(f)));
    if (fresh.length === 0) out.push(`${test}: every failed check also fails on ${at} (${b.result} there): not caused by this branch`);
    else if (same.length === 0) out.push(`${test}: none of its failed checks fail on ${at} (${b.result} there)`);
    else out.push(`${test}: ${same.length} of its failed checks also fail on ${at}; these do not:`);
    if (same.length > 0 && fresh.length > 0) for (const f of fresh) out.push(`    ${f}`);
  }
  return out;
}

/** The baseline of a commit of main, or the latest one; null with a reason when there is none to read. */
function fetchBaseline(sha) {
  const get = (file) =>
    JSON.parse(
      execFileSync("gh", ["api", "-H", "Accept: application/vnd.github.raw", `repos/${REPO}/contents/${file}?ref=${BRANCH}`], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  if (sha) {
    try {
      return get(`runs/${sha}.json`);
    } catch {
      // no baseline of that commit: the latest one is still worth comparing with
    }
  }
  return get("main.json");
}

/** `git <args…> <remote>/main` with the canonical repository's remote: upstream in a fork's checkout, else origin. */
function onMain(...args) {
  for (const remote of ["upstream", "origin"]) {
    try {
      return execFileSync("git", [...args, `${remote}/main`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      // no such remote here
    }
  }
  return "";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...rest] = process.argv.slice(2);
  const here = path.dirname(new URL(import.meta.url).pathname);
  const known = () => parseKnown(read(process.env.E2E_KNOWN || path.join(here, "known-failures.txt")));
  if (mode === "collect") {
    const [out, sha, selection] = rest;
    console.log(JSON.stringify(collect(out, sha, selection, known()), null, 1));
  } else if (mode === "tests") {
    // every entry, "software" ones too: the baseline is what decides whether a listed check still fails
    console.log([...new Set(parseKnown(read(rest[0]), true).map((e) => e.test))].join("|"));
  } else if (mode === "compare") {
    const [out] = rest;
    const entries = known();
    const runs = parseTimes(read(path.join(out, "times.txt")));
    const mine = {};
    for (const t of jobNames(out)) mine[t] = testResult(entries, t, runs.get(t), read(path.join(out, `${t}.log`)), "");
    const base = onMain("merge-base", "HEAD");
    let baseline;
    try {
      baseline = fetchBaseline(base);
    } catch {
      console.log(
        `e2e baseline: no baseline read from the ${BRANCH} branch of ${REPO} (none recorded yet, or gh cannot reach it); record one with: ${DISPATCH}`,
      );
      process.exit(0);
    }
    const report = compare(baseline, mine);
    if (report.length === 0) process.exit(0);
    const which = baseline.sha === base ? "this branch's base" : `not this branch's base ${base.slice(0, 7) || "(unknown)"}`;
    // a baseline of main's latest commit (as last fetched) is as good as it gets: another run would only skip
    if (baseline.sha !== base && baseline.sha !== onMain("rev-parse"))
      console.log(`e2e baseline: for a baseline of the current main, start one with: ${DISPATCH}`);
    console.log(`e2e baseline: main ${baseline.sha.slice(0, 7)} (${which}), recorded ${baseline.recordedAt}, ${baseline.render} WebGL`);
    for (const l of report) console.log(`  ${l}`);
  } else {
    console.error("usage: node baseline.mjs collect <out> <sha> <selection> | compare <out> | tests <list>");
    process.exit(2);
  }
}
