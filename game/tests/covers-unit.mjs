import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ordered, parseHeader, remember, scanJobs } from "./e2e/jobs.mjs";
import { affected, flagsInDiff, HARNESS, loadMap, mainParents, mergedFromMain, onlyPassesOn } from "./e2e/affected.mjs";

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
ok(noEntry.length === 0, `every e2e script declares its job in a "// e2e: <name> <low|full>" header line (missing: ${noEntry.join(" ") || "none"})`);
const names0 = scanJobs().flatMap((j) => (j.name ? [j.name] : []));
const dupName = names0.filter((n, i) => names0.indexOf(n) !== i);
ok(dupName.length === 0, `no job name is used twice (${dupName.join(" ") || "none"})`);
const noScript = entries.filter(([, t]) => !scripts.includes(t.script)).map(([n]) => n);
ok(noScript.length === 0, `every job names a script that exists (wrong: ${noScript.join(" ") || "none"})`);

const job = (name, ...rest) => ({ name, gfx: "low", script: `${name}.mjs`, covers: [], flags: [], shared: [], ...rest[0] });
const order = ordered(
  [job("b"), job("a"), job("c"), job("d")],
  new Map([
    ["c", 90],
    ["d", 10],
  ]),
)
  .map((j) => j.name)
  .join("");
ok(order === "cdab", `jobs run longest measured first, then by name (${order})`);
const hdr = parseHeader(
  "// e2e: x-y full\n// covers: a/b.ts\n// covers: c/\n// flag: races\n// shared: game/src/main.ts\n// prose\nimport x;\n// e2e: z low\n",
  "x.mjs",
);
ok(
  hdr.name === "x-y" && hdr.gfx === "full" && hdr.covers.join() === "a/b.ts,c/" && hdr.flags.join() === "races" && hdr.shared.join() === "game/src/main.ts",
  "a script header gives its job, covers, flags and shared files, and only the leading comment block counts",
);
let threw = false;
try {
  parseHeader("// e2e: bad medium\n", "x.mjs");
} catch {
  threw = true;
}
ok(threw, "a header with an unknown graphics tier is refused");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "e2e-times-"));
fs.writeFileSync(path.join(tmp, "times.txt"), "a rc=0 40s tries=1\nb rc=1 99s tries=1\nc rc=0 7s tries=2\ntotal 146s\n");
remember(path.join(tmp, "times.txt"), path.join(tmp, "cache.txt"));
ok(fs.readFileSync(path.join(tmp, "cache.txt"), "utf8") === "a 40\n", "only a first-try pass is remembered as a job's time");
fs.rmSync(tmp, { recursive: true });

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

let r = pick(["game/src/ghost/model.ts"]);
ok(r.full.length === 0 && ["ghost", ...map.smoke].every((n) => r.tests.has(n)), `a ghost file picks the ghost test and the smoke set (${names(r)})`);
ok(!r.tests.has("shop"), "and not unrelated tests");
r = pick(["game/src/sim/types.ts"]);
ok(r.full.length === 0 && names(r) === smoke, `shared files with no additions pick the smoke set only (${names(r)})`);
r = pick(["game/src/sim/types.ts"], { smoke: false });
ok(r.full.length === 0 && r.tests.size === 0, "a review fix with no mapped tests does not rerun smoke");
r = pick(["game/src/ui/screens.ts"]);
ok(r.full.length === 0 && names(r) === [...map.smoke, "flow"].sort().join(" "), `the loading screen picks the new-player flow and the smoke set (${names(r)})`);
r = pick(["game/src/ghost/model.ts"]);
ok(!r.tests.has("social") && !r.tests.has("reconnect"), "game code outside net, social and worker leaves the two-player smoke tests out");
r = pick(["game/worker/room.ts"]);
ok(
  ["social", "reconnect", ...map.smoke].every((n) => r.tests.has(n)),
  "worker code adds social and reconnect to the smoke set",
);
r = pick(["game/src/net/protocol.ts"], { smoke: false });
ok(!r.tests.has("social") && !r.tests.has("reconnect"), "a review fix does not rerun the two-player smoke tests");
r = pick(["game/src/main.ts"]);
ok(r.full.length === 0 && names(r) === [...map.smoke, "flow"].sort().join(" "), `main.ts picks the smoke set and flow (${names(r)})`);
r = pick(["game/src/main.ts"], { smoke: false });
ok(r.full.length === 0 && names(r) === "flow", "a review fix keeps mapped tests but omits smoke");
r = pick(["game/worker/room.ts"]);
ok(
  r.full.length === 0 && map.smoke.every((n) => r.tests.has(n)) && r.tests.size <= map.smoke.length + map.netSmoke.tests.length + 3,
  `the room relay picks the smoke set and a few multiplayer tests (${names(r)})`,
);
r = pick(["game/src/net/protocol.ts"]);
ok(!r.tests.has("ghost") && !r.tests.has("cloudsave"), "a shared file does not pick every test that would match it");
r = pick(["game/tests/e2e/lib.mjs"]);
ok(r.full.length === 1, "the e2e harness means the full suite");
ok(map.full.includes(HARNESS), "the harness is one of the files that mean the full suite");
r = pick([HARNESS, "game/tests/e2e/helpers/skis.mjs"], { passesOn: true, scripts: { ghost: 'import { x } from "../helpers/skis.mjs";' } });
ok(
  r.full.length === 0 && names(r) === [...map.smoke, "ghost"].sort().join(" "),
  `a harness that only passes a helper on picks that helper's tests and the smoke set (${names(r)})`,
);
r = pick([HARNESS, "game/tests/e2e/run.sh"], { passesOn: true });
ok(r.full.length === 1, "and hides no other harness file");
const diffOf = (...lines) => ["--- a/lib.mjs", "+++ b/lib.mjs", "@@ -10,0 +11 @@", ...lines].join("\n");
const newHelper = '+export { sledge } from "./helpers/sledge.mjs";';
for (const [diff, want, what] of [
  [diffOf(newHelper), true, "a new re-export line"],
  [diffOf('+import { a, b as c } from "./helpers/a.mjs";', '+export * as sledges from "./helpers/sledge.mjs";', "+"), true, "new import and re-export lines"],
  [diffOf("+export {", "+  sledge,", "+  tube,", '+} from "./helpers/sledge.mjs";'), true, "a re-export over several lines"],
  [diffOf('-export { sledge } from "./helpers/old.mjs";', newHelper), false, "a changed re-export line"],
  [diffOf('-export { sledge } from "./helpers/sledge.mjs";'), false, "a removed re-export line"],
  [diffOf(newHelper, "+export const SLACK = 9;"), false, "a re-export with other code"],
  [diffOf('+import "./helpers/patch.mjs";'), false, "an import that is only run"],
  [diffOf("+  sledge,"), false, "a name added to an older statement"],
  ["", false, "no diff"],
])
  ok(onlyPassesOn(diff) === want, `${what} ${want ? "only passes a helper on" : "counts as a change to the harness"}`);
