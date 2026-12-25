// Traffic goes round what stands beside the road, long vehicles stay on the main roads, trees stop vehicles, and a nose still runs people over.
import { buildArt } from "./helpers/art.mjs";
import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
    export { Vehicles } from "./src/npc/vehicles.ts";
    export { NpcSystem } from "./src/npc/index.ts";
    export { Fleet, waysFor } from "./src/npc/trafficFleet.ts";
    export { RoadNet } from "./src/npc/roads.ts";
    export { Rng } from "./src/npc/rng.ts";
    export { Impacts } from "./src/drive/impacts.ts";
    export { forestRegistry } from "./src/world/trees.ts";
    export { liftTowers } from "./src/world/lifts.ts";
    export { outlineOf } from "./src/sim/vehicleOutline.ts";
    export { newState } from "./src/sim/state.ts";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 30;
const line = (x0, z0, x1, z1, n = 20) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
const posts = (list) => (p, r) => {
  let hit = false;
  for (const [x, z, o] of list) {
    const dx = p.x - x,
      dz = p.z - z,
      d = Math.hypot(dx, dz) || 1e-3;
    if (d >= r + o) continue;
    p.x = x + (dx / d) * (r + o);
    p.z = z + (dz / d) * (r + o);
    hit = true;
  }
  return hit;
};
const worldOf = (roads, collide = () => false, buildings = []) => ({
  features: { roads, lifts: [], pistes: [], venues: [], buildings },
  heightAt: () => 0,
  isOnRoad: () => true,
  collide,
});
const main = (id, points, kind = "main", width = 7.5) => ({ id, kind, width, points });

{
  // a main road with a side street every 100 m
  const roads = [main("m", line(0, 0, 0, -1000)), ...[100, 200, 300, 400, 500, 600, 700, 800].map((z) => main(`s${z}`, line(0, -z, 150, -z, 5), "street", 6))];
  const net = new M.RoadNet(roads, ["main", "street"]);
  const fleet = new M.Fleet(net, new M.RoadNet([], ["track"]), 5);
  const off = { long: 0, car: 0 };
  let seen = 0;
  for (let t = 1_765_000_000; t < 1_765_000_000 + 8000; t += 5) {
    fleet.tick(t, { level: () => 1, speed: () => 1 }, noop, { x: 0, z: -500 });
    for (const sl of fleet.slots) {
      if (!sl.on) continue;
      const long = sl.type === 2 || sl.type === 4;
      if (long) seen++;
      if (net.roads[sl.cur.r].kind !== "main") off[long ? "long" : "car"]++;
    }
  }
  ok(
    seen > 1000 && off.long === 0 && off.car > 100,
    `buses and ploughs start and stay on the main road, cars do not (${off.long} of ${seen}, cars ${off.car} times)`,
  );
}

{
  const [toFork, back, on, street] = [line(0, 0, 0, -100, 5), line(0, -100, 20, 0, 5), line(0, -100, 10, -200, 5), line(0, -100, 60, -150, 5)];
  const taken = (type, roads) => {
    const net = new M.RoadNet(roads, ["main", "street"]);
    const ways = [0, 0, 0];
    for (let seed = 1; seed <= 400; seed++) {
      const c = { r: 0, i: 0, dir: 1, t: 0 };
      net.advance(c, 110, new M.Rng(seed), M.waysFor(type));
      ways[c.r]++;
    }
    return ways;
  };
  const fork = [main("in", toFork), main("back", back), main("on", on)];
  const [bus, plough, car] = [2, 4, 0].map((type) => taken(type, fork));
  ok(bus[2] === 400 && plough[2] === 400, `buses and ploughs do not take a hairpin at a fork (${bus[1]} and ${plough[1]} of 400)`);
  ok(car[1] > 50 && car[2] > 50, `cars do (${car[1]} of 400)`);
  ok(taken(2, fork.slice(0, 2))[1] === 400, "where nothing else goes on, a bus takes the hairpin");
  const rather = taken(2, [...fork.slice(0, 2), main("side", street, "street", 6)])[1];
  ok(rather > 390, `and rather than a narrow street (${rather} of 400)`);
}

