import { installBrowserStubs, installStorageStub, noop } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { readVillage } from "./helpers/village.mjs";

installBrowserStubs();
installStorageStub();
const out = await build({
  stdin: {
    contents: `
      import "./src/render/flagSim.ts";
      export { Skiers } from "./src/npc/skiers.ts";
      export { airCourse, slalomCourse } from "./src/events/closedCourses.ts";
      export { AirRider, AIR_LIP_T } from "./src/events/airRider.ts";
      export { slalomLine } from "./src/events/slalomRacer.ts";
      export { Frustum, Matrix4, PerspectiveCamera } from "three";
    `,
    resolveDir: new URL("..", import.meta.url).pathname,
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

const village = await readVillage();
const { places } = village;
const nearest = (list, at) => (x, z, far) => {
  const by = list.map((o) => [Math.hypot(at(o)[0] - x, at(o)[1] - z), o]).sort((a, b) => a[0] - b[0])[0];
  return by && by[0] < far ? by[1] : null;
};
const { venues, lifts } = village.world.features;
const world = { ...village.world, venueNear: nearest(venues, (v) => v.door), liftNear: nearest(lifts, (l) => l.points[0]) };
const { slalom, kicker } = places;
const DT = 1 / 30;
const BEFORE_S = 60;
const CLEARED_S = 60;
const RACE_S = 180;
/** The most that a skier on an open piste moves in one frame, where the piste bends or somebody shoves them. */
const LEAP_M = 2;
const SENT_EVERY_S = 5;
/** `dest` of somebody who walks in at a door. */
const VENUE = 1;

const ctxAt = ([x, z], [tx, tz]) => {
  const cam = new M.PerspectiveCamera(60, 1.7, 0.1, 3000);
  cam.position.set(x, world.heightAt(x, z) + 6, z);
  cam.lookAt(tx, world.heightAt(tx, tz), tz);
  cam.updateMatrixWorld();
  const frustum = new M.Frustum().setFromProjectionMatrix(new M.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  return {
    world,
    time: 0,
    dt: DT,
    hour: 13,
    px: x,
    py: cam.position.y,
    pz: z,
    pyaw: 0,
    pmode: "drive",
    cam: cam.position,
    frustum,
    bodies: [],
    budget: 1,
    fill: true,
    say: noop,
  };
};

const race = (seed, course, c, piste) => {
  const npcs = new M.Skiers(world, seed);
  npcs.addCourse(course);
  course.closed = false;
  const seen = { open: 0, late: 0, past: new Set(), leap: 0, vanished: 0 };
  const was = new Map();
  const run = npcs.runLines.findIndex((r) => r.id === piste);
  let sent = 0;
  for (let t = 0; t < BEFORE_S + CLEARED_S + RACE_S; t += DT) {
    c.time = t;
    c.fill = t === 0;
    course.closed = t >= BEFORE_S;
    npcs.update(c);
    if (run >= 0 && t >= sent) {
      sent += SENT_EVERY_S;
      const sk = npcs.skiers.find((k) => k.active && !k.leader && k.out === 0 && k.run < npcs.runLines.length && Math.hypot(k.x - c.px, k.z - c.pz) > 200);
      if (sk) Object.assign(sk, { run, s: 0, x: npcs.runLines[run].pts[0], z: npcs.runLines[run].pts[1], jx: 0, jz: 0 });
      was.delete(sk);
    }
    for (const sk of npcs.skiers) {
      const old = was.get(sk);
      if (!sk.active) {
        if (old && old.dest !== VENUE && c.frustum.containsPoint(old) && Math.hypot(old.x - c.px, old.z - c.pz) < 700 && course.inside(old.x, old.z, 40))
          seen.vanished++;
        was.delete(sk);
        continue;
      }
      const near = course.inside(sk.x, sk.z, 40);
      if (old && near && sk.run >= npcs.runLines.length && Math.hypot(sk.x - c.px, sk.z - c.pz) < 60)
        seen.leap = Math.max(seen.leap, Math.hypot(sk.x - old.x, sk.z - old.z));
      was.set(sk, Object.assign(old ?? c.cam.clone(), { x: sk.x, y: sk.y + 1, z: sk.z, dest: sk.dest }));
      const on = course.inside(sk.x, sk.z, -0.01);
      if (on && !course.closed) seen.open++;
      if (on && t >= BEFORE_S + CLEARED_S) seen.late++;
      if (!on && near && t >= BEFORE_S + CLEARED_S && sk.out === 0 && sk.v > 1) seen.past.add(sk);
    }
  }
  return seen;
};

const middle = ([ax, az], [bx, bz]) => [(ax + bx) / 2, (az + bz) / 2];
const COURSES = [
  ["slalom", M.slalomCourse(slalom), ctxAt(slalom.finish, slalom.start)],
  ["slalom from half way", M.slalomCourse(slalom), ctxAt(middle(slalom.start, slalom.finish), slalom.finish)],
  ["Big Air", M.airCourse(kicker), ctxAt(kicker.table, kicker.lip), world.features.pistes.find((p) => p.name === kicker.name).id],
];
for (const [name, course, c, piste] of COURSES) {
  const runs = [3, 11, 27, 58].map((seed) => race(seed, course, c, piste));
  const sum = (k) => runs.reduce((n, r) => n + r[k], 0);
  ok(sum("open") > 0, `${name}: skiers use the ground while it is open (${sum("open")} frames)`);
  ok(sum("late") === 0, `${name}: nobody is on it once the race is on (${sum("late")} frames)`);
  const past = runs.map((r) => r.past.size);
  ok(Math.min(...past) > 0, `${name}: they ski past beside it (${past.join(", ")})`);
  ok(sum("vanished") === 0, `${name}: nobody disappears in view`);
  const leap = Math.max(...runs.map((r) => r.leap));
  ok(leap > 0 && leap < LEAP_M, `${name}: nobody leaps aside (${leap.toFixed(2)} m a frame at most)`);
}
/** A ski class comes down `piste` towards the closed course; a child falls just as the teacher turns off. */
const classRun = (seed, course, c, piste, fallen) => {
  const npcs = new M.Skiers(world, seed);
  npcs.addCourse(course);
  course.closed = true;
  c.time = 0;
  c.fill = false;
  npcs.update(c);
  for (const sk of npcs.skiers) sk.active = false;
  const run = npcs.runLines.findIndex((r) => r.id === piste);
  const { pts, n } = npcs.runLines[run];
  let first = 0;
  while (first < n && !course.inside(pts[first * 2], pts[first * 2 + 1], 2)) first++;
  const from = Math.max(6, first - 20);
  const [teacher, ...kids] = npcs.skiers.slice(0, 5);
  [teacher, ...kids].forEach((sk, k) => {
    const i = from - k;
    npcs.setup(sk, "easy");
    npcs.setPace(sk, 3.5, 1.5, 14);
    Object.assign(sk, { active: true, run, s: i * 4, x: pts[i * 2], z: pts[i * 2 + 1], v: 3, plough: k > 0, board: false, base: 0, patrol: false });
    Object.assign(sk, k ? { role: "kid", kind: "kid", leader: teacher, lag: k * 3.2 } : { role: "instructor" });
  });
  let fell = false,
    stood = 0,
    leap = 0;
  const still = new Map();
  const seen = new Set();
  const was = new Map();
  for (let t = 0; t < CLASS_S && teacher.active && teacher.out === 0; t += DT) {
    c.time = t;
    npcs.update({ ...c, budget: 0 });
    teacher.fallT = teacher.restT = 0;
    if (!fell && teacher.run !== run) {
      fell = true;
      kids[fallen].fallT = 4;
    }
    for (const k of kids) {
      if (k.run >= npcs.runLines.length) seen.add(k);
      const old = was.get(k);
      if (old && t > 1) leap = Math.max(leap, Math.hypot(k.x - old[0], k.z - old[1]));
      was.set(k, [k.x, k.z]);
      const wait = k.active && k.out === 0 && k.fallT <= 0 && k.v < 0.3 ? (still.get(k) ?? 0) + DT : 0;
      still.set(k, wait);
      stood = Math.max(stood, wait);
    }
  }
  return { fell, seen: seen.size, stood, leap };
};
const CLASS_S = 150;
for (const [name, course, c, piste] of [
  ["slalom", M.slalomCourse(slalom), ctxAt(slalom.finish, slalom.start), "piste33513160"],
  ["Big Air", M.airCourse(kicker), ctxAt(kicker.table, kicker.lip), COURSES[2][3]],
]) {
  const runs = [0, 1, 3].map((fallen) => classRun(5 + fallen, course, c, piste, fallen));
  const most = (k) => Math.max(...runs.map((r) => r[k]));
  ok(
    runs.every((r) => r.fell && r.seen === 4),
    `${name}: a ski class goes past with its teacher (${runs.map((r) => r.seen).join(", ")} of 4 children)`,
  );
  ok(most("stood") < 3, `${name}: a child who falls there is not left standing (${most("stood").toFixed(1)} s at most)`);
  ok(most("leap") < LEAP_M, `${name}: and no child leaps after the class (${most("leap").toFixed(2)} m a frame at most)`);
}
{
  const course = M.slalomCourse(slalom);
  const line = M.slalomLine(slalom);
  let far = 0;
  for (let s = 0; s <= line.total; s++) {
    const [x, z] = line.at(s);
    course.near(x, z);
    far = Math.max(far, course.d);
  }
  ok(far < course.half - 2, `the racers' line keeps well inside the closed ground (${far.toFixed(1)} m from its middle)`);
  const air = M.airCourse(kicker);
  const rider = new M.AirRider(kicker, world.heightAt);
  let out = 0;
  for (let t = 0; t < M.AIR_LIP_T + rider.flight + 6; t += 0.1) {
    const p = rider.at(t, 1, {});
    if (p.act === "ski" && !air.inside(p.x, p.z)) out++;
  }
  ok(out === 0, "and the jumpers' run-up, flight and halt lie inside the other");
}
process.exit(bad ? 1 : 0);
