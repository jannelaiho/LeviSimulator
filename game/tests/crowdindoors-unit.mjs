import assert from "node:assert/strict";
import { CrowdPlayer } from "./e2e/helpers/crowd.mjs";
import { F, MODES, validState } from "../src/net/protocol.ts";

const path = [
  [0, 0],
  [50, 0],
];
const base = { heightAt: () => 200, t0: performance.now(), moving: true };

const guest = new CrowdPlayer(3, "walk", path, { ...base, interior: "v12", x: 1.25, z: -2, yaw: 0 }).state();
assert.deepEqual(validState(guest), guest, "the server takes the state as it is");
assert.deepEqual([guest[0], guest[1], guest[2]], [125, 0, -200], "the place is the room's own metres");
assert.equal(MODES[guest[4]], "inside");
assert.equal(guest[5], 0, "a guest stands still");
assert.equal(guest[7], F.grounded);
assert.equal(guest[11], "v12");

const walker = new CrowdPlayer(3, "walk", path, base).state();
assert.deepEqual(validState(walker), walker);
assert.equal(walker[11], "");
assert.throws(() => new CrowdPlayer(0, "walk", path, { ...base, interior: "v12" }), /needs x and z/);
console.log("crowd indoors unit: ALL OK");
