import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { formatResult } from "./e2e/helpers/stepResult.mjs";

const picture = Buffer.alloc(214 * 1024, 7);
assert.equal(formatResult(picture), '"[picture, 214 kB]"');
assert.deepEqual(JSON.parse(formatResult({ shots: [picture, new Uint8Array(2048)], n: 3 })), {
  shots: ["[picture, 214 kB]", "[picture, 2 kB]"],
  n: 3,
});
assert.equal(formatResult(undefined), '"done"');
assert.deepEqual(JSON.parse(formatResult({ a: [1, 2] })), { a: [1, 2] });

// tools/run-e2e.sh --players starts a copy of players.mjs from a folder beside helpers/, so its imports must resolve there
const players = readFileSync(new URL("./e2e/helpers/players.mjs", import.meta.url), "utf8");
for (const [, path] of players.matchAll(/ from "(\.[^"]+)";/g)) assert.ok(existsSync(new URL(path, new URL("./e2e/copy/", import.meta.url))), path);
console.log("step result unit: ALL OK");
