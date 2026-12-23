import { strict as assert } from "node:assert";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { installBeasts } from "./helpers/beasts.mjs";
import fs from "node:fs";

installBrowserStubs();
const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { Reindeer } from "./src/npc/reindeer.ts";
export { bendInto, followBend } from "./src/npc/beast/bend.ts";
export { newBeastPose } from "./src/npc/beast/pose.ts";
export { ToursGlue } from "../places/levi/content/tours/index.ts";
export { BEASTS } from "./src/npc/beast/list.ts";
export { installBeast } from "./src/npc/beast/data.ts";
`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBeasts(M);

const DT = 1 / 60;
const features = JSON.parse(fs.readFileSync(root + "public/world/features.json", "utf8"));
const world = { features, heightAt: () => 0, isOnRoad: () => false, collide: () => false, pisteAt: () => null };
const apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

const herd = new M.Reindeer(world, 7);
const far = { dt: DT, px: 1e6, pz: 1e6, bodies: [], obstacles: [] };
herd.placeHerd(0, 9e5, 9e5, 6);
herd.herdX[0] = herd.herdZ[0] = 9e5;
let turned = 0,
  jump = 0,
  lay = 0,
  slid = 0,
  walked = 0;
for (let i = 0; i < 60 * 90; i++) {
  far.bodies.length = far.obstacles.length = 0;
  for (const d of herd.deer) {
    if (!d.active) continue;
    const { yaw, v } = d;
    herd.stepDeer(far, d);
    turned = Math.max(turned, apart(d.yaw, yaw) / DT);
    jump = Math.max(jump, Math.abs(d.v - v) / DT);
    walked = Math.max(walked, d.v);
    lay = Math.max(lay, d.rest);
    if (d.rest > 0.16) slid = Math.max(slid, d.v);
  }
}
assert.ok(walked > 0.4, "the herd still wanders");
assert.ok(turned < 1.2, `a grazing reindeer walks round into its turn (${turned.toFixed(2)} rad/s)`);
assert.ok(jump < 1, `and eases into its walk (${jump.toFixed(2)} m/s2)`);

assert.equal(lay, 1, "some of a resting herd lie down");
assert.ok(slid < 0.05, `and none of them moves while it lies (${slid.toFixed(2)} m/s)`);

const d = herd.deer[0];
d.yaw = d.face = 0;
d.v = 0;
d.lying = true;
d.rest = 1;
d.x = d.z = 9e5;
herd.spook(d, 4);
const close = { ...far, px: d.x, pz: d.z - 3 };
for (let i = 0; i < 90; i++) herd.stepDeer(close, d);
assert.equal(d.rest, 0, "one that lies gets up");
assert.ok(d.v > 5, `a frightened one is at full speed within a second and a half (${d.v.toFixed(1)})`);
assert.ok(d.z > 9e5 + 1, "and gets away from what frightened it");

const beast = { yaw: 0 };
const bend = (rate, seconds) => {
  let b = 0;
  for (let i = 0; i < seconds * 60; i++) {
    beast.yaw += rate * DT;
    b = M.followBend(beast, DT);
  }
  return b;
};
assert.equal(bend(0, 1), 0, "an animal going straight is straight");
assert.ok(bend(1, 1) > 0.5 && bend(-1, 2) < -0.5, "it bends to the side it turns to");
assert.ok(Math.abs(bend(0, 2)) < 0.01, "and straightens after the turn");
beast.yaw += 2;
assert.ok(Math.abs(M.followBend(beast, DT)) < 0.01, "one that is moved elsewhere does not twist");
assert.equal(M.followBend(beast, 0), M.followBend(beast, 0), "a paused game holds the pose");

const paddock = { sites: { reindeer: { paddock: { x: 0, z: 0 } } } };
const fed = { x: 0, z: 0, yaw: 0, faced: 0, bend: 1, v: 0, phase: 0, graze: 0, tx: 0, tz: 0, t: 9, fed: true, spook: 0, eatT: 6, scale: 1 };
const visitor = { player: { x: 2, z: 0, vx: 0, vz: 0, mode: "walk" } };
for (let i = 0; i < 120; i++) M.ToursGlue.prototype.moveDeer.call(paddock, [fed], DT, visitor, null);
assert.ok(Math.abs(fed.bend) < 0.01, "a farm reindeer straightens its neck while it eats");

const p = M.bendInto(M.newBeastPose(), 1);
assert.ok(p.neckYaw > p.chestYaw && p.chestYaw > 0, "the neck leads and the chest follows");
console.log("deer-turn-unit: ok");
