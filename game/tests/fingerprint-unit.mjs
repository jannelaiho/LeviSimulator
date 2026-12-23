import assert from "node:assert/strict";
import { fingerprint } from "./helpers/fingerprint.mjs";

const make = () => {
  const shared = { x: 0.1 };
  return {
    list: [shared, { x: 0.1 }],
    shared,
    heights: new Float32Array([1, 2, 3]),
    bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7]).subarray(1),
    byId: new Map([[7, { name: "Aapa" }]]),
    ids: new Set([1, 2]),
    none: null,
    read: () => 1,
  };
};
const plain = fingerprint(make());
assert.equal(fingerprint(make()), plain, "the same things give the same number");

const changes = {
  "a number, by the smallest step": (v) => (v.shared.x += Number.EPSILON),
  "one height": (v) => (v.heights[1] = 2.5),
  "the last byte": (v) => (v.bytes[5] = 0),
  "a value in a map": (v) => (v.byId.get(7).name = "Aapo"),
  "a key in a map": (v) => v.byId.set(8, null),
  "a set": (v) => v.ids.add(3),
  "a new property": (v) => (v.extra = undefined),
  "a removed property": (v) => delete v.none,
  "an equal object in another's place": (v) => (v.list[1] = v.shared),
  "a hung-on property of a function": (v) => (v.read.seen = true),
  "null for undefined": (v) => (v.none = undefined),
};
for (const [what, change] of Object.entries(changes)) {
  const v = make();
  change(v);
  assert.notEqual(fingerprint(v), plain, `${what} is noticed`);
}
console.log("fingerprint-unit ok");
