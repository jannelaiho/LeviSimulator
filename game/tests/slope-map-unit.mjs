import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({ contents: `export * from "./src/art/slopeMap.ts";` });
const { hillPixels, runGrid } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const CELL = 4;
/** The same reading of the map as RUN_GLSL. */
const runAt = (g, x, z) => {
  const c = Math.floor((x - g.x0) / CELL - 0.5),
    r = Math.floor((z - g.z0) / CELL - 0.5);
  if (c < 0 || r < 0 || c > g.w - 2 || r > g.h - 2) return null;
  let best = null;
  for (let i = 0; i < 4; i++) {
    const cx = c + (i & 1),
      cz = r + (i >> 1),
      k = (cz * g.w + cx) * 4;
    const [red, gr, b, a] = g.data.subarray(k, k + 4),
      t = (gr & 63) * 64 + (b >> 2);
    if (!t) continue;
    const th = ((red * 4 + (gr >> 6)) * Math.PI) / 512,
      dx = Math.cos(th),
      dz = Math.sin(th);
    const ox = x - g.x0 - (cx + 0.5) * CELL,
      oz = z - g.z0 - (cz + 0.5) * CELL;
    const across = (t * 64) / 4095 - 32 - ox * dz + oz * dx,
      along = (((b & 3) * 256 + a) / 8 + ox * dx + oz * dz + 128) % 128;
    if (!best || Math.abs(across) < Math.abs(best.across)) best = { across, along, dx, dz };
  }
  return best;
};
const piste = (id, points, more = {}) => ({ id, name: "", type: "downhill", difficulty: "easy", area: false, points, ...more });

for (let deg = 0; deg < 360; deg += 15) {
  const a = (deg * Math.PI) / 180,
    ux = Math.cos(a),
    uz = Math.sin(a);
  const g = runGrid([
    piste("a", [
      [500, -900],
      [500 + ux * 300, -900 + uz * 300],
    ]),
  ]);
  const sides = new Set();
  for (let along = 20; along < 280; along += 7.3)
    for (const off of [-16, -9.5, -3, 3, 9.5, 16]) {
      const hit = runAt(g, 500 + ux * along - uz * off, -900 + uz * along + ux * off);
      ok(hit && Math.abs(Math.abs(hit.across) - Math.abs(off)) < 0.12, `heading ${deg}: ${off} m from the middle reads ${hit?.across.toFixed(2)}`);
      if (!hit) continue;
      ok(Math.abs(hit.dx * uz - hit.dz * ux) < 0.01, `heading ${deg}: the way of the run is kept`);
      sides.add(Math.sign(hit.across * off));
    }
  ok(sides.size === 1, `heading ${deg}: one side of the run keeps one sign`);
}

const bent = runGrid([
  piste("bend", [
    [0, 0],
    [200, -20],
    [400, 0],
    [380, 200],
    [180, 210],
  ]),
]);
for (const [x, z] of [
  [100, -4],
  [300, -4],
  [384, 100],
  [280, 199],
])
  ok(runAt(bent, x, z)?.across > 4, "a run keeps its right-hand side through every bend");

const bend = [
  [0, 0],
  [90, 0],
  [180, 16],
  [260, 60],
];
const longRun = runGrid([piste("long", bend)]);
let walked = 0;
for (let k = 1; k < bend.length; k++) {
  const [ax, az] = bend[k - 1],
    l = Math.hypot(bend[k][0] - ax, bend[k][1] - az);
  for (let d = 1; d < l; d += 3) {
    const hit = runAt(longRun, ax + ((bend[k][0] - ax) * d) / l, az + ((bend[k][1] - az) * d) / l);
    const miss = Math.abs(((hit.along - walked - d + 64 + 1280) % 128) - 64);
    ok(miss < 0.6, `the metres along a run go on through its bends: ${miss.toFixed(2)} m off at ${(walked + d).toFixed(0)} m`);
  }
  walked += l;
}

const two = runGrid([
  piste("a", [
    [0, 0],
    [0, 200],
  ]),
  piste("b", [
    [60, 0],
    [60, 200],
  ]),
  piste(
    "n",
    [
      [30, 0],
      [30, 200],
    ],
    { type: "nordic" },
  ),
]);
ok(Math.abs(runAt(two, 2, 100).across + 2) < 0.1 && Math.abs(runAt(two, 58, 100).across - 2) < 0.1, "each run is measured from its own middle");
ok(runAt(two, 30, 100) === null, "a cross-country track is not a groomed run");
const field = runGrid([
  piste(
    "f",
    [
      [0, 0],
      [100, 0],
      [100, 60],
      [0, 60],
    ],
    { area: true },
  ),
]);
ok(runAt(field, 50, 30) !== null && runAt(field, -12, 30) === null, "an open field counts inside its border only");
ok(runAt(runGrid([]), 0, 0) === null && runGrid([]).data.every((v) => v === 0), "a place without pistes has no runs");

const n = 64,
  half = 320;
const read = (px, c, r, k) => (px[(r * n + c) * 4 + k] / 255) * 2 - 1;
const slope = hillPixels((x, z) => x * 0.3 - z * 0.1, half, n);
ok(
  Math.abs(read(slope, 32, 32, 0) * 0.7 - 0.3) < 0.01 && Math.abs(read(slope, 32, 32, 1) * 0.7 + 0.1) < 0.01,
  "the hill map keeps which way and how steeply the ground climbs",
);
const brow = hillPixels((x, z) => -(x * x + z * z) / 900, half, n),
  dip = hillPixels((x, z) => (x * x + z * z) / 900, half, n);
ok(read(brow, 32, 32, 2) > 0.1 && read(dip, 32, 32, 2) < -0.1, "a brow and a dip are told apart");

console.log(bad ? `slope map: ${bad} failed` : "slope map: ok");
process.exit(bad ? 1 : 0);
