import { readFileSync } from "node:fs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

installBrowserStubs();
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { Vehicles } from "./src/npc/vehicles.ts";
export { Fleet, TRIP } from "./src/npc/trafficFleet.ts";
export { RoadNet } from "./src/npc/roads.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 30;
const T0 = 1_765_000_000;
const env = { level: () => 1, speed: () => 1 };
const worldOf = (roads) => ({ features: { roads, lifts: [], pistes: [], venues: [], buildings: [] }, heightAt: () => 0, isOnRoad: () => true });

const player = (world, px, pz, clock) => {
  const traffic = new M.Vehicles(world, 1);
  traffic.clock = clock;
  traffic.gameAt = () => 720;
  const c = {
    dt: DT,
    hour: 12,
    budget: 1,
    fill: true,
    px,
    pz,
    pmode: "walk",
    cam: { x: px, y: 2, z: pz },
    frustum: { intersectsSphere: () => true },
    obstacles: [],
    bodies: [],
  };
  const step = () => {
    c.bodies.length = 0;
    traffic.update(c);
    c.fill = false;
  };
  return { traffic, step };
};

{
  // a block of four streets: a square corner every 400 m, and room for more than the two ploughs
  const square = [
    [0, 0],
    [400, 0],
    [400, 400],
    [0, 400],
    [0, 0],
  ];
  const roads = [{ id: "a", kind: "main", width: 7.5, points: square }];
  const net = new M.RoadNet(roads, ["main"]);
  const make = () => new M.Fleet(net, new M.RoadNet([], ["track"]), 5);
  const often = make();
  let slowest = 99,
    fastest = 0,
    back = 0;
  often.tick(T0, env, () => {});
  const sl = often.slots.find((q) => q.type < 2);
  let was = often.due(sl, T0),
    trip = sl.trip;
  for (let t = T0 + DT; t < T0 + 2 * M.TRIP; t += DT) {
    often.tick(t, env, () => {});
    const now = often.due(sl, t);
    if (sl.trip === trip) {
      const v = (now - was) / DT;
      if (v < 0) back++;
      slowest = Math.min(slowest, v);
      fastest = Math.max(fastest, v);
    }
    was = now;
    trip = sl.trip;
  }
  ok(back === 0 && slowest > 4 && slowest < 5, `the timetable slows down for a square corner (${slowest.toFixed(1)} m/s) and never goes back`);
  ok(fastest > 9 && fastest < 13, `and is up to speed between corners (${fastest.toFixed(1)} m/s)`);
  const once = make();
  often.tick(T0 + 2 * M.TRIP, env, () => {});
  once.tick(T0 + 2 * M.TRIP, env, () => {});
  const apart = Math.max(...often.slots.map((p, k) => Math.hypot(p.x - once.slots[k].x, p.z - once.slots[k].z)));
  ok(apart < 0.05, `a client that has just joined has the same timetable (${apart.toFixed(3)} m apart)`);
}

{
  const roads = JSON.parse(readFileSync(`${ROOT}public/world/features.json`, "utf8")).roads;
  const world = worldOf(roads);
  const places = [
    [-1450, -2200],
    [-1200, -1900],
    [-1700, -2500],
    [-1450, -1500],
    [-1900, -2000],
  ];
  for (const [px, pz] of places) {
    const gaps = [];
    for (let run = 0; run < 3; run++) {
      let t = T0 + run * 1777;
      const watching = player(world, px, pz, () => t);
      for (const end = t + 60; t < end; t += DT) watching.step();
      const turned = player(world, px, pz, () => t);
      watching.step();
      turned.step();
      const seen = new Map(turned.traffic.sharedCars().map((q) => [q.slot, q]));
      for (const p of watching.traffic.sharedCars()) {
        const q = seen.get(p.slot);
        if (q && p.type !== 3) gaps.push(Math.hypot(p.x - q.x, p.z - q.z));
      }
    }
    gaps.sort((a, b) => a - b);
    const gap = gaps[Math.floor(gaps.length * 0.75)];
    ok(
      gaps.length >= 10 && gap < 10,
      `at ${px}, ${pz} three cars in four are ${gap.toFixed(1)} m or less from where a friend who has just turned sees them (${gaps.length} cars)`,
    );
  }
}

process.exit(bad ? 1 : 0);
