import assert from "node:assert/strict";
import { compareRuns, comparison, profilesByStop } from "./e2e/helpers/profileRuns.mjs";

const words = (before, now) => compareRuns(before, now).verdict;
assert.deepEqual(compareRuns([9, 1, 5], [5, 5, 5]).before, { middle: 5, low: 1, high: 9 });
assert.equal(compareRuns([4, 1, 2, 3], [5]).before.middle, 2.5);
assert.match(words([8, 10, 9], [10, 9.5, 11]), /^no difference: smaller than the spread/, "one noisy pair decides nothing");
assert.match(words([5, 5, 5], [4, 6, 9]), /^no difference/, "the wider spread counts, whichever build has it");
assert.match(words([1, 2, 3], [3, 4, 5]), /^no difference/, "a difference just as large as the spread is not enough");
assert.match(words([5, 5.1, 5.2], [7, 7.1, 7.2]), /^more than before/);
assert.match(words([7, 7.1, 7.2], [5, 5.1, 5.2]), /^less than before/);
assert.equal(words([600, 600, 600], [600, 600, 600]), "the same");
assert.match(words([600, 600, 600], [601, 601, 601]), /^more/, "seeded draw calls have no spread, so one more is a difference");

const line = (stop, cpuMsPerFrame, steady = 6) => JSON.stringify({ stop, profile: { cpuMsPerFrame, steady, calls: 600, triangles: 1e6 } });
const runs = (stop, times, steady) => times.map((ms) => line(stop, ms, steady)).join("\n");
assert.deepEqual(
  [...profilesByStop(`noise\n${line("a", 1)}\n${line("b", 2)}\n${line("a", 3)}\n`)].map(([stop, p]) => [stop, p.length]),
  [
    ["a", 2],
    ["b", 1],
  ],
);

const text = comparison(runs("piste", [8, 9, 10]), runs("piste", [9.5, 9.2, 11]), "abc (a change)");
assert.match(text, /before is abc \(a change\)/);
assert.match(text, /ms a frame {2}before 9\.00 \(8\.00 to 10\.00\), now 9\.50 \(9\.20 to 11\.00\): no difference/);
assert.match(text, /draw calls {2}before 600 \(600 to 600\), now 600 \(600 to 600\): the same/);
assert.match(comparison(runs("bar", [1, 1, 1], null), runs("bar", [1, 1, 1], null), "x"), /steady {6}not known/);
assert.throws(() => comparison(runs("a", [1]), runs("b", [1]), "x"), /same stops/);
assert.throws(() => comparison("", "", "x"), /same stops/);
assert.throws(() => comparison(runs("a", [1, 2]), runs("a", [1]), "x"), /2 runs of before, 1 of now/);
console.log("PASS two builds compared by their runs");
