import assert from "node:assert/strict";
import { build } from "./helpers/build.mjs";

const out = await build({ entryPoints: ["src/world/shopOpening.ts"], bundle: true, format: "esm", write: false, logLevel: "silent" });
const { baseAround, shopOpening } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const pts = [
  [0, 0],
  [14, 0],
  [14, -8],
  [0, -8],
];
const opening = shopOpening({ pts, edge: 0, doorS: 4, base: 100, top: 108 });
assert.ok(opening, "a wide front gets windows");
const covers = (pieces, s, y) => pieces.some(([a, b, y0, y1]) => s > a && s < b && y > y0 && y < y1);
const [a0, a1, b0, b1] = opening.segs;
const windowAt = [(a0 + a1) / 2, (b0 + b1) / 2];

const high = [...baseAround(0, 2.85, 95, 103.2, opening), ...baseAround(5.15, 14, 95, 103.2, opening)];
for (const s of windowAt) {
  assert.ok(!covers(high, s, 101.5), "the base leaves the window free");
  assert.ok(covers(high, s, 100.3), "it still stands under the window");
  assert.ok(covers(high, s, 103), "and reaches its height over it");
}
assert.ok(covers(high, 0.3, 101.5) && covers(high, 13.8, 101.5), "beside the windows it is whole");

const low = baseAround(5.15, 14, 95, 100.5, opening);
assert.deepEqual(low, [[5.15, 14, 95, 100.5]], "a base below the sill is one piece, as on level ground");
assert.deepEqual(baseAround(0, 14, 95, 103, null), [[0, 14, 95, 103]]);
assert.equal(shopOpening({ pts, edge: 0, doorS: 4, base: 100, top: 101.5 }), null, "no window fits under a low eave");
console.log("shop-opening-unit: PASSED");
