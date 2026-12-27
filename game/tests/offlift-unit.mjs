import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Skiers } from "./src/npc/skiers.ts";
export { LiftRiders } from "./src/npc/riders.ts";
export { wallsOf } from "./src/npc/walls.ts";
export { SkiCourse } from "./src/npc/skiCourse.ts";
export { flushIdle } from "./src/idle.ts";
export * from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const village = buildWorld(M).world;
const world = { ...village, liftNear: () => null, venueNear: () => null };
const FPS = 30;
const SLOW_FPS = 20;
const WATCHED_S = 90;
const CHAIR_EVERY_S = 7;
const SEATS_UP_M = 2.6;
const NAMES = { chair_lift: "chair", "t-bar": "tbar", platter: "platter" };
const SEEN = { intersectsSphere: () => true };
const nobodyElse = { takeQueueFront: () => [] };

/** Carriers come to the top of the lift one after another and turn round there, with somebody watching all the time. */
const watch = (lift, { still = null, hour = 12, fps = FPS, seed = 7, prepare = () => {} } = {}) => {
  const DT = 1 / fps;
  const skiers = new M.Skiers(world, seed);
  prepare(skiers);
  skiers.targetCount = () => 0;
  skiers.makeQueue = () => [];
  const kind = NAMES[lift.type];
  const count = Math.floor(WATCHED_S / CHAIR_EVERY_S);
  const mesh = new M.InstancedMesh(new M.BufferGeometry(), new M.MeshBasicMaterial(), count);
  mesh.name = `lift-carrier-${kind}`;
  mesh.instanceMatrix.setUsage(M.DynamicDrawUsage);
  mesh.userData.up = new Uint8Array(count).fill(1);
  mesh.userData.taken = new Uint8Array(count);
  const [x, z] = lift.points.at(-1),
    [bx, bz] = lift.points.at(-2);
  const l = Math.hypot(x - bx, z - bz);
  const ux = (x - bx) / l,
    uz = (z - bz) / l;
  const y = world.heightAt(x, z) + (kind === "chair" ? SEATS_UP_M + 1 : 4);
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, new M.Matrix4().makeRotationY(Math.atan2(ux, uz)).setPosition(x, y, z));
  const lifts = new M.Group();
  lifts.name = "lifts";
  lifts.add(mesh);
  const riders = new M.LiftRiders(new M.Group().add(lifts), world, 1, Object.assign(skiers, nobodyElse));
  const player = still
    ? { px: x + ux * still[0] - uz * still[1], pz: z + uz * still[0] + ux * still[1], pmode: "walk" }
    : { px: x + 60, pz: z, pmode: "inside" };
  const drawn = [];
  const c = {
    world,
    hour,
    time: 0,
    dt: 0,
    budget: 1,
    cam: { x: player.px, y: y + 5, z: player.pz },
    frustum: SEEN,
    batch: { add: (px, _py, pz, _yaw, _pose, look) => drawn.push({ x: px, z: pz, look }) },
    bodies: [],
    say: () => {},
    ...player,
  };
  riders.render(c);
  c.dt = DT;
  const r = { off: 0, most: 0, closest: Infinity, leap: 0, blocked: 0, onPlayer: Infinity, onGroup: Infinity, sent: 0, unknown: 0, looks: new Set() };
  let last = new Map();
  for (let f = 0; f * DT < WATCHED_S; f++) {
    c.time += DT;
    const k = Math.floor((f * DT) / CHAIR_EVERY_S);
    if (k < count && mesh.userData.up[k]) {
      r.off += riders.sets[0].load[k];
      mesh.userData.up[k] = 0;
    }
    M.flushIdle();
    drawn.length = c.bodies.length = 0;
    skiers.update(c);
    const now = new Map();
    for (const s of skiers.skiers) {
      if (!s.active) continue;
      now.set(s, [s.x, s.z]);
      const was = last.get(s);
      if (was && Math.hypot(s.x - x, s.z - z) < 50) r.leap = Math.max(r.leap, Math.hypot(s.x - was[0], s.z - was[1]) - s.v * DT);
      if (M.wallsOf(world).blocked(s.x, s.z, 0.3) >= 0) r.blocked++;
    }
    last = now;
    skiers.render(c);
    riders.render(c);
    for (const d of riders.off) {
      r.looks.add(`${d.look.seed} ${d.look.jacket.getHex()} ${d.look.hat.getHex()} ${d.look.glove.getHex()}`);
      if (!riders.glides((l) => l === d.look)) r.unknown++;
    }
    const bodies = [...skiers.skiers].filter((s) => s.active);
    const near = [...bodies, ...riders.off].filter((p) => Math.hypot(p.x - x, p.z - z) < 15);
    r.most = Math.max(r.most, near.length);
    for (const [i, a] of bodies.entries())
      for (const b of bodies.slice(i + 1)) if (Math.hypot(a.x - x, a.z - z) < 60) r.closest = Math.min(r.closest, Math.hypot(a.x - b.x, a.z - b.z));
    for (const g of skiers.views.values()) for (const m of g) for (const a of bodies) r.onGroup = Math.min(r.onGroup, Math.hypot(a.x - m.x, a.z - m.z));
    if (still) for (const a of bodies) r.onPlayer = Math.min(r.onPlayer, Math.hypot(a.x - player.px, a.z - player.pz));
  }
  skiers.shareable(() => r.sent++);
  r.skiing = skiers.skiers.filter((s) => s.active && s.out <= 0).length;
  r.gliding = riders.off.length;
  r.far = [...last.values()].filter(([px, pz]) => Math.hypot(px - x, pz - z) > 40).length;
  r.skiers = skiers;
  return r;
};
/** People get off a chair four at a time, and the next chair comes before the last four are far away. */
const CROWD = 8;
const APART_M = 0.5;
const BRUSH_M = 0.35;
const LEAP_M = 1.2;
const top = (l) => l.points.at(-1);
const lifts = world.features.lifts.filter((l) => NAMES[l.type]);
const seen = new Map(lifts.map((l) => [l, watch(l)]));
const none = (what, fails) => {
  const names = lifts.filter((l) => fails(seen.get(l))).map((l) => l.name);
  ok(!names.length, `${what}${names.length ? `: not at ${names.join(", ")}` : ""}`);
};
none("everybody who got off a lift skis on", (r) => !r.off || r.gliding > 4);
none(`no more than ${CROWD} people are at the top at once`, (r) => r.most > CROWD);
none("most have left the top well behind", (r) => r.far < r.off * 0.75);
none("nobody stands in anybody else", (r) => r.closest < APART_M);
none("nobody goes through a house", (r) => r.blocked);
none("nobody leaps sideways", (r) => r.leap > LEAP_M);
none("friends can be sent them", (r) => r.off && (!r.sent || r.sent < r.skiing));
none("every rider can be told from the others, from the moment they get off", (r) => r.looks.size !== r.off || r.unknown);
const theirs = watch(lifts[0], { seed: 8 });
ok(theirs.off > 0 && [...theirs.looks].join() === [...seen.get(lifts[0]).looks].join(), "a friend's game knows them by the same looks");

