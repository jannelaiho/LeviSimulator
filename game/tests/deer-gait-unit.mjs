import { strict as assert } from "node:assert";
import { gaitW, sampleDeerLeg, strideHz } from "../src/npc/deerGait.ts";

const pose = { a: 0, l: 0 };
const swing = (phase, leg, speed) => {
  sampleDeerLeg(phase, leg, speed, gaitW(speed), pose);
  return [pose.a, pose.l];
};

const walk = Array.from({ length: 4 }, (_, leg) => swing(0.17, leg, 1)[0]);
assert.equal(new Set(walk).size, 4, "walk gives all four hooves distinct phases");
assert.equal(swing(0.2, 0, 4)[1], swing(0.2, 3, 4)[1], "the trot lifts diagonal hooves in phase");
assert.ok(swing(0.8, 0, 4)[1] > 0, "a swinging hoof lifts clear");
assert.equal(swing(0.2, 0, 4)[1], 0, "a stance hoof stays planted");
const a = swing(0.99999, 0, 3);
const b = swing(1.00001, 0, 3);
assert.ok(Math.abs(a[0] - b[0]) < 0.001 && Math.abs(a[1] - b[1]) < 0.001, "stride wraps smoothly");
assert.ok(strideHz(6) > strideHz(2) && strideHz(2) > strideHz(1));
console.log("PASS reindeer walk, trot, stance, stride wrap and cadence");
