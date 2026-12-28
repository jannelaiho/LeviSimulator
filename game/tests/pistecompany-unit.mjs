import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Skiers } from "./src/npc/skiers.ts";
export { SkiCourse } from "./src/npc/skiCourse.ts";
export { companyWanted, COMPANY_R, COMPANY_TAKEN_FROM_M } from "./src/npc/pisteCompany.ts";
export { slopeLife } from "./src/npc/common.ts";
export * from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const village = buildWorld(M).world;
const world = { ...village, liftNear: () => null, venueNear: () => null };
const FPS = 20;
const DT = 1 / FPS;
const STEP_M = 4;
const LONG_PISTE_M = 600;
const WAITS_S = 30;
const SKIS_S = 60;
const SKIS_V = 9;
const DOWN_FROM_TOP_M = 120;
const DRAWN_M = 760;
const HEAD_M = 1.9;
const NEAR_M = 100;
const NOON = 12;
const EVENING = 17.5;
/** A ski class comes all at once: a teacher and up to seven children. */
const CLASS_MOST = 8;
const CLASSES_SHARE = 0.25;
const FRIEND_BELOW_M = 260;
/** How far a skier put just outside a friend's ground has gone by the end of the frame, at most. */
const SKIED_ON_M = 10;
const SKI_AREA_M = 120;

const wanted = (difficulty, { share = 0.5, life = 1, crowd = 1, budget = 1 } = {}) => M.companyWanted(difficulty, share, life, crowd, budget);
ok(wanted("easy") > wanted("advanced"), `an easy piste has more skiers than a black one (${wanted("easy")} against ${wanted("advanced")})`);
ok(wanted("easy", { life: M.slopeLife(EVENING) }) < wanted("easy"), "fewer ski in the evening than at noon");
ok(
  wanted("advanced", { share: 0, life: M.slopeLife(EVENING), budget: 0.35 }) >= 2,
  "the quietest black piste still has two on an open evening, also on a slow device",
);
ok(wanted("easy", { life: M.slopeLife(22) }) === 0, "nobody is put on a piste at night");
ok(wanted("easy", { crowd: 0.15 }) < wanted("easy", { crowd: 1 }), "a blizzard empties the piste");
ok(wanted("easy", { budget: 0.35 }) < wanted("easy"), "a slow device gets fewer");

const camera = new M.PerspectiveCamera(60, 16 / 9, 0.3, 2000);
const frustum = new M.Frustum();
const matrix = new M.Matrix4();
const sphere = new M.Sphere(new M.Vector3(), 1);

const inView = (c, sk) => {
  if (Math.hypot(sk.x - c.cam.x, sk.y - c.cam.y, sk.z - c.cam.z) > DRAWN_M) return false;
  sphere.center.set(sk.x, sk.y + 1, sk.z);
  if (!frustum.intersectsSphere(sphere)) return false;
  const far = Math.hypot(sk.x - c.cam.x, sk.z - c.cam.z);
  for (let m = 2; m < far - 2; m += 2) {
    const t = m / far;
    if (world.heightAt(c.cam.x + (sk.x - c.cam.x) * t, c.cam.z + (sk.z - c.cam.z) * t) > c.cam.y + (sk.y + HEAD_M - c.cam.y) * t) return false;
  }
  return true;
};

const inClasses = (skiers) => skiers.skiers.filter((sk) => sk.active && (sk.leader || sk.role === "instructor")).length;