const chairs = lifts.filter((l) => l.type === "chair_lift");
const run = [];
for (const lift of chairs)
  for (const hour of [10, 11, 13, 14, 15])
    for (const fps of [FPS, SLOW_FPS]) run.push({ at: `${lift.name} at ${hour}, ${fps} pictures a second`, ...watch(lift, { hour, fps }) });
const met = run.filter((r) => r.onGroup < 3).length;
const through = run.filter((r) => r.onGroup < BRUSH_M || r.far < r.off * 0.75).map((r) => `${r.at} (${r.onGroup.toFixed(2)} m)`);
ok(met > 3 && !through.length, `they go round the groups who look at the view${through.length ? `: not ${through.join(", ")}` : ""}`);

const chair = lifts.find((l) => l.type === "chair_lift");
const wayOf = (skiers, i) => skiers.lines[skiers.tops.find((t) => t.x === top(chair)[0] && t.z === top(chair)[1]).ways[i]];
const [first] = [wayOf(seen.get(chair).skiers, 0)];
const mid = Math.floor(first.n / 2);
const [mx, mz] = [first.pts[mid * 2], first.pts[mid * 2 + 1]];
const [x, z] = top(chair),
  [bx, bz] = chair.points.at(-2);
const l = Math.hypot(x - bx, z - bz);
const [dx, dz] = [mx - x, mz - z];
const inTheWay = [(dx * (x - bx) + dz * (z - bz)) / l, (dz * (x - bx) - dx * (z - bz)) / l];
const past = watch(chair, { still: inTheWay });
ok(past.onPlayer > 0.7 && past.most <= CROWD, "they go round a player who stands in the way");

const beside = {
  pts: [
    [mx + 80, mz],
    [mx + 80, mz + 40],
  ],
  rejoins: false,
};
const course = new M.SkiCourse(
  [
    [mx - 2, mz],
    [mx + 2, mz],
  ],
  3,
  beside,
  null,
);
course.closed = true;
const closed = watch(chair, { prepare: (skiers) => skiers.addCourse(course) });
const onIt = closed.skiers.skiers.some((s) => s.active && course.inside(s.x, s.z));
ok(!onIt && closed.far >= closed.off * 0.75, "a way that a contest has closed is left alone");

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
