import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";

const noop = () => {};
const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : k in t ? t[k] : noop), set: (t, k, v) => ((t[k] = v), true) });
globalThis.window = globalThis;
globalThis.document = {
  createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx }),
  addEventListener: noop,
  documentElement: { classList: { add: noop } },
};
Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null, setItem: noop }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };
const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { installBody } from "./src/npc/body/mesh.ts"; export { RemotePlayers } from "./src/net/remotes.ts"; export { F, MODES } from "./src/net/protocol.ts"; export { remoteFooting, remoteHands } from "./src/net/remotes.ts"; export { ClimbGlue } from "./src/player/climb.ts"; export { newState } from "./src/sim/state.ts"; export { driveOf } from "./src/sim/vehicleBase.ts"; export { emoteToBits } from "./src/player/emotes.ts"; export { COLD_EMOTE } from "./src/coldspot/pose.ts"; export { weaponToBits } from "./src/combat/weapons.ts"; export * as THREE from "three";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
installBody(M);

const { THREE } = M;
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0 };
const scene = new THREE.Scene();
const remotes = new M.RemotePlayers(scene, world);
const look = { jacket: 0xff0000, pants: 0x0000ff, hat: 0, skin: 0xffccaa, gear: 0xffffff, scale: 1 };
let r = remotes.add(2, "x", look);
const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 3000);
cam.position.set(0, 2, 0);
cam.lookAt(0, 2, -1);
cam.updateMatrixWorld(true);
const batch = remotes.batch;
const drawnAt = (x, z) => {
  r = remotes.add(2, "x", look);
  const t = performance.now();
  const e = [2, 0, Math.round(x * 100), 0, Math.round(z * 100), 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  for (const dt of [1200, 900, 600]) remotes.ingest(t - dt, [e], 1);
  remotes.update(0.016, 1, cam, 12, false);
  return batch.drawn;
};
ok(drawnAt(0, -120) === 1, "a remote in front of the camera is drawn");
ok(drawnAt(0, 120) === 0, "a remote behind the camera is not added to the batch");
ok(drawnAt(0, -20) === 1, "a remote within shadow range in front is drawn");
ok(drawnAt(0, 20) === 1, "a remote within shadow range behind the camera is still drawn");
drawnAt(0, 120);
ok(r.head.y > 1 && r.head.distanceTo(new THREE.Vector3(0, 1.5, 120)) < 1, "an off-screen remote still has its head placed for the name tag");

drawnAt(0, -40);
const onScreen = () => r.tagSprite.scale.y * cam.projectionMatrix.elements[5];
const plain = onScreen();
const lens = cam.fov;
cam.fov = 12;
cam.updateProjectionMatrix();
drawnAt(0, -40);
ok(onScreen() < plain * 1.4, "a name stays small when a rifle scope brings its player near");
cam.fov = lens;
cam.updateProjectionMatrix();

const F_GROUNDED = M.F.grounded;
const roof = {
  id: 1,
  x: 0,
  z: -10,
  c: 1,
  s: 0,
  hw: 4,
  hd: 4,
  circle: false,
  base: 0,
  h: 5,
  ck: 6,
  poly: [-4, -14, 4, -14, 4, -6, -4, -6],
  pitch: 0.5,
  rise: 2,
};
const post = { id: 2, x: 20, z: -10, c: 1, s: 0, hw: 0.3, hd: 0.3, circle: false, base: 0, h: 2.5, ck: 7 };
world.climbShapes = (_x, _z, _r, out) => ((out[0] = roof), (out[1] = post), 2);
const feetAt = (mode, x, y, z) => {
  r = remotes.add(2, "x", look);
  const t = performance.now();
  const e = [2, 0, x * 100, y * 100, z * 100, 0, M.MODES.indexOf(mode), 0, 0, F_GROUNDED, 0, 0, 0, 0, ""];
  for (const dt of [1200, 900, 600]) remotes.ingest(t - dt, [e], 1);
  remotes.update(0.016, 1, cam, 12, false);
  return r.held.y;
};
const near = (a, b) => Math.abs(a - b) < 0.35;
{
  const add = batch.add;
  let felt;
  batch.add = function (...args) {
    felt = this.groundAt !== null;
    return add.apply(this, args);
  };
  const feels = (mode) => (feetAt(mode, 0, 0, -20), felt);
  ok(feels("walk"), "the feet of a walking friend follow the ground");
  ok(!feels("drive") && !feels("ride"), "a friend on a vehicle keeps their feet on it, not on the slope under it");
  ok(batch.groundAt !== null, "and the next friend in the same batch still feels the ground");
  batch.add = add;
}
{
  const { pose } = M.remoteHands;
  let busy;
  M.remoteHands.pose = (_id, _p, g) => ((busy = g.busy), null);
  const walk = (emote) => {
    r = remotes.add(2, "x", look);
    const t = performance.now();
    const bits = M.emoteToBits(emote);
    const flags = F_GROUNDED | M.F.hasSkis | bits;
    const e = [2, 0, 0, 0, -1000, 0, M.MODES.indexOf("walk"), 0, 0, flags, 0, 0, 0, "", ...(emote > 31 ? [emote] : [])];
    for (const dt of [1200, 900, 600]) remotes.ingest(t - dt, [e], 1);
    for (let i = 0; i < 40; i++) remotes.update(0.05, 1, cam, 12, false);
    return { busy, poles: r.drawnPose.skis === 2 && r.drawnPose.fistL < 0.05 };
  };
  const [idle, later, waving] = [0, 255, 1].map(walk);
  ok(!idle.busy && idle.poles, "a friend with skis on the shoulder has the poles in the free hand");
  ok(!later.busy && later.poles, "and keeps them while doing something only a later version of the game knows");
  ok(waving.busy && !waving.poles, "but not while waving");
  M.remoteHands.pose = pose;
}
for (const mode of ["walk", "ski"]) {
  const real = performance.now;
  let now = performance.now();
  performance.now = () => now;
  r = remotes.add(2, "x", look);
  const arm = (bits, steps = 30) => {
    for (let i = 0; i < steps; i++) {
      now += 100;
      remotes.ingest(now, [[2, 0, 0, 0, -1000, 0, M.MODES.indexOf(mode), 0, 0, F_GROUNDED | bits, 0, 0, 0, 0, ""]], 1);
      remotes.update(0.1, 1, cam, 12, false);
    }
    return r.drawnPose.elbowR;
  };
  const down = arm(0);
  ok(
    Math.abs(arm(M.emoteToBits(M.COLD_EMOTE)) - 1.15) < 0.05 && Math.abs(arm(0) - down) < 0.1,
    `${mode}: a friend holds the arm up while reading a thermometer, and only then`,
  );
  for (const id of ["rifle", "pistol"]) {
    const low = arm(M.weaponToBits(id, false)) && r.drawnPose.shR;
    const shoulder = () => r.drawnPose.shR;
    arm(M.weaponToBits(id, false, true));
    const high = shoulder();
    arm(M.weaponToBits(id, false));
    ok(high > low + 0.4 && Math.abs(shoulder() - low) < 0.05, `${mode}: a friend's ${id} goes up while they aim, and down after`);
    const settled = (bits, steps = 30) => (arm(bits, steps), [r.drawnPose.shR, r.drawnPose.torsoYaw, r.drawnPose.headPitch]);
    const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.05);
    const held = M.weaponToBits(id, false);
    const aimed = M.weaponToBits(id, false, true);
    const clean = settled(aimed);
    arm(held);
    const shoot = () => r.shotHeard(0.8, 0.5);
    shoot();
    const shot = settled(held, 10);
    ok(shot[0] > low + 0.4 && shot[1] - clean[1] > 0.6, `${mode}: a shot from an older game brings the ${id} up, turned the way it went`);
    arm(held);
    ok(Math.abs(shoulder() - low) < 0.05, `${mode}: and the ${id} comes down by itself`);
    ok(same(settled(aimed), clean), `${mode}: the next aim is level and straight ahead, not where the last shot went`);
    shoot();
    const firing = settled(aimed, 10);
    ok(
      Math.abs(firing[1] - clean[1]) < 0.05 && Math.abs(firing[2] - clean[2]) > 0.1,
      `${mode}: a shot while aiming tilts the ${id}, which still points where the friend faces`,
    );
    ok(Math.abs(settled(held, 5)[0] - low) < 0.1, `${mode}: letting go right after a shot brings the ${id} down at once`);
    arm(aimed);
    const hear = (bits) => remotes.ingest(now, [[2, 0, 0, 0, -1000, 0, M.MODES.indexOf(mode), 0, 0, F_GROUNDED | bits, 0, 0, 0, 0, ""]], 1);
    now += 50;
    hear(held);
    shoot();
    ok(
      settled(held, 10)[0] > low + 0.4,
      `${mode}: a ${id} fired from the hip just after an aim stays up, though the aim is still drawn when the shot is heard`,
    );
    arm(held);
    if (mode === "ski" && id === "rifle") {
      const turn = settled(aimed | M.F.board)[1] - clean[1];
      ok(Math.abs(turn) > 1.3 && Math.abs(turn) < 1.8, "a snowboarder turns from the board to aim ahead");
      arm(held);
    }
  }
  performance.now = real;
}
for (const mode of ["ski", "walk"]) {
  ok(near(feetAt(mode, 0, 7, -10), 7), `${mode}: someone on the ridge of a roof is drawn on it`);
  ok(near(feetAt(mode, 0, 5, -6.1), 5), `${mode}: and at its eaves`);
  ok(near(feetAt(mode, 0, 2, -10), 0), `${mode}: a height below the roof still means the ground`);
  ok(near(feetAt(mode, 10, 2, -10), 0), `${mode}: as it does in the open`);
  ok(near(feetAt(mode, 20, 2.5, -10), 0), `${mode}: and by a wall nobody can stand on`);
}
{
  r = remotes.add(2, "x", look);
  const at = (z, y, flags) => [2, 0, 0, y * 100, z * 100, 0, M.MODES.indexOf("ski"), 400, 0, flags, 0, 0, 0, 0, ""];
  const t = performance.now();
  const path = [];
  for (let i = 0; i < 40; i++) {
    const z = -9 + i * 0.4;
    const y = z <= -6 ? 5 + Math.min(2, (-6 - z) * 0.5) : Math.max(0, 5 - 4.9 * ((z + 6) / 4) ** 2);
    path.push(at(z, y, z <= -6 || y === 0 ? F_GROUNDED : 0));
  }
  const real = performance.now;
  const heights = [];
  let now = t;
  performance.now = () => now;
  for (let k = 0; k < 250; k++) {
    now = t + k * 16;
    if (k % 6 === 0 && k / 6 < path.length) remotes.ingest(now, [path[k / 6]], 1);
    remotes.update(0.016, 1, cam, 12, false);
    if (Number.isFinite(r.held.y)) heights.push(r.held.y);
  }
  performance.now = real;
  const steps = heights.slice(1).map((y, i) => y - heights[i]);
  ok(heights.some((y) => y > 4.8) && near(heights.at(-1), 0), "a skier goes over the eaves and lands");
  ok(
    steps.slice(30).every((d) => d < 0.15 && d > -0.6),
    `without a flash of the street on the way (${Math.min(...steps.slice(30)).toFixed(2)}, ${Math.max(...steps.slice(30)).toFixed(2)})`,
  );
}
{
  r = remotes.add(2, "x", look);
  const real = performance.now;
  let now = performance.now();
  performance.now = () => now;
  const settleAt = (z, y) => {
    for (let i = 0; i < 40; i++) {
      now += 100;
      remotes.ingest(now, [[2, 0, 0, y * 100, z * 100, 0, M.MODES.indexOf("ski"), 0, 0, F_GROUNDED, 0, 0, 0, 0, ""]], 1);
      remotes.update(0.1, 1, cam, 12, false);
    }
    return r.held.y;
  };
  const ON_TOP = 0x710000;
  const entry = (mode, x, z, y, vcol = 0) => [2, 0, x * 100, y * 100, z * 100, 0, M.MODES.indexOf(mode), 0, 0, F_GROUNDED, 0, 0, vcol, 0, ""];
  const show = (mode, x, z, y, vcol) => {
    for (let i = 0; i < 20; i++) {
      now += 100;
      remotes.ingest(now, [entry(mode, x, z, y, vcol)], 1);
      remotes.update(0.1, 1, cam, 12, false);
    }
    return r.held.y;
  };
  ok(near(show("walk", 30, 20, 3.25, ON_TOP), 3.25), "someone who climbed a bus is drawn on it");
  ok(near(show("ski", 30, 20, 3.25), 3.25) && near(show("ski", 45, 20, 3.3), 3.3), "and stays on it with skis on, while it drives");
  ok(near(show("walk", 45, 20, 3.25, ON_TOP), 3.25) && near(show("walk", 50, 20, 2), 0), "and is on the ground after coming down");
  const viewer = M.newState(500, 500);
  const drive = M.driveOf(viewer);
  const traffic = [];
  const glue = new M.ClimbGlue({
    world,
    getState: () => viewer,
    push: noop,
    npcs: {
      collisionBodies: [],
      police: {},
      traffic: {
        activeTrafficCars: (out = []) => {
          out.length = 0;
          out.push(...traffic);
          return out;
        },
      },
    },
  });
  M.remoteFooting.onVehicle = glue.onVehicle;
  const arriveAt = (x, z, y) => {
    r = remotes.add(2, "x", look);
    remotes.ingest((now += 100), [entry("ski", x, z, y)], 1);
    remotes.update(0.1, 1, cam, 12, false);
    return r.held.y;
  };
  drive.vehicles.push({ id: 7, kind: "car", x: 60, y: 0, z: 20, yaw: 0 }, { id: 8, kind: "pickup", x: 80, y: 0, z: 20, yaw: 1 });
  traffic.push({ active: true, type: 2, x: 100, y: 0, z: 20, yaw: 0, box: [1.3, 6, 6] }, { active: true, type: 0, x: 140, y: 0, z: 20, yaw: 0 });
  const all = () =>
    [
      [60, 1.45, 1.45],
      [80, 1.85, 1.85],
      [100, 3.25, 3.25],
      [60, 4, 0],
      [70, 1.45, 0],
      [140, 1.45, 0],
    ].every(([x, y, want]) => near(arriveAt(x, 20, y), want));
  ok(all(), "a skier already on a parked car, a pickup or a bus is drawn on it from the first message");
  for (const mode of ["drive", "lift"]) {
    viewer.player.mode = mode;
    ok(all(), `also for somebody far away who arrives by ${mode}`);
  }
  M.remoteFooting.onVehicle = undefined;
  show("walk", 50, 20, 0);
  ok(near(settleAt(-10, 7), 7) && near(settleAt(20, 0), 0) && near(settleAt(20, 2), 0), "once down, a height above open ground means the ground again");
  performance.now = real;
}
{
  const crowd = new M.RemotePlayers(new THREE.Scene(), { heightAt: () => 0 });
  const from = new THREE.PerspectiveCamera(60, 1.6, 0.1, 3000);
  from.position.set(500, 2, 500);
  from.lookAt(500, 2, 499);
  from.updateMatrixWorld(true);
  const t = performance.now();
  const people = [
    [0, -8],
    [0.05, -12],
    [5, -12],
    [-9, -40],
  ].map(([x, z], i) => {
    const p = crowd.add(i + 2, "Aino", [0xe8412c, 0x20242c, 0xe8412c, 0xffd23a, 0x111111, 1, 1]);
    const e = [i + 2, 0, (500 + x) * 100, 0, (500 + z) * 100, 0, 0, 0, 0, F_GROUNDED, 0, 0, 0, 0, ""];
    for (const dt of [1200, 900, 600]) crowd.ingest(t - dt, [e], 1);
    return p;
  });
  const names = () => {
    for (let i = 0; i < 60; i++) crowd.update(0.05, 1, from, 12, false);
    return people.map((p) => (p.tagSprite.visible ? 1 : 0)).join("");
  };
  const quiet = names();
  ok(quiet === "1011", `a name behind a nearer one is hidden, one with room is not (${quiet})`);
  const bodies = crowd.batch.body.meshes.map((m) => m.geometry.instanceCount).join();
  ok(bodies === "3,1,0", `players far from the camera get the lighter body (${bodies})`);
  people[1].talking = true;
  const talk = names();
  ok(talk === "0111", `unless its player is talking, when it comes first (${talk})`);
  people[0].talking = true;
  ok(names() === "1111", "two people talking both keep their names");
}
process.exit(bad ? 1 : 0);
