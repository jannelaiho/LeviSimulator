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

const at = (col, row, c) => mask.smooth(((col + 0.5) / RES) * 200 - 100, ((row + 0.5) / RES) * 200 - 100, 100, c) * 255;
const near = (got, wanted, why) => assert.ok(Math.abs(got - wanted) < 0.1, `${why}: ${got}, not ${wanted}`);
near(at(21, 15, 0), 21, "east and west are not mixed up");
near(at(21, 15, 1), 15, "nor north and south");
near(at(20.25, 15, 0), 20.25, "between two pixels lies a value between them");
near(at(21, 15.75, 1), 15.75, "also from north to south");
near(at(19.5, 15, 2), 127.5, "and at the edge of a road");
near(at(-5, -5, 0), 128, "outside the map the nearest corner counts");
near(at(RES + 5, RES + 5, 3), 9, "in the far corner too");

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

let down = 0;
const brush = new Proxy(
  {},
  {
    get: (_, k) => {
      if (k === "setTransform") return (_a, _b, _c, _d, _e, f) => (down = f);
      if (k === "getImageData") return (x, y, w, h) => ({ data: placed(x, y - down, w, h) });
      return () => ({ addColorStop() {} });
    },
    set: () => true,
  },
);
/** Red tells the pair of rows, green the pair of columns. */
function placed(left, top, w, h) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, o = 0; i < w * h; i++, o += 4) {
    d[o] = ((top + Math.floor(i / w)) >> 1) & 255;
    d[o + 1] = ((left + (i % w)) >> 1) & 255;
    d[o + 2] = 30;
    d[o + 3] = 255;
  }
  return d;
}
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
const code = "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64");

/** Counts the pixels that do not hold their own place; `pixels` is how many pixels of the map share one place. */
function misplaced({ data, width }, channels, pixels) {
  let n = 0;
  for (let i = 0; i < data.length; i++) {
    const at = Math.floor(i / channels);
    const place = i % 2 ? at % width : Math.floor(at / width);
    if (data[i] !== (Math.floor(place / pixels) & 255)) n++;
  }
  return n;
}
async function maps(part) {
  const { buildSurfaceMask, GlowMap } = await import(code + part);
  return { ...buildSurfaceMask({ pistes: [], roads: [] }, 2700), lamps: new GlowMap(2700, 512).build() };
}

const full = await maps("#computer");
assert.equal(full.map.image.width, 4096);
assert.equal(misplaced(full.map.image, 4, 2), 0, "every strip lands in its place; the pistes and the roads and paths share a pixel, two channels each");
assert.equal(full.mask.get(4095, 100, 2), 50, "what the feet feel is the same map");
assert.equal(full.mask.get(4095, 100, 3), 2047 & 255);
assert.equal(full.lamps.image.width, 512);
assert.equal(misplaced(full.lamps.image, 2, 2), 0, "the lamp map keeps lamps and floodlights only");

globalThis.window = globalThis;
globalThis.location = { search: "?lowgfx" };
const phone = await maps("#phone");
assert.equal(phone.map.image.width, 2048, "a phone gets the map of the ground at half size");
assert.equal(misplaced(phone.map.image, 4, 1), 0, "with everything in the same place");
assert.equal(phone.mask.res, 4096, "and feels the ground as finely as before");
assert.equal(phone.lamps.image.width, 512, "but the lamps whole: at half size their small pools of light get weaker");
assert.equal(misplaced(phone.lamps.image, 2, 2), 0);

console.log("GROUND MAPS PASSED");
