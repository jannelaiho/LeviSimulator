import { installBrowserStubs } from "./helpers/browser.mjs";
import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { build } from "./helpers/build.mjs";
import { readFileSync } from "node:fs";

installBrowserStubs();
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { Vehicles } from "./src/npc/vehicles.ts";
export { HerdWalk, herdAt } from "./src/events/herd.ts";
export { HERD_SIZE } from "./src/events/schedule.ts";
export { Path } from "./src/events/path.ts";
export { TourBus } from "./src/events/bus.ts";
export { CAR_STANDS_S } from "./src/bus/line.ts";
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

const TIME_SCALE = 0.5;
const WALKS = 24;
const DT = 1 / 30;
const road = { id: "r1", kind: "main", width: 7.5, points: Array.from({ length: 41 }, (_, i) => [0, -i * 20]) };
const world = { features: { roads: [road], lifts: [], pistes: [], venues: [], buildings: [] }, heightAt: () => 0, isOnRoad: () => true, collide: () => false };
const places = { bus: { path: new M.Path(road.points), stop: 300, wid: [] } };
const h = { id: "h", kind: "herd", start: 720, end: 765 };

const scene = () => {
  const traffic = new M.Vehicles(world, 1);
  const walk = new M.HerdWalk();
  const deer = Array.from({ length: M.HERD_SIZE }, () => [0, 0, 0, 0]);
  const c = { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] };
  const car = (z, dir) => {
    const v = traffic.list.find((q) => !q.active);
    const back = dir < 0;
    const i = back ? Math.ceil(-z / 20) : Math.floor(-z / 20);
    Object.assign(v, { active: true, type: 0, style: 0, wreck: null, slot: -1, v: 11, vmax: 11, x: 0, z, yaw: back ? Math.PI : 0, honkT: 0, stopT: 0 });
    v.x = back ? -1.875 : 1.875;
    v.cur = { r: 0, i, dir, t: Math.abs(-z - i * 20) };
    return v;
  };
  let now = h.start;
  let fresh = true;
  const step = (herd = true) => {
    traffic.herd.length = 0;
    if (herd)
      for (let i = 0; i < deer.length; i++) {
        walk.place(places, h, now, i, deer[i], DT, fresh, traffic);
        walk.block(i, traffic.herd);
      }
    fresh = false;
    for (const v of traffic.list) if (v.active) traffic.drive(v, c, 1e6, v.vmax);
    now += DT * TIME_SCALE;
  };
  const inside = (v, room = 0.25) => {
    const [hw, nose, tail] = traffic.footprint(v);
    const f = v.yaw === 0 ? -1 : 1;
    return deer.some((d) => {
      const along = (d[1] - v.z) * f;
      return Math.abs(d[0] - v.x) < hw + room && along < nose + room && along > -tail - room;
    });
  };
  return { traffic, deer, car, step, inside, now: () => now };
};

{
  const S = scene();
  const a = S.car(-200, 1),
    b = S.car(-185, 1);
  let hit = 0;
  while (S.now() < h.end) {
    S.step();
    if (S.inside(a) || S.inside(b)) hit++;
  }
  const tail = S.deer.at(-1)[1];
  ok(hit === 0, `no car drives into the herd from behind (${hit} frames)`);
  ok(a.v > 0.7 && a.v < 1.4, `the first car follows at the herd's pace (${a.v.toFixed(2)} m/s)`);
  ok(a.z > tail && b.z > a.z + 4, "the second car queues behind the first");
  for (let t = 0; t < 8; t += DT) S.step(false);
  ok(a.v > 9 && b.v > 7, `both drive on once the herd is gone (${a.v.toFixed(1)}, ${b.v.toFixed(1)} m/s)`);
}

{
  const S = scene();
  const v = S.car(-420, -1);
  let hit = 0,
    slowest = 99;
  for (let t = 0; t < 40 && v.z < -60; t += DT) {
    S.step();
    if (S.inside(v)) hit++;
    slowest = Math.min(slowest, v.v);
  }
  ok(hit === 0 && slowest > 8 && v.z >= -60, `an oncoming car passes in its own lane (slowest ${slowest.toFixed(1)} m/s)`);
}

