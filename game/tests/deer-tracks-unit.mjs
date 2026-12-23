import { strict as assert } from "node:assert";
import { strideHz } from "../src/npc/deerGait.ts";
import { DeerTracks } from "../src/npc/deerTracks.ts";

const DT = 1 / 60;
const tracks = new DeerTracks(4);
const walk = (seconds, place) => {
  let out = [];
  for (let i = 0; i < seconds * 60; i++) {
    tracks.begin(DT);
    out = place(i * DT).map(([x, z]) => ({ ...tracks.at(x, z, 1, 0) }));
  }
  return out;
};

const [walker, still] = walk(3, (t) => [
  [t * 1.5, 0],
  [2, 3],
]);
assert.ok(Math.abs(walker.v - 1.5) < 0.02, `a moving reindeer goes at its real speed (${walker.v})`);
assert.equal(still.v, 0, "one that stays put stands");
assert.equal(still.phase, 0, "and takes no steps");

const before = { ...walker };
tracks.begin(DT);
const next = tracks.at(3 * 1.5, 0, 1, 0);
assert.ok(Math.abs(next.phase - ((before.phase + strideHz(before.v) * DT) % 1)) < 0.002, "strides go on at the pace of that speed");

const swapped = walk(2, (t) => {
  const two = [
    [t * 3, 0],
    [t * 3, 1.4],
  ];
  return Math.floor(t * 60) % 2 ? two : two.reverse();
});
assert.ok(
  swapped.every((d) => Math.abs(d.v - 3) < 0.05),
  "two side by side keep their own steps in whatever order they are drawn",
);

tracks.begin(DT);
assert.equal(tracks.at(500, 500, 1, 0.4).v, 0, "one that appears somewhere else starts standing");
tracks.begin(0);
assert.equal(tracks.at(500, 501, 1, 0).v, 0, "a paused game moves nobody");
const santa = new DeerTracks(4);
let away = null;
for (let i = 0; i < 12 * 30; i++) {
  santa.begin(1 / 30);
  away = santa.at(3 * (i / 30) ** 2, 0, 1, 0);
}
assert.ok(away.v > 10, `one that speeds up without end keeps galloping (${away.v})`);
console.log("PASS reindeer that are only placed walk by how far they moved");
