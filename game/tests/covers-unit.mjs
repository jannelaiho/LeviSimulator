// Node unit checks for the e2e impact map (tests/e2e/covers.json) and the picker that reads it (tests/e2e/affected.mjs):
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { affected, loadMap, mergedFromMain, RUN_SH, runShChange } from "./e2e/affected.mjs";

const game = fileURLToPath(new URL("..", import.meta.url));
const repo = path.join(game, "..");
const map = loadMap();

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// Only tracked scripts count: an agent's untracked ad-hoc look script in tests/ must not fail the check.
const tracked = new Set(
  execFileSync("git", ["ls-files", "--", "tests/e2e/tests"], { cwd: game, encoding: "utf8" })
    .split("\n")
    .map((f) => path.basename(f)),
);
const scripts = fs.readdirSync(path.join(game, "tests/e2e/tests")).filter((f) => f.endsWith(".mjs") && tracked.has(f));
const entries = Object.entries(map.tests);
const mapped = entries.map(([, t]) => t.script);
const noEntry = scripts.filter((s) => !mapped.includes(s));
ok(noEntry.length === 0, `every e2e script has an entry in covers.json (missing: ${noEntry.join(" ") || "none"})`);
const twice = mapped.filter((s, i) => mapped.indexOf(s) !== i);
ok(twice.length === 0, `no script is mapped twice (${twice.join(" ") || "none"})`);
const noScript = entries.filter(([, t]) => !scripts.includes(t.script)).map(([n]) => n);
ok(noScript.length === 0, `every entry names a script that exists (wrong: ${noScript.join(" ") || "none"})`);

// job names are what ONLY= selects: they must be run.sh's
const runSh = fs.readFileSync(path.join(game, "tests/e2e/run.sh"), "utf8");
const jobs = new Map([...runSh.matchAll(/^([a-z0-9-]+)\s+(?:low|full)\s+(\S+\.mjs)$/gm)].map((m) => [m[1], m[2]]));
const wrongJob = entries.filter(([n, t]) => jobs.get(n) !== t.script).map(([n]) => n);
ok(wrongJob.length === 0, `every entry is a run.sh job with the same script (wrong: ${wrongJob.join(" ") || "none"})`);
const noMap = [...jobs.keys()].filter((n) => !map.tests[n]);
ok(noMap.length === 0, `every run.sh job has an entry (missing: ${noMap.join(" ") || "none"})`);

const paths = [...map.full, ...Object.keys(map.shared), ...map.netSmoke.covers, ...entries.flatMap(([, t]) => t.covers)];
const gone = [...new Set(paths)].filter((p) => !fs.existsSync(path.join(repo, p)) || (p.endsWith("/") && !fs.statSync(path.join(repo, p)).isDirectory()));
ok(gone.length === 0, `every mapped path exists (gone: ${gone.join(" ") || "none"})`);
const named = [...map.smoke, ...map.netSmoke.tests, ...Object.values(map.flags).flat(), ...Object.values(map.shared).flat()];
const unknown = named.filter((n) => !map.tests[n]);
ok(unknown.length === 0, `the smoke set, the flag lists and the shared files' additions name known tests (unknown: ${unknown.join(" ") || "none"})`);
const flagsTs = fs.readFileSync(path.join(game, "src/flags.ts"), "utf8");
const noFlag = Object.keys(map.flags).filter((f) => !flagsTs.includes(`export const ${f.toUpperCase()}_ENABLED`));
ok(noFlag.length === 0, `every flag in the map is in src/flags.ts (unknown: ${noFlag.join(" ") || "none"})`);

const pick = (files, opt) => affected(files, map, opt);
const names = (r) => [...r.tests.keys()].sort().join(" ");
const smoke = [...map.smoke].sort().join(" ");

