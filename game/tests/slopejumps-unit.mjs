// Node unit checks for the snow kickers along the pistes (src/world/slopeJumps.ts): the real world data gets kickers
// all over the fell, not just on a few of the longest runs, each lands on a run and none lands on another.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
// the terrain module reads saved settings as it loads
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const out = await build({
  stdin: {
    contents: `export { Heightfield } from "./src/world/terrain.ts"; export { SlopeJumps } from "./src/world/slopeJumps.ts"; export { flyMega } from "./src/world/megaJumps.ts";`,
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
const jumps = new M.SlopeJumps(hf, f).jumps;
console.info = info;

const length = (pts) => {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
};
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
const runs = f.pistes.filter((p) => (p.type === "downhill" || p.type === "snow_park") && !p.area && p.points.length >= 2);
const long = runs.filter((p) => p.id !== "piste1378406771" && length(p.points) > 300);
const bare = long.filter((p) => !jumps.some((j) => dist(p.points, j.x, j.z) < 12));

ok(jumps.length >= 300, `kickers all over the fell (${jumps.length})`);
ok(
  bare.length <= long.length / 10,
  `nearly every run over 300 m has a kicker (${long.length - bare.length} of ${long.length}${bare.length ? `; bare: ${bare.map((p) => p.id).join(", ")}` : ""})`,
);
let close = 0;
for (let i = 0; i < jumps.length; i++)
  for (let k = i + 1; k < jumps.length; k++) if (Math.hypot(jumps[i].x - jumps[k].x, jumps[i].z - jumps[k].z) < 11) close++;
ok(close === 0, `no two kickers overlap (${close} closer than 11 m)`);
let inFlight = 0;
for (const a of jumps)
  for (const b of jumps) {
    if (a === b) continue;
    const ahead = (b.x - a.x) * a.dx + (b.z - a.z) * a.dz,
      side = Math.abs(-(b.x - a.x) * a.dz + (b.z - a.z) * a.dx);
    if (ahead > 2 && ahead < 55 && side < 6) inFlight++;
  }
ok(inFlight === 0, `no kicker sits in another one's flight or landing (${inFlight})`);
const own = jumps.filter((j) =>
  runs.some((p) => dist(p.points, j.x + j.dx * 25, j.z + j.dz * 25) < 11 && dist(p.points, j.x + j.dx * 45, j.z + j.dz * 45) < 13),
);
ok(own.length === jumps.length, `every kicker lands on a run (${own.length} of ${jumps.length})`);
const event = f.pistes.find((p) => p.id === "piste1378406771");
ok(!event || !jumps.some((j) => dist(event.points, j.x, j.z) < 8), "the event piste keeps its own course clear");

// the biggest kickers are the hardest, but a fast skier still lands every one of them without a yard sale
let crashy = 0;
for (const j of jumps.filter((k) => k.H > 1))
  for (let v = 8; v <= (j.H > 2 ? 26 : 18); v += 2)
    if (M.flyMega(hf, { L: j.L, H: j.H, K: j.K ?? 0, LD: j.LD ?? 0, HH: j.HH }, j.x, j.z, j.dx, j.dz, v).vn < -15) crashy++;
ok(crashy === 0, `no kicker above the smallest (with its landing hill) crashes a skier (8 to 26 m/s on the big ones, to 18 on a medium) (${crashy} flights)`);
ok(jumps.filter((j) => j.H >= 2.8).length >= 15, "the biggest kickers are all still there");
ok(
  jumps.some((j) => j.LD),
  "the big ones that need it get a landing hill",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
