import { build } from "./helpers/build.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `
      export * from "./src/snowball/fight.ts";
      export { inFort, wayRound } from "./src/snowball/fighterWalk.ts";
      export { BD, BW, Forts } from "./src/snowball/forts.ts";
      export { collideDyn } from "./src/world/thinSolids.ts";
      export { Scene, Vector3 } from "three";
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
installBrowserStubs();
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0, collide: (p, r) => M.collideDyn(p, r), pisteAt: () => null, isOnRoad: () => false, features: { lifts: [], buildings: [] } };
const places = { square: [0, 0], sculptures: [], santa: [500, 500], hotels: [], torch: { base: [300, 300] } };
let now = 1_700_000_000_000;
const thrown = [];
const fight = new M.Fight({
  world,
  places,
  forts: {},
  npcs: { say: noop },
  now: () => now,
  selfId: () => 1,
  online: () => true,
  nick: String,
  send: () => true,
  npcThrow: (_m, slot, x, _y, z) => thrown.push({ slot, x, z }),
  me: () => null,
  near: () => true,
  other: () => null,
  say: noop,
});
const DT = 1 / 30;
const spot = fight.spots[0];
const forts = new M.Forts(new M.Scene(), world);
forts.build(spot);
forts.update(DT, spot.x, spot.z);
const at = new M.Vector3();
const inBlocks = (p, r) => M.collideDyn(at.set(p.x, 0, p.z), r);
ok(inBlocks({ x: forts.blocks[8].x, z: forts.blocks[8].z }, 0.2), "a fort is solid");
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const c = {
  world,
  time: 0,
  dt: DT,
  px: spot.x + spot.az * 5,
  pz: spot.z - spot.ax * 5,
  cam: { x: spot.x + spot.az * 9, y: 2, z: spot.z - spot.ax * 9 },
  frustum: { intersectsSphere: () => true },
  bodies: [],
  batch: { add: noop },
};
const frame = () => {
  now += DT * 1000;
  c.time += DT;
  c.bodies.length = 0;
  fight.update(DT);
  fight.draw(c);
};

for (const seed of [3, 11, 42]) {
  const m = fight.ensure(0, now + M.GATHER_S * 1000, seed, M.ROUNDS, M.ROUND_S, true);
  const secs = M.GATHER_S + M.ROUNDS * M.ROUND_S + M.BREAK_S + M.RESULT_S - 1;
  let [walls, pairs, steps, fastest, onPlayer, thrownAway, longest] = [0, 0, 0, 0, 0, 0, 0];
  const touching = new Map();
  let was = null;
  let late = 0;
  const away = m.bodies.map(() => 0);
  for (let t = 0; t < secs; t += DT) {
    thrown.length = 0;
    const before = m.bodies.map((b) => ({ x: b.x, z: b.z }));
    frame();
    for (const b of thrown) if (far(b, before[b.slot]) > 0.3) thrownAway++;
    steps += m.bodies.length;
    for (const b of m.bodies) if (inBlocks(b, 0.2)) walls++;
    for (const b of m.bodies) if (far(b, { x: c.px, z: c.pz }) < 0.45) onPlayer++;
    m.bodies.forEach((b, i) => {
      for (let j = 0; j < i; j++) {
        const key = i * 100 + j;
        const n = far(b, m.bodies[j]) < 0.4 ? (touching.get(key) ?? 0) + 1 : 0;
        touching.set(key, n);
        if (n) pairs++;
        longest = Math.max(longest, n);
      }
      if (was) fastest = Math.max(fastest, far(b, was[i]) / DT);
    });
    was = m.bodies.map((b) => ({ x: b.x, z: b.z }));
    const pos = [0, 0];
    m.bodies.forEach((b, i) => {
      const { walking, seg } = fight.planPos(m, i, now, pos);
      away[i] = seg && !walking && !fight.isOut(m, `n${i}`, now) && Math.hypot(b.x - pos[0], b.z - pos[1]) > 1.1 ? away[i] + DT : 0;
      late = Math.max(late, away[i]);
    });
  }
  ok(walls === 0, `seed ${seed}: nobody walks through a fort (${walls} of ${steps} steps)`);
  ok(pairs < steps * 0.001 && longest <= 6, `nor stands in somebody else (${pairs} steps, at most ${longest} in a row)`);
  ok(onPlayer === 0, `nor in the player (${onPlayer})`);
  ok(fastest < 8, `nobody jumps (${fastest.toFixed(1)} m/s at most)`);
  ok(thrownAway === 0, "balls come from the hands that throw them");
  ok(late < 4, `everybody gets to where the plan has them (${late.toFixed(1)} s late at most)`);
  let gone = 0;
  for (let t = 0; t < 12; t += DT) {
    frame();
    for (const { a } of fight.leavers) if (inBlocks(a, 0.2)) gone++;
  }
  ok(fight.leavers.length === m.bodies.length && gone === 0, `they leave round the forts (${gone})`);
  fight.leavers.length = 0;
}

