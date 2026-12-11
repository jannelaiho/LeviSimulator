// Node unit checks for the mega big-air jumps (src/world/megaJumps.ts) on the real world data: there are a few, each
// one lands a skier on its run at every speed from a crawl to the ski speed cap without a crash, a fast one gets
// real air, and the plain kickers and the rollers and banked turns keep out of the mega jumps' flights.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const out = await build({
  stdin: {
    contents: `export { Heightfield } from "./src/world/terrain.ts"; export { SlopeJumps } from "./src/world/slopeJumps.ts";
      export { SlopeShapes } from "./src/world/slopeShapes.ts"; export { findMegaJumps, flyMega, megaProfile } from "./src/world/megaJumps.ts"; export { WorldQueries } from "./src/world/queries.ts";`,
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
const t0 = performance.now();
// with the game's road and path check; its obstacles (trees, poles) are only known once the whole world is built
const q = new M.WorldQueries(f, meta.size / 2);
const megas = M.findMegaJumps(hf, f, (x, z) => !q.isOnRoad(x, z) && !q.isOnPath(x, z));
const ms = performance.now() - t0;
const jumps = new M.SlopeJumps(hf, f, undefined, megas);
const shapes = new M.SlopeShapes(hf, f, jumps);
console.info = info;

ok(megas.length >= 3, `mega jumps on the fell (${megas.length})`);
ok(ms < 1000, `found in ${Math.round(ms)} ms`);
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
const runs = f.pistes.filter((p) => p.type === "downhill" && !p.area && p.points.length >= 2);
for (const m of megas) {
  const at = `${m.x.toFixed(0)},${m.z.toFixed(0)}`;
  const own = runs.find((p) => dist(p.points, m.x, m.z) < 3);
  let safe = true,
    onRun = true,
    worst = 0;
  for (let v = 8; v <= 30; v += 1) {
    const fl = M.flyMega(hf, m, m.x, m.z, m.dx, m.dz, v);
    worst = Math.min(worst, fl.vn);
    if (fl.vn < -15) safe = false;
    if (!own || dist(own.points, fl.x, fl.z) > 15 || fl.dist > m.F) onRun = false;
  }
  ok(safe, `${at}: every speed from 8 to 30 m/s lands without a crash (hardest ${worst.toFixed(1)} m/s into the snow)`);
  ok(onRun, `${at}: every landing is on its own run and inside its kept-clear flight`);
  const fast = M.flyMega(hf, m, m.x, m.z, m.dx, m.dz, 22);
  ok(fast.air >= 2, `${at}: 22 m/s gets ${fast.air.toFixed(1)} s of air and ${fast.dist.toFixed(0)} m`);
  ok(Math.abs(jumps.bump(m.x - m.dx * 0.01, m.z - m.dz * 0.01) - m.H) < 0.05, `${at}: the lip stands ${m.H} m over the snow`);
  let clash = 0;
  for (let d = -m.L; d <= m.F; d += 2)
    for (const lat of [-m.W / 2, 0, m.W / 2]) {
      const x = m.x + m.dx * d - m.dz * lat,
        z = m.z + m.dz * d + m.dx * lat;
      if (shapes.bump(x, z) > 0) clash++;
      for (const j of jumps.jumps) {
        if (j.K !== undefined) continue;
        const rx = x - j.x,
          rz = z - j.z,
          a = rx * j.dx + rz * j.dz;
        if (a > -j.L && a < 50 && Math.abs(-rx * j.dz + rz * j.dx) < j.W / 2 + 1) clash++;
      }
    }
  ok(clash === 0, `${at}: no kicker, roller or banked turn on its ramp, flight or landing (${clash})`);
}
let profileOk = true;
for (const m of megas)
  for (let d = -m.L - 1; d < m.K + m.LD + 1; d += 0.25) {
    const a = M.megaProfile(m, d),
      b = M.megaProfile(m, d + 0.25);
    if (d < -0.25 || d > 0) if (Math.abs(b - a) / 0.25 > 0.9) profileOk = false;
  }
ok(profileOk, "ramp, table and landing hill have no step except the lip's kink");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
