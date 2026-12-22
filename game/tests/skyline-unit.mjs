import fs from "node:fs";
import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/world/skyline.ts"; export { DataUtils } from "three";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (const id of fs.readdirSync(new URL("../../places/", import.meta.url))) {
  const d = JSON.parse(fs.readFileSync(new URL(`../../places/${id}/skyline.json`, import.meta.url), "utf8"));
  const n = d.rings[0].height.length;
  ok(d.rings.length === 3 && d.rings.every((r) => r.height.length === n && r.distance.length === n), `${id}: three rings with the same number of samples`);
  ok(
    d.rings.every((r) => r.distance.every((v) => v > 0) && r.height.every(Number.isFinite)),
    `${id}: every sample has a height and a distance`,
  );
  const mean = (r) => r.distance.reduce((a, b) => a + b, 0) / n;
  ok(mean(d.rings[0]) < mean(d.rings[1]) && mean(d.rings[1]) < mean(d.rings[2]), `${id}: rings run from near to far`);
}

const tex = M.makeSkylineTexture();
const { data, width, height } = tex.image;
const at = (ring, bearing, channel) => M.DataUtils.fromHalfFloat(data[(ring * width + Math.round((bearing / 360) * width)) * 4 + channel]);
const summit = (ring, from, to) => {
  let best = from;
  for (let b = from; b <= to; b += 360 / width) if (at(ring, b, 0) > at(ring, best, 0)) best = b;
  return best;
};
ok(width === 720 && height === 3, "the texture has one row a ring");
for (const [name, ring, bearing, km] of [
  ["Kätkätunturi", 0, 266, 4.7],
  ["Aakenustunturi", 1, 237, 28],
  ["Yllästunturi", 2, 229, 36],
  ["Pallastunturi", 2, 317, 46],
]) {
  const found = summit(ring, bearing - 15, bearing + 15);
  ok(
    Math.abs(found - bearing) <= 3 && Math.abs(at(ring, found, 1) - km) < 3,
    `${name} stands at ${bearing}°, ${km} km away (${found}°, ${at(ring, found, 1).toFixed(1)} km)`,
  );
}
ok(at(0, 264, 0) > at(0, 264, 2), "Kätkä is bare on top");
ok(at(2, 317, 0) > at(2, 317, 2) + 300, "Pallas rises bare above the tree line");
ok(at(2, 100, 0) < at(2, 100, 2), "the eastern horizon stays below the tree line");
ok(at(2, 315, 3) > 0 && at(2, 319, 3) < 0, "Pallas climbs on its left and falls on its right");

process.exit(bad ? 1 : 0);
