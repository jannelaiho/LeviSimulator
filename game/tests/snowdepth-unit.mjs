import assert from "node:assert/strict";
import { initSnowDepth, setGroomedHook, snowSinkAt, snowSoftness, wadeAt } from "../src/fx/snowDepth.ts";
import { TiledMask } from "../src/world/tiledMask.ts";

const N = 32;
const HALF = 100;
const map = (stride, at) => ({
  value: { image: { data: Uint8Array.from({ length: N * N * stride }, (_, i) => at((i / stride) | 0, i % stride)), width: N } },
});
const ground = (seed, road = (i, c) => ((i * 37 + c * 91 + seed) % 7 ? 0 : 160)) => ({
  pistesAndRoads: new TiledMask(map(4, (i, c) => (c < 2 ? 128 : road(i, c))).value.image.data, N),
  uniforms: {
    uYard: map(1, (i) => ((i + seed) % 11 ? 0 : 90)),
    uLake: map(1, (i) => ((i + seed) % 13 ? 0 : 200)),
  },
  hf: { half: HALF },
});

let sums = 0;
const built = (x) => {
  sums++;
  return x > 80;
};

const places = Array.from({ length: 6000 }, (_, i) => [((i * 7919) % 1999) / 10 - HALF, ((i * 104729) % 1997) / 10 - HALF]);
const neighbours = places.flatMap(([x, z]) => [
  [x, z],
  [x, z + 0.001],
  [x + 0.001, z],
]);
const alone = ([x, z]) => {
  initSnowDepth(ground(1), built);
  return [snowSoftness(x, z), wadeAt(x, z), snowSinkAt(x, z)];
};
const wanted = neighbours.map(alone);
assert.ok(new Set(wanted.map((w) => w[0].toFixed(3))).size > 100, "the test ground has many kinds of snow");

initSnowDepth(ground(1), built);
for (let round = 0; round < 2; round++)
  neighbours.forEach(([x, z], i) => {
    assert.deepEqual([snowSoftness(x, z), wadeAt(x, z), snowSinkAt(x, z)], wanted[i], `the crowd at ${x}, ${z} stands as deep as somebody alone there`);
  });

const soft = places.find(([x, z]) => x < 80 && snowSoftness(x, z) > 0.9);
snowSoftness(...soft);
sums = 0;
for (let i = 0; i < 100; i++) snowSinkAt(...soft) + wadeAt(...soft);
assert.equal(sums, 0, "somebody who stands still is not worked out again");

setGroomedHook(() => 1);
const groomed = snowSoftness(...soft);
setGroomedHook(null);
assert.ok(groomed < 0.5 && snowSoftness(...soft) > 0.9, "a new trail map forgets the old snow");

const before = snowSoftness(...soft);
initSnowDepth(ground(1), () => true);
assert.ok(snowSoftness(...soft) < before, "a new ground forgets the old snow");

const northEast = (i) => (i % N > 20 && i < 10 * N ? 255 : 0);
initSnowDepth(ground(1, northEast));
const [onRoad, across] = [
  [60, -70],
  [-70, 60],
].map(([x, z]) => snowSoftness(x, z));
assert.ok(onRoad < 0.2 && across > 0.5, `a road in the north-east is firm there only: ${onRoad}, ${across}`);

console.log("SNOW DEPTH PASSED");
