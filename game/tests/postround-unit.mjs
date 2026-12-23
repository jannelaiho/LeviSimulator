import assert from "node:assert/strict";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const M = await bundleWorld(`
export { place } from "./src/place/index.ts";
export { wallsOf } from "./src/npc/walls.ts";
export { artValue } from "./src/art/hooks.ts";
export { PostRound } from "./src/postround/postround.feature.ts";
export { Group } from "three";
export * from "./src/postround/round.ts";
export * from "./src/nuutti/route.ts";
`);

assert.equal(M.artValue("postRound", false), false, "nobody does the round in the default look");

assert.equal(M.roundSeconds(8 * 60 + 59), -1);
assert.equal(M.roundSeconds(9 * 60), 0);
assert.equal(M.roundSeconds(1440 * 3 + 9 * 60 + 30), 60, "half a game hour is a real minute");
assert.equal(M.roundSeconds(16 * 60), -1, "done for the day");

const { world, town } = await readVillage();
const clear = (x, z) => !M.wallsOf(world).pushOut(x, z, 0.7);
const { x, z } = M.place.core;
const houses = M.pickHouses(town.doors, x, z, clear);
assert.equal(houses.length, 7, "seven houses get their post");
assert.deepEqual(M.pickHouses([...town.doors].reverse(), x, z, clear), houses, "whatever order the doors come in");

const plan = new M.RoutePlan(world.features.roads, houses, M.ROUND_S, clear);
let route = null;
while (!route) route = plan.step();
const spot = {};
const phase = {};
const visited = new Set();
let inWall = 0;
let jump = 0;
let last = null;
for (let t = 0; t < M.ROUND_S; t += 0.5) {
  M.goatAt(route, M.phaseAt(route, t, phase), 1, spot);
  if (!spot.walking && phase.atDoor) visited.add(route.stops[phase.leg + 1].cabin);
  if (M.wallsOf(world).pushOut(spot.x, spot.z, 0.2)) inWall++;
  if (last) jump = Math.max(jump, Math.hypot(spot.x - last[0], spot.z - last[1]));
  last = [spot.x, spot.z];
}
assert.equal(visited.size, 7, "the carrier stands at every door before the day ends");
assert.ok(jump < 2, `the way has no jumps (${jump.toFixed(1)} m in half a second)`);
assert.ok(inWall < 20, `the way goes round the houses (${inWall} half seconds in a wall)`);
const npcs = { extras: [], root: new M.Group() };
const post = new M.PostRound({ world: { ...world, doors: town.doors }, npcs });
post.route = route;
// out of the picture: the crowd draws nobody, and lets go of who has left
post.actors.draw = () => post.actors.map.forEach((a, key) => a.leaving !== undefined && post.actors.map.delete(key));
const s = { time: 9 * 60 + 20, interior: null, player: { x: 0, z: 0 } };
const run = (seconds, dt = 0.1) => {
  for (let t = 0; t < seconds; t += dt) {
    s.time += dt / 2;
    post.update(dt, s);
    npcs.extras[0]({ world, dt, fill: true });
  }
};
const sled = () => post.things.group.children[0].position;
const gap = () => Math.hypot(sled().x - post.spot.x, sled().z - post.spot.z);

assert.equal(post.things.group.parent, npcs.root, "a dream that hides the crowd hides the sled too");
while (!post.spot.walking) run(1);
run(1);
const from = sled().clone();
s.player = { x: post.spot.x + 60, z: post.spot.z };
run(20);
assert.ok(from.distanceTo(sled()) > 10 && gap() < 0.5, "the sled goes with a carrier nobody looks at");
assert.ok(post.things.group.visible, "seen from the next street");

while (!post.spot.walking) run(1);
s.player = { x: post.spot.x - Math.sin(post.spot.yaw), z: post.spot.z - Math.cos(post.spot.yaw) };
run(0.2);
const held = { ...post.spot };
run(5);
assert.ok(Math.hypot(post.spot.x - held.x, post.spot.z - held.z) < 0.3, "somebody in the way: the carrier waits");
s.player = { x: held.x + 60, z: held.z };
run(5);
assert.ok(Math.hypot(post.spot.x - held.x, post.spot.z - held.z) < 5 * M.PACE + 1, "and goes on from there, without a jump");

s.interior = "home";
run(0.2);
assert.ok(!post.things.group.visible, "no sled indoors");
s.interior = null;
s.time = 1440 + 9 * 60 + 1;
run(0.1);
M.goatAt(route, M.phaseAt(route, M.roundSeconds(s.time), phase), 1, spot);
assert.ok(Math.hypot(post.spot.x - spot.x, post.spot.z - spot.z) < 0.5, "a new day starts on time");
s.time = 1440 + 16 * 60;
s.player = { x: post.spot.x + 60, z: post.spot.z };
const actor = post.carrier;
const letGo = post.actors.draw;
post.actors.draw = () => (actor.x += 0.2); // still in sight, so the carrier walks off instead of vanishing
run(3);
assert.ok(actor.leaving === 0 && post.things.group.visible && Math.abs(sled().x - actor.x) < 0.01, "the sled leaves with the carrier when the day is done");
post.actors.draw = letGo;
run(0.3);
assert.ok(!post.things.group.visible, "the day's work is done");
post.dispose();
assert.equal(npcs.extras.length + npcs.root.children.length, 0, "nothing is left behind");

console.log("postround-unit: ok", houses.map((h) => h.door.map(Math.round).join(",")).join(" "), { inWall, jump, stay: route.staySecs });