r = pick(["game/tests/e2e/run.sh"]);
ok(r.full.length === 1, "a change to run.sh means the full suite");
r = pick(["game/src/player/actions.ts"], { cap: null });
ok(r.tests.has("shop"), `the action keys pick the tests that use them (${names(r)})`);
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
r = pick(["game/tests/e2e/tests/shop.mjs"]);
ok(r.tests.has("shop"), "a changed test script picks its job");
r = pick(["game/tests/e2e/helpers/skis.mjs"], { scripts: { ghost: 'import { x } from "../helpers/skis.mjs";', sanity: "" } });
ok(r.tests.has("ghost") && !r.tests.has("shop"), "a changed helper picks the tests that import it");
r = affected(["game/src/flags.ts"], { ...map, flags: { sample_flag: ["ghost"] } }, { flags: ["sample_flag"] });
ok(
  ["ghost", ...map.smoke].every((n) => r.tests.has(n)) && r.full.length === 0,
  `turning on a flag picks that feature's tests, not the full suite (${names(r)})`,
);
r = pick(["game/src/somewhere/new.ts"]);
ok(r.unmapped.length === 1 && names(r) === smoke, "a file the map does not know is reported, with the smoke set");

const hubFiles = Object.entries(map.tests)
  .flatMap(([, t]) => t.covers)
  .filter((p) => !p.endsWith("/"));
const wide = [...new Set(hubFiles)].filter((p) => entriesCovering(p) >= 2).slice(0, 6);
function entriesCovering(p) {
  return entries.filter(([, t]) => t.covers.includes(p)).length;
}
r = pick(wide, { cap: 1 });
ok(
  r.tests.size <= map.smoke.length + 1 && r.dropped.length > 0,
  `the cap trims tests matched only by wide files (${r.tests.size} picked, ${r.dropped.length} left out)`,
);
r = pick(wide, { cap: null });
ok(r.dropped.length === 0 && r.tests.size > map.smoke.length + 1, "without a cap nothing is left out");
r = pick(["game/src/main.ts", ...wide], { cap: 0 });
ok(
  ["flow", ...map.smoke].every((n) => r.tests.has(n)),
  "a cap never drops the smoke set or a shared file's named tests",
);
r = pick(["game/src/world/index.ts"]);
ok(r.full.length === 0 && map.smoke.every((n) => r.tests.has(n)), `a world/index.ts change picks the smoke set, not the full suite (${names(r)})`);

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
    ok(mainParents(old, tmp).length === 1, "the merge of main is found as a main parent");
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

ok(flagsInDiff("+export const FOO_BAR_ENABLED = true;\n-export const BAZ_ENABLED = false;").join() === "foo_bar,baz", "flag lines in a diff name their flags");

r = pick(["game/tests/e2e/tests/jump.mjs", ...wide], { cap: 0 });
ok(r.tests.has("jump"), "a changed test script always runs");
r = affected(["game/src/sim/state.ts", "game/src/ghost/ghost.ts"], map, {});
ok(r.full.length === 1 && map.smoke.every((n) => r.tests.has(n)), `a FULL change still picks the smoke set and mapped tests for the fallback (${names(r)})`);
ok(Number.isInteger(map.cap) && map.cap > 0, "covers.json sets a cap");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
