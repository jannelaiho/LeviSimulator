// Node unit checks for the nightly E2E baseline of main (tests/e2e/baseline.mjs), no browser: a run's results are read
// as run.sh judges them, and a pull request's failures are told apart from failures main has too.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkOf, collect, compare, parseTimes, testResult } from "./e2e/baseline.mjs";
import { parseKnown } from "./e2e/known.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const log = (...lines) => lines.map((l, i) => `[${i}.5s] ${l}`).join("\n");
const entries = parseKnown("touch #336 ^mounted layout$\n", true);

const times = parseTimes("sanity rc=0 61s tries=1\ntouch rc=1 116s tries=1\nfeed rc=1 70s tries=1\nfeed rc=0 74s tries=2\ntotal 300s\n");
ok(times.get("feed").length === 2 && times.get("feed")[1].tries === 2 && !times.has("total"), "times.txt keeps every run of a test");

const r = (test, runs, l, t1 = "") => testResult(entries, test, runs, l, t1);
ok(r("sanity", times.get("sanity"), log("PASS a", "ALL OK")).result === "pass", "exit 0, a PASS line and ALL OK is a pass");
ok(r("touch", times.get("touch"), log("PASS a", "FAIL mounted layout", "SOME FAILED")).result === "known", "only listed checks failed: known");
ok(r("touch", times.get("touch"), log("FAIL mounted layout", "FAIL other", "SOME FAILED")).result === "fail", "one unlisted check makes it a failure");
const flaky = r("feed", times.get("feed"), log("PASS a", "ALL OK"), log("FAIL banner", "SOME FAILED"));
ok(flaky.result === "flaky" && flaky.firstFails[0] === "banner", "failed in the pool and passed alone is flaky, with its first failures");
ok(r("x", [{ rc: 137, seconds: 3, tries: 2 }], log("PASS a")).result === "crash", "a kill with no FAIL line is a crash");
ok(r("x", [{ rc: 0, seconds: 3, tries: 1 }], log("SKIP no relay")).result === "skip", "a SKIP is a skip, not a pass");
ok(r("x", [{ rc: 0, seconds: 3, tries: 1 }], log("PASS a")).result === "no-verdict", "no ALL OK is no verdict");
const sf = r(
  "x",
  [
    { rc: 1, seconds: 3, tries: 1 },
    { rc: 0, seconds: 3, tries: 2 },
  ],
  log("SKIP no relay"),
  log("FAIL wave", "SOME FAILED"),
);
ok(sf.result === "fail" && sf.fails[0] === "wave", "failed in the pool and skipped alone is a failure, with the pool's checks");
const sk = r(
  "x",
  [
    { rc: 124, seconds: 3, tries: 1 },
    { rc: 0, seconds: 3, tries: 2 },
  ],
  log("SKIP no relay"),
  log("PASS a"),
);
ok(sk.result === "crash" && sk.tail.includes("PASS a"), "killed in the pool with no FAIL line and skipped alone is a crash");
ok(r("x", undefined, "").result === "not-run", "a test with no run is not-run");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "baseline-unit-"));
fs.writeFileSync(path.join(dir, "jobs-all.txt"), "sanity low sanity.mjs\ntouch low touch.mjs\n");
fs.writeFileSync(path.join(dir, "times.txt"), "sanity rc=0 61s tries=1\ntouch rc=0 100s tries=1\n");
fs.writeFileSync(path.join(dir, "sanity.log"), log("PASS a", "ALL OK"));
fs.writeFileSync(path.join(dir, "touch.log"), log("PASS mounted layout", "ALL OK"));
const b = collect(dir, "abc1234def", "sanity|touch", entries);
fs.rmSync(dir, { recursive: true });
ok(b.sha === "abc1234def" && b.tests.sanity.result === "pass" && b.tests.touch.result === "pass", "collect reads every job of the run");
ok(b.knownNotSeen.length === 1 && b.knownNotSeen[0].includes("#336"), "collect lists a known failure that held on main");

ok(checkOf("money 2500 → 2497 (1.5 s)") === checkOf("money 2500 → 2499 (2.25 s)"), "numbers do not tell two runs of a check apart");
const baseline = {
  sha: "abc1234def",
  tests: {
    things: { result: "fail", fails: ['prompt at the ATM ("")'] },
    sanity: { result: "pass", fails: [] },
    radio: { result: "pass", fails: [] },
    social: { result: "flaky", fails: [], firstFails: ["wave seen"] },
  },
};
const mine = {
  things: { result: "fail", fails: ['prompt at the ATM ("")'] },
  sanity: { result: "fail", fails: ["reached the lift"] },
  social: { result: "fail", fails: ["wave seen", "hug seen"] },
  touch: { result: "known", fails: ["mounted layout"] },
  radio: { result: "crash", fails: [] },
  ios: { result: "fail", fails: ["x"] },
};
const rep = compare(baseline, mine);
ok(
  rep.some((l) => l.startsWith("things: every failed check also fails on main abc1234")),
  "a failure main has too is called not this branch's",
);
ok(
  rep.some((l) => l.startsWith("sanity: none of its failed checks fail on main")),
  "a test that passes on main is called out",
);
ok(rep.some((l) => l.startsWith("social: 1 of its failed checks")) && rep.includes("    hug seen"), "a partly shared failure lists the new checks");
ok(!rep.some((l) => l.startsWith("touch")), "a known failure is not reported again");
ok(
  rep.some((l) => l.startsWith("radio: crash here")) && rep.some((l) => l.startsWith("ios: not in the baseline")),
  "crashes and unrecorded tests are reported",
);

console.log(bad ? `SOME FAILED (${bad})` : "ALL OK");
process.exit(bad ? 1 : 0);
