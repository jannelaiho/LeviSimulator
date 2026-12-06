// Node unit checks for src/world/streetWear.ts: the wear map's placement, road traffic, the braking zone before a
// junction and the weather inputs of the worn street layer.
//   node tests/streets-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import {
  BRAKE_LEN,
  TRAFFIC_DEFAULT,
  VILLAGE_X,
  VILLAGE_Z,
  WEAR_RES,
  WEAR_RES_LOW,
  WEAR_SIZE,
  WEAR_X0,
  WEAR_Z0,
  brakingLine,
  hash01,
  inWearBox,
  roadTraffic,
  streetWeather,
  wearPixel,
} from "../src/world/streetWear.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// ---- placement: the map's corners and the village
const [c0x, c0z] = wearPixel(WEAR_X0, WEAR_Z0, WEAR_RES);
const [c1x, c1z] = wearPixel(WEAR_X0 + WEAR_SIZE, WEAR_Z0 + WEAR_SIZE, WEAR_RES);
ok(near(c0x, 0) && near(c0z, 0) && near(c1x, WEAR_RES) && near(c1z, WEAR_RES), "the map's corners land on its pixel corners");
const [vx, vz] = wearPixel(VILLAGE_X, VILLAGE_Z, WEAR_RES_LOW);
ok(vx > WEAR_RES_LOW * 0.25 && vx < WEAR_RES_LOW * 0.75 && vz > WEAR_RES_LOW * 0.25 && vz < WEAR_RES_LOW * 0.75, "the village is well inside the map");
ok(inWearBox(VILLAGE_X, VILLAGE_Z) && !inWearBox(554, 626) && inWearBox(WEAR_X0 - 5, WEAR_Z0, 10), "box test: village in, summit out, margin");
ok(WEAR_SIZE / WEAR_RES_LOW <= 3.2, `low graphics map still resolves a junction (${(WEAR_SIZE / WEAR_RES_LOW).toFixed(2)} m per texel)`);

// ---- traffic
ok(
  roadTraffic("main", 0, 2, "a") > roadTraffic("street", 0, 2, "a") && roadTraffic("street", 0, 2, "a") > roadTraffic("service", 0, 2, "a"),
  "main > street > service",
);
ok(roadTraffic("main", 100, 2, "a") > roadTraffic("main", 1200, 2, "a"), "busier near the village");
ok(roadTraffic("street", 300, 4, "a") > roadTraffic("street", 300, 0, "a"), "more junctions, more traffic");
ok(roadTraffic("service", 5000, 0, "zz") >= 0.06 && roadTraffic("main", 0, 99, "q") <= 1, "clamped to 0.06..1");
const wobble = ["r1", "r2", "r3", "r4"].map((id) => roadTraffic("street", 300, 2, id));
ok(
  new Set(wobble).size > 1 && wobble.every((t) => Math.abs(t - wobble[0]) <= 0.14) && hash01("r1") >= 0 && hash01("r1") < 1,
  "a small stable wobble per road id",
);
// far from the village the map meets the shader's class default, so a road leaving the map shows no step
for (const k of ["main", "street", "service"]) {
  let sum = 0;
  for (let i = 0; i < 200; i++) sum += roadTraffic(k, 1000, 2, `id${i}`);
  const avg = sum / 200;
  ok(Math.abs(avg - TRAFFIC_DEFAULT[k]) < 0.06, `${k}: traffic at the map's edge (${avg.toFixed(2)}) ≈ class default (${TRAFFIC_DEFAULT[k]})`);
}

// ---- braking zone
const pts = [
  [0, 0],
  [10, 0],
  [10, 40],
];
const len = (l) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
const fromStart = brakingLine(pts, 0);
ok(
  near(len(fromStart), BRAKE_LEN, 1e-9) && near(fromStart.at(-1)[0], 10) && near(fromStart.at(-1)[1], BRAKE_LEN - 10),
  "from the start: 28 m along, round the corner",
);
const fromEnd = brakingLine(pts, 1);
ok(near(len(fromEnd), BRAKE_LEN, 1e-9) && near(fromEnd[0][1], 40) && near(fromEnd.at(-1)[1], 40 - BRAKE_LEN), "from the end: 28 m back");
const short = brakingLine(
  [
    [0, 0],
    [5, 0],
  ],
  0,
);
ok(near(len(short), 5) && short.length === 2, "a road shorter than the zone: the whole road");
ok(pts[0][0] === 0 && pts[2][1] === 40, "the road's points are not changed");

// ---- weather
const W = (o) => streetWeather({ season: "advent", forced: false, slush: 0, ice: 0, powder: 0, kind: null, k: 0, tempC: -12, snowfall: 0, ...o }, [0, 0, 0, 0]);
const mid = W({});
ok(mid[0] === 0 && mid[1] === 0 && near(mid[2], 0.25) && mid[3] === 0, "midwinter: no melt, no fresh snow, a little ice, dry");
ok(W({ season: "spring" })[0] > 0.4 && W({ season: "vappu" })[0] > W({ season: "spring" })[0], "spring melts more, vappu most");
ok(W({ kind: "blizzard", k: 1 })[1] > 0.8 && W({ kind: "blizzard", k: 1, season: "vappu" })[0] < 0.1, "a blizzard covers the street and hides the melt");
ok(W({ snowfall: 1 })[1] > 0.3 && W({ snowfall: 1 })[1] < W({ kind: "blizzard", k: 1 })[1], "heavy snowfall: a light fresh cover, less than a blizzard");
ok(W({ snowfall: 0.3 })[1] === 0, "light flurries leave the ploughed street as it is");
ok(W({ kind: "cold", k: 1, tempC: -30 })[2] > 0.85, "a cold snap glazes the ice");
const all = [W({ season: "vappu", slush: 1, ice: 1, kind: "cold", k: 1, tempC: -40, powder: 1, snowfall: 1 }), W({ season: "vappu", slush: 1 })];
ok(
  all.every((v) => v.every((c) => c >= 0 && c <= 1)),
  "every input stays in 0..1",
);
const forced = streetWeather({ season: "powder", forced: true, slush: 1, ice: 1, powder: 0, kind: "blizzard", k: 1, tempC: -40, snowfall: 1 }, [0, 0, 0, 0]);
ok(near(forced[1], 0.85) && near(forced[2], 0.25) && forced[3] === 0, "?streets=powder ignores the live weather");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
