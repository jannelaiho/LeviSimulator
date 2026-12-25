import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/huskyrun/sim.ts";
export { Path } from "./src/events/path.ts";
export { Lean, LEAN_M, LEAN_TURN_M } from "./src/huskyrun/lean.ts";
export { buildLine, timetable } from "./src/bus/route.ts";
export { DetourPlanner, noDetour } from "./src/bus/detour.ts";
export { isVirtualStop, stopKerb } from "./src/world/busStopKerb.ts";
`);
const { places, f } = buildWorld(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const HALF_WIDTH = 1.28,
  NOSE = 6.5,
  TAIL = 6.1,
  ROOM = 1.45,
  COACHES = 3,
  LEN = 360,
  NEAR_S = 1 / 20,
  FAR_S = 1 / 4,
  STEP = 4;
const { path: road, stop } = places.bus;
const stops = f.busStops.flatMap((b) => {
  const k = M.isVirtualStop(b.name) ? null : M.stopKerb(f.roads, b.x, b.z);
  return k ? [{ name: b.name, x: b.x, z: b.z, nx: k.nx, nz: k.nz, wx: k.signX, wz: k.signZ }] : [];
});
const line = M.buildLine(f.roads, stops);
const planner = new M.DetourPlanner(line, [HALF_WIDTH, NOSE, TAIL], () => true);
const onLine = M.noDetour();
const coaches = Array.from({ length: COACHES }, () => ({ x: 0, z: 0, fx: 0, fz: 0, yaw: 0, active: true, type: 2 }));
const drive = (clock) =>
  coaches.forEach((c, i) => {
    const p = planner.pose(M.timetable(line, clock + (i * line.cycle) / COACHES).s, onLine);
    Object.assign(c, { x: p.x, z: p.z, fx: p.fx, fz: p.fz, yaw: Math.atan2(-p.fx, -p.fz) });
  });
const gap = (c, x, z) => {
  const dx = x - c.x,
    dz = z - c.z;
  const along = Math.max(-TAIL, Math.min(NOSE, dx * c.fx + dz * c.fz));
  return Math.hypot(dx - c.fx * along, dz - c.fz * along);
};

const at = [0, 0, 0, 0],
  mid = [0, 0, 0, 0];
const seen = () => ({ met: 0, nearest: Infinity, nearestBefore: Infinity, furthest: 0, onRoad: 0, fastest: 0, idle: 0 });

const pass = (start, from, len, distOf, r) => {
  const lean = new M.Lean();
  let was = null,
    meets = false;
  for (let t = 0, dt = 0; t < len; t += dt) {
    drive(start + t);
    const dist = distOf(t);
    const now = lean.follow(road, stop, dist, coaches, t);
    if (was) r.fastest = Math.max(r.fastest, Math.abs(now - was.now) - Math.max((dist - was.dist) * 0.1, dt * 0.25));
    was = { now, dist };
    r.furthest = Math.max(r.furthest, Math.abs(now));
    M.dogAtDist(road, stop, dist, 0, at, now);
    const far = Math.min(...coaches.map((c) => Math.hypot(c.x - at[0], c.z - at[1])));
    dt = far < 30 ? NEAR_S : FAR_S;
    const turn = M.turnNear(road, stop, dist);
    const turns = turn > -60 && turn < 40;
    if (!turns) r.onRoad = Math.max(r.onRoad, Math.abs(now));
    if (!turns && far > 90 && Math.abs(now) > 0.01) r.idle += dt;
    if (t < from || far >= 30) continue;
    for (let i = 0; i < M.TEAM_SIZE; i++) {
      M.dogAtDist(road, stop, dist, i, at, now);
      M.dogAtDist(road, stop, dist, i, mid);
      for (const c of coaches) {
        const g = gap(c, at[0], at[1]);
        if (g < 3) meets = true;
        r.nearest = Math.min(r.nearest, g);
        r.nearestBefore = Math.min(r.nearestBefore, gap(c, mid[0], mid[1]));
      }
    }
  }
  if (meets) r.met++;
};

const loose = seen();
for (let start = 0; start < line.cycle; start += STEP) pass(start, 0, LEN, (t) => M.runDistance(t, LEN), loose);
ok(loose.met > 20, `buses pass the team at many times of the timetable (${loose.met} runs)`);
ok(loose.nearestBefore < 1.2, `in the middle of the road a dog would be in the bus's flank (${loose.nearestBefore.toFixed(2)} m)`);
ok(loose.nearest >= ROOM, `no dog's middle comes nearer than ${ROOM} m to the middle line of a bus (${loose.nearest.toFixed(2)} m)`);
ok(loose.onRoad <= M.LEAN_MOST_M, `between its turns the team moves over by at most ${M.LEAN_MOST_M} m (${loose.onRoad.toFixed(2)} m)`);
ok(loose.furthest === M.LEAN_TURN_M, "for a turn it takes the half of the road that the bus leaves");
ok(loose.fastest < 1e-9, "it moves over little by little");
ok(loose.idle === 0, `and between its turns is in the middle of the road again when no bus is near (${loose.idle.toFixed(1)} s)`);

