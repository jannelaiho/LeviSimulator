import assert from "node:assert/strict";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/world/heavens.ts"; export * from "./src/season/solar.ts"; export { STARS_GLSL, starChart } from "./src/art/kunta/starChart.ts"; export { DataUtils, Vector3 } from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const DEG = Math.PI / 180;
const LAT = M.LAT_DEG;
const h = new M.Heavens();
const apart = () => h.toMoon.angleTo(h.toSun) / DEG;
const on = (y, m, d, hour = 0) => {
  h.setDate(y, m, d);
  h.turnTo(hour, LAT);
};

on(2026, 12, 23);
assert(apart() > 168, `the moon is all but full on 23 December 2026 (${apart()})`);
on(2027, 1, 7);
assert(apart() < 14, `the moon is new on 7 January 2027 (${apart()})`);
on(2027, 1, 15);
assert(Math.abs(apart() - 90) < 10, `the moon is half on 15 January 2027 (${apart()})`);

for (const [y, m, d] of [
  [2026, 12, 23],
  [2027, 3, 20],
  [2027, 6, 21],
]) {
  const pos = { alt: 0, az: 0 };
  for (const hour of [-9, -3, 0, 5]) {
    on(y, m, d, hour);
    M.sunAltAz(LAT, M.sunOn(y, m, d, 0).maxElev, hour, pos);
    const sun = new M.Vector3(-Math.sin(pos.az) * Math.cos(pos.alt), Math.sin(pos.alt), Math.cos(pos.az) * Math.cos(pos.alt));
    assert(sun.angleTo(h.toSun) < 1.2 * DEG, `${d}.${m}. ${hour} h from noon: the sun behind the moon's phase stands where the game's sun does`);
  }
}

on(2026, 12, 23, 3);
const pole = M.equatorial(2.53, 89.26, new M.Vector3()).transformDirection(h.turn);
assert(Math.abs(Math.asin(pole.y) / DEG - LAT) < 1 && pole.z < 0, "the North Star stands in the north, as high as the latitude");

on(2026, 12, 23, 11.4);
const belt = M.equatorial(5.604, -1.2, new M.Vector3()).transformDirection(h.turn);
assert(belt.z > 0.85 && belt.y > 0.25, "Orion is over the southern fells late on a December evening");

h.turnTo(-12, LAT);
const before = h.toMoon.clone();
h.turnTo(12, LAT);
assert(before.angleTo(h.toMoon) < 1e-6, "the moon does not jump at the game's midnight");

const chart = M.starChart();
const { data, width, height } = chart.image;
for (const [ra, dec] of M.BRIGHT_STARS) {
  const star = M.equatorial(ra, dec, new M.Vector3());
  const x = Math.floor((ra / 24) * width),
    y = Math.floor((dec / 180 + 0.5) * height);
  const i = (y * width + x) * 4;
  const seen = new M.Vector3(...[0, 1, 2].map((k) => M.DataUtils.fromHalfFloat(data[i + k])));
  assert(seen.distanceTo(star) < 0.9 * DEG, `the comic strip's chart holds a star, or its close neighbour, at ${ra} h ${dec}`);
}

console.log("heavens-unit: OK");
