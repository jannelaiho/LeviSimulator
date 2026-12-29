// The unit runner: the shares that GitHub runs side by side hold every file once, and --random fixes the random numbers.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { unitPart } from "./helpers/unitPart.mjs";

const files = Array.from({ length: 487 }, (_, i) => `t${i}`);
for (const n of [1, 2, 3, 9]) {
  const parts = Array.from({ length: n }, (_, i) => unitPart(files, `${i + 1}/${n}`));
  assert.deepEqual(parts.flat().sort(), [...files].sort(), `${n} shares run every file once`);
  assert.ok(Math.max(...parts.map((p) => p.length)) - Math.min(...parts.map((p) => p.length)) <= 1, `${n} shares are equally long`);
}
assert.deepEqual(unitPart(files, ""), files);
assert.deepEqual(unitPart(files, undefined), files);
for (const wrong of ["4/3", "0/3", "1", "a/b", "1/3 "]) assert.throws(() => unitPart(files, wrong), /must be like/, wrong);

const tmp = mkdtempSync(path.join(tmpdir(), "unit-parts-"));
const tests = path.join(tmp, "game/tests");
mkdirSync(path.join(tests, "helpers"), { recursive: true });
copyFileSync(path.join(import.meta.dirname, "unit.mjs"), path.join(tests, "unit.mjs"));
copyFileSync(path.join(import.meta.dirname, "helpers/unitPart.mjs"), path.join(tests, "helpers/unitPart.mjs"));
for (const helper of ["shortStacks", "ordinaryDay"]) writeFileSync(path.join(tests, `helpers/${helper}.mjs`), "");
for (const name of ["a", "b", "c"]) writeFileSync(path.join(tests, `${name}-unit.mjs`), "if (process.env.UNIT_PART) process.exit(1);");
copyFileSync(path.join(import.meta.dirname, "helpers/fixedRandom.mjs"), path.join(tests, "helpers/fixedRandom.mjs"));
writeFileSync(path.join(tests, "c-unit.mjs"), "console.log('drew', Math.random(), Math.random());");
const run = (part, ...names) =>
  spawnSync(process.execPath, [path.join(tests, "unit.mjs"), ...names], { encoding: "utf8", env: { ...process.env, UNIT_PART: part } });
const ran = (out) => [...out.matchAll(/^--- (\w)-unit/gm)].map((m) => m[1]).join("");
try {
  assert.equal(ran(run("").stdout), "abc");
  assert.equal(ran(run("1/2").stdout), "ac");
  assert.equal(ran(run("2/2").stdout), "b");
  assert.match(run("2/2").stdout, /1 of 1 passed \(part 2\/2\)/);
  assert.equal(run("2/2").status, 0, "a test does not see the share");
  assert.notEqual(run("3/2").status, 0);
  assert.equal(run("2/2", "a").status, 2, "a named test is never left out");
  for (const [value, first, second] of [
    ["0", 0, 1e-9],
    ["0.999", 0.999, 0.999000001],
  ]) {
    const { status, stdout } = run("", "c", "--random", value);
    assert.equal(status, 0);
    assert.match(stdout, new RegExp(`1 of 1 passed with Math.random at ${value} `));
    const drawn = stdout
      .match(/^drew (\S+) (\S+)$/m)
      .slice(1)
      .map(Number);
    assert.deepEqual(drawn, [first, second], "random numbers stay at the given one, and no two are equal");
  }
  assert.ok(Number(run("", "c", "--random", "0.9999999999999999999").stdout.match(/^drew (\S+)/m)[1]) < 1, "never 1");
  for (const wrong of [["--random"], ["--random", "1"], ["--random", "c"], ["--random", "-0.5"]]) {
    const { status, stdout } = run("", "c", ...wrong);
    assert.equal(status, 2, `refused: ${wrong.join(" ")}`);
    assert.match(stdout, /--random takes a number/);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log("PASS every unit test is in exactly one share");
console.log("PASS --random holds Math.random at one end");