{
  const calmed = seen();
  const stands = M.MUSHER_ARRIVE_SECS + M.MUSHER_GREET_SECS;
  for (const at of [15, 50, 120])
    for (let start = 0; start < line.cycle; start += STEP) {
      const dist = M.runDistance(at, LEN);
      pass(start, at, at + M.MUSHER_TOTAL_SECS, (t) => (t < at ? M.runDistance(t, LEN) : dist + M.driveAway(t - at - stands).dist), calmed);
    }
  ok(
    calmed.met > 20 && calmed.nearest >= HALF_WIDTH,
    `nor is a team in the bus when it is calmed and led away (${calmed.nearest.toFixed(2)} m, ${calmed.met} runs)`,
  );
}

{
  const lean = new M.Lean();
  const straight = new M.Path([
    [0, 0],
    [1000, 0],
  ]);
  const [c] = coaches;
  const only = [c];
  let secs = 0;
  const follow = (d, passed = 0) => lean.follow(straight, 500, d, only, (secs += passed));
  const run = (from, to) => {
    for (let d = from; d <= to; d++) follow(d);
  };
  const place = (x, z, yaw) => Object.assign(c, { x, z, yaw });
  const TOWARDS = Math.PI / 2,
    ALONG = -Math.PI / 2;
  place(550, -1.5, TOWARDS);
  ok(follow(0) === M.LEAN_M, "a team first seen near a bus is out of its lane at once");
  place(550, 1.5, TOWARDS);
  follow(0, 0.2);
  ok(lean.now > 0.3 && lean.now < M.LEAN_M, "a team that stands only shuffles aside");
  for (let i = 0; i < 40; i++) follow(0, 0.2);
  ok(lean.now === -M.LEAN_M, "until it is clear of the bus");
  place(400, 1.5, TOWARDS);
  for (let i = 0; i < 40; i++) follow(0, 0.2);
  ok(lean.now === -M.LEAN_M, "and then it stays where it stands");
  run(1, 10);
  ok(lean.now === 0, "once it runs on it is in the middle again");
  place(530, 1.5, ALONG);
  run(11, 15);
  ok(lean.now === -M.LEAN_M, "it makes room for a bus that goes its way too");
  place(550, 40, TOWARDS);
  run(16, 30);
  ok(lean.now === 0, "a bus on another road does not matter");
  place(560, 1.5, TOWARDS);
  c.type = 0;
  run(31, 45);
  ok(lean.now === 0, "nor does a car");
  c.type = 2;
  const other = { ...c, x: 566, z: -1.5, yaw: ALONG };
  only.push(other);
  run(46, 60);
  ok(lean.now === 0, "between two buses that pass it at once it stays in the middle");
  other.x = 700;
  run(61, 75);
  ok(lean.now === -M.LEAN_M, "it moves over again when only one is near");
  only.pop();
  c.active = false;
  run(76, 95);
  ok(lean.now === 0, "nor does one that is not there");
}

process.exit(bad ? 1 : 0);