/** Somebody waits a while a little way down a piste and then skis on down it, looking where they go. */
const skiDown = (ri, { hour = NOON, seed = 5, budget = 1, prepare = () => {}, waits = WAITS_S, skis = SKIS_S, turned = 0, speed = SKIS_V } = {}) => {
  const skiers = new M.Skiers(world, seed);
  const { course, friends } = prepare(skiers) ?? {};
  let run = skiers.runLines[ri];
  let s = Math.min(DOWN_FROM_TOP_M, (run.n - 1) * STEP_M * 0.3);
  const c = {
    world,
    hour,
    time: 0,
    dt: 0,
    budget,
    fill: true,
    px: 0,
    py: 0,
    pz: 0,
    pyaw: 0,
    pmode: "walk",
    cam: new M.Vector3(),
    frustum,
    bodies: [],
    obstacles: [],
    batch: { add() {} },
    say() {},
  };
  const place = () => {
    const i = Math.min(run.n - 2, Math.floor(s / STEP_M));
    const f = Math.min(1, s / STEP_M - i);
    const dx = run.pts[i * 2 + 2] - run.pts[i * 2],
      dz = run.pts[i * 2 + 3] - run.pts[i * 2 + 1];
    const d = Math.hypot(dx, dz) || 1;
    c.px = run.pts[i * 2] + dx * f;
    c.pz = run.pts[i * 2 + 1] + dz * f;
    c.py = world.heightAt(c.px, c.pz);
    camera.position.set(c.px - (dx / d) * 7, c.py + 3.2, c.pz - (dz / d) * 7);
    camera.lookAt(c.px + (dx / d) * 10, world.heightAt(c.px + (dx / d) * 10, c.pz + (dz / d) * 10) + 1, c.pz + (dz / d) * 10);
    camera.rotateOnWorldAxis(camera.up, turned);
    camera.updateMatrixWorld(true);
    c.cam.copy(camera.position);
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  };
  const joinMine = skiers.joinMine;
  let joined = 0;
  let ceded = 0;
  const was = new Map();
  skiers.joinMine = (...given) => {
    const did = joinMine.apply(skiers, given);
    if (!did) return did;
    joined++;
    for (const sk of skiers.skiers) if (sk.active && was.get(sk) !== sk.look && friends?.(sk.x, sk.z)) ceded++;
    return did;
  };
  const r = { joined: 0, seconds: 0, alone: 0, appeared: 0, over: 0, most: 0, met: new Set(), onCourse: 0, ceded: 0, taken: 0, course };
  place();
  skiers.update(c);
  for (const sk of skiers.skiers) if (sk.active) was.set(sk, sk.look);
  c.fill = false;
  c.dt = DT;
  for (let f = 0; f < (waits + skis) * FPS; f++) {
    c.time += DT;
    if (f >= waits * FPS) {
      c.pmode = "ski";
      s += speed * DT;
      if (s >= (run.n - 1) * STEP_M - 0.01) {
        if (!run.next.length) break;
        s = run.next[1] * STEP_M;
        run = skiers.lines[run.next[0]];
      }
      place();
    }
    const far = new Map();
    for (const sk of skiers.skiers) if (sk.active) far.set(sk, Math.hypot(sk.x - c.px, sk.z - c.pz));
    const before = skiers.activeCount;
    const pupils = inClasses(skiers);
    skiers.update(c);
    const most = skiers.targetCount(c, M.slopeLife(hour)) * CLASSES_SHARE + CLASS_MOST;
    if (inClasses(skiers) > pupils && inClasses(skiers) > most) r.crowded = true;
    if (skiers.activeCount > before && skiers.activeCount > skiers.targetCount(c, M.slopeLife(hour)) + CLASS_MOST) r.over++;
    let nearest = Infinity;
    for (const sk of skiers.skiers) {
      if (!sk.active) {
        was.delete(sk);
        continue;
      }
      if (was.get(sk) !== sk.look) {
        if (inView(c, sk)) r.appeared++;
        if (r.course?.inside(sk.x, sk.z, 0)) r.onCourse++;
        if (far.has(sk)) r.taken++;
      }
      was.set(sk, sk.look);
      const d = Math.hypot(sk.x - c.px, sk.z - c.pz);
      nearest = Math.min(nearest, d);
      if (d < 25) r.met.add(sk.look);
    }
    r.most = Math.max(r.most, skiers.activeCount);
    if (f % FPS === 0 && f >= waits * FPS) {
      r.seconds++;
      if (nearest > NEAR_M) r.alone++;
    }
  }
  r.joined = joined;
  r.ceded = ceded;
  return r;
};

