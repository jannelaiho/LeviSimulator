import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { CameraRig, overHead, pastHead } from "./src/player/cameraRig.ts"; import * as THREE from "three"; export { THREE };`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const {
  CameraRig,
  overHead: roomHeight,
  pastHead,
  THREE,
} = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const HEAD_TOP = 1.95;
/** Where the top of the hat is in the picture: -1 is its lower edge, 1 the upper. */
function hatAt(cam) {
  cam.updateMatrixWorld();
  return new THREE.Vector3(0, HEAD_TOP, 0).project(cam).y;
}
const heightAt = () => 0;
const wall = (_x, z) => z >= 0.8;
const p = { mode: "walk", yaw: 0, speed: 0, grounded: true, butt: false, airTime: 0, vy: 0, steer: 0 };

function settle(blocked, aim = 0, pitch = 0.3) {
  const cam = new THREE.PerspectiveCamera(65);
  const rig = new CameraRig(cam);
  rig.autoFollow = false;
  rig.aim = aim;
  rig.pitch = pitch;
  for (let i = 0; i < 120; i++) rig.update(0, 0, 0, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, i / 60, 0, heightAt, blocked);
  return { cam, rig };
}

let bad = 0;
const check = (ok, msg) => {
  if (!ok) {
    bad++;
    console.log("FAIL", msg);
  }
};

const open = settle(() => false);
const jam = settle(wall);
const gap = 0.8 - jam.cam.position.z;
check(open.cam.position.y - 1.5 > 1, "open ground keeps the normal orbit height");
check(jam.cam.position.z < 0.8, "camera stays in front of the wall");
const elev = (c) => Math.atan2(c.position.y - 1.5, Math.hypot(c.position.x, c.position.z));
check(elev(jam.cam) > elev(open.cam) + 0.3, `jammed camera looks down over the shoulder (${elev(jam.cam).toFixed(2)} rad vs ${elev(open.cam).toFixed(2)})`);
check(gap > 0.05, `camera keeps clear of the wall (gap ${gap.toFixed(2)} m)`);
check(jam.rig.pitch === open.rig.pitch, "the player's own pitch setting is left alone");

const NEAR_PLANE = 0.3;
const overHead = (c) => c.position.y - HEAD_TOP;
for (const [name, d] of [
  ["back against the wall", 0.1],
  ["a step from it", 0.35],
]) {
  for (const pitch of [-0.25, 0.08, 0.3, 0.9, 1.3]) {
    const { cam, rig } = settle((_x, z) => z >= d, 0, pitch);
    check(
      overHead(cam) > NEAR_PLANE || Math.hypot(cam.position.x, cam.position.z) > 0.3 + NEAR_PLANE,
      `${name}, pitch ${pitch}: the camera stays out of the head (${cam.position.y.toFixed(2)} m up)`,
    );
    check(cam.position.y < 2.65, `${name}, pitch ${pitch}: the camera stays under a door's canopy (${cam.position.y.toFixed(2)} m up)`);
    check(cam.position.z < d, `${name}, pitch ${pitch}: the camera stays out of the wall`);
    check(rig.overHead, `${name}, pitch ${pitch}: the phone hears that there is no room for a selfie`);
  }
}
{
  const down = (c) => Math.asin(-c.getWorldDirection(new THREE.Vector3()).y) * (180 / Math.PI);
  for (let d = 0.05; d < 2.4; d += 0.05) {
    const { cam } = settle((_x, z) => z >= d, 0, 0.22);
    const most = d < 0.5 ? 58 : 45;
    check(down(cam) < most, `a wall ${d.toFixed(2)} m behind: the view goes on into the street (${down(cam).toFixed(0)} degrees down)`);
    check(hatAt(cam) > -0.9, `a wall ${d.toFixed(2)} m behind: the head stays in the picture (${hatAt(cam).toFixed(2)})`);
  }
  const { cam } = settle((_x, z) => z >= 0.35, 0, 1.2);
  check(down(cam) > 60, `a wall behind and the player looking down: the view goes down (${down(cam).toFixed(0)} degrees)`);
}
for (const d of [0.1, 0.5, 1, 1.5]) {
  const cam = new THREE.PerspectiveCamera();
  const rig = new CameraRig(cam);
  rig.autoFollow = false;
  const frame = (i) => rig.update(0, 0, 0, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, i / 60, 0, heightAt, (_x, z) => z >= d);
  frame(0);
  const first = cam.getWorldDirection(new THREE.Vector3());
  for (let i = 1; i < 90; i++) frame(i);
  const swung = first.angleTo(cam.getWorldDirection(new THREE.Vector3())) * (180 / Math.PI);
  check(swung < 6, `coming out of a door with the wall ${d} m behind, the first picture is the one that stays (${swung.toFixed(1)} degrees)`);
}
{
  const cam = new THREE.PerspectiveCamera(65);
  const rig = new CameraRig(cam);
  rig.autoFollow = false;
  for (let i = 0; i < 120; i++) {
    rig.selfie = true;
    rig.update(0, 0, 0, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, i / 60, 0, heightAt, wall);
  }
  cam.updateMatrixWorld();
  const face = new THREE.Vector3(0, 1.5, 0).project(cam).y;
  check(Math.abs(face) < 0.1, `a selfie near a wall has the face in the middle (${face.toFixed(2)})`);
  check(rig.overHead, "and too near one, the phone hears that there is no room");
}
{
  const cam = new THREE.PerspectiveCamera(65);
  const rig = new CameraRig(cam);
  rig.autoFollow = false;
  const aside = (pos) => void (pos.x += 0.4);
  const frames = () => {
    for (let i = 0; i < 120; i++) rig.update(0, 0, 0, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, i / 60, 0, heightAt, () => false, 0, aside);
  };
  frames();
  check(Math.abs(cam.position.x - 0.4) < 1e-6, `beside log ends the camera steps aside once, not every frame more (${cam.position.x.toFixed(2)} m)`);
  rig.aim = 1;
  frames();
  check(Math.abs(cam.position.x - rig.shoulder) < 0.01, "aiming fires along the camera, so log ends do not move it");
}
for (const d of [0.5, 1.5, 3]) {
  const cam = new THREE.PerspectiveCamera(65);
  const rig = new CameraRig(cam);
  rig.autoFollow = false;
  const beside = (x) => x >= d;
  let most = -9;
  for (let i = 0; i < 1200; i++) {
    rig.update(0, 0, 0, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 30, i / 30, 100, heightAt, beside);
    most = Math.max(most, cam.position.x);
  }
  check(most < d, `drunk with a wall ${d} m to the side, the camera sways up to it and not into it (${most.toFixed(2)} m)`);
}
const corner = settle((x, z) => z >= 0.1 || x >= 0.1);
check(overHead(corner.cam) > NEAR_PLANE, "in a tight corner the camera looks down over the head");
check(!open.rig.overHead, "with room around the player a selfie shows the face");

