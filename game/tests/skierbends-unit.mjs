import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Skiers } from "./src/npc/skiers.ts";
export { Vector3 } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { ...buildWorld(M).world, liftNear: () => null, venueNear: () => null };
const WATCHED_S = 60;
const SETTLE_S = 1;
const STEP_M = 4;
/** How much one step may differ from the one before it: a swing is less, a hop is more. */
const HOP_M = { 60: 0.5, 30: 1 };
const FAR_M = 2;
/** Somebody who keeps EDGE_M beside a run, without swinging, skis round a bend at about their own speed, not RUSH times as fast. */
const EDGE_M = 6;
const RUSH = 2;
const RUSHED_S = 0.5;

/** One skier alone comes down each run, and on down the next, with the player beside them. */
const watch = (index, fps, beside = 0) => {
  const DT = 1 / fps;
  const skiers = new M.Skiers(world, 100 + index);
  skiers.targetCount = () => 0;
  skiers.makeQueue = () => [];
  // a trunk that somebody meets shoves them aside, which is no fault of the bend
  skiers.avoid = skiers.resolve = () => {};
  const run = skiers.runLines[index];
  const [sk] = skiers.skiers;
  skiers.setup(sk, run.diff);
  Object.assign(sk, { active: true, run: index, s: STEP_M, x: run.pts[2], z: run.pts[3] });
  if (beside) Object.assign(sk, { amp: 0, base: beside / 0.4 });
  const c = {
    world,
    hour: 12,
    time: 0,
    dt: DT,
    budget: 0,
    cam: new M.Vector3(),
    frustum: { intersectsSphere: () => true },
    batch: { add: () => {} },
    bodies: [],
    say: () => {},
    pmode: "inside",
    px: 0,
    pz: 0,
  };
  const r = { id: run.id, hops: 0, rushed: 0, most: 0, seconds: 0, down: 0, wanted: 0, runs: new Set() };
  let last = null;
  for (let t = 0; t < WATCHED_S && sk.active && sk.out === 0; t += DT) {
    c.time = t;
    c.px = sk.x;
    c.pz = sk.z;
    c.cam.set(sk.x, sk.y + 5, sk.z);
    const { x, z, run: on, s } = sk;
    skiers.update(c);
    if (sk.out !== 0) break;
    const step = [sk.x - x, sk.z - z];
    r.runs.add(sk.run);
    if (last && t > SETTLE_S) {
      const hop = Math.hypot(step[0] - last[0], step[1] - last[1]);
      r.most = Math.max(r.most, hop);
      if (hop > HOP_M[fps]) r.hops++;
      if (Math.hypot(...step) > sk.v * DT * RUSH) r.rushed += DT;
      r.seconds += DT;
    }
    if (sk.run === on) {
      r.down += sk.s - s;
      r.wanted += sk.v * DT;
    }
    last = step;
  }
  return r;
};

const count = new M.Skiers(world, 1).runLines.length;
for (const fps of [60, 30]) {
  const seen = Array.from({ length: count }, (_, i) => watch(i, fps));
  const sum = (k) => seen.reduce((n, r) => n + r[k], 0);
  const worst = seen.reduce((a, b) => (b.most > a.most ? b : a));
  ok(seen.length > 90 && sum("seconds") > 1500, `${fps} pictures a second: ${count} runs, ${sum("seconds").toFixed(0)} s of skiing`);
  ok(seen.filter((r) => r.runs.size > 1).length > 10, "some go on down the next run");
  ok(sum("hops") < 3, `nobody hops where a run bends or goes over into the next (${sum("hops")} steps over ${HOP_M[fps]} m)`);
  ok(worst.most < FAR_M, `and no step is out of line by ${FAR_M} m (${worst.most.toFixed(2)} m at most, ${worst.id})`);
  ok(Math.abs(sum("down") - sum("wanted")) < sum("wanted") * 0.01, "they get down as fast as they ski");
}

{
  const seen = [EDGE_M, -EDGE_M].flatMap((beside) => Array.from({ length: count }, (_, i) => watch(i, 30, beside)));
  const rushed = seen.reduce((n, r) => n + r.rushed, 0);
  ok(rushed < RUSHED_S, `nobody at the edge of a run is flung round a bend (${rushed.toFixed(1)} s of ${seen.reduce((n, r) => n + r.seconds, 0).toFixed(0)})`);
}
{
  const DT = 1 / 60;
  const skiers = new M.Skiers(world, 5);
  skiers.targetCount = () => 0;
  skiers.makeQueue = () => [];
  skiers.avoid = skiers.resolve = () => {};
  const [run] = skiers.runLines;
  const [from] = skiers.skiers;
  const cam = new M.Vector3();
  const c = {
    world,
    hour: 12,
    time: 0,
    dt: DT,
    budget: 0,
    cam,
    frustum: { intersectsSphere: () => true },
    bodies: [],
    say: () => {},
    pmode: "inside",
    px: 0,
    pz: 0,
  };
  let most = 0,
    taken = 0;
  for (let i = 5; i < run.n - 15; i += 3) {
    const [x, z] = [run.pts[i * 2], run.pts[i * 2 + 1]];
    const yaw = Math.atan2(x - run.pts[i * 2 + 2], z - run.pts[i * 2 + 3]);
    const copy = {
      x: x + Math.cos(yaw) * 6,
      z: z - Math.sin(yaw) * 6,
      yaw,
      v: 8,
      look: from.look,
      board: false,
      plough: false,
      patrol: false,
      akja: false,
      down: false,
      offLift: false,
    };
    const sk = skiers.adopt(copy);
    if (!sk) continue;
    taken++;
    Object.assign(c, { px: sk.x, pz: sk.z });
    cam.set(sk.x, sk.y + 5, sk.z);
    skiers.update(c);
    most = Math.max(most, Math.hypot(sk.x - copy.x, sk.z - copy.z));
    skiers.release(sk);
  }
  ok(
    taken > 10 && most < 0.5,
    `a skier taken over from a friend goes on from where the friend saw them (${taken} taken, ${most.toFixed(2)} m in the first step at most)`,
  );
}

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
