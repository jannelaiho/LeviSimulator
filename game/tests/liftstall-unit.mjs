import { build } from "./helpers/build.mjs";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

installBrowserStubs({ storage: memStorage() });

const out = await build({
  stdin: {
    contents: `export * from "./src/liftStall/rules.ts"; export { Recorder, replay } from "./src/sim/replay.ts"; export { step } from "./src/sim/index.ts"; export { newState, serialize, TICK } from "./src/sim/state.ts"; export { wx } from "./src/weather/state.ts"; export { LiftRiders } from "./src/npc/riders.ts"; export * from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  loader: { ".glsl": "text", ".css": "text" },
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(!M.stalls(1, 0), "day 1 never stalls");
ok(M.stalls(2, 0.1) && !M.stalls(2, 0.9), "later days stall by the roll");
ok(M.dayOf(0) === 1 && M.dayOf(1440) === 2, "days count from 1");
const at = M.stallAt(1000, 0);
ok(at >= 290 && M.stallAt(1000, 1) <= 660, "stall lands in the middle of the line");
ok(M.crossed(at + 1, at) && !M.crossed(at - 1, at) && !M.crossed(at + 20, at), "only riders passing the point are stopped");
ok(M.talk(60, 3) === 60 - M.CALM, "a paced word calms");
ok(M.talk(60, 0.5) === 60 + M.SPAM, "spamming makes it worse");
ok(M.talk(10, 3) === 0 && M.talk(98, 0.1) === 100, "panic stays within 0..100");
let p = M.START_PANIC;
let last = 0;
for (let t = 0; t < M.HOLD_S; t += 0.5) {
  p = Math.min(100, p + M.PANIC_PER_S * 0.5);
  if (t - last >= 5) {
    p = M.talk(p, 5);
    last = t;
  }
}
ok(p < 100, "talking every few seconds outlasts the stall");
ok(M.START_PANIC + M.PANIC_PER_S * M.HOLD_S >= 100, "doing nothing makes the rider bail");
ok(M.tip(10) > M.tip(50) && M.tip(50) > M.tip(90) && M.tip(90) > 0, "a calmer rider tips more");
ok(M.LINES.tip(70).includes("70"), "the tip line names the payout");

const lift = {
  type: "chair_lift",
  total: 1000,
  points: [
    { x: 0, y: 5, z: 0 },
    { x: 0, y: 205, z: -980 },
  ],
  cum: [0, 1000],
};
const world = {
  features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [] },
  heightAt: (_x, z) => -0.2 * z,
  normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 }),
  pisteAt: () => null,
  isOnRoad: () => false,
  collide: () => false,
  liftPath: () => lift,
};
const idle = { forward: 0, right: 0, run: false, jump: false, jumpHeld: false, jumpCharge: false, jumpRelease: false, camYaw: 0 };
const STOP_AT = 200;
const GO_AT = 500;
const s = M.newState(0, 0, 11);
s.stats.hasLiftPass = true;
const rec = new M.Recorder(s, M.TICK, undefined, M.wx);
const rode = [];
for (let t = 0; t < 700; t++) {
  if (t === STOP_AT) s.liftStall = true;
  if (t === GO_AT) s.liftStall = false;
  const before = { state: M.serialize(s), wx: M.wx };
  const commands = t === 0 ? [{ type: "rideLift", liftId: "l" }] : t === STOP_AT + 50 ? [{ type: "fastForward", on: true }] : [];
  const sent = commands.slice();
  M.step(s, idle, commands, world, M.TICK);
  rec.tick(idle, sent, s, before);
  s.events.length = 0;
  rode.push(s.player.liftS);
}
ok(
  rode[STOP_AT - 1] > 0 && rode[GO_AT - 1] === rode[STOP_AT - 1] && rode.at(-1) > rode[GO_AT],
  "the rider hangs still during the stop, also when fast-forwarding, and rides on after it",
);
const tape = rec.finish();
ok(M.replay(tape, world).ok, "a recorded ride with a stop replays without diverging");
ok(!M.replay({ ...tape, frames: tape.frames.map(({ sync, ...f }) => f) }, world).ok, "without the recorded stop the same ride parts");

const chairs = (alongs, side = 3) => {
  const mesh = new M.InstancedMesh(new M.BufferGeometry(), new M.MeshBasicMaterial(), alongs.length);
  mesh.name = "lift-carrier-chair";
  mesh.instanceMatrix.setUsage(M.DynamicDrawUsage);
  alongs.forEach((z, i) => mesh.setMatrixAt(i, new M.Matrix4().makeTranslation(side, 10, z)));
  mesh.userData.up = new Uint8Array(alongs.length).fill(1);
  mesh.userData.taken = new Uint8Array(alongs.length);
  const lifts = new M.Group();
  lifts.name = "lifts";
  lifts.add(mesh);
  const scene = new M.Group().add(lifts);
  return { mesh, riders: new M.LiftRiders(scene, { heightAt: () => 0 }, 1) };
};
const drawnAt = (riders, camZ = 0, dt = 0) => {
  const seats = [];
  riders.render({
    cam: { x: 0, y: 5, z: camZ },
    hour: 12,
    time: 0,
    dt,
    budget: 1,
    frustum: { intersectsSphere: () => true },
    batch: { add: (x, y, z) => seats.push(z) },
  });
  return seats.length;
};
const line = chairs([-20, 2, 24, 46]);
const taken = line.riders.takeSeat(0, 0, 0, 1, 60);
ok(taken.z > 23 && taken.z < 25 && taken.y < 8 && taken.yaw === 0, "the frightened rider sits in the next chair up the line, not in the player's own");
const held = drawnAt(line.riders);
taken.giveBack();
ok(drawnAt(line.riders) === held + 1, "the lift leaves the taken rider to the feature and draws them again when given back");
line.mesh.userData.up[2] = 0;
ok(line.riders.takeSeat(0, 0, 0, 1, 60).z > 45, "a chair on its way down is not taken");
ok(chairs([-10, 1]).riders.takeSeat(0, 0, 0, 1, 60).z < -9, "with no chair ahead the one behind is taken");
ok(chairs([24], 40).riders.takeSeat(0, 0, 0, 1, 60) === null, "a chair of another lift is not taken");

const all = Array.from({ length: 12 }, (_, i) => i * 20);
const fromAfar = chairs(all);
ok(drawnAt(fromAfar.riders, 900) === 0, "nobody is drawn on chairs far away");
const rows = drawnAt(fromAfar.riders, 0);
ok(rows > 0 && rows === drawnAt(chairs(all).riders), "chairs that come nearer in full view already have their riders");
fromAfar.mesh.userData.up.fill(0);
ok(drawnAt(fromAfar.riders) === rows, "riders of a chair that turns round at the top get off in view");
drawnAt(line.riders, 900);
line.mesh.userData.up.fill(0);
ok(drawnAt(line.riders) === 0, "nobody gets off a chair that was far away a moment ago");

const shared = chairs([-20, 2, 24, 46]);
const everybody = drawnAt(shared.riders);
shared.mesh.userData.taken[2] = 1;
const others = drawnAt(shared.riders);
ok(others > 0 && others < everybody, "nobody sits in a chair that a player's own stands in for");
ok(shared.riders.takeSeat(0, 0, 0, 1, 60).z > 45, "and the frightened rider gets another");
shared.mesh.userData.up.fill(0);
ok(drawnAt(shared.riders) === others - 1, "nor does anybody get off it at the top");
const boarded = chairs([0]);
boarded.mesh.userData.taken[0] = 1;
drawnAt(boarded.riders);
boarded.mesh.userData.taken[0] = 0;
ok(drawnAt(boarded.riders) === 0, "one that a player takes at the bottom comes up empty");
const passed = chairs([-20, 2, 24, 46]);
drawnAt(passed.riders);
const leftOutFor = (seconds) => {
  passed.mesh.userData.taken[2] = 1;
  for (let at = 0; at < seconds; at += 0.05) drawnAt(passed.riders, 0, 0.05);
  passed.mesh.userData.taken[2] = 0;
  return drawnAt(passed.riders);
};
ok(leftOutFor(2.5) === everybody && leftOutFor(2.5) === everybody, "a chair that only passes a player still has its riders");
ok(leftOutFor(10) < everybody, "one a player rode in place of stays empty when they get off");

process.exit(bad ? 1 : 0);
