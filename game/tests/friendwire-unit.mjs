import assert from "node:assert/strict";
import { bundle } from "./helpers/bundle.mjs";
import { FriendScreen, friendClock, friendState } from "./helpers/friend.mjs";

const { F, sampleFrom } = await bundle(`
export { F } from "./src/net/protocol.ts";
export { sampleFrom } from "./src/net/remotes.ts";`);

const flags = F.grounded | F.hasSkis;
const { yaw, ...seen } = sampleFrom(
  5,
  friendState({ mode: "drive", x: 1.25, y: 2, z: -3, yaw: 1, speed: 4, intox: 6, flags, steer: -0.5, vehicle: "taxi", vcol: 7, interior: "v1" }),
);
assert.deepEqual(seen, { t: 5, x: 1.25, y: 2, z: -3, mode: "drive", speed: 4, intox: 6, flags, steer: -0.5, veh: 3, vcol: 7, interior: "v1" });
assert.ok(Math.abs(yaw - 1) < 0.001);
assert.equal(friendState({ mode: "walk", pose: 40 }).at(-1), 40);

for (const [wrong, why] of [
  [{}, /mode "undefined"/],
  [{ mode: "skiing" }, /mode "skiing"/],
  [{ mode: 1 }, /mode "1"/],
  [{ mode: "drive", vehicle: "tank" }, /vehicle "tank"/],
  [{ mode: "walk", stear: 1 }, /no "stear"/],
  [{ mode: "walk", flags: F.skis }, /"flags" is undefined/],
  [{ mode: "walk", x: Number.NaN }, /"x" is NaN/],
  [{ mode: "walk", yaw: Number.NaN }, /"yaw" is NaN/],
  [{ mode: "walk", speed: null }, /"speed" is null/],
  [{ mode: "walk", z: "5" }, /"z" is 5/],
  [{ mode: "walk", steer: 3 }, /would not pass on/],
  [{ mode: "walk", pose: 3 }, /would not pass on/],
])
  assert.throws(() => friendState(wrong), why);

const clock = friendClock();
const friend = { cur: null };
const heard = [];
const late = { map: new Map([[2, friend]]), ingest: (t, entries) => heard.push([t, entries[0][0]]), update: () => {} };
const screen = new FriendScreen(late, null, clock);
const from = clock.now;
assert.throws(() => screen.hear([{ id: 3, mode: "walk" }]), /friend 3 was not added/);
assert.throws(() => screen.hear([{ id: 1, mode: "walk" }]), /friend 1 was not added/);
friend.cur = { mode: "walk" };
assert.throws(() => screen.keep([{ id: 2, mode: "ski" }], 1), /sent "ski" but is drawn in mode "walk"/);
assert.ok(Math.abs(performance.now() - from - 1000) < 1e-6, "a second of frames is a second on the friends' clock");
assert.equal(heard.length, 10, "ten states a second");
friend.cur = { mode: "ski" };
screen.keep([{ id: 2, mode: "ski" }], 1);
assert.throws(() => screen.arrive([{ id: 2, mode: "walk" }]), /sent "walk" but is drawn in mode "ski"/);
console.log("PASS a friend's state by name, its clock and what they refuse");
