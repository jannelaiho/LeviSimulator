import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const DIR = "../places/levi/content/streetlife";
const M = await bundleWorld(`
export { SCENES, BAND, walks } from "${DIR}/scenes.ts";
export { stepAt, newStep } from "${DIR}/walk.ts";
export { PARTS, ROUND, EIGHTH_S, eighthsAt, begins } from "${DIR}/tune.ts";
export { fishWidth } from "${DIR}/poses.ts";
export { StreetLife } from "${DIR}/streetlife.feature.ts";
export { audio } from "./src/audio/index.ts";
export { Scene } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const STREETS =
  "Kätkäntie,Kätkänraitti,Kätkänlenkki,Kelorakka,Sieppuratie,Nuottitie,Sävelpolku,Sointutie,Rikinänmukka,Mäkitalontie,Ylä-Levin tie,Immeltie,Valaistu kuntorata,Levin portaat,Konttisentie,Konttisenkuja";
const { q, f, meta, world } = await readVillage();
const scenes = Object.entries(M.SCENES);
ok(
  scenes
    .map(([, s]) => s.street)
    .sort()
    .join() === STREETS.split(",").sort().join(),
  "every quiet street has one scene",
);

const wayTo = (street, x, z) => {
  let best = { d: Infinity };
  for (const r of f.roads)
    if (r.name === street)
      for (let i = 1; i < r.points.length; i++) {
        const [ax, az] = r.points[i - 1];
        const [bx, bz] = r.points[i];
        const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
        const px = ax + (bx - ax) * k;
        const pz = az + (bz - az) * k;
        const d = Math.hypot(px - x, pz - z);
        if (d < best.d) best = { d, px, pz };
      }
  return best;
};
/** nobody gets closer to the edge of the map than this */
const EDGE_M = 25;
const wrong = [];
for (const [id, s] of scenes) {
  if (M.walks(s)) continue;
  const [x, z] = s.at;
  const at = ([lx, lz]) => [x + lx * Math.cos(s.yaw) + lz * Math.sin(s.yaw), z - lx * Math.sin(s.yaw) + lz * Math.cos(s.yaw)];
  if (Math.max(Math.abs(x), Math.abs(z)) > meta.size / 2 - EDGE_M - 5) wrong.push(`${id} is where nobody can walk, at the edge of the map`);
  const road = wayTo(s.street, x, z);
  if (road.d > 15) wrong.push(`${id} is ${road.d.toFixed(0)} m from its street`);
  const facing = (-Math.sin(s.yaw) * (road.px - x) - Math.cos(s.yaw) * (road.pz - z)) / road.d;
  if (facing < 0.85) wrong.push(`${id} turns away from its street, which is at yaw ${Math.atan2(x - road.px, z - road.pz).toFixed(2)}`);
  const spots = [...s.people.map((p) => [...p.at, 0.3]), ...(s.solid ?? [])];
  for (const [lx, lz, r] of spots) {
    const [px, pz] = at([lx, lz]);
    if (q.isOnRoad(px, pz) || q.isOnPath(px, pz)) wrong.push(`${id}: ${lx}, ${lz} is on a road or path`);
    if (q.obstacleNear(px, pz, r)) wrong.push(`${id}: ${lx}, ${lz} is in something`);
    if (q.pisteAt(px, pz)) wrong.push(`${id}: ${lx}, ${lz} is on a ski run`);
  }
}
ok(!wrong.length, `each stands beside its own street, faces it and is in nobody's way${wrong.map((w) => `\n     ${w}`).join("")}`);

for (const [id, s] of scenes.filter(([, s]) => M.walks(s))) {
  const road = f.roads.find((r) => r.name === s.street);
  const long = road.points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - road.points[i][0], p[1] - road.points[i][1]), 0);
  const round = (s.to - s.from) * (1 / s.out + 1 / s.back) + 2 * s.rest;
  let jump = 0;
  let turn = 0;
  let last = null;
  for (let t = 0; t < round * 2; t += 0.05) {
    const now = { ...M.stepAt(s, t, M.newStep()) };
    if (last) {
      jump = Math.max(jump, Math.hypot(now.along - last.along, now.side - last.side));
      turn = Math.max(turn, Math.abs(Math.sin((now.turn - last.turn) / 2)));
    }
    last = now;
  }
  ok(s.to < long && jump < 0.1 && turn < 0.06, `${id} goes round on the street without a leap or a sudden turn (${jump.toFixed(3)} m, ${turn.toFixed(3)})`);
}

const parts = M.BAND.map((id) => M.PARTS[id]);
ok(
  parts.every((p) => p.notes.every(([at]) => at >= 0 && at < M.ROUND - 7)),
  "every tune leaves a bar of silence at the end of the round",
);
const count = (p, together, step) => {
  let n = 0;
  let from = M.eighthsAt(5000, p, together);
  const end = 5000 + (M.ROUND * 2 * M.EIGHTH_S) / (together ? 1 : p.tempo);
  for (let t = 5000 + step; t < end + 1e-6; t += step) {
    const to = M.eighthsAt(Math.min(t, end), p, together);
    n += p.notes.filter(([at]) => M.begins(at, from, to)).length;
    from = to;
  }
  return n;
};
ok(
  parts.every((p) => [1 / 60, 0.11].every((step) => [true, false].every((t) => Math.abs(count(p, t, step) - p.notes.length * 2) <= 3))),
  "each note is played once a round at any frame rate",
);
ok(
  new Set(parts.map((p) => M.eighthsAt(777, p, true))).size === 1 && new Set(parts.map((p) => M.eighthsAt(777, p, false))).size === 3,
  "together they keep one time, apart three",
);