let r = pick(["game/src/sledhill/physics.ts"]);
ok(
  r.full.length === 0 && ["sledhill-run", "sledhill-tube", "sledhill-flow", ...map.smoke].every((n) => r.tests.has(n)),
  `a sled hill file picks the sled hill tests and the smoke set (${names(r)})`,
);
ok(!r.tests.has("pvp"), "and not unrelated tests");
r = pick(["game/src/sim/types.ts"]);
ok(r.full.length === 0 && names(r) === smoke, `shared files with no additions pick the smoke set only (${names(r)})`);
r = pick(["game/src/sim/types.ts"], { smoke: false });
ok(r.full.length === 0 && r.tests.size === 0, "a review fix with no mapped tests does not rerun smoke");
r = pick(["game/src/ui/screens.ts"]);
ok(
  r.full.length === 0 && names(r) === [...map.smoke, "loading"].sort().join(" "),
  `the loading screen picks its dedicated test and the smoke set (${names(r)})`,
);
r = pick(["game/src/sledhill/physics.ts"]);
ok(!r.tests.has("feed") && !r.tests.has("social"), "game code outside net, social and worker leaves feed and social out of smoke");
r = pick(["game/worker/room.ts"]);
ok(
  ["feed", "social", ...map.smoke].every((n) => r.tests.has(n)),
  "worker code adds feed and social to the smoke set",
);
r = pick(["game/src/net/protocol.ts"], { smoke: false });
ok(!r.tests.has("feed") && !r.tests.has("social"), "a review fix does not rerun feed and social smoke");
r = pick(["game/src/main.ts"]);
ok(r.full.length === 0 && names(r) === [...map.smoke, "flow", "timescale"].sort().join(" "), `main.ts picks the smoke set, flow and timescale (${names(r)})`);
r = pick(["game/src/main.ts"], { smoke: false });
ok(r.full.length === 0 && names(r) === "flow timescale", "a review fix keeps mapped tests but omits smoke");
r = pick(["game/worker/room.ts"]);
ok(
  r.full.length === 0 && ["pvp", "sledhill-mp", ...map.smoke].every((n) => r.tests.has(n)) && r.tests.size <= map.smoke.length + map.netSmoke.tests.length + 3,
  `the room relay picks the smoke set and a few multiplayer tests (${names(r)})`,
);
r = pick(["game/src/net/protocol.ts"]);
ok(!r.tests.has("feedtags") && !r.tests.has("meetup"), "a shared file does not pick every test that would match it");
r = pick(["game/tests/e2e/lib.mjs"]);
ok(r.full.length === 1, "the e2e harness means the full suite");
const added = runShChange("--- a/game/tests/e2e/run.sh\n+++ b/game/tests/e2e/run.sh\n@@ -40,0 +41 @@\n+newtest        low  newtest.mjs\n");
ok(added.added.join() === "newtest" && !added.other, "a run.sh diff that only adds a job line is read as that job");
r = pick([RUN_SH], { runSh: added });
ok(
  r.full.length === 0 && r.tests.has("newtest") && map.smoke.every((n) => r.tests.has(n)),
  `a new job in run.sh picks that job and the smoke set, not the full suite (${names(r)})`,
);
r = pick([RUN_SH], { runSh: runShChange("@@ -105 +105 @@\n-xargs -P 1\n+xargs -P 2\n") });
ok(r.full.length === 1, "any other change to run.sh means the full suite");
ok(runShChange("@@ -50 +50 @@\n-sit            low  sit.mjs\n").added.length === 0, "a removed job line needs nothing run");
const comment = runShChange("@@ -9,2 +9,2 @@\n-# old words\n+# new words\n-  # an indented one\n+  # reworded\n");
ok(!comment.other && comment.added.length === 0, "a changed comment line in run.sh runs nothing");
ok(runShChange("@@ -105 +105 @@\n-xargs -P 1 # one\n+xargs -P 2 # one\n").other, "a code line with a comment after it is still a change");
r = pick([RUN_SH]);
ok(r.full.length === 1, "run.sh with no diff to read means the full suite");
r = pick(["game/src/player/actions.ts"], { cap: null });
ok(r.tests.has("things") && r.tests.has("tabwheel"), `the action keys pick things (Hold E ranking) and tabwheel (${names(r)})`);
r = pick(["game/src/sim/index.ts"]);
ok(r.full.length === 1, "the sim step means the full suite");
r = pick(["tools/build_world.py"]);
ok(r.full.length === 1, "the world pipeline means the full suite");
r = pick(["tools/open-pr.sh", "tools/some-new-helper.sh", "tools/release-notes.mjs"]);
ok(r.full.length === 0 && r.tests.size === 0 && r.unmapped.length === 0, "contributor scripts need no e2e test");
r = pick(["tools/run-e2e.sh"]);
ok(r.full.length === 0 && r.tests.has("sanity"), "the e2e runner itself runs sanity and the smoke set");
r = pick(["README.md", "game/tests/e2e/README.md", ".claude/skills/e2e/SKILL.md", "game/tests/jump-unit.mjs"]);
ok(r.full.length === 0 && r.tests.size === 0 && r.unmapped.length === 0, "documents, rules and unit tests need no e2e test");
r = pick(["game/tests/e2e/tests/conga-music.mjs"]);
ok(r.tests.has("music"), "a changed test script picks its job (conga-music.mjs is music)");
r = pick(["game/tests/e2e/helpers/ride.mjs"], { scripts: { "ride-basic": 'import { x } from "../helpers/ride.mjs";', sanity: "" } });
ok(r.tests.has("ride-basic") && !r.tests.has("pvp"), "a changed helper picks the tests that import it");
r = pick(["game/src/flags.ts"], { flags: ["equip"] });
ok(
  ["tabwheel", ...map.smoke].every((n) => r.tests.has(n)) && r.full.length === 0,
  `turning on a flag picks that feature's tests, not the full suite (${names(r)})`,
);
r = pick(["game/src/somewhere/new.ts"]);
ok(r.unmapped.length === 1 && names(r) === smoke, "a file the map does not know is reported, with the smoke set");

