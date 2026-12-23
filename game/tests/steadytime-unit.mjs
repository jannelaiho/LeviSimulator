import assert from "node:assert/strict";
import { isPerDraw, steadyTime } from "./e2e/helpers/steadyTime.mjs";

const run = { busyMs: 12, perDrawMs: 1.2, calls: 600 };
assert.deepEqual(steadyTime(run), { usPerDraw: 2, steady: 6 });
assert.equal(steadyTime({ busyMs: 18, perDrawMs: 1.8, calls: 600 }).steady, 6, "a machine half as slow again gives the same answer");
assert.equal(steadyTime({ ...run, busyMs: 24 }).steady, 12, "twice the script work gives twice the answer");
assert.equal(steadyTime({ ...run, calls: 12 }).steady, null, "a room draws too little to tell the machine's speed");
assert.equal(steadyTime({ ...run, perDrawMs: 0 }).steady, null, "a minified build has no names to go by");
assert.ok(isPerDraw("WebGLRenderer.renderBufferDirect") && isPerDraw("setMaterial"));
assert.ok(isPerDraw("renderObject", "renderObjects") && !isPerDraw("renderObject", "renderObject"), "only the picture's own, not the one of the shadows");
assert.ok(!isPerDraw("renderObjects") && !isPerDraw("projectObject"));
console.log("PASS steady script time");
