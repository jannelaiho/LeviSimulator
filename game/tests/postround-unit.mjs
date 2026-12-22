import assert from "node:assert/strict";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld, buildWorld } = await import("./helpers/world.mjs");
const M = await bundleWorld(`
export { place } from "./src/place/index.ts";
export { wallsOf } from "./src/npc/walls.ts";
export { artValue } from "./src/art/hooks.ts";
export * from "./src/postround/round.ts";
export * from "./src/nuutti/route.ts";
`);

assert.equal(M.artValue("postRound", false), false, "nobody does the round in the default look");

assert.equal(M.roundSeconds(8 * 60 + 59), -1);
assert.equal(M.roundSeconds(9 * 60), 0);
assert.equal(M.roundSeconds(1440 * 3 + 9 * 60 + 30), 60, "half a game hour is a real minute");
assert.equal(M.roundSeconds(16 * 60), -1, "done for the day");

const { world, town } = buildWorld(M);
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
console.log("postround-unit: ok", houses.map((h) => h.door.map(Math.round).join(",")).join(" "), { inWall, jump, stay: route.staySecs });