const probe = new M.Skiers(world, 1);
const long = probe.runLines.map((run, i) => ({ i, id: run.id, m: (run.n - 1) * STEP_M })).filter((r) => r.m >= LONG_PISTE_M);
const name = new Map(village.features.pistes.map((p) => [p.id, p.ref || p.name || p.id]));
for (const [hour, when, aloneMost, budget] of [
  [NOON, "at noon", 0.35, 1],
  [EVENING, "in the evening", 0.5, 1],
  [EVENING, "in the evening on a slow device", 0.8, 0.35],
]) {
  const runs = long.map((p) => ({ ...p, ...skiDown(p.i, { hour, seed: 5 + p.i, budget }) }));
  const average = runs.reduce((n, r) => n + r.alone / r.seconds, 0) / runs.length;
  ok(average <= aloneMost / 2, `${when} a skier is alone little of the time (${Math.round(average * 100)}%)`);
  ok(
    runs.every((r) => !r.crowded),
    `${when} no ski class comes while classes are a quarter of the skiers`,
  );
  const empty = runs.filter((r) => r.alone / r.seconds > aloneMost);
  const unmet = runs.filter((r) => r.met.size === 0);
  ok(
    empty.length === 0,
    `${when} nobody skis a long piste alone: on each of the ${runs.length} somebody is within ${NEAR_M} m for ${Math.round((1 - aloneMost) * 100)}% of a minute or more (${empty.map((r) => `${name.get(r.id)} ${Math.round((r.alone / r.seconds) * 100)}% alone`).join(", ") || "none alone"})`,
  );
  ok(unmet.length <= runs.length * 0.15, `${when} somebody passes close by on nearly every long piste (${unmet.length} of ${runs.length} without)`);
  const appeared = runs.reduce((n, r) => n + r.appeared, 0);
  ok(appeared === 0, `${when} nobody appears where the player looks (${appeared})`);
  ok(
    runs.every((r) => r.over === 0),
    `${when} there are no more skiers on the fell than before (${Math.max(...runs.map((r) => r.most))} at most)`,
  );
}

const longest = long.sort((a, b) => b.m - a.m)[0];
const run = probe.runLines[longest.i];
const beside = (from, to, left) => {
  const out = [];
  for (let i = Math.floor(run.n * from); i < run.n * to; i += 5)
    out.push([run.pts[i * 2] - run.dirs[i * 2 + 1] * left, run.pts[i * 2 + 1] + run.dirs[i * 2] * left]);
  return out;
};
const COURSE_HALF_M = 25;
const onCourse = (shut) => ({
  waits: 60,
  prepare: (skiers) => {
    const course = new M.SkiCourse(beside(0.05, 0.7, 0), COURSE_HALF_M, { pts: beside(0.02, 0.75, COURSE_HALF_M + 12), rejoins: true }, null);
    skiers.addCourse(course);
    course.closed = shut;
    return { course };
  },
});
const closed = skiDown(longest.i, onCourse(true));
const open = skiDown(longest.i, onCourse(false));
ok(
  closed.onCourse === 0 && open.onCourse > 0,
  `nobody is put on a closed course to keep the player company (${closed.onCourse}; ${open.onCourse} while it is open)`,
);

const friend = skiDown(longest.i, {
  prepare: (skiers) => {
    const k = Math.round((DOWN_FROM_TOP_M + FRIEND_BELOW_M) / STEP_M);
    const [x, z] = [run.pts[k * 2], run.pts[k * 2 + 1]];
    skiers.suppress = (sx, sz) => Math.hypot(sx - x, sz - z) < SKI_AREA_M;
    return { friends: (sx, sz) => Math.hypot(sx - x, sz - z) < SKI_AREA_M - SKIED_ON_M };
  },
});
ok(friend.joined > 0 && friend.ceded === 0, `nobody of mine is put where a friend's game keeps the skiers (${friend.ceded} of ${friend.joined})`);

const withFriend = skiDown(longest.i, {
  prepare: (skiers) => {
    skiers.suppress = (sx, sz) => Math.hypot(sx - skiers.lastPx, sz - skiers.lastPz) < SKI_AREA_M;
  },
});
const alone = skiDown(longest.i);
ok(
  withFriend.joined === 0 && alone.joined > 0,
  `beside a friend whose game keeps the skiers, mine adds none of its own (${withFriend.joined}; ${alone.joined} alone)`,
);