{
  const S = scene();
  const coach = { active: true, type: 2, x: 1.475, y: 0, z: -300, yaw: 0, v: 0, box: [1.28, 6.5, 6.1], fixed: true, honkT: 0 };
  S.traffic.props.push(coach);
  let hit = 0,
    fastest = 0,
    last = null;
  while (S.now() < h.end) {
    S.step();
    for (const [i, d] of S.deer.entries()) {
      if (Math.abs(d[0] - coach.x) < 1.28 + 0.25 && d[1] - coach.z < 6.35 && d[1] - coach.z > -6.75) hit++;
      if (last) fastest = Math.max(fastest, Math.abs(d[0] - last[i]) / DT);
    }
    last = S.deer.map((d) => d[0]);
  }
  ok(hit === 0, `the herd walks around a coach standing at the stop (${hit} hits)`);
  ok(fastest < 3, `without jumping sideways (${fastest.toFixed(1)} m/s)`);
  ok(S.deer[0][0] > -0.2, "and is back in its lane afterwards");
}

{
  const S = scene();
  S.traffic.props.push({ active: true, type: 2, x: 1.475, y: 0, z: -300, yaw: 0, v: 0, box: [1.28, 6.5, 6.1], fixed: true, honkT: 0 });
  while (S.deer[0][1] > -298) S.step();
  const v = S.car(-345, -1);
  let hit = 0,
    slowest = 99;
  while (v.z < -200) {
    S.step();
    if (S.inside(v, 0.1)) hit++;
    slowest = Math.min(slowest, v.v);
  }
  ok(slowest < 3, `an oncoming car waits while the herd is over the middle (slowest ${slowest.toFixed(1)} m/s)`);
  ok(hit === 0, `and is not walked through (${hit} frames)`);
  ok(S.now() < h.end, "and gets past before the herd is gone");
}

{
  const S = scene();
  S.traffic.fixed.push(1.875, -260);
  const v = S.car(-200, 1);
  for (let t = 0; t < 20; t += DT) S.step(false);
  ok(v.v < 0.1 && v.z > -260, "a fallen tree still stops the car");
}

{
  const S = scene();
  S.traffic.gates.push(1.875, -260);
  const v = S.car(-200, 1),
    other = S.car(-300, -1);
  for (let t = 0; t < 20; t += DT) S.step(false);
  ok(v.v < 0.1 && v.z > -260, "a gate in its lane stops the car");
  ok(other.z > -200, "but not the one in the other lane");
  for (let t = 0; t < 30; t += DT) S.step(false);
  ok(v.stopT > 6 && v.stopT < M.CAR_STANDS_S, "however long it waits, the village bus does not take it for a parked one");
  S.traffic.gates.length = 0;
  for (let t = 0; t < 8; t += DT) S.step(false);
  ok(v.v > 9, "and once it opens the car drives on");
}

{
  const S = scene();
  S.traffic.fixed.push(1.875, -260);
  const v = S.car(-200, 1);
  for (const x of [60, 62]) S.traffic.team.add(x, -400);
  for (let t = 0; t < 30; t += DT) S.step(false);
  ok(v.stopT > M.CAR_STANDS_S, "the village bus still drives round a parked car while the runaway team is somewhere else");
}

{
  const S = scene();
  const v = S.car(-200, 1);
  for (let x = -6; x <= 6; x += 1.5) S.traffic.team.add(x, -260);
  for (let t = 0; t < 30; t += DT) S.step(false);
  ok(v.v < 0.1 && v.z > -260 && v.stopT < M.CAR_STANDS_S, "but does not take one that waits for the team for parked");
}

{
  const traffic = { solids: [], fixed: [], herd: [1.25, -30, 1.25, -33.5], gates: [] };
  const bus = Object.assign(Object.create(M.TourBus.prototype), {
    o: { npcs: { bodies: [], bodiesNear: bodiesNear([]), traffic } },
    around: [],
    box: [1.28, 6.5, 6.1],
  });
  const coach = { x: 1.475, z: 0, yaw: 0 };
  const s = { interior: { id: "v1" }, player: {} };
  const free = bus.freeAhead(coach, s);
  ok(free > 20 && free < 24, `the tour coach sees the herd in its lane (${free.toFixed(1)} m free)`);
  ok(bus.freeAhead({ x: -1.475, z: -60, yaw: Math.PI }, s) === 60, "and not from the oncoming lane");
  traffic.herd.length = 0;
  ok(bus.freeAhead(coach, s) === 60, "and drives on without one");
  traffic.gates.push(1.875, -30);
  ok(bus.freeAhead(coach, s) < 24, "it waits where its lane is shut for a while");
  ok(bus.freeAhead({ x: -1.475, z: -60, yaw: Math.PI }, s) === 60, "which does not stop who comes the other way");
}

