import assert from "node:assert/strict";
import { cableStrips } from "../src/world/cableLines.ts";

const g = cableStrips([0, 10, 0, 30, 12, 0, 30, 12, 0, 60, 10, 5]);
const { position, run, side } = g.attributes;
assert.equal(position.count, 8, "four corners for each stretch of rope");
assert.equal(g.index.count, 12, "two triangles for each stretch");
assert.ok([...g.index.array].every((i) => i < position.count));
for (let i = 0; i < position.count; i += 2) {
  assert.equal(side.getX(i), -side.getX(i + 1), "one corner on each side of the rope");
  for (const k of ["getX", "getY", "getZ"]) assert.equal(position[k](i), position[k](i + 1), "both on the rope itself, so the shader alone gives the width");
}
assert.deepEqual([run.getX(4), run.getY(4), run.getZ(4)], [30, -2, 5], "every corner knows which way the rope runs");

console.log("CABLES PASSED");