const aimJam = settle(wall, 1);
const aimOpen = settle(() => false, 1);
check(Math.abs(elev(aimJam.cam) - elev(aimOpen.cam)) < 0.05, "aiming against a wall does not tip the camera up");

{
  const { cam, rig } = settle((_x, z) => z >= 0.1);
  let last = Infinity;
  let slid = 0;
  for (let i = 0; i < 90; i++) {
    rig.aim = Math.min(1, rig.aim + 0.12);
    rig.update(0, 0, 0, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, 2 + i / 60, 0, heightAt, (_x, z) => z >= 0.1);
    if (i > 15) slid += Math.abs(cam.position.z - last);
    last = cam.position.z;
  }
  check(slid < 0.03, `raising a gun against a wall does not leave the view sliding (${slid.toFixed(2)} m)`);
}

{
  const EYE = 1.5;
  const at = (dist, ceiling = 3.2) => roomHeight(EYE, Math.sin(0.22), dist, ceiling);
  check(at(0.35) - HEAD_TOP > NEAR_PLANE, `with the back to a wall indoors the camera is over the head (${at(0.35).toFixed(2)} m up)`);
  check(at(0.35, 2.6) <= 2.35, `and under a low ceiling (${at(0.35, 2.6).toFixed(2)} m up)`);
  check(Math.abs(at(0.999) - at(1.001)) < 0.02, "it climbs there without a jump");
  check(at(3) === EYE + Math.sin(0.22) * 3, "with room behind the player nothing changes");
}

