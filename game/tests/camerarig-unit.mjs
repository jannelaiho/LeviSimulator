import { build } from "esbuild";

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

// Flat ground, a tall wall at z >= 0.8 with the camera orbiting behind the player (yaw 0 puts it at +z).
const heightAt = () => 0;
const wall = (_x, z) => z >= 0.8;
const p = { mode: "walk", yaw: 0, speed: 0, grounded: true, butt: false, airTime: 0, vy: 0, steer: 0 };

function settle(blocked, aim = 0) {
  const cam = new THREE.PerspectiveCamera();
  const rig = new CameraRig(cam);
  rig.autoFollow = false;
  rig.aim = aim;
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

const aimJam = settle(wall, 1);
const aimOpen = settle(() => false, 1);
check(Math.abs(elev(aimJam.cam) - elev(aimOpen.cam)) < 0.05, "aiming against a wall does not tip the camera up");

if (bad) process.exit(1);
console.log("camerarig-unit ok");
