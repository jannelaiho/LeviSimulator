import assert from "node:assert/strict";
import { formatResult } from "./e2e/helpers/stepResult.mjs";

const picture = Buffer.alloc(214 * 1024, 7);
assert.equal(formatResult(picture), '"[picture, 214 kB]"');
assert.deepEqual(JSON.parse(formatResult({ shots: [picture, new Uint8Array(2048)], n: 3 })), {
  shots: ["[picture, 214 kB]", "[picture, 2 kB]"],
  n: 3,
});
assert.equal(formatResult(undefined), '"done"');
assert.deepEqual(JSON.parse(formatResult({ a: [1, 2] })), { a: [1, 2] });
console.log("step result unit: ALL OK");