const DEG = 180 / Math.PI;
const mouse = { dx: 0, dy: 0, wheel: 0 };
{
  const cam = new THREE.PerspectiveCamera();
  const rig = new CameraRig(cam);
  const pole = (x, z) => Math.hypot(x, z - 1) < 0.4;
  const now = new THREE.Vector3();
  const before = new THREE.Vector3();
  let most = 0;
  let inside = 0;
  for (let i = 0; i < 180; i++) {
    const x = -4 + (i / 60) * 3;
    rig.autoFollow = false;
    rig.update(x, 0, 0, p, mouse, 1 / 60, i / 60, 0, heightAt, pole);
    cam.getWorldDirection(now);
    if (i > 0) most = Math.max(most, now.angleTo(before) * DEG);
    before.copy(now);
    if (pole(cam.position.x, cam.position.z)) inside++;
  }
  check(most < 14, `walking past a pole behind you does not flip the view over in a frame (${most.toFixed(0)} degrees)`);
  check(inside < 8, `and the camera is not left in the pole (${inside} frames)`);
}
{
  const right = new THREE.Vector3();
  const flipped = (d, act, fps) => {
    const cam = new THREE.PerspectiveCamera();
    const rig = new CameraRig(cam);
    rig.autoFollow = false;
    let bad = 0;
    for (let i = 0; i < fps * 2; i++) {
      const move = act(rig, i / fps, fps) ?? { x: 0, dy: 0 };
      rig.update(move.x, 0, 0, p, { dx: 0, dy: move.dy, wheel: 0 }, 1 / fps, i / fps, 0, heightAt, (x, z) => z >= d && x > -50);
      if (right.set(1, 0, 0).applyQuaternion(cam.quaternion).x < 0) bad++;
    }
    return bad;
  };
  const acts = {
    "a teleport beside it": () => {},
    "letting go of the aim": (rig, t) => {
      rig.aim = t < 1 ? 1 : 0;
    },
    "looking down": (rig, t, fps) => {
      if (t === 0) rig.pitch = 0;
      return { x: 0, dy: t >= 1 && t < 1.1 ? 0.5 / 0.0022 / (fps / 10) : 0 };
    },
    "running past where it starts": (_rig, t) => ({ x: -55 + t * 7.8, dy: 0 }),
  };
  for (const [name, act] of Object.entries(acts)) {
    let bad = 0;
    for (const fps of [60, 120]) for (let d = 0.1; d < 0.8; d += 0.05) bad += flipped(d, act, fps);
    check(bad === 0, `a wall close behind and ${name}: the view is never upside down (${bad} frames)`);
  }
}
{
  const cam = new THREE.PerspectiveCamera();
  const rig = new CameraRig(cam);
  const skier = { ...p, mode: "ski", speed: 24, vx: 0, vz: -24 };
  let z = 0;
  const frame = (i) => rig.update(0, 0, (z -= 0.4), skier, mouse, 1 / 60, i / 60, 0, heightAt);
  for (let i = 0; i < 240; i++) frame(i);
  const before = cam.getWorldDirection(new THREE.Vector3());
  Object.assign(skier, { mode: "crashed", yaw: Math.PI });
  frame(240);
  const turned = cam.getWorldDirection(new THREE.Vector3()).angleTo(before) * DEG;
  check(turned < 2, `a fall at speed does not whip the view round (${turned.toFixed(1)} degrees in a frame)`);
}
{
  const yawAfter = (fps) => {
    const rig = new CameraRig(new THREE.PerspectiveCamera());
    for (let i = 1; i <= fps * 1.5; i++) rig.update((i / fps) * 4, 0, 0, { ...p, yaw: 1.5 }, mouse, 1 / fps, i / fps, 0, heightAt);
    return rig.yaw;
  };
  check(
    Math.abs(yawAfter(30) - yawAfter(120)) < 0.006,
    `the camera comes round behind you as fast at 30 as at 120 frames a second (${yawAfter(30).toFixed(3)}, ${yawAfter(120).toFixed(3)})`,
  );
}
{
  const swing = (between) => {
    const cam = new THREE.PerspectiveCamera();
    const rig = new CameraRig(cam);
    const skier = { ...p, mode: "ski", speed: 24 };
    const now = new THREE.Vector3();
    const before = new THREE.Vector3();
    let last = 0;
    let sum = 0;
    for (let i = 0; i < 480; i++) {
      const tick = Math.floor(i / 2);
      skier.yaw = tick * 0.02;
      const at = between ? (i / 2) * 0.02 : skier.yaw;
      const s = i * 0.2;
      rig.update(0, 0, -s, skier, mouse, 1 / 120, i / 120, 0, heightAt, undefined, at);
      cam.getWorldDirection(now);
      const step = now.angleTo(before);
      if (i > 240) sum += Math.abs(step - last);
      last = step;
      before.copy(now);
    }
    return sum;
  };
  const shaken = swing(false);
  const smooth = swing(true);
  check(smooth < shaken / 2, `a heading between two ticks steadies the view in a turn (${smooth.toFixed(4)} against ${shaken.toFixed(4)})`);
}

