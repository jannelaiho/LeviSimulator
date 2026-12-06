// Node unit checks for the ski bus line (src/bus/route.ts) on the shipped world data: it is built, it serves the
// real stops of the village on their own side of the road, its timetable runs forward, and it keeps to the roads.
//   node tests/busline-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";
import fs from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/bus/route.ts"; export * from "./src/world/busStopKerb.ts"; export * from "./src/bus/stopNames.ts";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { buildLine, pathAt, timetable, stopKerb, isVirtualStop, stopShown, DWELL } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const f = JSON.parse(fs.readFileSync(root + "public/world/features.json", "utf8"));
const spots = [];
for (const b of f.busStops) {
  if (isVirtualStop(b.name)) continue;
  const k = stopKerb(f.roads, b.x, b.z);
  if (k) spots.push({ name: b.name, x: b.x, z: b.z, nx: k.nx, nz: k.nz, wx: k.signX, wz: k.signZ });
}
const L = buildLine(f.roads, spots);
ok(!!L, "the line is built from the world data");
if (L) {
  console.log(`  ${L.stops.length} stops, ${L.total} m, cycle ${L.cycle.toFixed(0)} s`);
  const names = L.stops.map((q) => q.name);
  // every stop in the village with a sign on a road the coach can use; the stops 1.5 km and more south of the
  // village (Kouta, Koutamaantie, Gondoli) and Hotelli Levitunturi (a hotel yard, no sign) are not on this line
  const VILLAGE = [
    "Leviraitti 14",
    "Leviraitti 22",
    "Himmeriikintie E",
    "Hullu Poro I",
    "Wanha Poro",
    "Kelorakka P",
    "Kelorakka E",
    "Hullu Poro L",
    "Leviraitti 13",
    "Kätkän th",
    "Kätkä",
    "Martinmukka",
    "Mylly",
    "Hotelli K5",
    "Koutaniementie E",
    "Hotelli levitunturi",
    "Zero Point R2",
    "Zero Point R1",
  ];
  const missing = VILLAGE.filter((n) => !names.includes(n));
  ok(missing.length === 0, `every village stop is on the line${missing.length ? ` (missing: ${missing.join(", ")})` : ""}`);
  ok(new Set(names).size === names.length, "each stop once");
  ok(!names.some((n) => /^Hissitie [IL]$/.test(n)), "no virtual stop");
  ok(
    L.stops.every((q, j) => j === 0 || q.s > L.stops[j - 1].s),
    "stops in driving order",
  );
  ok(L.total > 6000 && L.total < 11000, `route length ${L.total} m`);
  ok(L.cycle > L.total / 11 + L.stops.length * DWELL && L.cycle < 40 * 60, `cycle ${(L.cycle / 60).toFixed(1)} min`);
  // the coach stands with its door by the stop, the stop on its right
  const o = [0, 0, 0, 0];
  let worstDoor = 0,
    wrongSide = [];
  for (const q of L.stops) {
    const sp = spots.find((p) => p.name === q.name);
    pathAt(L.pts, L.cum, q.s + 5.15, o);
    const dx = sp.x - o[0],
      dz = sp.z - o[1];
    worstDoor = Math.max(worstDoor, Math.abs(dx * o[2] + dz * o[3]));
    const right = dx * -o[3] + dz * o[2];
    const kerbRight = sp.nx * -o[3] + sp.nz * o[2];
    if (right < 0.5 && kerbRight < 0.7) wrongSide.push(q.name);
  }
  ok(worstDoor < 3, `door beside each stop (worst ${worstDoor.toFixed(1)} m along the road)`);
  ok(wrongSide.length === 0, `every stop on the door side${wrongSide.length ? ` (not: ${wrongSide.join(", ")})` : ""}`);
  // pairs of stops (one per direction) are both served
  for (const [a, b] of [
    ["Leviraitti 13", "Leviraitti 14"],
    ["Hullu Poro L", "Hullu Poro I"],
    ["Kelorakka P", "Kelorakka E"],
    ["Kätkä", "Kätkän th"],
  ])
    ok(names.includes(a) && names.includes(b), `both directions: ${a} and ${b}`);
  // timetable: s moves forward through the cycle and stands DWELL s at each stop
  let back = 0,
    prev = timetable(L, 0).s,
    stood = 0;
  for (let t = 0.5; t < L.cycle; t += 0.5) {
    const r = timetable(L, t);
    let d = r.s - prev;
    if (d < -L.total / 2) d += L.total;
    if (d < -0.01) back++;
    if (r.stop >= 0) stood += 0.5;
    prev = r.s;
  }
  ok(back === 0, "the timetable never runs backwards");
  ok(Math.abs(stood - L.stops.length * DWELL) <= L.stops.length, `stands at the stops for ${stood} s in a cycle`);
  // the lane keeps to the roads: no point more than 12 m from a main road or street centreline, turning loops included
  const segs = [];
  for (const r of f.roads) if (r.kind === "main" || r.kind === "street") for (let i = 0; i + 1 < r.points.length; i++) segs.push(r.points[i], r.points[i + 1]);
  const off = (x, z) => {
    let bd = Infinity;
    for (let i = 0; i < segs.length; i += 2) {
      const [ax, az] = segs[i],
        [bx, bz] = segs[i + 1];
      const dx = bx - ax,
        dz = bz - az,
        l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      bd = Math.min(bd, Math.hypot(ax + dx * t - x, az + dz * t - z));
    }
    return bd;
  };
  let far = 0;
  for (let s = 0; s < L.total; s += 10) {
    pathAt(L.pts, L.cum, s, o);
    if (off(o[0], o[1]) > 12) far++;
  }
  ok(far === 0, `the lane stays on the roads (${far} samples more than 12 m off)`);
  // the same line on every client: a second build is identical
  const L2 = buildLine(f.roads, spots);
  ok(L2 && L2.cycle === L.cycle && L2.stops.map((q) => q.s).join() === L.stops.map((q) => q.s).join(), "deterministic");
  // the names a player sees: no stop is called after a real business (they get the venue's parody or their street)
  const DENY = ["Hullu Poro", "Wanha Poro", "K5", "Levitunturi", "Zero Point"];
  const shown = f.busStops.map((b) => stopShown(b.name));
  const real = shown.filter((n) => DENY.some((d) => n.toLowerCase().includes(d.toLowerCase())));
  ok(real.length === 0, `no stop shown under a real business name${real.length ? ` (${real.join(", ")})` : ""}`);
  ok(new Set(L.stops.map((q) => stopShown(q.name))).size === L.stops.length, "every stop on the line shown under its own name");
  console.log(`  shown: ${L.stops.map((q) => stopShown(q.name)).join(" / ")}`);
  // other data (no such roads): no line, no crash
  ok(buildLine([], spots) === null, "no roads: null");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