const ctx = (more) => ({
  dt: DT,
  time: 0,
  hour: 20,
  budget: 1,
  px: 900,
  pz: 900,
  py: 0,
  pmode: "walk",
  cam: { x: 900, y: 2, z: 900 },
  frustum: { intersectsSphere: () => true },
  obstacles: [],
  bodies: [],
  ...more,
});
/** The least room between a vehicle's drawn outline and round posts while it drives along. */
const roomWhile = (type, z0, list, seconds, yawTo = 9, roads = [main("m", line(0, 0, 0, -400, 80))]) => {
  const traffic = new M.Vehicles(worldOf(roads, posts(list)), 1);
  const v = traffic.list[0];
  const c = ctx();
  Object.assign(v, { active: true, type, v: 8, vmax: 8, yaw: 0, z: z0, slot: -1, style: type === 0 ? 0 : undefined });
  Object.assign(v.cur, { r: 0, i: Math.round(-z0 / 5), dir: 1, t: 0 });
  v.x = traffic.lane(v);
  let least = 99;
  for (let t = 0; t < seconds; t += DT) {
    traffic.drive(v, c, 1e6, v.vmax);
    if (Math.abs(v.yaw) > yawTo) break;
    const [half, front, back] = traffic.carFoot({ vmax: 1, ...v });
    const s = Math.sin(v.yaw),
      k = Math.cos(v.yaw);
    for (const [x, z, r] of list) {
      const along = (x - v.x) * -s + (z - v.z) * -k,
        side = (x - v.x) * k - (z - v.z) * s;
      least = Math.min(least, Math.hypot(Math.max(0, along - front, -back - along), Math.max(0, Math.abs(side) - half)) - r);
    }
  }
  return { least, v };
};
for (const [type, name] of [
  [0, "car"],
  [2, "bus"],
  [4, "plough"],
]) {
  const lane = roomWhile(type, -20, [], 1).v.x;
  const { least, v } = roomWhile(type, -20, [[lane + Math.sign(lane) * 1.3, -120, 0.2]], 25);
  ok(v.z < -160 && least > 0, `a ${name} eases round a post at the edge of its lane and drives on (${least.toFixed(2)} m of room)`);
}
{
  const { least, v } = roomWhile(
    2,
    -330,
    Array.from({ length: 9 }, (_, i) => [i * 2 - 8, -401.5, 0.9]),
    20,
    1.2,
  );
  ok(least > -0.05, `a bus that comes to where the road ends stops short of the house there (${least.toFixed(2)} m, now at ${v.z.toFixed(0)})`);
}

{
  // a post in each vehicle's way that World.collide does not know: a tree, and a lift pylon
  const impacts = Object.create(M.Impacts.prototype);
  const trunk = [0.3, -2, 0.25];
  const inIt = () => {
    const v = { x: 0, z: 0, yaw: 0 };
    impacts.clearOfTrees(v, M.outlineOf("van", ""));
    return Math.hypot(v.x, v.z) > 0.3 && Math.max(Math.abs(trunk[0] - v.x) - 0.97, v.z - 2.52 - trunk[1]) > 0.2;
  };
  M.forestRegistry.current = { eachTrunk: (x, z, r, f) => Math.hypot(x - trunk[0], z - trunk[1]) < r + trunk[2] && f(...trunk) };
  const tree = inIt();
  M.forestRegistry.current = null;
  const none = inIt();
  M.liftTowers.push(...trunk);
  const pylon = inIt();
  M.liftTowers.length = 0;
  ok(tree && pylon && !none, "a tree trunk and a lift pylon push a vehicle's nose out");
}

