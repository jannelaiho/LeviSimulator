import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld } from "./helpers/world.mjs";
import { readVillage } from "./helpers/village.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Skiers } from "./src/npc/skiers.ts";
export { raceSpeed } from "./src/npc/skiRace.ts";
export { VILLAGERS, drawField } from "./src/race/villagers.ts";
export { buildCourse, FINISH_R } from "./src/ghost/model.ts";
export { Rng } from "./src/npc/rng.ts";
export { Frustum, Matrix4, PerspectiveCamera, Vector3 } from "three";
`);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const world = { ...(await readVillage()).world, liftNear: () => null, venueNear: () => null };
const courses = world.features.pistes.map((p) => M.buildCourse(p, world.heightAt)).filter(Boolean);
const DT = 1 / 20;

const context = (x, z, yaw) => {
  const cam = new M.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
  cam.position.set(x + Math.sin(yaw) * 6, world.heightAt(x, z) + 3, z + Math.cos(yaw) * 6);
  cam.rotation.set(0, yaw, 0);
  cam.updateMatrixWorld();
  const frustum = new M.Frustum().setFromProjectionMatrix(new M.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  return {
    world,
    time: 0,
    dt: DT,
    hour: 3,
    px: x,
    py: 0,
    pz: z,
    pyaw: yaw,
    pmode: "ski",
    cam: cam.position,
    frustum,
    bodies: [],
    obstacles: [],
    budget: 1,
    said: [],
    say(t) {
      this.said.push(t);
    },
  };
};

const seen = (c, sk) => c.frustum.containsPoint(new M.Vector3(sk.x, sk.y + 1, sk.z));

const race = (course, seed, { falls = false, extra, lineUpOnly = false, dx = 0, dz = 0, turn = 0 } = {}) => {
  const rng = new M.Rng(seed);
  const skiers = new M.Skiers(world, seed);
  const field = drawAll(course, () => rng.next(), falls);
  const [a, b] = course.pts;
  const yaw = Math.atan2(a[0] - b[0], a[1] - b[1]);
  const c = context(a[0] + dx, a[1] + dz, yaw + turn);
  const called = skiers.callRacers(
    course.id,
    field.map((e) => e.racer),
    c.px,
    c.pz,
  );
  const bodies = () => skiers.skiers.filter((s) => s.active && s.racer);
  let t = 0;
  let popped = 0;
  let through = 0;
  const known = new Set();
  for (; t < 60 && field.some((e) => e.racer.phase !== "ready"); t += DT) {
    skiers.update(c);
    for (const s of bodies()) {
      if (!known.has(s) && seen(c, s)) popped++;
      known.add(s);
      if (s.racer.phase === "come" && world.collide(new M.Vector3(s.x, 0, s.z), 0.2)) through++;
    }
  }
  const gathered = t;
  const grid = bodies().map((s) => ({ x: s.x, z: s.z }));
  if (lineUpOnly) return { called, gathered, popped, through, grid };
  extra?.(skiers, field);
  const end = course.pts.at(-1);
  Object.assign(c, { px: end[0] + 25, pz: end[1], pmode: "walk" });
  skiers.startRacers();
  const times = new Map();
  let top = 0;
  for (t = 0; t < 900 && times.size < field.length; t += DT) {
    skiers.update(c);
    for (const s of bodies()) top = Math.max(top, s.v);
    for (const e of field)
      if (!times.has(e.who.name) && e.racer.s >= course.len - M.FINISH_R) {
        times.set(e.who.name, t);
        e.racer.line = e.who.done;
        e.racer.phase = "done";
      }
  }
  skiers.update(c);
  return { called, gathered, popped, grid, times, top, skiers, field, c, left: bodies().length };
};
function drawAll(course, rng, falls) {
  const f = M.drawField(course.len, rng);
  if (!falls) for (const e of f) e.racer.falls.length = 0;
  return f;
}

/** a player who tucks all the way and never puts a foot wrong */
const perfect = (course) => {
  const at = (s) => {
    let i = 1;
    while (i < course.cum.length - 1 && course.cum[i] < s) i++;
    const k = Math.min(1, (s - course.cum[i - 1]) / (course.cum[i] - course.cum[i - 1]));
    return world.heightAt(
      course.pts[i - 1][0] + (course.pts[i][0] - course.pts[i - 1][0]) * k,
      course.pts[i - 1][1] + (course.pts[i][1] - course.pts[i - 1][1]) * k,
    );
  };
  let s = 0;
  let v = 0;
  let t = 0;
  for (; s < course.len - M.FINISH_R && t < 900; t += DT) {
    const drop = at(s) - at(s + 8);
    v = M.raceSpeed(v, drop / Math.hypot(drop, 8), { drag: 0.0036, push: 3, top: 30 }, 0.035, DT);
    s += v * DT;
  }
  return t;
};

const pick = (len) => courses.reduce((a, b) => (Math.abs(b.len - len) < Math.abs(a.len - len) ? b : a));
for (const [course, seed] of [
  [pick(500), 1],
  [pick(1400), 2],
]) {
  const r = race(course, seed);
  const ideal = perfect(course);
  const times = r.field.map((e) => r.times.get(e.who.name));
  check(r.called && r.gathered < 25, `all villagers stand at the start of ${course.name} before they are given up on`);
  check(r.popped === 0, "none of them appears in the player's view");
  check(
    r.grid.every(
      (a, i) => r.grid.every((b, j) => i === j || Math.hypot(a.x - b.x, a.z - b.z) > 1.5) && Math.hypot(a.x - course.pts[0][0], a.z - course.pts[0][1]) > 1.2,
    ),
    "they line up apart from each other and from the player",
  );
  check(
    times.every((t) => t > 0),
    "every villager reaches the finish",
  );
  check(Math.min(...times) > ideal, "a player who tucks all the way beats the fastest villager");
  check(times[0] < times[1] && times[0] < times[2] && Math.max(...times) === times[3], "the fast one wins and the slow one is last when nobody falls");
  check(times[3] > ideal * 1.3, "the slow one leaves room for a beginner");
  check(r.c.said.includes(r.field[0].who.done) && r.left === 0, "a finisher says a line and skis on as an ordinary skier");
}

{
  const course = pick(600);
  const tidy = race(course, 3);
  const fallen = race(course, 3, { extra: (_, field) => field[0].racer.falls.push(150) });
  const who = tidy.field[0].who.name;
  check(fallen.times.get(who) > tidy.times.get(who) + 2, "a fall costs a villager seconds");
}

{
  const probe = new M.Skiers(world, 1);
  const bad = courses.filter((course) => {
    const r = race(course, 2, { lineUpOnly: true });
    const close = r.grid.some((a, i) => r.grid.some((b, j) => i < j && Math.hypot(a.x - b.x, a.z - b.z) < 1.5));
    const [x, z] = course.pts[0];
    const field = M.drawField(course.len).map((e) => e.racer);
    const refused = [-16, -8, 0, 8, 16].some((dx) => [-16, -8, 0, 8, 16].some((dz) => !probe.callRacers(course.id, field, x + dx, z + dz)));
    return refused || !r.called || r.gathered >= 25 || r.popped > 0 || close;
  });
  check(
    courses.length > 30 && bad.length === 0,
    `on every race course the villagers line up in time, unseen until then and apart${bad.map((c) => ` (not ${c.name})`).join("")}`,
  );
}

{
  let runs = 0;
  let appeared = 0;
  const late = [];
  for (const course of courses)
    for (const [dx, dz] of [
      [0, 24],
      [-17, -17],
      [17, -17],
    ])
      for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        runs++;
        const r = race(course, 1100 + dx + dz * 3, { lineUpOnly: true, dx, dz, turn });
        if (r.gathered >= 25) late.push(course.name);
        appeared += r.popped;
      }
  check(appeared === 0, "nor makes them appear in view");
  check(late.length < runs * 0.01, `standing aside and looking elsewhere does not make them late (${late.length} of ${runs}: ${[...new Set(late)]})`);
}

{
  const course = courses.find((c) => c.id === "piste1378406772");
  const late = [];
  let through = 0;
  for (let dx = -24; dx <= 24; dx += 8)
    for (let dz = -24; dz <= 24; dz += 8) {
      if (Math.hypot(dx, dz) > 25) continue;
      const r = race(course, 7 + dx * 50 + dz, { lineUpOnly: true, dx, dz });
      if (r.gathered >= 25) late.push(`${dx},${dz}`);
      through += r.through;
    }
  check(
    late.length === 0,
    `where a building stands beside the start they walk round it, wherever the player waits${late.map((l) => ` (late at ${l})`).join("")}`,
  );
  check(through === 0, "and through nothing on the way");
}

{
  const skiers = new M.Skiers(world, 1);
  const mid = [0, 0, 0, 0];
  let least = Infinity;
  let where = "";
  for (const course of courses) {
    const field = M.drawField(course.len).map((e) => e.racer);
    const [x, z] = course.pts[0];
    for (let dx = -25; dx <= 25; dx++)
      for (let dz = -25; dz <= 25; dz++) {
        if (Math.hypot(dx, dz) > 25) continue;
        const called = skiers.callRacers(course.id, field, x + dx, z + dz);
        skiers.at(skiers.runs[skiers.raceRun], skiers.raceLine, mid);
        for (const r of field) {
          const room = called ? Math.hypot(mid[0] - mid[3] * r.lane - x - dx, mid[1] + mid[2] * r.lane - z - dz) : 0;
          if (room < least) [least, where] = [room, course.name];
        }
      }
  }
  check(least > 1.5, `wherever the player stands near a start, no villager's place is there (${least.toFixed(1)} m at ${where})`);
}

