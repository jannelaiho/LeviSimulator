import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { newPose } from "./src/npc/rig.ts";`,
      `export { HIP_H, HIP_X, LEG, SHIN, THIGH } from "./src/npc/skeleton.ts";`,
      `export { moved } from "./src/npc/body/motion.ts";`,
      `export { FOOTFALL, footfall, gaitTrack, idlePose, locoPose, newGait, stepsAt, walkPose } from "./src/npc/anim.ts";`,
      `export { initSnowDepth, snowSinkAt, wadeAt } from "./src/fx/snowDepth.ts";`,
      `export { TiledMask } from "./src/world/tiledMask.ts";`,
      `export { astridePose, newGait as newDeerGait } from "./src/player/reindeerRidePose.ts";`,
      `export { benchPose, mushPose } from "../places/levi/content/tours/pose.ts"; export { REKI_GUEST, SLEIGH_GUEST } from "../places/levi/content/tours/dims.ts";`,
      `export { riderPose } from "./src/sledhill/pose.ts";`,
      `export { handPose } from "./src/hands/pose.ts";`,
      `export { newAct } from "./src/hands/timing.ts";`,
      `export { ankleOver, HEEL, SOLE, TOE } from "./src/npc/body/steps.ts";`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.url": '"file:///"' },
});
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {} }, location: { search: "", hash: "", href: "http://x/" } });
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const check = (ok, text) => {
  console.log(`${ok ? "ok" : "FAIL"} ${text}`);
  if (!ok) failed++;
};
const DT = 1 / 60;
const LOOK = () => ({ seed: 0.4, scale: 1, bulk: 1 });

/** Where the ankles are above the ground under the middle of the body, and how far ahead of it, from the angles alone. */
function ankles(p) {
  return ["L", "R"].map((s) => {
    const hip = p[`hip${s}`];
    const shin = hip - p[`knee${s}`];
    const ahead = M.THIGH * Math.sin(hip) + M.SHIN * Math.sin(shin);
    const down = M.THIGH * Math.cos(hip) + M.SHIN * Math.cos(shin);
    return { ahead, right: (s === "L" ? -1 : 1) * M.HIP_X, up: M.HIP_H - p.crouch - down };
  });
}

function walkOn(slopeAhead, slopeRight, speed, spotY = 0) {
  const flatLook = LOOK();
  const slopeLook = LOOK();
  const flat = new WeakMap();
  const tilted = new WeakMap();
  const groundAt = (x, z) => -z * slopeAhead + x * slopeRight;
  let worst = 0;
  let planted = 0;
  for (let i = 0; i < 240; i++) {
    const pose = speed ? M.walkPose(M.newPose(), i * 0.09, speed) : M.idlePose(M.newPose(), i * DT, 5, 0.3);
    const time = 10 + i * DT;
    const a = ankles(M.moved(flat, pose, flatLook, time).pose);
    const b = ankles(M.moved(tilted, { ...pose }, slopeLook, time, { groundAt, x: 0, y: spotY, z: 0, yaw: 0 }).pose);
    if (i < 60) continue;
    const low = Math.min(a[0].up, a[1].up);
    a.forEach((foot, n) => {
      if (foot.up > low + 0.02) return;
      planted++;
      worst = Math.max(worst, Math.abs(b[n].up - foot.up - (b[n].ahead * slopeAhead + b[n].right * slopeRight)));
    });
  }
  return { worst, planted };
}

/** Walks along a flight of stairs as the game does, the body on the slope through the middle of every step. */
function climb(up, dt = DT, scale = 1) {
  const flight = { x: 0, z: 0, ux: 0, uz: -1, half: 2, run: 24, foot: 0, rise: up ? 18 : -18, steps: 100 };
  const deep = flight.run / flight.steps;
  const look = { ...LOOK(), scale };
  const states = new WeakMap();
  const g = M.newGait();
  const off = [];
  const slid = [];
  let last = null;
  let hips = null;
  let jolt = 0;
  for (let i = 0; i < 6 / dt; i++) {
    const z = -2 - 2.4 * i * dt;
    const y = -z * (flight.rise / flight.run);
    const time = 10 + i * dt;
    M.gaitTrack(g, 0, z / scale, 0, dt, 0, 12, y / scale);
    const pose = M.locoPose(M.newPose(), g, time, 5, 0.3);
    const spot = { groundAt: () => 0, x: 0, y, z, yaw: 0, scale, flightAt: () => flight };
    const p = M.moved(states, pose, look, time, spot).pose;
    if (time < 11) continue;
    const height = y - p.crouch * scale;
    if (hips !== null) jolt = Math.max(jolt, Math.abs(height - hips) / dt);
    hips = height;
    const feet = ankles(p).map((a, n) => {
      const tilt = n ? p.footR : p.footL;
      return { at: -z + a.ahead * scale, sole: y + (a.up - (M.HIP_H - M.LEG) + M.SOLE - M.ankleOver(tilt)) * scale, tilt };
    });
    feet.forEach((f, n) => {
      const was = last?.[n];
      const stood = was && Math.abs(f.tilt) < 0.02 && Math.abs(was.tilt) < 0.02 && Math.abs(f.at - was.at) < 0.01 * (dt / DT);
      if (!stood) return;
      const step = Math.round((f.at + 0.062) / deep);
      off.push(Math.abs(f.sole - (step * flight.rise) / flight.steps));
      slid.push(Math.abs(f.at - was.at));
    });
    last = feet;
  }
  return { stood: off.length, off: Math.max(...off), slid: Math.max(...slid), jolt };
}
for (const [name, ...how] of [
  ["up stairs", true],
  ["down stairs", false],
  ["up stairs at 120 frames a second", true, 1 / 120],
  ["up stairs, a child", true, DT, 0.7],
]) {
  const { stood, off, slid, jolt } = climb(...how);
  check(
    stood > 40 && off < 0.03 && slid < 0.01,
    `${name}: feet that stand are on a step (worst ${(off * 100).toFixed(1)} cm of ${stood}, sliding ${(slid * 100).toFixed(1)} cm a frame)`,
  );
  check(jolt < 5.5, `${name}: the hips do not jolt (at most ${jolt.toFixed(1)} m/s up or down)`);
}

for (const [name, speed, yaw, scale, soft] of [
  ["a walk", 1.4, 0, 1, 0],
  ["a brisk walk", 2.4, 2, 1, 0],
  ["a run", 6, -1, 1, 0],
  ["a child's walk", 1.4, 0.5, 0.7, 0],
  ["a walk in deep snow", 2, 3, 1, 1],
]) {
  const g = M.newGait();
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  let steps = Number.NaN;
  let print = null;
  let worst = 0;
  let stood = 0;
  let early = 0;
  for (let i = 0; i < 300; i++) {
    const x = (fx * speed * i * DT) / scale;
    const z = (fz * speed * i * DT) / scale;
    M.gaitTrack(g, x, z, yaw, DT, soft, 12, 0);
    const now = M.stepsAt(g.phase);
    if (now !== steps && i > 60) {
      print = { ...M.footfall(g) };
      early = Math.max(early, g.phase / Math.PI - now);
    }
    steps = now;
    if (!print) continue;
    const p = M.locoPose(M.newPose(), g, 10 + i * DT, 5, 0.3);
    if (Math.abs(print.right ? p.footR : p.footL) > 0.02) continue;
    const foot = ankles(p)[print.right ? 1 : 0];
    if (foot.up > ankles(p)[print.right ? 0 : 1].up + 0.001) continue;
    stood++;
    const ahead = foot.ahead + (M.TOE - M.HEEL) / 2;
    const over = foot.right + (print.right ? 1 : -1) * 0.04 * M.LEG;
    worst = Math.max(worst, Math.hypot(x + fx * ahead - fz * over - print.x, z + fz * ahead + fx * over - print.z));
  }
  check(
    stood > 20 && worst < 0.06 && early < 0.35,
    `${name}: every print is under the foot that made it (worst ${(worst * 100).toFixed(1)} cm of ${stood}, at most ${early.toFixed(2)} of a step late)`,
  );
}

{
  const image = (v, stride) => ({ value: { image: { data: new Uint8Array(4 * stride).map((_, i) => v[i % stride]), width: 2 } } });
  const wild = {
    uniforms: { uLake: image([0], 1), uYard: image([0], 1) },
    pistesAndRoads: new M.TiledMask(
      new Uint8Array(16 * 16 * 4).map((_, i) => [128, 128, 0, 0][i % 4]),
      16,
    ),
    hf: { half: 100 },
  };
  M.initSnowDepth(wild, (x) => x > 10);
  check(M.snowSinkAt(0, 0) > 0.1 && M.wadeAt(0, 0) > 0.9, "people sink into deep snow and lift their feet out of it");
  check(M.snowSinkAt(20, 0) === 0 && M.wadeAt(20, 0) === 0, "nobody sinks into something built over it");
}

{
  const flight = { x: 0, z: 0, ux: 0, uz: -1, half: 2, run: 2.4, foot: 100, rise: 1.8, steps: 10 };
  const states = new WeakMap();
  const look = LOOK();
  const at = (i, x, y, z, on) =>
    M.moved(states, M.walkPose(M.newPose(), i * 0.09, 2.4), look, 10 + i * DT, { groundAt: () => 0, x, y, z, yaw: 0, flightAt: () => (on ? flight : null) })
      .pose;
  for (let i = 0; i < 30; i++) at(i, 0, 100.9, -1.2, true);
  let wildest = 0;
  for (let i = 30; i < 60; i++) {
    const p = at(i, 0, 0, 80, false);
    wildest = Math.max(wildest, Math.abs(p.hipL), Math.abs(p.hipR));
  }
  check(wildest < 1, `somebody moved from a flight to far below keeps their feet down (hips at most ${wildest.toFixed(2)} rad)`);
}

const LEGS = ["hipL", "hipR", "kneeL", "kneeR", "crouch", "footPitch"];
/** How much a side slope of `deg` moves the legs of somebody in this pose, in radians or metres. */
function bentBy(deg, pose) {
  const tan = Math.tan((deg * Math.PI) / 180);
  const legs = (groundAt) => {
    const states = new WeakMap();
    const look = LOOK();
    let p;
    for (let i = 0; i < 30; i++) p = M.moved(states, pose(), look, 10 + i * DT, { groundAt, x: 0, y: 0, z: 0, yaw: 0 }).pose;
    return LEGS.map((key) => p[key]);
  };
  const flat = legs(() => 0);
  return Math.max(...legs((x) => x * tan).map((v, i) => Math.abs(v - flat[i])));
}
const posed = (fill) => () => {
  const p = M.newPose();
  fill(p);
  return p;
};
const saddle = { x: 0, y: 1.41, z: -0.3 };
const astride = (sc) =>
  posed((p) =>
    M.astridePose(p, { sc, bulk: 1, ds: 1, x: 0, y: 0, z: 0, yaw: 0, fig: { saddle, pitch: 0, buckP: 0 }, gait: M.newDeerGait(), time: 1, seed: 0 }),
  );
const mush = (running) => posed((p) => M.mushPose(p, { lean: 0, brake: 0, kick: -1, running, speed: 5, dist: 0, time: 1 }, { scale: 1, bulk: 1 }));
for (const [name, pose] of [
  ["a reindeer rider", astride(1)],
  ["a tall reindeer rider", astride(1.3)],
  ["somebody on a dog sled", mush(false)],
  ["somebody on a sleigh's bench", posed((p) => M.benchPose(p, 1, 0, M.SLEIGH_GUEST, { scale: 1, bulk: 1 }))],
  ["somebody on the aurora sled", posed((p) => M.benchPose(p, 1, 0, M.REKI_GUEST, { scale: 1, bulk: 1 }))],
  ["somebody on a toboggan", () => M.riderPose(M.newPose(), { kind: 0, speed: 3, lean: 0, brake: 0, flat: false, back: false, time: 1, seed: 0 })],
  ["somebody on a tube", () => M.riderPose(M.newPose(), { kind: 1, speed: 3, lean: 0, brake: 0, flat: false, back: false, time: 1, seed: 0 })],
])
  for (const deg of [17, 24]) check(bentBy(deg, pose) < 1e-6, `${name} keeps their legs as they are over a side slope of ${deg} degrees`);
check(bentBy(17, () => M.idlePose(M.newPose(), 1, 5, 0.3)) > 0.3, "somebody on foot bends a leg on the same slope");
check(bentBy(17, mush(true)) > 0.1, "somebody running behind the dog sled does too");
{
  const states = new WeakMap();
  const look = LOOK();
  const act = M.newAct("pickup", 0);
  const slope = Math.tan((15 * Math.PI) / 180);
  let last = null;
  let worst = 0;
  let deepest = 0;
  for (let i = -30; i * DT < act.dur; i++) {
    const pose = M.idlePose(M.newPose(), 1, 5, 0.3);
    act.t = Math.max(0, i * DT);
    M.handPose(pose, act, { yaw: 0, turn: false });
    deepest = Math.max(deepest, pose.hipL + pose.hipR);
    const feet = ankles(M.moved(states, pose, look, 10 + i * DT, { groundAt: (x) => x * slope, x: 0, y: 0, z: 0, yaw: 0 }).pose);
    if (last && i > 0) for (const n of [0, 1]) worst = Math.max(worst, Math.hypot(feet[n].up - last[n].up, feet[n].ahead - last[n].ahead));
    last = feet;
  }
  check(deepest > 1.8 && worst < 0.03, `picking something up on a slope moves no foot at once (at most ${(worst * 100).toFixed(1)} cm a frame)`);
}

const TWENTY = Math.tan((20 * Math.PI) / 180);
for (const [name, ahead, right, speed] of [
  ["walking up 20 degrees", TWENTY, 0, 2.1],
  ["walking down 20 degrees", -TWENTY, 0, 2.4],
  ["walking across 20 degrees", 0, TWENTY, 2.4],
  ["running up 10 degrees", 0.176, 0, 6],
  ["standing on 20 degrees", TWENTY, 0, 0],
]) {
  const { worst, planted } = walkOn(ahead, right, speed);
  check(planted > 50 && worst < 0.03, `${name}: planted feet are on the ground (worst ${(worst * 100).toFixed(1)} cm of ${planted})`);
}

{
  const pose = M.walkPose(M.newPose(), 1.1, 2.4);
  const plain = M.moved(new WeakMap(), pose, LOOK(), 5).pose;
  const spot = (y, groundAt) => ({ groundAt, x: 0, y, z: 0, yaw: 0 });
  const legs = (p) => [p.hipL, p.hipR, p.kneeL, p.kneeR, p.crouch, p.footPitch].map((v) => v.toFixed(6)).join();
  const slope = (_x, z) => -z * 0.3;
  check(
    legs(
      M.moved(
        new WeakMap(),
        pose,
        LOOK(),
        5,
        spot(0, () => 0),
      ).pose,
    ) === legs(plain),
    "flat ground leaves the legs as they were",
  );
  check(legs(M.moved(new WeakMap(), pose, LOOK(), 5, spot(1, slope)).pose) === legs(plain), "a jump over a slope leaves the legs as they were");
  check(
    legs(
      M.moved(
        new WeakMap(),
        pose,
        LOOK(),
        5,
        spot(0, (_x, z) => (z < -0.1 ? 2 : 0)),
      ).pose,
    ) === legs(plain),
    "a wall ahead is not a slope",
  );
  check(legs(M.moved(new WeakMap(), pose, LOOK(), 5, spot(0, slope)).pose) !== legs(plain), "a slope does change them");
}

{
  const bodies = new WeakMap();
  const look = LOOK();
  const pose = M.walkPose(M.newPose(), 1.1, 2.4);
  const groundAt = (_x, z) => -z * TWENTY;
  const at = (i, y) => M.moved(bodies, { ...pose }, look, 5 + i * DT, { groundAt, x: 0, y, z: 0, yaw: 0 }).pose.footPitch;
  let before = at(0, 0);
  for (let i = 1; i < 30; i++) before = at(i, 0);
  const planted = before;
  let snap = 0;
  for (let i = 30; i < 60; i++) {
    const now = at(i, Math.min(1, (i - 29) * 0.05));
    snap = Math.max(snap, Math.abs(now - before));
    before = now;
  }
  check(Math.abs(planted - before) > 0.2 && snap < 0.12, `a jump off a slope eases the feet level (at most ${snap.toFixed(2)} rad in a frame)`);
}

const liftOf = (p) => {
  const [l, r] = ankles(p);
  return Math.abs(l.up - r.up);
};
{
  let worst = 0;
  for (let start = 0; start < 20; start++) {
    const g = M.newGait(start * 0.33);
    let z = 0;
    let v = 2.4;
    const pose = M.newPose();
    for (let i = 0; i < 120 + 24; i++) {
      if (i >= 120) v *= Math.exp(-12 * DT);
      z -= v * DT;
      M.gaitTrack(g, 0, z, 0, DT);
    }
    M.locoPose(pose, g, 3, 5, 0.3);
    worst = Math.max(worst, liftOf(pose));
  }
  check(worst < 0.03, `0.4 s after stopping no foot hangs in the air, wherever in the step (worst ${(worst * 100).toFixed(1)} cm)`);
}
{
  const turned = M.newGait();
  const still = M.newGait();
  let highest = 0;
  for (let i = 0; i < 60; i++) {
    M.gaitTrack(turned, 0, 0, i * DT * 4, DT);
    M.gaitTrack(still, 0, 0, 0, DT);
    highest = Math.max(highest, liftOf(M.locoPose(M.newPose(), turned, 1, 5, 0.3)));
  }
  check(turned.phase > Math.PI && highest > 0.03, `turning on the spot takes steps (${(highest * 100).toFixed(1)} cm high)`);
  check(still.phase === 0, "standing still takes none");
}
{
  let highest = 0;
  for (let i = 0; i < 60; i++) {
    const p = M.walkPose(M.newPose(), i * 0.11, 2.4);
    highest = Math.max(highest, p.shL + p.elbowL, p.shR + p.elbowR);
  }
  check(highest < 1, `a brisk walk keeps the forearm well below level (${highest.toFixed(2)} rad)`);
}
{
  const flat = M.newGait();
  const hill = M.newGait();
  for (let i = 0; i < 120; i++) {
    M.gaitTrack(flat, 0, -i * 0.035, 0, DT, 0, 12, 0);
    M.gaitTrack(hill, 0, -i * 0.035, 0, DT, 0, 12, i * 0.035 * TWENTY);
  }
  check(hill.steep > 0.8 && flat.steep === 0, "a hill counts as steep, the flat does not");
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
