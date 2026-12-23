import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const root = mkdtempSync(path.join(tmpdir(), "villagerun-"));
const tests = path.join(root, "tests");
mkdirSync(path.join(tests, "helpers"), { recursive: true });
for (const f of ["unit", "helpers/browser", "helpers/fingerprint", "helpers/ordinaryDay", "helpers/shortStacks", "helpers/villageRun"])
  cpSync(path.join(here, `${f}.mjs`), path.join(tests, `${f}.mjs`));
writeFileSync(
  path.join(tests, "helpers/village.mjs"),
  `import { appendFileSync } from "node:fs";
appendFileSync("builds", "x");
if (process.env.NO_VILLAGE) throw new Error("no village");
const props = { takeables() { return (this.taken ??= []); }, knockables() { return (this.knocked ??= []); } };
const village = { q: { obstacles: [{ x: 1, z: 1 }], tops: [], buildings: [], climbShapes() {}, onXc() {} }, props };
export const readVillage = async () => village;`,
);

const LEAKS = "[Math.random() === 0.5, Date.now() === 1, performance.now() === 5, process.env.LEAK, globalThis.leak].some(Boolean)";
const cases = [
  [
    "leaks",
    true,
    "Math.random = () => 0.5; Date.now = () => 1; performance.now = () => 5; process.env.LEAK = 1; globalThis.leak = 1; console.log = () => {}; process.exit(0);",
  ],
  ["leaksnothing", true, `if (${LEAKS}) process.exit(1);`],
  ["straytimers", true, `setInterval(() => {}, 5); setTimeout(() => { throw new Error("stray"); }, 5); process.exit(0);`],
  ["afterstray", true, "await new Promise((r) => setTimeout(r, 40));"],
  ["firstuse", true, "village.props.takeables(); village.props.knockables();"],
  ["stubs", true, "globalThis.setImmediate = () => {};"],
  ["exitcode", false, "process.exit(3);"],
  ["throws", false, `throw new Error("boom");`],
  ["latecrash", false, `setTimeout(() => { throw new Error("late"); }, 20);`],
  ["aftercrash", true, ""],
  ["lateexit", false, "(async () => { await new Promise((r) => setTimeout(r, 20)); process.exit(1); })();"],
  ["lateexitfine", true, "setTimeout(() => process.exit(0), 20);"],
  ["latecode", false, "setTimeout(() => { process.exitCode = 1; }, 20);"],
  ["aftercode", true, ""],
  ["beforeexit", false, `process.on("beforeExit", () => { process.exitCode = 1; });`],
  ["afterbeforeexit", true, ""],
  ["exitlistener", false, `process.on("exit", () => { process.exitCode = 1; });`],
  ["exitlistenerfine", true, `process.on("exit", () => process.exit(0));`],
  ["changes", false, "village.q.obstacles[0].x += 1e-9;"],
  ["afterchange", true, "if (village.q.obstacles[0].x !== 1) process.exit(1);"],
  ["neverends", false, "await new Promise(() => {});"],
  ["quits", false, "process.reallyExit(0);"],
  ["lastlate", false, `setTimeout(() => { throw new Error("late"); }, 20);`],
];
const nameOf = (what, i) => `${String.fromCharCode(97 + i)}${what}-unit.mjs`;
cases.forEach(([what, , body], i) => {
  const start = `import { readVillage } from "./helpers/village.mjs";\nconst village = await readVillage();\nconsole.log("said by ${what}");\n`;
  writeFileSync(path.join(tests, nameOf(what, i)), start + body);
});

const runAll = (env = {}) => {
  writeFileSync(path.join(root, "builds"), "");
  const { stdout, status } = spawnSync(process.execPath, [path.join(tests, "unit.mjs")], { encoding: "utf8", env: { ...process.env, ...env } });
  return { stdout, status, builds: readFileSync(path.join(root, "builds"), "utf8").length };
};
const { stdout, status } = runAll();
const unbuilt = runAll({ NO_VILLAGE: "1" });
rmSync(root, { recursive: true });
assert.equal(unbuilt.stdout.match(/^UNIT FAILED: /gm).length, cases.length, "without a village every test fails");
assert.equal(unbuilt.builds, 1, "and the build is not tried again for each");
assert.equal(status, 1, "a failed test fails the run");
const reports = stdout.split(/^--- /m).slice(1);
cases.forEach(([what, passes], i) => {
  const report = reports.find((r) => r.startsWith(nameOf(what, i)));
  assert.ok(report?.includes(`said by ${what}\n`), `${what} ran, and its output is its own`);
  assert.equal(report.match(/said by/g).length, 1, `${what} has no other test's output`);
  assert.equal(!stdout.includes(`UNIT FAILED: ${nameOf(what, i)}`), passes, `${what} ${passes ? "passes" : "fails"}: ${report}`);
});
console.log("villagerun-unit ok");