{
  const course = pick(500);
  const [a, b] = course.pts;
  const c = context(a[0], a[1], Math.atan2(a[0] - b[0], a[1] - b[1]));
  const skiers = new M.Skiers(world, 4);
  const racers = () => skiers.skiers.filter((s) => s.active && s.racer);
  const call = () => {
    const field = drawAll(course, Math.random, false).map((e) => e.racer);
    skiers.callRacers(course.id, field, c.px, c.pz);
    return field;
  };
  const wait = (s) => {
    let step = 0;
    for (let t = 0; t < s; t += DT) {
      const before = racers().map((q) => [q, q.x, q.z]);
      skiers.update(c);
      for (const [q, x, z] of before) step = Math.max(step, Math.hypot(q.x - x, q.z - z));
    }
    return step;
  };
  const first = call();
  wait(1.5);
  const walking = racers().length;
  const second = call();
  const step = wait(30);
  check(
    walking > 0 && racers().length === 4 && racers().every((q) => second.includes(q.racer)),
    "a race called off and started again at once has only its own villagers",
  );
  check(second.every((r) => r.phase === "ready") && first.every((r) => r.phase !== "ready"), "and they all line up");
  check(step < 0.35, `they walk to their place without a jump (longest step ${step.toFixed(2)} m)`);
  const [quick, late] = [...second].sort((p, q) => p.skill.react - q.skill.react).filter((_, i) => i % 3 === 0);
  skiers.startRacers();
  wait((quick.skill.react + late.skill.react) / 2);
  check(quick.s > 0 && late.s === 0, "a quick starter is off before a slow one");
  for (const r of second) skiers.freeRacer(r);
  const third = call();
  for (const r of third) skiers.freeRacer(r);
  wait(5);
  check(racers().length === 0, "nobody walks in for a race that was called off");
}

{
  const seen = new Set();
  let ok = true;
  for (let i = 0; i < 200; i++) {
    const f = M.drawField(1000);
    ok &&= f.length === 4 && new Set(f.map((e) => e.who.name)).size === 4 && f.map((e) => e.who.speed).join() === "fast,mid,mid,slow";
    ok &&= f.every((e) => e.racer.falls.every((s, k, l) => s >= 60 && s <= 940 && (!k || s >= l[k - 1])));
    for (const e of f) seen.add(e.who.name);
  }
  check(ok, "a field is one fast, two middling and one slow villager, all different, with falls inside the course");
  check(seen.size === M.VILLAGERS.length, "every villager turns up sooner or later");
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
