import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await buildArt({
  contents: `export { Vector3 } from "three"; export * from "./src/art/castMap.ts";`,
  platform: "neutral",
  mainFields: ["module", "main"],
});
const { Vector3, CastMap, castFrame, castUniforms, castWorld } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const N = 256;
const CELL = 160 / N;
const topAt = (map, ax, az, x, z) => {
  const i = Math.floor((x * az - z * ax - map.cornerU) / CELL),
    j = Math.floor((x * ax + z * az - map.cornerV) / CELL);
  const k = j * N + i;
  return map.cover[k] ? map.top[k] : null;
};
const house = [-4, -3, 4, -3, 4, 3, -4, 3];

for (const [name, ax, az] of [
  ["south", 0, -1],
  ["south-west", Math.SQRT1_2, -Math.SQRT1_2],
]) {
  const map = new CastMap();
  map.begin(0, 0, 100, ax, az, 0.5);
  map.polygon(house, 106, 100);
  const at = (d) => topAt(map, ax, az, ax * d, az * d);
  ok(at(-8) === null, `sun in the ${name}: the ground on the sunny side stays lit`);
  ok(at(0) === null, `sun in the ${name}: a house does not shade its own roof`);
  const near = at(8),
    far = at(12);
  ok(near > far && far > 0, `sun in the ${name}: the shadow behind the house gets lower with distance (${near?.toFixed(1)}, ${far?.toFixed(1)} m)`);
  ok(Math.abs(near - far - 2) < 0.4, `sun in the ${name}: it falls with the sun's slope`);
  ok((at(40) ?? -1) < 0, `sun in the ${name}: it ends on level ground`);
}

const tall = new CastMap();
tall.begin(0, 0, 0, 0, -1, 0.5);
tall.polygon(house, 6, 0);
const before = topAt(tall, 0, -1, 0, -8);
tall.cone(0, -5, 1.5, 3, 0);
ok(topAt(tall, 0, -1, 0, -8) === before, "a low tree inside a house's shadow does not lower it");

const wide = new CastMap();
wide.begin(0, 0, 0, 0, -1, 0.09);
wide.polygon([-90, -3, 90, -3, 90, 3, -90, 3], 30, 0);
const texels = new Uint16Array(N * N * 2);
wide.write(texels);
const covered = (i, j) => texels[(j * N + i) * 2 + 1] > 0;
let edge = 0;
for (let k = 0; k < N; k++) edge += covered(k, 0) + covered(k, N - 1) + covered(0, k) + covered(N - 1, k);
ok(edge === 0 && covered(1, N - 2) && covered(N - 2, N - 2), "a shadow that leaves the map stops at its border instead of running on");

const world = {
  uploads: 0,
  renderer: { initTexture: () => world.uploads++ },
  heightAt: () => 0,
  shapesNear: () => 0,
  eachTree: () => {},
  people: () => [
    { x: 9, y: 0, z: 0, h: 1.7, r: 0.3, role: null },
    { x: 1, y: 0, z: 0, h: 1.6, r: 0.3, role: null },
    { x: 0.5, y: 0, z: 0, h: 1.9, r: 0.3, role: "driver" },
    { x: 80, y: 0, z: 0, h: 1.8, r: 0.3, role: null },
  ],
  player: () => ({ x: 0, y: 0, z: 0 }),
  toLight: new Vector3(0, 0.5, 1).normalize(),
};
const { castPlace, castCrowd } = castUniforms;
const focus = new Vector3();
castFrame(focus, true);
ok(castPlace.value[3] === 0, "nothing is shaded before the world is ready");
castWorld(world);
castFrame(focus, true);
ok(castPlace.value[3] === 1 && world.uploads === 1, "the first picture draws the shadows");
const crowd = [...castCrowd.value];
ok(crowd[3] === 1.75 && crowd[4] === 1 && crowd[8] === 9, "the player comes first, then people from the nearest on");
ok(!crowd.includes(80) && !crowd.includes(0.5), "people far away and drivers cast no figure");
focus.x = 5;
castFrame(focus, true);
ok(world.uploads === 1, "a few steps reuse the picture of the shadows");
focus.x = 20;
castFrame(focus, true);
ok(world.uploads === 2, "a longer walk redraws it");
castFrame(focus, false);
ok(castPlace.value[3] === 0 && world.uploads === 2, "nothing is shaded while a style asks for no shadows");

process.exit(bad ? 1 : 0);
