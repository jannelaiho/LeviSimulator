// Roads must cross underpasses level: the elevation model has bridges removed (tools/bridge-roads.mjs).
import { placeJson } from "../placeConfig.ts";
import { bridgeRoads, heightReader, loadWorld } from "../tools/bridge-roads.mjs";

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
  if (!ok) failed++;
};

const N = 101;
const SIZE = 500;
const CELL = SIZE / (N - 1);
const world = (height) => Float64Array.from({ length: N * N }, (_, k) => height((k % N) * CELL - SIZE / 2, Math.floor(k / N) * CELL - SIZE / 2));
const road = {
  id: "road",
  kind: "main",
  width: 9,
  points: [
    [-200, 0],
    [-20, 0],
    [20, 0],
    [200, 0],
  ],
};
const path = {
  id: "path",
  kind: "path",
  width: 2.5,
  points: [
    [0, -200],
    [0, 200],
  ],
};
const steepest = (at, points) => {
  let worst = 0;
  for (const [x0, z0, x1, z1] of points) worst = Math.max(worst, Math.abs(at(x1, z1) - at(x0, z0)) / Math.hypot(x1 - x0, z1 - z0));
  return worst;
};
const along = (line) => Array.from({ length: 150 }, (_, i) => line(i - 75));

{
  const noise = (x, z) => 0.001 * Math.sin(x * 12.9 + z * 78.2);
  const cut = world((x, z) => 200 - 5 * Math.max(0, Math.min(1, (14 - Math.abs(x)) / 8)) + noise(x, z));
  const { dips, humps, changed } = bridgeRoads(cut, N, SIZE, { roads: [road, path], pistes: [] });
  const at = heightReader(cut, N, SIZE);
  check("a road over an underpass is levelled", dips.length === 1 && humps.length === 0 && changed > 0, JSON.stringify([dips.length, humps.length, changed]));
  check("the road is level along and across", steepest(at, along((s) => [s, -4.5, s + 1, -4.5]).concat(along((s) => [s, -4.5, s, 4.5]))) < 0.02);
  const climb = steepest(
    at,
    along((s) => [0, s, 0, s + 3]),
  );
  check("the path climbs to the road on a gentle ramp", climb < 0.25, climb.toFixed(2));
  check("the underpass away from the road is untouched", Math.abs(at(0, 120) - 195) < 0.01);
  check("a second run changes nothing", bridgeRoads(cut, N, SIZE, { roads: [road, path], pistes: [] }).changed === 0);
}

{
  const ridge = world(
    (x, z) =>
      200 + 6 * Math.max(0, Math.min(1, (12 - Math.abs(x)) / 7)) * Math.max(0, Math.min(1, (60 - Math.abs(z)) / 45)) + 0.001 * Math.sin(x * 12.9 + z * 78.2),
  );
  const { humps } = bridgeRoads(ridge, N, SIZE, { roads: [road, path], pistes: [] });
  const at = heightReader(ridge, N, SIZE);
  check(
    "a street under a footbridge no longer climbs its ramp",
    humps.length === 1 &&
      steepest(
        at,
        along((s) => [s, 0, s + 1, 0]),
      ) < 0.05,
    `${humps.length}`,
  );
}

{
  const hill = world((x, z) => 200 + x * 0.12 + 2 * Math.sin(x / 40) + 0.001 * Math.sin(x * 12.9 + z * 78.2));
  check("an ordinary hilly road is left alone", bridgeRoads(hill, N, SIZE, { roads: [road, path], pistes: [] }).changed === 0);
}

{
  const { meta, features, h } = loadWorld(new URL(`../public/${placeJson.world}`, import.meta.url).pathname);
  const { dips, humps } = bridgeRoads(h, meta.heightGrid, meta.size, features);
  check(
    "the shipped height.bin has no missing bridges left",
    !dips.length && !humps.length,
    `${[...dips, ...humps].map((g) => g.road)} (run: node tools/bridge-roads.mjs)`,
  );
}

process.exit(failed ? 1 : 0);
