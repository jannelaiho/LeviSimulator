import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/huskyrun/sim.ts";
export { Path } from "./src/events/path.ts";
export { Lean, LEAN_M, LEAN_MOST_M } from "./src/huskyrun/lean.ts";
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
  STEP = 4,
  ROUNDABOUT_M = 20;
const { path: road, stop } = places.bus;
const stops = f.busStops.flatMap((b) => {
  const k = M.isVirtualStop(b.name) ? null : M.stopKerb(f.roads, b.x, b.z);
  return k ? [{ name: b.name, x: b.x, z: b.z, nx: k.nx, nz: k.nz, wx: k.signX, wz: k.signZ }] : [];
});
const line = M.buildLine(f.roads, stops);
const planner = new M.DetourPlanner(line, [HALF_WIDTH, NOSE, TAIL], () => true);
const onLine = M.noDetour();
const coaches = Array.from({ length: COACHES }, () => ({ x: 0, z: 0, fx: 0, fz: 0, prop: { active: true } }));
const drive = (clock) =>
  coaches.forEach((c, i) => {
    const p = planner.pose(M.timetable(line, clock + (i * line.cycle) / COACHES).s, onLine);
    Object.assign(c, { x: p.x, z: p.z, fx: p.fx, fz: p.fz });
  });
const gap = (c, x, z) => {
  const dx = x - c.x,
    dz = z - c.z;
  const along = Math.max(-TAIL, Math.min(NOSE, dx * c.fx + dz * c.fz));
  return Math.hypot(dx - c.fx * along, dz - c.fz * along);
};

const at = [0, 0, 0, 0],
  mid = [0, 0, 0, 0];
let met = 0,
  nearest = Infinity,
  nearestBefore = Infinity,
  furthest = 0,
  fastest = 0;
for (let start = 0; start < line.cycle; start += STEP) {
  const lean = new M.Lean();
  let was = null,
    meets = false;
  for (let t = 0, dt = 0; t < LEN; t += dt) {
    drive(start + t);
    const dist = M.runDistance(t, LEN);
    const now = lean.follow(road, stop, dist, coaches);
    furthest = Math.max(furthest, Math.abs(now));
    if (was) fastest = Math.max(fastest, Math.abs(now - was.now) - (dist - was.dist) * 0.05);
    was = { now, dist };
    M.dogAtDist(road, stop, dist, 0, at, now);
    const close = coaches.filter((c) => Math.hypot(c.x - at[0], c.z - at[1]) < 30);
    dt = close.length ? NEAR_S : FAR_S;
    if (!close.length) continue;
    // the team turns back in the mouth of the roundabout, where a bus sweeps the whole road (#3697)
    if (M.placeOf(road, stop, dist).s < stop - M.RUN_REACH + ROUNDABOUT_M) continue;
    for (let i = 0; i < M.TEAM_SIZE; i++) {
      M.dogAtDist(road, stop, dist, i, at, now);
      M.dogAtDist(road, stop, dist, i, mid);
      for (const c of close) {
        const g = gap(c, at[0], at[1]);
        if (g < 3) meets = true;
        nearest = Math.min(nearest, g);
        nearestBefore = Math.min(nearestBefore, gap(c, mid[0], mid[1]));
      }
    }
  }
  if (meets) met++;
}
ok(met > 20, `buses pass the team at many times of the timetable (${met} runs)`);
ok(nearestBefore < 1.2, `in the middle of the road a dog would be in the bus's flank (${nearestBefore.toFixed(2)} m)`);
ok(nearest >= ROOM, `no dog's middle comes nearer than ${ROOM} m to the middle line of a bus (${nearest.toFixed(2)} m)`);
ok(furthest <= M.LEAN_MOST_M && M.LEAN_MOST_M < 1, "the team stays within a metre of where the version before shows it");
ok(fastest < 1e-9, "it moves over little by little");

{
  const lean = new M.Lean();
  const straight = new M.Path([
    [0, 0],
    [1000, 0],
  ]);
  const [c] = coaches;
  const only = [c];
  const place = (x, z) => Object.assign(c, { x, z });
  const run = (from, to) => {
    for (let d = from; d <= to; d++) lean.follow(straight, 500, d, only);
  };
  place(560, 1.5);
  ok(lean.follow(straight, 500, 0, only) === -M.LEAN_M, "a team first seen near a bus is out of its lane at once");
  place(560, -1.5);
  ok(lean.follow(straight, 500, 0, only) === -M.LEAN_M, "a team that sits does not slide aside");
  run(1, 20);
  ok(lean.now === M.LEAN_M, "once it runs it goes to the other side");
  place(560, 40);
  run(21, 40);
  ok(lean.now === 0, "a bus on another road does not matter, so it runs in the middle again");
  place(560, 1.5);
  c.prop.active = false;
  run(41, 60);
  ok(lean.now === 0, "nor does one that is not there");
}

process.exit(bad ? 1 : 0);