{
  // the order of a frame: people are pushed off vehicles, then hits are counted, then the traffic moves on
  const runOver = (type, hz, v, z = 12) => {
    const car = { active: true, type, style: 0, x: 0, z, y: 0, yaw: 0, v, vmax: v, slot: 0, r: 1.6, role: "driver" };
    const traffic = Object.assign(Object.create(M.Vehicles.prototype), {
      list: type === 5 ? [] : [car],
      groomers: type === 5 ? [car] : [],
      props: [],
      solids: [],
      police: null,
    });
    const s = M.newState(0, 0, 1);
    Object.assign(s.player, { x: 0.2, y: 0, z: 0, mode: "walk" });
    const npcs = {
      enabled: true,
      ctx: { bodies: [car] },
      close: [],
      bodiesNear: bodiesNear([car]),
      police: { pushOut: () => false },
      vehicles: traffic,
      traffic,
      pow: noop,
      say: noop,
    };
    const impacts = Object.assign(Object.create(M.Impacts.prototype), {
      d: { getState: () => s, simWorld: {}, npcs },
      trafficT: 0,
      trafficHitT: new Map(),
      time: 10,
      cars: [],
    });
    let hit = false;
    impacts.flattenedByTraffic = () => (hit = true);
    for (let t = 0; t < 14 / Math.abs(v) && !hit; t += 1 / hz) {
      M.NpcSystem.prototype.pushPlayer.call(npcs, s.player, 1 / hz);
      impacts.traffic(s);
      car.z -= v / hz;
    }
    return hit;
  };
  const missed = [];
  for (const [type, v] of [
    [0, 10],
    [1, 10],
    [2, 10],
    [4, 7],
    [5, 3],
  ])
    for (const hz of [30, 60, 120]) if (!runOver(type, hz, v)) missed.push(`${type}@${hz}`);
  ok(!missed.length, `whoever stands in front of traffic is run over at every frame rate (missed: ${missed.join() || "none"})`);
  ok(!runOver(0, 60, 1), "but not by a car that only rolls");
  ok(!runOver(0, 60, -1.4, 2.6), "nor by a car that backs off from somebody at its nose");
}

{
  const p = { x: 1.5, z: 0, mode: "walk", vx: 0, vz: 0 };
  const car = { active: true, type: 0, style: 0, x: 0, z: 0, yaw: 0, v: 0, vmax: 9, slot: 0, r: 1.6 };
  const vehicles = Object.assign(Object.create(M.Vehicles.prototype), { list: [car], groomers: [], props: [] });
  const npcs = { enabled: true, ctx: { bodies: [car] }, close: [], bodiesNear: bodiesNear([car]), police: { pushOut: () => false }, vehicles };
  const beside = M.NpcSystem.prototype.pushPlayer.call(npcs, p, DT);
  ok(!beside && p.x === 1.5, "somebody may stand right beside a car's door");
}

{
  // piste machines: one run downhill, from its top at z = -400 to z = 0
  const pts = Float32Array.from(line(0, 0, 0, -400, 100).flat());
  const work = (list, zs) => {
    const traffic = new M.Vehicles(worldOf([], posts(list)), 1);
    traffic.setRuns([{ pts, n: 101, cx: 0, cz: -200, rad: 210 }]);
    const c = ctx({ px: 60, pz: -200 });
    zs.forEach((z, i) => {
      const [x] = traffic.groomLineOf(0).pts;
      Object.assign(traffic.groomers[i], { active: true, run: 0, s: -z, type: 5, x, z, yaw: Math.PI, v: 3, vmax: i ? 3 : 2 });
    });
    return { traffic, c, g: traffic.groomers };
  };
  const post = [-4, -200, 0.45],
    mid = [0, -200, 0.45];
  const a = work([post, mid], [-250]);
  const [half] = a.traffic.carFoot({ ...a.g[0], vmax: 1, slot: 0 });
  let least = 99;
  for (let t = 0; t < 45; t += DT) {
    a.c.bodies.length = a.c.obstacles.length = 0;
    a.traffic.updateGroomers(a.c);
    if (Math.abs(a.g[0].z - post[1]) < 3) for (const q of [post, mid]) least = Math.min(least, Math.abs(a.g[0].x - q[0]) - q[2] - half);
  }
  ok(a.g[0].z > -170 && least > 0, `a piste machine at work goes round a pylon (${least.toFixed(2)} m of room)`);
  const b = work([], [-200, -215]);
  let gap = 99;
  for (let t = 0; t < 60; t += DT) {
    b.c.bodies.length = b.c.obstacles.length = 0;
    b.traffic.updateGroomers(b.c);
    if (b.g[0].active && b.g[1].active) gap = Math.min(gap, b.g[0].z - b.g[1].z);
  }
  ok(gap > 7.3, `a faster one stays behind the one before it (${gap.toFixed(1)} m between their middles)`);
  const face = { ...b.g[0], x: 0, z: 0, yaw: 0 },
    other = { ...b.g[1], x: 0, z: -10, yaw: Math.PI };
  const pair = { groomers: [face, other] };
  const first = (p, q) => M.Vehicles.prototype.goesFirst.call(pair, p, q);
  ok(first(face, other) !== first(other, face), "of two that meet, exactly one waits");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
