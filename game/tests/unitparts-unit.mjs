// The shares of the unit tests that GitHub runs side by side: every file in exactly one of them.
import assert from "node:assert/strict";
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
console.log("PASS every unit test is in exactly one share");
