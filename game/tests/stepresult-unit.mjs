import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { looksOf, pausedLine } from "./e2e/helpers/playerLooks.mjs";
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
const acts = [];
await runStep("forgotten", async () => {
  void Promise.reject(new Error("nobody waits"));
  await soon(50);
  acts.push("forgotten");
  return "played on";
});
await runStep("after", async () => acts.push("after"));
assert.deepEqual(acts, ["forgotten", "after"], "a step with a background error still ends before the next begins");
assert.deepEqual(reports.pop(), ["after", "2"]);
assert.equal(reports.length, 1, "a step is reported once");
assert.match(reports.pop()[1], /^ERROR in the background: Error: nobody waits[\s\S]*\n"played on"$/);
await runStep("timer", async () => {
  setTimeout(() => {
    throw new Error("too late");
  }, 20);
  return "done early";
});
assert.deepEqual(reports.pop(), ["timer", '"done early"']);
await runStep("innocent", async () => {
  await soon(60);
  return "fine";
});
assert.deepEqual(reports.pop(), ["innocent", '"fine"']);
const [name, text] = reports.pop();
assert.equal(name, "timer", "a late error goes to the step that caused it");
assert.match(text, /^ERROR in the background: Error: too late[\s\S]*\n"done early"$/);
assert.deepEqual(reports, []);

await runStep(
  "paused",
  async () => 1,
  async () => "WARNING paused",
);
assert.deepEqual(reports.pop(), ["paused", "WARNING paused\n1"]);

const player = (paused, closed = false) => ({ isClosed: () => closed, evaluate: async () => paused });
assert.equal(await pausedLine([player(false), player(true, true)]), null);
assert.match(await pausedLine([player(true), player(false), player(true)]), /open for A, C:/);
const gone = { isClosed: () => false, evaluate: () => Promise.reject(new Error("navigating")) };
assert.match(await pausedLine([gone, player(true)]), /open for B:/);

assert.deepEqual(looksOf("phone+kunta,painted", 2), [
  { screen: "phone", style: "kunta" },
  { screen: "desktop", style: "painted" },
]);
assert.deepEqual(looksOf("desktop,", 2, "phone"), [
  { screen: "desktop", style: null },
  { screen: "phone", style: null },
]);
assert.equal(looksOf("", 3, "phone").length, 3);
assert.throws(() => looksOf("phone", 2), /names 1 players, the run has 2/);
assert.throws(() => looksOf("kunta&x=1", 1), /not a screen or a style/);

console.log("step result unit: ALL OK");
