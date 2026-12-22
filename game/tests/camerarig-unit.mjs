import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { CameraRig } from "./src/player/cameraRig.ts"; import * as THREE from "three"; export { THREE };`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { CameraRig, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const heightAt = () => 0;
const wall = (_x, z) => z >= 0.8;
const p = { mode: "walk", yaw: 0, speed: 0, grounded: true, butt: false, airTime: 0, vy: 0, steer: 0 };

function settle(blocked, aim = 0, pitch = 0.3) {
  const cam = new THREE.PerspectiveCamera();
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
const HEAD_TOP = 1.95;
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

if (bad) process.exit(1);
console.log("camerarig-unit ok");