/** Fighters at the start of the first round who are not on their own side of the arena. */
function outside(m) {
  return m.walkers.filter((a) => {
    const u = (a.x - spot.x) * spot.ax + (a.z - spot.z) * spot.az;
    const w = (a.z - spot.z) * spot.ax - (a.x - spot.x) * spot.az;
    return !(Math.abs(u) < 18 && Math.abs(w) < 8);
  }).length;
}
const camAt = (d) => Object.assign(c.cam, { x: spot.x + spot.az * d, z: spot.z - spot.ax * d });
const cases = {
  "after a hidden tab": { hiddenAt: 4 },
  "seen late": { seenAt: 5 },
  "watched from 40 m": { cam: 40 },
  "with a house in the way": { house: true },
};
const collide = world.collide;
for (const [name, { hiddenAt = -1, seenAt = 0, cam = 9, house }] of Object.entries(cases)) {
  camAt(cam);
  if (house)
    world.collide = (p, r) =>
      collide(p, r) ||
      (Math.abs((p.x - spot.x) * spot.az - (p.z - spot.z) * spot.ax - 14) < 1 + r && Math.abs((p.x - spot.x) * spot.ax + (p.z - spot.z) * spot.az) < 40);
  const m = fight.ensure(0, now + M.GATHER_S * 1000, 7, M.ROUNDS, M.ROUND_S, true);
  now += seenAt * 1000;
  for (let t = seenAt; t < M.GATHER_S + 0.1; t += DT) {
    if (Math.abs(t - hiddenAt) < DT / 2) {
      now += 2000;
      t += 2;
    }
    frame();
  }
  ok(outside(m) === 0, `${name}: everybody is in the arena when the round starts (${outside(m)} are not)`);
  let jumps = 0;
  for (let t = 0; t < 8; t += DT) {
    const was = m.bodies.map((b) => ({ x: b.x, z: b.z }));
    if (Math.abs(t - 4) < DT / 2) {
      now += 2000;
      frame();
      const pos = [0, 0];
      m.bodies.forEach((b, i) => {
        const { seg } = fight.planPos(m, i, now, pos);
        if (seg && Math.hypot(b.x - seg.x, b.z - seg.z) > 1.1) jumps++;
      });
    } else {
      frame();
      if (m.bodies.some((b, i) => far(b, was[i]) > 0.3)) jumps++;
    }
  }
  ok(jumps === 0, `${name}: nobody jumps away, and whoever was not drawn is where the plan has them (${jumps})`);
  world.collide = collide;
  fight.matches.clear();
}

let put = 0;
const starts = 40;
for (let k = 0; k < starts; k++) {
  const turn = (k / starts) * 2 * Math.PI;
  const d = 8 + (k % 5) * 3;
  Object.assign(c.cam, { x: spot.x + Math.sin(turn) * d, z: spot.z + Math.cos(turn) * d });
  const m = fight.ensure(0, now + M.GATHER_S * 1000, 100 + k, M.ROUNDS, M.ROUND_S, true);
  let was = null;
  for (let t = 0; t < M.GATHER_S + 0.5; t += DT) {
    frame();
    if (was) m.bodies.forEach((b, i) => far(b, was[i]) > 1 && put++);
    was = m.bodies.map((b) => ({ x: b.x, z: b.z }));
  }
  fight.matches.clear();
}

let circling = 0;
let through = 0;
let tree = null;
world.collide = (p, r) => collide(p, r) || (!!tree && Math.hypot(p.x - tree.x, p.z - tree.z) < 0.3 + r);
for (let k = 0; k < starts; k++) {
  const turn = (k / starts) * 2 * Math.PI;
  Object.assign(c.cam, { x: spot.x + Math.sin(turn) * 12, z: spot.z + Math.cos(turn) * 12 });
  const m = fight.ensure(0, now + M.GATHER_S * 1000, 300 + k, M.ROUNDS, M.ROUND_S, true);
  tree = null;
  let turned = 0;
  let was = null;
  for (let t = 0; t < M.GATHER_S - 0.1; t += DT) {
    if (t < DT) fight.join(m);
    frame();
    const a = m.walkers[5];
    if (t > 0.2 && !tree) {
      const l = Math.hypot(a.x - a.toX, a.z - a.toZ);
      tree = { x: a.toX + ((a.x - a.toX) / l) * 2.5, z: a.toZ + ((a.z - a.toZ) / l) * 2.5 };
    }
    if (tree && Math.hypot(a.x - tree.x, a.z - tree.z) < 0.35) through++;
    const yaw = m.bodies[5].yaw;
    if (was !== null && Math.hypot(a.toX - a.x, a.toZ - a.z) < 7) turned += Math.atan2(Math.sin(yaw - was), Math.cos(yaw - was));
    was = yaw;
  }
  if (Math.abs(turned) > 2 * Math.PI) circling++;
  fight.matches.clear();
  fight.joined = 0;
}
ok(circling === 0, `whoever gave a player their place walks straight to where they wait (${circling} go in circles)`);
ok(through === 0, `and round a tree before it (${through} steps through it)`);
ok(put <= 2, `those who walk in are in time on open ground (${put} of ${starts * 12} are put in their place at the start)`);
process.exit(bad ? 1 : 0);