const widths = [0, 1, 2, 3, 9].map((asked) => M.fishWidth({ since: 5, asked, beat: 0 }));
ok(
  widths.every((w, i) => !i || w >= widths[i - 1]) && widths[3] > widths[0] * 3 && M.fishWidth({ since: 60, asked: 3, beat: 0 }) === widths[0],
  "the fish grows each time, and shrinks when nobody asks",
);

const said = [];
const played = [];
M.audio.playOutdoors = (name) => played.push(name);
const state = { time: 1440 + 14.5 * 60, interior: null, player: { x: 0, z: 0, mode: "walk" }, stats: { fun: 0 } };
const ctx = {
  scene: new M.Scene(),
  world: { ...world, features: f },
  npcs: { extras: [], bubbles: { say: (text, _at, o) => said.push(`${o.who}: ${text}`) } },
  avatar: { headAt: (v) => v.set(state.player.x, 195, state.player.z) },
  state: () => state,
};
const life = new M.StreetLife(ctx);
const c = {
  dt: 0.1,
  time: 0,
  fill: true,
  outOfView: false,
  world: ctx.world,
  bodies: [],
  cam: { x: 0, y: 200, z: 0 },
  frustum: { intersectsSphere: () => true },
  batch: { sinkAt: null, add: () => {}, glow: { value: 0 } },
};
const run = (secs) => {
  for (let t = 0; t < secs; t += c.dt) {
    state.time += c.dt * 0.5;
    c.time += c.dt;
    c.bodies.length = 0;
    c.px = state.player.x;
    c.pz = state.player.z;
    c.cam.x = c.px;
    c.cam.z = c.pz + 2;
    for (const draw of ctx.npcs.extras) draw(c);
    life.update({ dt: c.dt, state });
  }
};
const goTo = (id) => {
  const g = life.stages.find((s) => s.id === id);
  c.fill = true;
  run(0.2);
  state.player.x = g.x;
  state.player.z = g.z + 1;
  run(0.2);
  c.fill = false;
  return g;
};
const silent = [];
for (const [id, s] of scenes) {
  const g = goTo(id);
  const fun = state.stats.fun;
  const heard = said.length;
  const label = life.nearest(state)?.scene.ask;
  const right = g.on && label === s.ask && life.ask(state);
  const waits = life.nearest(state) === null && life.resting(state);
  run(s.answers[0].length * 2.3);
  const answer = said.length >= heard + s.answers[0].length;
  if (!(right && waits && answer && state.stats.fun >= fun + 4)) silent.push(id);
}
{
  const before = state.time;
  run(12);
  const g = goTo("nuottitie");
  const free = !life.resting(state);
  life.ask(state);
  state.player.pee = {};
  const peeing = life.resting(state);
  state.player.pee = null;
  state.player.x += 6;
  ok(free && !peeing && !life.resting(state) && g.on, "E is quiet only beside them, only after a question, and never for one who has to zip up");
  state.player.x -= 6;
  run(12);
  ok(!life.resting(state) && life.nearest(state) === g, "and they can be asked again");
  state.time = before;
}
ok(!silent.length, `each one answers when asked, and cheers you up the first time (${silent.join() || "all"})`);
ok(
  said.filter((t) => t.includes("one polka")).length === 1 && life.stages.filter((g) => g.player).every((g) => g.cue.asked),
  "the band is together again once all three have been asked",
);
ok(played.includes("bandNote") && played.includes("saw"), "the band and the saw are heard");

const afternoon = state.time;
const thrown = [];
for (const [id] of scenes) {
  state.time = afternoon;
  const g = goTo(id);
  if (!g.on) thrown.push(`${id} is not there`);
  for (let side = 0; side < 8; side++)
    for (let m = 88; m < 93; m += 0.25) {
      state.player.x = g.x + Math.cos((side * Math.PI) / 4) * m;
      state.player.z = g.z + Math.sin((side * Math.PI) / 4) * m;
      try {
        run(c.dt / 2);
      } catch (e) {
        thrown.push(`${id} at ${m} m: ${e.message}`);
      }
    }
}
ok(
  !thrown.length,
  `what they hold comes and goes with the distance from every side${thrown
    .slice(0, 5)
    .map((t) => `\n     ${t}`)
    .join("")}`,
);

state.time = afternoon;
const carry = life.actors.onDrawn;
for (const id of ["portaat", "ylalevintie"]) {
  const g = goTo(id);
  const hips = [];
  let walked = 0;
  life.actors.onDrawn = (key, a, pose, ...rest) => {
    if (key.startsWith(id)) hips.push(pose.hipL);
    carry(key, a, pose, ...rest);
  };
  for (let i = 0; i < 40; i++) {
    const { x, z } = g;
    run(c.dt / 2);
    walked += Math.hypot(g.x - x, g.z - z);
  }
  ok(walked > 1 && Math.max(...hips) - Math.min(...hips) > 0.4, `${id} moves the legs while walking`);
}
life.actors.onDrawn = carry;

const fun = state.stats.fun;
const g = goTo("immeltie");
run(5);
ok(life.ask(state) && state.stats.fun === fun, "a second time does not cheer you up again");
const solidAt = (s) => M.collideDyn({ x: s.x + 1.25 * Math.cos(s.yaw), z: s.z - 1.25 * Math.sin(s.yaw) }, 0.3);
ok(solidAt(g), "the sled stops who walks into it");
state.time = 1440 * 2 + 22 * 60;
run(1);
ok(g.on, "nobody vanishes while you look, though it is late");
c.frustum.intersectsSphere = () => false;
run(1);
ok(life.stages.every((s) => !s.on) && !solidAt(g) && life.nearest(state) === null, "once you look away they have gone home, with their things");
life.dispose();
ok(!ctx.npcs.extras.length && ctx.scene.children.length === 0, "and nothing is left behind");
process.exit(bad ? 1 : 0);
