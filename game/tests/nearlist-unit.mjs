import assert from "node:assert/strict";
import { NearList } from "../src/drive/nearList.ts";

const REACH = 6;
const things = Array.from({ length: 900 }, (_, id) => ({ id, x: ((id * 37) % 300) - 150, z: ((id * 91) % 280) - 140 }));
const list = new NearList(REACH);
const within = (all, x, z) => all.filter((t) => Math.abs(t.x - x) <= REACH && Math.abs(t.z - z) <= REACH).map((t) => t.id);

let looks = 0;
const counted = new Proxy(things, { get: (all, key) => (key === Symbol.iterator && looks++, Reflect.get(all, key)) });
let steps = 0;
for (let x = -160; x < 160; x += 0.4) {
  const z = 60 * Math.sin(x / 20);
  assert.deepEqual(within(list.about(counted, x, z), x, z), within(things, x, z), `everything in reach is found on the way, in the order of the list, at ${x}`);
  steps++;
}
assert.ok(looks < steps / 4, `all of them are gone through only now and then: ${looks} times in ${steps} steps`);

assert.deepEqual(within(list.about(counted, 100, 100), 100, 100), within(things, 100, 100), "after a jump across the map the new place is searched");
const [first] = list.about(things, things[0].x, things[0].z);
assert.ok(first);
assert.deepEqual(list.about([], things[0].x, things[0].z), [], "another list is searched at once");
console.log("PASS things near a point that never move");
