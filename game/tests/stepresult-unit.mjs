import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { formatResult, stepRunner } from "./e2e/helpers/stepResult.mjs";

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
const reports = [];
const runStep = stepRunner((name, text) => reports.push([name, text]));
const soon = (ms) => new Promise((r) => setTimeout(r, ms));
await runStep("good", async () => 7);
assert.deepEqual(reports.pop(), ["good", "7"]);
await runStep("bad", async () => {
  throw new Error("in the step");
});
assert.match(reports.pop()[1], /^ERROR Error: in the step/);
await runStep("forgotten", async () => {
  void Promise.reject(new Error("nobody waits"));
  await soon(50);
  return "never seen";
});
assert.equal(reports.length, 1, "a step is reported once");
assert.match(reports.pop()[1], /^ERROR in the background: Error: nobody waits/);
await runStep("timer", async () => {
  setTimeout(() => {
    throw new Error("too late");
  }, 20);
  return "done early";
});
assert.deepEqual(reports.pop(), ["timer", '"done early"']);
await soon(60);
assert.match(reports.pop()[1], /^"done early"\nERROR in the background: Error: too late/, "an error after the step is added to its report");
await runStep("next", async () => 1);
assert.deepEqual(reports, [["next", "1"]], "and the run goes on");

console.log("step result unit: ALL OK");
