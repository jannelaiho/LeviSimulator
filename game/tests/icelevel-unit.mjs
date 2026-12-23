import assert from "node:assert/strict";
import { initSnowDepth, snowReliefAt } from "../src/fx/snowDepth.ts";
import { TiledMask } from "../src/world/tiledMask.ts";

const N = 8;
const map = (stride, at) => ({ value: { image: { data: Uint8Array.from({ length: N * N * stride }, (_, i) => at(((i / stride) % N) | 0)), width: N } } });
const icyFrom = N / 2;
initSnowDepth({
  pistesAndRoads: new TiledMask(new Uint8Array(16 * 16 * 4), 16),
  uniforms: { uYard: map(1, () => 0), uLake: map(1, (x) => (x >= icyFrom ? 255 : 0)), uDetailR: { value: 100 } },
  hf: { half: 40 },
  detailTex: map(4, () => 255).value,
});

assert.ok(snowReliefAt(-30, 5) > 0.05, "snow on land keeps its small bumps");
assert.equal(Math.abs(snowReliefAt(30, 5)), 0, "ice is level, so skis and tracks lie on it as it is drawn");

console.log("ICE LEVEL PASSED");