let waiting = 0;
let unsent = 0;
skiDown(longest.i, {
  prepare: (skiers) => {
    const update = skiers.update;
    skiers.update = (c) => {
      update.call(skiers, c);
      const shared = new Set();
      skiers.shareable((sk) => shared.add(sk));
      for (const sk of skiers.skiers) {
        if (!sk.active || sk.keen === 0 || sk.v > 0) continue;
        waiting++;
        if (!shared.has(sk)) unsent++;
      }
    };
  },
});
ok(waiting > 0 && unsent === 0, `one who waits for the player is sent to friends too, so nobody appears beside them (${unsent} of ${waiting} frames left out)`);

const turns = [-1.5, -1.1, -0.8, 0.8, 1.1, 1.5].flatMap((turned) => long.slice(0, 5).map((p) => skiDown(p.i, { turned, waits: 0 })));
ok(
  turns.every((r) => r.appeared === 0) && turns.some((r) => r.joined > 0),
  `nor where a player looks who turns the camera aside (${turns.reduce((n, r) => n + r.appeared, 0)} of ${turns.reduce((n, r) => n + r.joined, 0)})`,
);

const waited = new Map();
const cameIn = new Set();
let trailing = 0;
skiDown(longest.i, {
  skis: 2 * SKIS_S,
  prepare: (skiers) => {
    const update = skiers.update;
    skiers.update = (c) => {
      update.call(skiers, c);
      for (const sk of skiers.skiers) {
        if (sk.active && Math.abs(sk.base) > 10 && !waited.has(sk.look)) waited.set(sk.look, sk);
      }
      for (const [look, sk] of waited) if (sk.look === look && sk.active && Math.abs(sk.base) <= 6) cameIn.add(look);
    };
  },
});
ok(cameIn.size > 0, `one who waited at the side comes back in to the middle (${cameIn.size} of ${waited.size} by the end)`);

skiDown(longest.i, {
  speed: 22,
  prepare: (skiers) => {
    const update = skiers.update;
    skiers.update = (c) => {
      update.call(skiers, c);
      trailing = Math.max(trailing, skiers.skiers.filter((sk) => sk.active && sk.keen > 0).length);
    };
  },
});
ok(trailing === 0, `nobody is sent after a player too fast to be passed (${trailing} at most)`);

let sped = 0;
let left = 0;
skiDown(longest.i, {
  prepare: (skiers) => {
    const update = skiers.update;
    skiers.update = (c) => {
      update.call(skiers, c);
      const passers = skiers.skiers.filter((sk) => sk.active && sk.keen > 0 && sk.vTarget > sk.ownV);
      if (skiers.suppress) left += passers.length;
      sped += passers.length;
      if (passers.length) skiers.suppress = () => true;
    };
  },
});
ok(
  sped > 0 && left === 0,
  `one who came down fast to pass goes at their own speed again once the player is off the piste or beside a friend (${left} of ${sped})`,
);

const watched = skiDown(longest.i, {
  prepare: (skiers) => {
    skiers.friendSees = () => true;
  },
});
ok(watched.joined === 0, `nobody is put where a friend would see them appear (${watched.joined})`);

const filled = (seen) => {
  let n = 0;
  skiDown(longest.i, {
    prepare: (skiers) => {
      const spawn = skiers.spawn;
      skiers.friendSees = () => seen;
      skiers.spawn = (sk, c, initial) => {
        const came = spawn.call(skiers, sk, c, initial);
        if (came && !initial) n++;
        return came;
      };
    },
  });
  return n;
};
const [inSight, outOfSight] = [filled(true), filled(false)];
ok(inSight === 0 && outOfSight > 0, `nor is anybody of the rest of the fell (${inSight}; ${outOfSight} out of sight)`);

const crowded = skiDown(longest.i, {
  prepare: (skiers) => {
    skiers.friendsSkiers = () => 20;
  },
});
ok(crowded.joined === 0, `with a friend's skiers all around, mine adds none (${crowded.joined})`);

const sent = skiDown(longest.i, {
  prepare: (skiers) => {
    skiers.shown = () => true;
  },
});
const free = skiDown(longest.i);
ok(
  free.taken > 0 && sent.taken === 0,
  `a skier a friend is being shown is never taken away to make room (${sent.taken}; ${free.taken} when no friend is shown any)`,
);

if (bad) {
  console.log(`PISTE COMPANY FAILED: ${bad}`);
  process.exit(1);
}
console.log("PISTE COMPANY OK");
