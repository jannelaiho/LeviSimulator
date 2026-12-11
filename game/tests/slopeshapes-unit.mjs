// Node unit checks for the roller sections and banked turns on the runs (src/world/slopeShapes.ts): the real world
// data gets plenty of both, they keep clear of the kickers' flights, and their surface is smooth enough to ski, with
// rollers that pop a fast skier into the air and berms that bank toward the inside of the turn.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const out = await build({
  stdin: {
    contents: `export { Heightfield } from "./src/world/terrain.ts"; export { SlopeJumps } from "./src/world/slopeJumps.ts";
      export { SlopeShapes, bermHeight, rollerHeight } from "./src/world/slopeShapes.ts";
      export { skiCrestLaunch } from "./src/sim/slopeLaunch.ts";`,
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

const W = ROOT + "public/world/";
const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
const f = JSON.parse(readFileSync(W + "features.json", "utf8"));
const hb = readFileSync(W + meta.heightFile);
const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
const info = console.info;
console.info = () => {};
const jumps = new M.SlopeJumps(hf, f);
const t0 = performance.now();
// without the game's obstacle, road and path check (WorldQueries needs the whole world built), so the game gets a
// few shapes fewer than counted here
const field = new M.SlopeShapes(hf, f, jumps);
const ms = performance.now() - t0;
console.info = info;
const shapes = field.shapes;
const berms = shapes.filter((s) => s.kind === "berm");
const rollers = shapes.filter((s) => s.kind === "rollers");

ok(berms.length >= 20, `banked turns on the bends (${berms.length})`);
ok(rollers.length >= 20, `roller sections on the straights (${rollers.length})`);
ok(ms < 1500, `built in ${Math.round(ms)} ms`);

// what a kicker's skier passes through: the ramp and the flight up to the landing
let inFlight = 0;
for (const j of jumps.jumps)
  for (let d = -j.L; d <= 50; d += 2) for (const lat of [-2, 0, 2]) if (field.bump(j.x + j.dx * d - j.dz * lat, j.z + j.dz * d + j.dx * lat) > 0) inFlight++;
ok(inFlight === 0, `no shape under a kicker or in its flight (${inFlight} points)`);

const event = f.pistes.find((p) => p.id === "piste1378406771");
let onEvent = 0;
if (event)
  for (let i = 1; i < event.points.length; i++)
    for (let t = 0; t <= 1; t += 0.05) {
      const [ax, az] = event.points[i - 1],
        [bx, bz] = event.points[i];
      if (field.bump(ax + (bx - ax) * t, az + (bz - az) * t) > 0) onEvent++;
    }
ok(onEvent === 0, "the event piste keeps its course clear");

// smooth: over every shape, no step between points 0.25 m apart is steeper than 45°
const downhill = f.pistes.filter((p) => p.type === "downhill" && !p.area && p.points.length >= 2);
const dist = (pts, x, z) => {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1],
      [bx, bz] = pts[i];
    const vx = bx - ax,
      vz = bz - az,
      l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    best = Math.min(best, Math.hypot(ax + vx * t - x, az + vz * t - z));
  }
  return best;
};
let worst = 0,
  tallest = 0,
  inTrees = 0;
for (const s of shapes)
  for (let x = s.x0; x <= s.x1; x += 0.5)
    for (let z = s.z0; z <= s.z1; z += 0.5) {
      const h = field.bump(x, z);
      tallest = Math.max(tallest, h);
      // the forest keeps 22.5 m clear each side of a downhill run (trees.ts); raised snow beyond would bury trunks
      if (h > 0.05 && Math.round(x * 2) % 4 === 0 && Math.round(z * 2) % 4 === 0 && !downhill.some((p) => dist(p.points, x, z) < 22.5)) inTrees++;
      worst = Math.max(worst, Math.abs(field.bump(x + 0.25, z) - h) / 0.25, Math.abs(field.bump(x, z + 0.25) - h) / 0.25);
    }
ok(worst < 1, `surface has no steps or walls (steepest ${worst.toFixed(2)})`);
ok(inTrees === 0, `no raised snow where the forest grows (${inTrees} points)`);
ok(tallest > 2.5 && tallest < 3.8, `berms stand ${tallest.toFixed(2)} m at most`);

// a fast skier straight down a roller section leaves the ground at a crest
let launched = 0;
for (const r of rollers) {
  const v = 14,
    dt = 1 / 60;
  let y = null,
    vy = 0,
    air = false;
  for (let d = 0; d < r.n * r.P && !air; d += v * dt) {
    const x = r.x + r.dx * d,
      z = r.z + r.dz * d;
    const h = hf.heightAt(x, z) + field.bump(x, z);
    if (y !== null) {
      const ny = y + vy * dt;
      if (M.skiCrestLaunch(ny, h, v, dt)) air = true;
      vy = (h - y) / dt;
    }
    y = h;
  }
  if (air) launched++;
}
ok(launched >= rollers.length * 0.9, `rollers pop a skier at 14 m/s (${launched} of ${rollers.length})`);

// a berm's wall rises toward the outside of the turn, so the slope leans the skier back into it
let banked = 0;
for (const b of berms) {
  const i = b.xs.length >> 1;
  const tx = b.xs[i + 1] - b.xs[i - 1],
    tz = b.zs[i + 1] - b.zs[i - 1],
    tl = Math.hypot(tx, tz);
  const ox = (-tz / tl) * b.o,
    oz = (tx / tl) * b.o;
  const h = (u) => M.bermHeight(b, b.xs[i] + ox * u, b.zs[i] + oz * u);
  if (h(8.5) === 0 && h(12) > 0.3 && h(15) > h(12) && h(16.5) > 1.5 && M.bermHeight(b, b.xs[i] - ox * 12, b.zs[i] - oz * 12) === 0) banked++;
}
ok(banked === berms.length, `every berm rises on the outside of its turn (${banked} of ${berms.length})`);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
