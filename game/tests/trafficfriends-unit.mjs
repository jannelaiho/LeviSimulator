import { readFileSync } from "node:fs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { mountFeature } from "./helpers/featureCtx.mjs";

installBrowserStubs();
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { Vehicles } from "./src/npc/vehicles.ts";
export { Fleet, TRIP } from "./src/npc/trafficFleet.ts";
export { RoadNet } from "./src/npc/roads.ts";
export { default as trafficShare } from "./src/trafficshare/trafficShare.feature.ts";
export { worldMinutes } from "./src/net/worldMinutes.ts";
export { eventOfDay, RAMP } from "./src/weather/events.ts";
export { TIME_SCALE } from "./src/sim/timeScale.ts";
export { wx } from "./src/weather/runtime.ts";
export { seasonAt } from "./src/season/calendar.ts";
export { sunDay } from "./src/season/sunDay.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  loader: { ".glsl": "text", ".css": "text" },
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
// a season with full traffic and blizzards, on whatever date this runs
M.wx.season = M.seasonAt(T0 * 1000);
M.sunDay.sun = null;
const env = { level: () => 1, speed: () => 1 };
const worldOf = (roads) => ({
  features: { roads, lifts: [], pistes: [], venues: [], buildings: [] },
  heightAt: () => 0,
  isOnRoad: () => true,
  collide: () => false,
});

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
  // a gentle corner, and a sharper one 12 m after it
  const bend = [
    [0, 0],
    [400, 0],
    [409.2, 7.7],
    [409.2, 400],
  ];
  const fleet = new M.Fleet(
    new M.RoadNet([{ id: "a", kind: "main", width: 7.5, points: bend }], ["main"]),
    new M.RoadNet([{ id: "t", kind: "track", width: 3, points: [...bend, [0, 400], [0, 5000]] }], ["track"]),
    5,
  );
  let slowest = 99,
    uneven = 0;
  const was = [];
  for (let t = T0; t < T0 + 3 * M.TRIP; t += DT) {
    fleet.tick(t, env, () => {});
    for (const sl of fleet.slots) {
      const now = fleet.due(sl, t);
      const old = was[sl.k];
      if (old?.trip === sl.trip) {
        const v = (now - old.s) / DT;
        if (sl.snow) uneven = Math.max(uneven, Math.abs(v - sl.vs));
        else slowest = Math.min(slowest, v);
      }
      was[sl.k] = { trip: sl.trip, s: now };
    }
  }
  ok(slowest > 4, `the timetable does not stop between two close corners (${slowest.toFixed(1)} m/s)`);
  ok(fleet.slots.some((q) => q.snow) && uneven < 0.01, `a snowmobile's timetable keeps one speed (${uneven.toFixed(3)} m/s off)`);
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
  const gapsAt = (px, pz, run, queues) => {
    let t = T0 + run * 1777;
    const join = () => {
      const p = player(world, px, pz, () => t);
      if (!queues) Object.assign(p.traffic, { gapAhead: () => 40, lookAcross: noop });
      return p;
    };
    const watching = join();
    for (const end = t + 60; t < end; t += DT) watching.step();
    const turned = join();
    watching.step();
    turned.step();
    const seen = new Map(turned.traffic.sharedCars().map((q) => [q.slot, q]));
    const gaps = [];
    for (const p of watching.traffic.sharedCars()) {
      const q = seen.get(p.slot);
      if (q && p.type !== 3) gaps.push(Math.hypot(p.x - q.x, p.z - q.z));
    }
    return gaps;
  };
  const share = (gaps, k) => gaps.sort((a, b) => a - b)[Math.floor(gaps.length * k)];
  const queued = [];
  const alone = [];
  for (const [px, pz] of places)
    for (let run = 0; run < 3; run++) {
      queued.push(...gapsAt(px, pz, run, true));
      alone.push(...gapsAt(px, pz, run, false));
    }
  const met = share(queued, 0.75);
  ok(
    queued.length > 100 && met < 10,
    `three cars in four are ${met.toFixed(1)} m or less from where a friend who has just turned sees them (${queued.length} cars)`,
  );
  const [most, nearly] = [share(alone, 0.75), share(alone, 0.9)];
  ok(most < 2.5 && nearly < 4, `without queues ${most.toFixed(1)} m or less, and nine in ten ${nearly.toFixed(1)} m`);
}

{
  const roads = JSON.parse(readFileSync(`${ROOT}public/world/features.json`, "utf8")).roads;
  const world = worldOf(roads);
  const secondsAt = (minutes) => (minutes - M.worldMinutes(0)) / M.TIME_SCALE;
  const firstDay = Math.floor(M.worldMinutes(T0 * 1000) / 1440) + 1;
  const storms = Array.from({ length: 200 }, (_, k) => M.eventOfDay(firstDay + k, M.wx.season.id)).filter((e) => e?.kind === "blizzard");
  const moments = {
    "as a blizzard begins": secondsAt(storms[0].start + M.RAMP / 2),
    "as a blizzard ends": secondsAt(storms[0].end),
    "at five in the morning": secondsAt((firstDay - 1) * 1440 + 5 * 60),
  };
  for (const [name, joinedAt] of Object.entries(moments)) {
    let t = joinedAt - 60;
    const join = (daysBehind) => {
      const p = player(world, -1450, -2200, null);
      const state = { player: { x: -1450, z: -2200 }, clockShared: true };
      const net = { client: { isOnline: true }, remotes: { serverNow: () => t * 1000, clockKnown: () => true, map: new Map() } };
      mountFeature(M.trafficShare, state, { own: { npcs: { traffic: p.traffic } }, handles: { net } });
      const step = () => {
        state.time = M.worldMinutes(t * 1000) - daysBehind * 1440;
        p.step();
        return p.traffic.fleet.slots;
      };
      return { step, gameAt: p.traffic.gameAt };
    };
    const early = join(0);
    early.step();
    t = joinedAt;
    const late = join(5);
    const was = early.step();
    const now = late.step();
    const differ = was.filter((sl, k) => sl.on !== now[k].on || (sl.on && Math.abs(sl.vs - now[k].vs) > 1e-9));
    ok(differ.length === 0, `a friend who joins ${name} has the same cars at the same speeds (${differ.length} of ${was.length} differ)`);
    const off = Math.abs(late.gameAt(joinedAt - 60) - M.worldMinutes((joinedAt - 60) * 1000));
    ok(off < 0.01, `and reads the hour and weather of a trip from when it began (${off.toFixed(2)} min off)`);
  }
}

process.exit(bad ? 1 : 0);
