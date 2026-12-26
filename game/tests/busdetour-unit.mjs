import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { build } from "./helpers/build.mjs";
import fs from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const STUB = {
  "../player/actions": "export const registerAction = () => {}; export const PEOPLE = []; export const PRIORITY = { seat: 0 };",
  "../world/seats": "export const seatsNear = () => [];",
  "../net/remotes": "export const remoteSeat = { at: null };",
};
const out = await build({
  stdin: { contents: `export { BusLine } from "./src/bus/line.ts"; export { pathAt } from "./src/bus/route.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "stub",
      setup(b) {
        b.onResolve({ filter: /^\.\.\/(player\/actions|world\/seats|net\/remotes)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: STUB[a.path], loader: "js" }));
      },
    },
  ],
});
const { BusLine, pathAt } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const BUS = [1.28, 6.5, 6.1];
const CAR = [0.93, 2.38, 2.35];
const DT = 1 / 20;
const features = JSON.parse(fs.readFileSync(`${root}public/world/features.json`, "utf8"));
const CELL = 40;
const cells = new Map();
for (const r of features.roads) {
  if (r.kind !== "main" && r.kind !== "street") continue;
  for (let i = 1; i < r.points.length; i++) {
    const [ax, az] = r.points[i - 1],
      [bx, bz] = r.points[i];
    const half = r.width / 2;
    for (let cx = Math.floor((Math.min(ax, bx) - half) / CELL); cx <= Math.floor((Math.max(ax, bx) + half) / CELL); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - half) / CELL); cz <= Math.floor((Math.max(az, bz) + half) / CELL); cz++) {
        const key = `${cx},${cz}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push([ax, az, bx, bz, half]);
      }
  }
}
const isOnRoad = (x, z) =>
  (cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some(([ax, az, bx, bz, half]) => {
    const dx = bx - ax,
      dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(ax + dx * t - x, az + dz * t - z) < half;
  });

const corners = (o, f) => {
  const fx = -Math.sin(o.yaw),
    fz = -Math.cos(o.yaw);
  return [
    [f[0], f[1]],
    [-f[0], f[1]],
    [-f[0], -f[2]],
    [f[0], -f[2]],
  ].map(([r, a]) => [o.x + fx * a - fz * r, o.z + fz * a + fx * r]);
};
const apart = (P, Q) => {
  for (const S of [P, Q])
    for (let i = 0; i < 4; i++) {
      const [ax, az] = S[i],
        [bx, bz] = S[(i + 1) % 4];
      const nx = bz - az,
        nz = ax - bx;
      const span = (R) => R.map(([x, z]) => x * nx + z * nz);
      const p = span(P),
        q = span(Q);
      if (Math.min(...p) > Math.max(...q) || Math.min(...q) > Math.max(...p)) return true;
    }
  return false;
};
const touching = (c, o, f) => !apart(corners(c, BUS), corners(o, f));

let T = 1_000_000;
const state = { player: { x: 1e6, y: 0, z: 1e6, mode: "walk", speed: 0 }, interior: null, stats: {} };
const rig = () => {
  const bodies = [];
  const traffic = { props: [], solids: [], herd: [], fixed: [], carFoot: (b) => b.foot ?? null, kindFootprint: (k) => (k === "bus" ? BUS : CAR) };
  const npcs = { traffic, bodies, bodiesNear: bodiesNear(bodies), bubbles: { say() {} }, rideDeer: { anyNear: () => false, makeWay: () => false } };
  const bus = new BusLine({ world: { features, heightAt: () => 0, isOnRoad }, npcs, net: null, getState: () => state, toast() {}, tour: null });
  bus.clock = () => T;
  bus.update(DT, state);
  const only = bus.coaches[0];
  const step = () => {
    bus.update(DT, state);
    for (const c of bus.coaches) if (c !== only) c.prop.active = false;
  };
  return { bus, bodies, traffic, c: only, step };
};
const o4 = [0, 0, 0, 0];
const spot = (bus, s, right = 0) => {
  const L = bus.route;
  pathAt(L.pts, L.cum, ((s % L.total) + L.total) % L.total, o4);
  return { x: o4[0] - o4[3] * right, z: o4[1] + o4[2] * right, yaw: Math.atan2(-o4[2], -o4[3]) };
};
const car = (p, over = {}) => ({ ...p, y: 0, r: 1.6, h: 1.8, role: "driver", v: 0, stopT: 0, foot: CAR, ...over });
const wreck = (p) => car(p, { wreck: { vx: 0, vz: 0, spin: 0, hold: 30, towed: true, dmg: 1 } });
const deadDeer = (p) => ({ ...p, y: 0, r: 0.5, h: 1.2, role: null, dead: true, crash: { phase: "stun" } });

const STRAIGHT = 60;
const straight = (bus, s) => {
  const a = spot(bus, s).yaw;
  for (let q = -30; q <= STRAIGHT; q += 5) if (Math.abs(Math.sin((spot(bus, s + q).yaw - a) / 2)) > 0.08) return false;
  return true;
};
const ready = (r) => {
  const L = r.bus.route;
  for (let i = 0; i < 40000; i++) {
    T += DT;
    r.step();
    const w = ((r.c.s % L.total) + L.total) % L.total;
    const stops = L.stops.some((q) => q.s > w - 10 && q.s < w + 160);
    if (r.c.onTime && r.c.v > 5 && !stops && straight(r.bus, r.c.s + 80)) return true;
  }
  return false;
};

for (const [name, thing] of [
  ["a wreck in its lane", (p) => wreck(p)],
  ["a wreck across its lane", (p) => wreck({ ...p, yaw: p.yaw + 1.2 })],
  ["a dead reindeer", (p) => deadDeer(p)],
]) {
  const mine = rig();
  ok(ready(mine), `${name}: a straight stretch found`);
  const friend = rig();
  const b = thing(spot(mine.bus, mine.c.s + 80));
  const start = mine.c.s;
  mine.bodies.push(b);
  let hit = false,
    between = 0,
    side = 0,
    turn = 0;
  for (let t = 0; t < 40; t += DT) {
    T += DT;
    const yaw = mine.c.yaw;
    mine.step();
    friend.step();
    if (touching(mine.c, b, b.foot ?? [0.5, 0.5, 0.5])) hit = true;
    between = Math.max(between, Math.abs(mine.c.s - friend.c.s));
    side = Math.max(side, Math.hypot(mine.c.x - friend.c.x, mine.c.z - friend.c.z));
    turn = Math.max(turn, Math.abs(Math.sin(mine.c.yaw - yaw)));
  }
  ok(mine.c.s > start + 100, `${name}: the bus gets past`);
  ok(!hit, "without touching it");
  ok(between < 0.5, `and stays level with the bus of a friend who has a clear road (${between.toFixed(2)} m apart at most)`);
  ok(side > 0.5 && side < 5, `beside its lane by ${side.toFixed(1)} m`);
  ok(turn < 0.06, `with no jerk (${((turn * 180) / Math.PI).toFixed(1)} degrees a frame)`);
  ok(mine.c.detour.off === 0 && !mine.c.prop.passing, "and is back in its lane");
}

{
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  const b = wreck(spot(r.bus, s0));
  const friend = car({ ...spot(r.bus, s0 + 25, -3.5) }, { v: 8 });
  friend.yaw += Math.PI;
  r.bodies.push(b, friend);
  let gap = 99;
  for (let t = 0; t < 25; t += DT) {
    T += DT;
    r.step();
    friend.x = spot(r.bus, s0 + 25, -3.5).x;
    gap = Math.min(gap, Math.hypot(b.x - r.c.x, b.z - r.c.z));
  }
  ok(gap > 14 && r.c.v < 0.1 && !r.c.prop.passing, `it waits, ${gap.toFixed(0)} m off, while something comes the other way`);
  r.bodies.pop();
  for (let t = 0; t < 40; t += DT) {
    T += DT;
    r.step();
  }
  ok(r.c.s > s0 + 20, "and goes round once the other lane is empty");
}

{
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  r.bodies.push(wreck(spot(r.bus, s0)));
  const dogs = spot(r.bus, s0 + 60);
  r.traffic.team = { empty: false, near: (x, z, reach) => (Math.hypot(x - dogs.x, z - dogs.z) < reach ? 1 : Infinity) };
  const run = (secs, until = () => false) => {
    let t = 0;
    for (; t < secs && !until(); t += DT) {
      T += DT;
      r.step();
    }
    return t;
  };
  run(18);
  ok(r.c.s < s0 - 8 && r.c.v < 0.1 && !r.c.detour.off, "it stays in its lane while a runaway husky team is about to come by");
  run(60, () => r.c.s > s0 + 20);
  ok(r.c.s > s0 + 20, "but does not wait for ever");
}

{
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  r.bodies.push(car(spot(r.bus, s0), { v: 0, stopT: 2 }));
  for (let t = 0; t < 30; t += DT) {
    T += DT;
    r.step();
  }
  ok(r.c.s < s0 - 8 && r.c.v < 0.1 && !r.c.detour.off, "it stops behind a car that has only just stopped");
  const close = s0 - r.c.s - BUS[1] - CAR[2];
  r.bodies[0].stopT = 20;
  const b = r.bodies[0];
  let hit = false,
    back = r.c.s;
  for (let t = 0; t < 60; t += DT) {
    T += DT;
    r.step();
    back = Math.min(back, r.c.s);
    if (touching(r.c, b, CAR)) hit = true;
  }
  ok(close < 5 && r.c.s > s0 + 20 && !hit, `when it stays there, the bus backs up from ${close.toFixed(1)} m and goes round (at ${(r.c.s - s0).toFixed(0)} m)`);
}

{
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  for (const side of [-4.5, -2.3, 0]) r.bodies.push(wreck({ ...spot(r.bus, s0, side), yaw: spot(r.bus, s0).yaw }));
  for (let t = 0; t < 40; t += DT) {
    T += DT;
    r.step();
  }
  ok(r.c.s < s0 - 8 && r.c.v < 0.1 && !r.c.detour.off, "it waits when the whole road is blocked");
}

for (const [name, v, lead] of [
  ["overtakes", 3, -25],
  ["keeps pace beside", 0, 0],
]) {
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  const b = wreck(spot(r.bus, s0));
  r.bodies.push(b);
  const me = { mode: "drive", speed: 0, x: 0, z: 0, yaw: 0 };
  Object.assign(state.player, me);
  const own = { kind: "car", color: "#fff", speed: 5, x: 0, z: 0, yaw: 0 };
  r.traffic.solids.push(own);
  let at = r.c.s + lead,
    hit = 0;
  for (let t = 0; t < 40; t += DT) {
    T += DT;
    const speed = t < 14 ? r.c.v + v : 15;
    at += speed * DT;
    Object.assign(own, spot(r.bus, at, -3.5), { speed });
    Object.assign(state.player, { x: own.x, z: own.z, yaw: own.yaw, speed });
    r.step();
    if (touching(r.c, own, CAR) || touching(r.c, b, CAR)) hit++;
  }
  ok(!hit && r.c.s > s0 + 20, `a player who ${name} the bus is not driven into, and it gets round the wreck after (${hit} frames in it)`);
  Object.assign(state.player, { x: 1e6, z: 1e6, mode: "walk", speed: 0 });
}

for (const jump of [-1.8, 1.5]) {
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  const b = wreck(spot(r.bus, s0));
  r.bodies.push(b);
  let hit = 0,
    done = false;
  for (let t = 0; t < 40; t += DT) {
    const now = !done && r.c.s > s0 - (jump < 0 ? 2 : 14);
    T += now ? jump : DT;
    done ||= now;
    r.step();
    if (touching(r.c, b, CAR)) hit++;
  }
  ok(done && !hit && r.c.s > s0 + 20, `the shared clock jumps ${jump} s beside the wreck: the bus stays out of it (${hit} frames in it)`);
}

{
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  const far = spot(r.bus, s0 - 10, 25);
  r.bodies.push(wreck(spot(r.bus, s0)));
  for (let i = 0; i < 200; i++) r.bodies.push({ ...far, y: 0, r: 0.3, h: 1.7, role: null });
  for (let t = 0; t < 30 && !r.c.detour.off; t += DT) {
    T += DT;
    r.step();
  }
  const someone = { ...spot(r.bus, s0, r.c.detour.off), y: 0, r: 0.3, h: 1.7, role: null };
  r.bodies.push(someone);
  for (let t = 0; t < 10; t += DT) {
    T += DT;
    r.step();
  }
  ok(r.c.detour.off !== 0 && r.c.v < 0.1 && r.c.s < s0 - 6, "in a crowd it still stops for somebody who steps into its way round");
}

{
  const toldAt = (withWreck) => {
    const r = rig();
    ready(r);
    const s0 = r.c.s + 80;
    const deer = spot(r.bus, s0 - 5, -5);
    let far = 0;
    r.bus.o.npcs.rideDeer = {
      anyNear: () => true,
      makeWay(x, z, fx, fz, len, half) {
        const along = (deer.x - x) * fx + (deer.z - z) * fz,
          out = Math.abs((deer.z - z) * fx - (deer.x - x) * fz);
        if (along >= 0 && along <= len && out < half) far ||= s0 - 5 - r.c.s;
        return false;
      },
    };
    if (withWreck) r.bodies.push(wreck(spot(r.bus, s0)));
    for (let t = 0; t < 30; t += DT) {
      T += DT;
      r.step();
    }
    return far;
  };
  ok(!toldAt(false), "a reindeer 5 m beside the lane may stay when the bus keeps to its lane");
  const far = toldAt(true);
  ok(far > 30, `and has to leave in good time when the bus is to swing out round a wreck (the bus ${far.toFixed(0)} m away)`);
}

for (const [name, size] of [
  ["person", 0.3],
  ["large animal", 1.6],
]) {
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  r.bodies.push(wreck(spot(r.bus, s0)));
  const beside = { ...spot(r.bus, s0, -5.2), y: 0, r: size, h: 1.8, role: null };
  r.bodies.push(beside);
  let hit = 0,
    swung = 0;
  for (let t = 0; t < 40; t += DT) {
    T += DT;
    r.step();
    swung = Math.max(swung, Math.abs(r.c.detour.off));
    if (touching(r.c, beside, [size, size, size])) hit++;
  }
  ok(!hit, `it does not touch a ${name} beside its way round a wreck (${hit} frames in it, ${swung.toFixed(1)} m out)`);
  ok(size > 1 ? r.c.s < s0 : r.c.s > s0 + 20, size > 1 ? "and waits, because there is no room" : "and gets past");
}

{
  const r = rig();
  ready(r);
  const s0 = r.c.s + 80;
  const b = wreck(spot(r.bus, s0));
  const oncoming = car(spot(r.bus, s0 + 25, -3.5), { v: 8 });
  oncoming.yaw += Math.PI;
  r.bodies.push(b, oncoming);
  for (let t = 0; t < 25; t += DT) {
    T += DT;
    r.step();
  }
  r.bodies.pop();
  const own = { kind: "car", color: "#fff", speed: 7, x: 0, z: 0, yaw: 0 };
  r.traffic.solids.push(own);
  let at = r.c.s - 35,
    hit = 0,
    early = false;
  for (let t = 0; t < 40; t += DT) {
    T += DT;
    if (at > s0 + 20) own.speed = 15;
    at += own.speed * DT;
    Object.assign(own, spot(r.bus, at, -3.5));
    Object.assign(state.player, { mode: "drive", x: own.x, z: own.z, yaw: own.yaw, speed: own.speed });
    r.step();
    if (at < r.c.s && r.c.detour.off) early = true;
    if (touching(r.c, own, CAR)) hit++;
  }
  ok(!early && !hit, `a bus that stands behind a wreck lets a player who comes from behind go first (${hit} frames in it)`);
  ok(r.c.s > s0 + 20, "and goes round after");
  Object.assign(state.player, { x: 1e6, z: 1e6, mode: "walk", speed: 0 });
}

{
  // Well under 2 ms on a cloud machine. Counted, because a time would differ from run to run.
  const MOST = 80_000;
  const r = rig();
  const L = r.bus.route,
    planner = Object.getPrototypeOf(r.bus.planner),
    { touches, noteNear, plan } = planner;
  let seed = 1,
    checks = 0,
    looks = 0,
    ways = 0,
    most = 0;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const beside = (s, from) => spot(r.bus, s - 20 + random() * 80, (random() < 0.5 ? -1 : 1) * (from + random() * 8));
  planner.touches = function (...a) {
    checks++;
    return touches.apply(this, a);
  };
  planner.noteNear = function (...a) {
    checks += this.n;
    return noteNear.apply(this, a);
  };
  planner.plan = function (...a) {
    checks = 0;
    looks++;
    const found = plan.apply(this, a);
    if (found) ways++;
    most = Math.max(most, checks);
    return found;
  };
  for (const shut of [0, 25, null])
    for (let s = 40; s < L.total; s += 230) {
      if (L.stops.some((q) => Math.abs(q.s - s) < 30)) continue;
      r.bodies.length = 0;
      r.bodies.push(wreck(spot(r.bus, s)));
      if (shut !== null) for (const x of [-6, -4, -2, 0, 2]) r.bodies.push(wreck(spot(r.bus, s + shut, x)));
      for (let i = 0; i < 30; i++) r.bodies.push(car(beside(s, 8)));
      for (let i = 0; i < 200; i++) r.bodies.push({ ...beside(s, 7), y: 0, r: 0.3, h: 1.7, role: null });
      r.bus.endDetour(r.c);
      r.c.s = s - 30;
      r.c.v = 0;
      r.c.planT = 0;
      r.bus.pose(r.c);
      r.bus.freeAhead(r.c, state);
    }
  Object.assign(planner, { touches, noteNear, plan });
  ok(looks > 60 && ways > 5 && ways < looks / 2, `among 200 people and 30 cars it looks ${looks} times for a way round and finds ${ways}`);
  ok(most < MOST, `and no look is long (${most} checks at most)`);
}

{
  const r = rig();
  let n = 0,
    past = 0,
    hits = 0;
  const L = r.bus.route;
  for (let s = 40; s < L.total; s += 230) {
    if (L.stops.some((q) => Math.abs(q.s - s) < 30)) continue;
    n++;
    const b = wreck(spot(r.bus, s));
    r.bodies.length = 0;
    r.bodies.push(b);
    r.bus.landing = (c) => c.s;
    r.bus.endDetour(r.c);
    r.c.s = Math.floor(r.c.s / L.total) * L.total + s - 70;
    r.c.v = 0;
    r.c.onTime = false;
    r.c.hold = r.c.hit = 0;
    r.c.blockedT = 0;
    r.c.backTo = Number.NaN;
    const goal = r.c.s + 100;
    T += L.total;
    r.bus.lastClock = T;
    for (let t = 0; t < 90 && r.c.s < goal; t += DT) {
      T += DT;
      r.step();
      if (touching(r.c, b, CAR)) hits++;
    }
    if (r.c.s >= goal) past++;
    else console.log(`  stays behind a wreck at ${s} m`);
  }
  ok(!hits, "round the whole line it never touches the wreck");
  ok(past >= n * 0.75, `and gets past nearly everywhere (${past} of ${n} places)`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
