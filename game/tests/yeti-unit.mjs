import { installStorageStub } from "./helpers/browser.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/yeti/rules.ts"], bundle: true, write: false, format: "esm", platform: "node" });
const R = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fail = 0;
const ok = (c, m) => {
  if (!c) {
    fail++;
    console.log("FAIL", m);
  }
};
const mk = (x, z) => ({ state: "wander", st: 0, x, z, yaw: 0, tx: x, tz: z - 40, v: 0, calm: 0 });
const run = (b, px, pz, ps, secs) => {
  const ev = [];
  for (let t = 0; t < secs; t += 0.1) {
    const e = R.stepYeti(b, 0.1, px, pz, ps, () => 0.5);
    if (e) ev.push(e);
  }
  return ev;
};

let b = mk(0, -30);
let ev = run(b, 0, 0, 0, 40);
ok(ev[0] === "notice", "notices a player 30 m away: " + ev);
ok(ev.includes("wave"), "waves at a player standing still: " + ev);
ok(ev.includes("leave") && b.state === "leave", "then leaves: " + ev);
ok(!ev.includes("bolt"), "a calm player never makes it bolt");
const d0 = Math.hypot(b.x, b.z);
run(b, 0, 0, 0, 20);
ok(Math.hypot(b.x, b.z) > d0 + 20, "it walks away after leaving");

b = mk(0, -30);
ev = run(b, 0, 0, 0, 3);
ev = ev.concat(run(b, 0, -27, 5, 3));
ok(ev.includes("bolt") || b.state === "bolt", "bolts when walked at (<6 m)");

b = mk(0, -30);
b.z = -20;
run(b, 0, 0, 0, 0.5);
ev = run(b, 0, 0, 8, 1);
ok(ev.includes("bolt"), "bolts when the player runs");

// at the wheel: a slow roll is calm and gets a wave, a fast pass or an engine up close sends it off
const runV = (b, px, pz, ps, secs) => {
  const ev = [];
  for (let t = 0; t < secs; t += 0.1) {
    const e = R.stepYeti(b, 0.1, px, pz, ps, () => 0.5, true);
    if (e) ev.push(e);
  }
  return ev;
};
b = mk(0, -30);
ev = runV(b, 0, 0, 3, 40);
ok(ev.includes("wave") && !ev.includes("bolt"), "waves at a vehicle idling or crawling: " + ev);
b = mk(0, -30);
b.z = -8;
ev = runV(b, 0, 0, 15, 2);
ok(ev.includes("bolt"), "an engine within 10 m sends it off");
b = mk(0, -30);
b.z = -14;
b.state = "curious";
ev = runV(b, 0, 0, 15, 1);
ok(!ev.includes("bolt"), "a fast vehicle 14 m off does not bolt it by speed alone");

b = mk(0, -200);
ev = run(b, 0, 0, 0, 5);
ok(b.state === "wander" && !ev.length, "ignores a player 200 m away");

// following a leaving yeti to its goal sends it on instead of circling
b = mk(0, -30);
b.state = "leave";
b.tx = 5;
b.tz = -30;
run(b, 0, -29, 1, 5);
ok(Math.hypot(b.tx - b.x, b.tz - b.z) > 10 || Math.hypot(b.tx, b.tz + 30) > 100, "a leaving yeti picks a new goal when its old one is reached");

let closer = 0;
for (const state of ["leave", "bolt"])
  for (let i = 0; i <= 20; i++) {
    const y = { ...mk(10, 0), state };
    R.wayRound(y, 0, 0, () => i / 20);
    if (Math.hypot(y.tx, y.tz) <= 10) closer++;
  }
ok(closer === 0, "a Yeti going away never turns back towards the player at a tree");
const shut = { ...mk(10, 0), state: "leave" };
R.wayRound(shut, 0, 0, () => 0, 30);
ok(Math.hypot(shut.tx, shut.tz) < 60, "a Yeti shut in on every other side may pass the player");
const held = { x: 0, z: 0, s: 0 };
const walker = mk(0, 0);
let longest = 0;
for (let i = 0; i < 600; i++) {
  walker.x += 0.1;
  longest = Math.max(longest, R.heldFor(held, walker, 1 / 60));
}
ok(longest < 1.1, "trees passed on the way never count as being shut in");
for (let i = 0; i < 300; i++) R.heldFor(held, walker, 1 / 60);
ok(held.s > 4, "pushing at one spot does");

{
  const { installBrowserStubs } = await import("./helpers/browser.mjs");
  installBrowserStubs();
  const src = await build({
    entryPoints: ["src/yeti/yeti.feature.ts"],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    nodePaths: ["node_modules"],
    define: { "import.meta.env": "{}" },
    logLevel: "silent",
  });
  const { YetiGlue } = await import("data:text/javascript;base64," + Buffer.from(src.outputFiles[0].text).toString("base64"));
  const glue = Object.assign(Object.create(YetiGlue.prototype), {
    brain: { ...mk(0, 0), tz: -500 },
    held: { x: 0, z: 0, s: 0 },
    pick: () => 0.5,
    pspeed: 0,
    vehicle: false,
    nearTrunk: () => true,
    cry() {},
    o: { world: { heightAt: () => 0, isOnRoad: () => false, pisteAt: () => null, collide: () => false }, toast() {} },
  });
  for (let i = 0; i < 180; i++) glue.move(0, 200, 1 / 60);
  glue.brain.state = "leave";
  glue.move(0, 200, 1 / 60);
  ok(glue.held.s < 0.05, `time spent at a tree before it leaves does not count (${glue.held.s.toFixed(2)} s)`);
  for (let i = 0; i < 180; i++) glue.move(0, 200, 1 / 60);
  ok(glue.held.s > 2.9, "time spent while it leaves does");
}

// loot: the first photo always drops the parka, later pieces are rare, in order, and never repeat
const L = R.YETI_LOOT.map((l) => l.id);
ok(R.yetiDrop([], 0.99)?.id === L[0], "first photo always drops the parka");
ok(R.yetiDrop([L[0]], 0.99) === null, "later photo drops nothing on a bad roll");
ok(R.yetiDrop([L[0]], 0.01)?.id === L[1], "later photo drops the hat on a good roll");
ok(R.yetiDrop([L[0], L[1]], 0.01)?.id === L[2], "then the scarf");
ok(R.yetiDrop(L, 0) === null, "a full set drops nothing");
ok(R.yetiDrop([L[1]], 0.5)?.id === L[0], "a missing parka is dropped first");

const dir = mkdtempSync(join(tmpdir(), "levi-yeti-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      'import "./src/render/flagSim.ts";',
      'export { REWARDS } from "./src/sim/progress.ts";',
      'export { REWARD_LOOKS } from "./src/profiles/look.ts";',
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  logLevel: "silent",
});
installStorageStub();
const W = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });
for (const l of R.YETI_LOOT) {
  ok(W.REWARDS.find((r) => r.id === l.id)?.name === l.name, `${l.id} is in REWARDS under the same name`);
  ok(!!W.REWARD_LOOKS[l.id], `${l.id} has a wardrobe look`);
}

ok(!R.foundIt(50, true), "the circle stays while the Yeti is 50 m off, even on screen");
ok(!R.foundIt(10, false), "the circle stays while the Yeti is close but out of the picture");
ok(R.foundIt(20, true), "the circle goes once the Yeti is close and in the picture");

if (fail) process.exit(1);
console.log("yeti-unit: ok");
