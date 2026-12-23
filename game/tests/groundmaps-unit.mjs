import assert from "node:assert/strict";
import { build } from "./helpers/build.mjs";
import { freeAfterUpload } from "../src/render/freeAfterUpload.ts";
import { halved } from "../src/world/halved.ts";
import { TiledMask } from "../src/world/tiledMask.ts";

const RES = 64;
const picture = new Uint8Array(RES * RES * 4);
for (let i = 0; i < picture.length; i += 4) picture.set([128, 128, 0, 0], i);
for (let z = 10; z < 40; z++) for (let x = 20; x < 23; x++) picture.set([x, z, 255, 7], (z * RES + x) * 4);
for (let z = 48; z < 64; z++) for (let x = 48; x < 64; x++) picture.set([9, 9, 9, 9], (z * RES + x) * 4);

const mask = new TiledMask(picture, RES);
let wrong = 0;
for (let z = 0; z < RES; z++) for (let x = 0; x < RES; x++) for (let c = 0; c < 4; c++) if (mask.get(x, z, c) !== picture[(z * RES + x) * 4 + c]) wrong++;
assert.equal(wrong, 0, "the map kept in squares gives back every pixel of the whole one");
assert.ok(mask.byteLength < picture.byteLength / 2, "squares of one colour are stored once");

const strip = [0, 10, 0, 1, 4, 10, 0, 1, 100, 0, 7, 0, 100, 0, 7, 0, 4, 10, 0, 1, 8, 10, 0, 1, 100, 0, 7, 0, 101, 0, 9, 0];
assert.deepEqual(
  [...new Uint8Array(halved(new Uint32Array(Uint8Array.from(strip).buffer), 4).buffer)],
  [4, 10, 0, 1, 100, 0, 8, 0],
  "a map at half size holds the average of each four pixels, channel by channel",
);
const bright = [255, 128, 0, 255, 255, 128, 0, 255, 255, 128, 4, 255, 253, 130, 4, 255];
assert.deepEqual(
  [...new Uint8Array(halved(new Uint32Array(Uint8Array.from(bright).buffer), 2).buffer)],
  [255, 129, 2, 255],
  "full channels do not run into each other",
);

const texture = { image: { width: 4, height: 2, data: new Uint8Array(32) }, source: { dataReady: true }, onUpdate: null };
freeAfterUpload(texture);
assert.ok(texture.image.data, "the picture stays until the graphics card has it");
texture.onUpdate(texture);
assert.deepEqual(texture.image, { width: 4, height: 2, data: null }, "then only its size is kept");
assert.equal(texture.source.dataReady, false, "and nothing is sent again");

const RED = 10,
  GREEN = 20;
const painted = (n) => new Uint8ClampedArray(n * 4).map((_, i) => [RED, GREEN, 30, 255][i % 4]);
const brush = new Proxy(
  {},
  { get: (_, k) => (k === "getImageData" ? (_x, _y, w, h) => ({ data: painted(w * h) }) : () => ({ addColorStop() {} })), set: () => true },
);
globalThis.document = { createElement: () => ({ getContext: () => brush }) };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const out = await build({
  stdin: {
    contents: `export { buildSurfaceMask } from "./src/world/surface.ts"; export { GlowMap } from "./src/world/lights.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { buildSurfaceMask, GlowMap } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { map, mask: walked } = buildSurfaceMask({ pistes: [], roads: [] }, 2700);
const all = (data, pixel) => data.every((v, i) => v === pixel[i % pixel.length]);
assert.ok(all(map.image.data, [RED, GREEN, RED, GREEN]), "the way of the pistes and the roads and paths share a pixel, two channels each");
assert.equal(walked.get(4095, 4095, 3), GREEN, "what the feet feel is the same map");
assert.ok(all(new GlowMap(2700, 512).build().image.data, [RED, GREEN]), "the lamp map keeps lamps and floodlights only");

console.log("GROUND MAPS PASSED");