check(pastHead(1) === 0 && pastHead(3) === 0, "with room behind the player a room's camera looks at them");
check(pastHead(0.35) > 1.5 && pastHead(0.35) > pastHead(0.7), "the closer the wall behind, the further past them it looks");

{
  const EDGE_Z = 3;
  const offEdge = (q) => {
    const d = q.z - EDGE_Z;
    if (Math.abs(d) < 0.4) q.z = EDGE_Z + (d < 0 ? -0.4 : 0.4);
  };
  const cam = new THREE.PerspectiveCamera(65);
  const rig = new CameraRig(cam);
  rig.autoFollow = false;
  const at = (z, i) => rig.update(0, 0, z, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, i / 60, 0, heightAt, () => false, 0, undefined, undefined, offEdge);
  at(-4, 0);
  let last = cam.position.z,
    most = 0;
  for (let i = 1; i <= 240; i++) {
    at(-4 + i * 0.025, i);
    most = Math.max(most, Math.abs(cam.position.z - last));
    last = cam.position.z;
  }
  check(most < 0.12, `the camera passes a roof's edge without a jump (${most.toFixed(2)} m in a frame)`);
  rig.snap();
  at(EDGE_Z - 5.6, 0);
  check(Math.abs(cam.position.z - EDGE_Z) > 0.39, "and starts clear of it");
}

{
  const rig = new CameraRig(new THREE.PerspectiveCamera(65));
  const [dist, side] = [rig.focusDist, rig.focusSide];
  const frames = (n) => {
    for (let i = 0; i < n; i++) rig.update(0, 0, 0, p, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, i / 60, 0, heightAt, () => false);
  };
  rig.focus = new THREE.Vector3(0, 1, -2);
  rig.focusDist = 2;
  rig.focusSide = -1;
  frames(60);
  check(rig.focusDist === 2 && rig.focusSide === -1, "a close view keeps its distance and side while it lasts");
  rig.focus = null;
  frames(120);
  check(rig.focusDist === dist && rig.focusSide === side, "and the next one starts from the usual ones");
}

if (bad) process.exit(1);
console.log("camerarig-unit ok");