// the cap keeps the named tests and the smoke set, and trims the tests only a changed file matched
const hubFiles = Object.entries(map.tests)
  .flatMap(([, t]) => t.covers)
  .filter((p) => !p.endsWith("/"));
const wide = [...new Set(hubFiles)].filter((p) => entriesCovering(p) >= 5).slice(0, 4);
function entriesCovering(p) {
  return entries.filter(([, t]) => t.covers.includes(p)).length;
}
r = pick(wide, { cap: 3 });
ok(
  r.tests.size <= map.smoke.length + 3 && r.dropped.length > 0,
  `the cap trims tests matched only by wide files (${r.tests.size} picked, ${r.dropped.length} left out)`,
);
r = pick(wide, { cap: null });
ok(r.dropped.length === 0 && r.tests.size > map.smoke.length + 3, "without a cap nothing is left out");
r = pick(["game/src/main.ts", ...wide], { cap: 0 });
ok(
  ["flow", "timescale", ...map.smoke].every((n) => r.tests.has(n)),
  "a cap never drops the smoke set or a shared file's named tests",
);
r = pick(["game/src/world/index.ts"]);
ok(
  r.full.length === 0 && ["roofstairs", "lift-board", "tuikku", ...map.smoke].every((n) => r.tests.has(n)),
  `a world/index.ts change picks the smoke set and a few world tests, not the full suite (${names(r)})`,
);

// A branch that merged main in must not count main's files as its own, even when its origin/main ref is stale.
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "covers-merge-"));
  const g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: tmp, encoding: "utf8" }).trim();
  const put = (f, c) => {
    fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    fs.writeFileSync(path.join(tmp, f), c);
  };
  try {
    g("init", "-q", "-b", "main");
    put("a.ts", "1");
    g("add", "."), g("commit", "-qm", "base");
    const old = g("rev-parse", "HEAD");
    g("checkout", "-q", "-b", "topic");
    put("mine.ts", "x");
    g("add", "."), g("commit", "-qm", "mine");
    g("checkout", "-q", "main");
    put("world.ts", "w");
    g("add", "."), g("commit", "-qm", "main moves");
    g("checkout", "-q", "topic");
    g("merge", "-q", "--no-edit", "main");
    const changed = ["mine.ts", "world.ts"];
    const gone = mergedFromMain(old, changed, new Set(), tmp);
    ok(gone.has("world.ts") && !gone.has("mine.ts"), "a file gained only by merging main is not the branch's change");
    const own = mergedFromMain(old, changed, new Set(["world.ts"]), tmp);
    ok(!own.has("world.ts"), "an uncommitted edit to a merged-in file still counts");
    // a merge of some other branch (not an ancestor of main) must not hide the branch's own files
    g("checkout", "-q", "-b", "other", "topic~1");
    put("mine.ts", "x"), put("other.ts", "o");
    g("add", "."), g("commit", "-qm", "other");
    g("checkout", "-q", "topic");
    g("merge", "-q", "--no-edit", "other");
    const kept = mergedFromMain(old, ["mine.ts", "other.ts"], new Set(), tmp);
    ok(kept.size === 0, "a merge of a branch that is not main hides nothing");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

r = pick(["game/tests/e2e/tests/sit.mjs", ...wide], { cap: 0 });
ok(r.tests.has("sit"), "a changed test script always runs");
ok(Number.isInteger(map.cap) && map.cap > 0, "covers.json sets a cap");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
