import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/huskyrun/sim.ts";
export { LEAN_TURN_M } from "./src/huskyrun/lean.ts";
export { Vehicles } from "./src/npc/vehicles.ts";
export { Rng } from "./src/npc/rng.ts";
`);
const { places, f } = buildWorld(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const LEN = 360,
  DT = 1 / 20,
  FROM_M = 110,
  SPEED = 12,
  NEAR_TURN_M = 45,
  HALF_BUS = 1.28,
  SIDE_ROADS_M = [20, 70];
const { path: road, stop } = places.bus;
const traffic = new M.Vehicles({ features: f, heightAt: () => 0, isOnRoad: () => true, collide: () => false }, 1);
const { net } = traffic;
const at = [0, 0, 0, 0];

const cursorAt = (s, way) => {
  road.at(s, at);
  let best = null;
  net.roads.forEach((r, ri) => {
    for (let i = 0; i < r.n - 1; i++) {
      const ax = r.pts[i * 2],
        az = r.pts[i * 2 + 1],
        dx = r.pts[i * 2 + 2] - ax,
        dz = r.pts[i * 2 + 3] - az,
        len = Math.hypot(dx, dz) || 1;
      const u = Math.max(0, Math.min(1, ((at[0] - ax) * dx + (at[1] - az) * dz) / (len * len)));
      const away = Math.hypot(at[0] - ax - dx * u, at[1] - az - dz * u);
      if (!best || away < best.away) best = { away, r: ri, i, t: u * len, len, alike: dx * at[2] + dz * at[3] };
    }
  });
  const dir = best.alike * way > 0 ? 1 : -1;
  return dir > 0 ? { r: best.r, i: best.i, dir, t: best.t } : { r: best.r, i: best.i + 1, dir, t: best.len - best.t };
};

const carAt = (s, way, type) => {
  const v = Object.assign(traffic.blankV(), { type, style: 0, active: true, slot: -1, v: SPEED, vmax: SPEED });
  v.cur = v.own = cursorAt(s, way);
  v.turns = new M.Rng(7);
  net.sample(v.cur, at);
  const lane = traffic.lane(v);
  Object.assign(v, { x: at[0] - at[3] * lane, z: at[1] + at[2] * lane, yaw: Math.atan2(-at[2], -at[3]), road: v.cur.r });
  traffic.list = [v];
  return v;
};

const turns = [];
for (let t = 0, was = -1; t < LEN; t += DT) {
  const near = M.turnNear(road, stop, M.runDistance(t, LEN));
  if (was < 0 && near >= 0 && near < 5) turns.push(t);
  was = near;
}
ok(turns.length === 4, `the team turns ${turns.length} times when nobody calms it`);

const depthIn = (v, x, z) => {
  const [half, nose, tail] = traffic.footprint(v);
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw),
    along = (x - v.x) * fx + (z - v.z) * fz,
    side = Math.abs((z - v.z) * fx - (x - v.x) * fz);
  return Math.min(half - side, along > 0 ? nose - along : tail + along);
};

const meet = (holds, lean, type = 0) => {
  const r = { cars: 0, hit: 0, waited: 0, stuck: 0 };
  for (const turn of turns)
    for (const way of [1, -1])
      for (let late = -14; late <= 14; late++) {
        const s = M.placeOf(road, stop, M.runDistance(turn, LEN)).s;
        const v = carAt(s - way * FROM_M, way, type);
        let deep = 0,
          stood = 0;
        for (let t = turn - FROM_M / SPEED + late; t < Math.min(LEN, turn + 45); t += DT) {
          const dist = M.runDistance(Math.max(0, t), LEN);
          traffic.herd.length = traffic.gates.length = 0;
          if (holds) M.holdTraffic(road, stop, dist, lean, traffic);
          traffic.drive(v, { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [], hour: 12 }, 1e6, SPEED);
          v.road = v.cur.r;
          if (v.v < 0.5) stood += DT;
          if (Math.abs(M.turnNear(road, stop, dist)) > NEAR_TURN_M) continue;
          for (let i = 0; i <= M.TEAM_SIZE; i++) {
            if (i < M.TEAM_SIZE) M.dogAtDist(road, stop, dist, i, at, lean);
            else M.sledAt(road, stop, dist, at, lean);
            deep = Math.max(deep, depthIn(v, at[0], at[1]));
          }
        }
        r.cars++;
        if (deep > 0) r.hit++;
        r.waited = Math.max(r.waited, stood);
        if (v.v < 2) r.stuck++;
      }
  return r;
};

for (const lean of [0, M.LEAN_TURN_M, -M.LEAN_TURN_M]) {
  const { cars, hit, waited, stuck } = meet(true, lean);
  ok(hit === 0, `with the turn moved over by ${lean} m, none of ${cars} cars drives into the team (${hit})`);
  ok(waited > 1 && waited < 35 && stuck === 0, `they wait for it and drive on (${waited.toFixed(0)} s at most, ${stuck} still wait)`);
}
for (const [type, name] of [
  [2, "buses"],
  [4, "snow ploughs"],
]) {
  const { cars, hit, stuck } = meet(true, 0, type);
  ok(hit === 0 && stuck === 0, `nor does one of ${cars} ${name} of the ordinary traffic (${hit})`);
}
ok(meet(false, 0).hit > 5, "which some would, did they not wait");

const meetTurning = (waits) => {
  const r = { cars: 0, hit: 0, waited: 0, stuck: 0 };
  for (const corner of SIDE_ROADS_M)
    for (const way of [1, -1])
      for (let seed = 1; seed <= 6; seed++)
        for (let t0 = 0; t0 < 240; t0 += 3) {
          const s = stop + corner - way * 60;
          const met = M.placeOf(road, stop, M.runDistance(t0 + 6, LEN)).s;
          if (Math.abs(met - stop - corner) > 40) continue;
          const v = carAt(s, way, 0);
          v.turns = new M.Rng(seed);
          let deep = 0,
            stood = 0,
            turned = false;
          for (let t = t0; t < t0 + 30; t += DT) {
            const dist = M.runDistance(t, LEN);
            traffic.team.clear();
            if (waits) M.fillWay(road, stop, dist, M.runSpeed(t, LEN) * M.paceAt(road, stop, dist), 0, traffic.team);
            traffic.drive(v, { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [], hour: 12 }, 1e6, SPEED);
            if (v.v < 0.5) stood += DT;
            M.dogAtDist(road, stop, dist, 0, at);
            if (Math.hypot(at[0] - v.x, at[1] - v.z) > 25) continue;
            for (let i = 0; i <= M.TEAM_SIZE; i++) {
              if (i < M.TEAM_SIZE) M.dogAtDist(road, stop, dist, i, at);
              else M.sledAt(road, stop, dist, at);
              if (Math.hypot(at[0] - v.x, at[1] - v.z) < 8 && Math.abs(at[2] * Math.sin(v.yaw) + at[3] * Math.cos(v.yaw)) < 0.8) turned = true;
              deep = Math.max(deep, depthIn(v, at[0], at[1]));
            }
          }
          if (!turned && deep <= 0 && stood === 0) continue;
          r.cars++;
          if (deep > 0) r.hit++;
          r.waited = Math.max(r.waited, stood);
          if (v.v < 2) r.stuck++;
        }
  traffic.team.clear();
  return r;
};

{
  const before = meetTurning(false),
    { cars, hit, waited, stuck } = meetTurning(true);
  ok(before.hit > 10, `of the cars that turn off at a side road, ${before.hit} would cut through the team`);
  ok(hit === 0, `but they let it by first (${hit} of ${cars} touch it)`);
  ok(waited > 1 && waited < 12 && stuck === 0, `and drive on when it has passed (${waited.toFixed(0)} s at most, ${stuck} still wait)`);
}

{
  const drives = (way, t0, team) => {
    const from = M.placeOf(road, stop, M.runDistance(t0, LEN)).s;
    const v = carAt(from - way * 30, way, 0);
    for (let t = t0; t < t0 + 4; t += DT) {
      traffic.team.clear();
      if (team) M.fillWay(road, stop, M.runDistance(t, LEN), 9, 0, traffic.team);
      traffic.drive(v, { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [], hour: 12 }, 1e6, SPEED);
    }
    traffic.team.clear();
    return `${v.x} ${v.z}`;
  };
  let slowed = 0;
  for (const way of [1, -1]) for (const t0 of [40, 44, 78, 82]) if (drives(way, t0, true) !== drives(way, t0, false)) slowed++;
  ok(slowed === 0, `a car that keeps to its own lane passes the team at full speed (${slowed} do not)`);
}

{
  const half = 0.93,
    lane = 1.875;
  let nearest = Infinity;
  for (const lean of [0, 0.4, 0.55, M.LEAN_MOST_M])
    for (let d = 40; d < 60; d += 0.5)
      for (let i = 0; i < M.TEAM_SIZE; i++) {
        const track = [0, 0, 0, 0];
        M.wayAt(road, stop, d, 0, track);
        M.dogAtDist(road, stop, d, i, at, lean);
        const mid = road.at(M.placeOf(road, stop, d).s, [0, 0, 0, 0]);
        nearest = Math.min(nearest, lane - half - ((at[1] - mid[1]) * mid[2] - (at[0] - mid[0]) * mid[3]));
      }
  ok(nearest > 0.1, `moved over for a bus, no dog's middle is in a car in the other lane (${nearest.toFixed(2)} m)`);
}

{
  let stops = 0;
  for (const lean of [M.LEAN_TURN_M, -M.LEAN_TURN_M])
    for (let d = 0; d < 1400; d += 0.5) {
      const held = [];
      M.holdTraffic(road, stop, d, lean, { herd: held, gates: [] });
      for (let i = 0; i < held.length; i += 2) {
        const mid = road.at(M.placeOf(road, stop, d - M.turnNear(road, stop, d)).s, [0, 0, 0, 0]);
        const side = ((held[i + 1] - mid[1]) * mid[2] - (held[i] - mid[0]) * mid[3]) * Math.sign(lean);
        const along = Math.abs((held[i] - mid[0]) * mid[2] + (held[i + 1] - mid[1]) * mid[3]);
        if (along < 2 && side < HALF_BUS + 0.4 - 1.6) stops++;
      }
    }
  ok(stops === 0, "a village bus that the team lets by does not stop for it");
}

process.exit(bad ? 1 : 0);