{
  const roads = JSON.parse(readFileSync(`${ROOT}public/world/features.json`, "utf8")).roads;
  const main = roads.find((r) => r.id === "r50918622").points;
  const clipped = new Set();
  let jumps = 0,
    queued = 0;
  for (let walkNo = 0; walkNo < WALKS; walkNo++) {
    const path = new M.Path(walkNo % 2 ? main : main.slice().reverse());
    const P = { bus: { path, stop: path.total / 2, wid: [] } };
    const mid = path.at(P.bus.stop);
    const traffic = new M.Vehicles({ ...world, features: { ...world.features, roads } }, 1);
    let t = 1_765_000_000 + walkNo * 77;
    traffic.clock = () => t;
    traffic.gameAt = () => 720;
    const walk = new M.HerdWalk();
    const c = {
      dt: DT,
      hour: 12,
      budget: 1,
      fill: true,
      px: mid[0] + 25,
      pz: mid[1],
      pmode: "walk",
      cam: { x: mid[0] + 25, y: 2, z: mid[1] },
      frustum: { intersectsSphere: () => false },
      obstacles: [],
      bodies: [],
    };
    const m = [0, 0, 0, 0];
    const was = new Map();
    for (let now = h.start - 5; now < h.end; now += DT * TIME_SCALE, t += DT) {
      traffic.herd.length = 0;
      const deer = [];
      if (now >= h.start)
        for (let i = 0; i < M.HERD_SIZE; i++) {
          walk.place(P, h, now, i, m, DT, now < h.start + DT, traffic);
          walk.block(i, traffic.herd);
          deer.push([m[0], m[1]]);
        }
      c.bodies.length = 0;
      traffic.update(c);
      c.fill = false;
      for (const v of traffic.list) {
        const old = was.get(v);
        if (v.active && old?.slot === v.slot && Math.hypot(v.x - old.x, v.z - old.z) > 5 && deer.some((d) => Math.hypot(d[0] - v.x, d[1] - v.z) < 20)) jumps++;
        was.set(v, { x: v.x, z: v.z, slot: v.active ? v.slot : -2 });
        if (!v.active || now < h.start + 2) continue;
        const [hw, nose, tail] = traffic.footprint(v);
        const fx = -Math.sin(v.yaw),
          fz = -Math.cos(v.yaw);
        for (const d of deer) {
          const along = (d[0] - v.x) * fx + (d[1] - v.z) * fz,
            side = Math.abs((d[1] - v.z) * fx - (d[0] - v.x) * fz);
          if (along < nose && along > -tail && side < hw) clipped.add(`${walkNo}:${v.slot}`);
          if (along > 0 && along < nose + 6 && side < 2.5 && v.v < 1.5) queued++;
        }
      }
    }
  }
  ok(queued > 0, "shared traffic queues behind the herd on the real road");
  ok(jumps === 0, `no car out of sight jumps to its timetable next to the herd (${jumps})`);
  ok(clipped.size === 0, `and none touches a reindeer in ${WALKS} walks (${clipped.size} cars)`);
}

{
  const side = { id: "r2", kind: "main", width: 7.5, points: Array.from({ length: 11 }, (_, i) => [i * 20, -200]) };
  const T = { ...world, features: { ...world.features, roads: [road, side] } };
  const arrive = (seed, herd) => {
    const traffic = new M.Vehicles(T, seed);
    const c = { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] };
    const v = traffic.list[0];
    Object.assign(v, { active: true, type: 0, style: 0, wreck: null, slot: -1, v: 14, vmax: 14, x: 120, z: -201.875, yaw: Math.PI / 2, honkT: 0, stopT: 0 });
    v.cur = { r: 1, i: 6, dir: -1, t: 0 };
    v.turns.reset(seed);
    if (herd) traffic.herd.push(...herd);
    for (let t = 0; t < 20; t += DT) traffic.drive(v, c, 1e6, v.vmax);
    return v;
  };
  const ways = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => [seed, arrive(seed).z]);
  const north = ways.find(([, z]) => z < -230)[0];
  const south = ways.find(([, z]) => z > -170)[0];
  const ahead = [1.875, -212, 1.875, -215];
  const waits = arrive(north, ahead);
  const gap = Math.hypot(waits.x - ahead[0], waits.z - ahead[1]);
  ok(waits.v < 0.5 && gap > 4 && gap < 9, `a car that turns into the herd's road waits behind it (${gap.toFixed(1)} m)`);
  ok(arrive(south, ahead).v > 5, "one that turns the other way does not wait");
}

{
  const meet = (dir, passing) => {
    const traffic = new M.Vehicles(world, 1);
    const c = { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] };
    const v = traffic.list[0];
    const back = dir < 0;
    Object.assign(v, { active: true, type: 0, style: 0, wreck: null, slot: -1, v: 11, vmax: 11, x: back ? -1.875 : 1.875, z: back ? -260 : -40 });
    Object.assign(v, { yaw: back ? Math.PI : 0, honkT: 0, stopT: 0, cur: { r: 0, i: back ? 13 : 2, dir, t: 0 } });
    const zone = { x: -1.2, z: -160, yaw: 0, box: [1.28, 15, 15] };
    traffic.props.push({
      active: true,
      type: 2,
      x: -1.2,
      y: 0,
      z: -140,
      yaw: 0,
      pitch: 0,
      v: 5,
      r: 2.5,
      honkT: 0,
      fixed: true,
      box: [1.28, 6.5, 6.1],
      passing: passing ? zone : null,
    });
    for (let t = 0; t < 12; t += DT) traffic.drive(v, c, 1e6, v.vmax);
    return v;
  };
  const waits = meet(-1, true);
  ok(waits.v < 0.3 && waits.z < -177 && waits.z > -190, `an oncoming car waits while a coach needs its lane (${(-175 - waits.z).toFixed(1)} m before it)`);
  ok(meet(-1, false).z > -150, "and drives on when the coach keeps to its own");
  ok(meet(1, true).z < -150, "a car that goes the same way as the coach is not held up");
}

{
  const long = { ...road, points: Array.from({ length: 101 }, (_, i) => [0, -i * 20]) };
  const land = (herdAt, coachAt = () => []) => {
    const traffic = new M.Vehicles({ ...world, features: { ...world.features, roads: [long] } }, 1);
    let t = 1_765_000_000;
    traffic.clock = () => t;
    traffic.gameAt = () => 720;
    const c = {
      dt: DT,
      hour: 12,
      budget: 1,
      fill: true,
      px: 20,
      pz: -1000,
      pmode: "walk",
      cam: { x: 20, y: 2, z: -1000 },
      frustum: { intersectsSphere: () => false },
      obstacles: [],
      bodies: [],
    };
    for (let i = 0; i < 60 && !traffic.sharedCars().length; i++, t += 10) traffic.update(c);
    c.fill = false;
    const v = traffic.list.find((q) => q.active && q.slot >= 0);
    const sl = traffic.fleet.slots[v.slot];
    const out = [0, 0, 0, 0];
    traffic.fleet.landing(sl, 400, out);
    traffic.herd.push(...herdAt(out));
    traffic.props.push(...coachAt(out));
    // 400 m behind its timetable
    sl.s = traffic.fleet.due(sl, t) - 400;
    traffic.update(c);
    return Math.hypot(sl.x - out[0], sl.z - out[1]) < 3;
  };
  ok(!land((o) => [o[0], o[1] + 5]) && land(() => [5000, 5000]), "a car that is late does not jump to where the herd is");
  const coach = (dz) => (o) => [{ active: true, x: o[0], z: o[1] + dz, yaw: 0, v: 0, box: [1.28, 6.5, 6.1] }];
  ok(!land(() => [5000, 5000], coach(4)) && land(() => [5000, 5000], coach(200)), "nor into a bus that stands at its stop");
  const parked = { active: true, x: 0, z: 0, yaw: 0, v: 0, box: [1.28, 6.5, 6.1] };
  const inside = (x, z) => M.Vehicles.prototype.inCoach.call({ props: [parked] }, { type: 0, style: 0, x, z, yaw: 0 });
  ok(inside(0.5, 7) && !inside(3, 0) && !inside(0, 9.5), "a car on which a bus has been put is found, one beside or behind it is not");
}

process.exit(bad ? 1 : 0);
