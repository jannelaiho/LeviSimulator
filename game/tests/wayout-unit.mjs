// What a player sees on the doorstep of every venue, in the real village: the street, not a wall or their own hat.
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const M = await bundleWorld(`
export { CameraRig } from "./src/player/cameraRig.ts";
export { stepOutside } from "./src/sim/doorstep.ts";
export { PerspectiveCamera, Vector3 } from "three";
`);
const { world } = await readVillage();
const DEG = 180 / Math.PI;
const probe = new M.Vector3();
const blocked = (x, z, y) => world.collide(probe.set(x, 0, z), 0.3, y === undefined ? undefined : y - 0.75, 0.15);
const player = { mode: "walk", yaw: 0, speed: 0, grounded: true, butt: false, airTime: 0, vy: 0, steer: 0 };

const ahead = (x, z, yaw) => {
  for (let d = 0.5; d < 10; d += 0.4) if (world.collide(probe.set(x - Math.sin(yaw) * d, 0, z - Math.cos(yaw) * d), 0.25)) return d;
  return 10;
};

let bad = 0;
const check = (ok, msg) => {
  if (ok) return;
  bad++;
  console.log("FAIL", msg);
};

let doors = 0;
let turned = 0;
let steep = 0;
const backs = [];
for (const v of world.features.venues) {
  const straight = Math.atan2(-(v.door[0] - v.x), -(v.door[1] - v.z));
  for (const out of [0.6, 1.3, 2.2]) {
    const at = new M.Vector3(v.door[0] - Math.sin(straight) * out, 0, v.door[1] - Math.cos(straight) * out);
    world.collide(at, 0.35);
    const free = !world.collide(probe.copy(at), 0.35);
    const from = { x: at.x, z: at.z };
    const p = { x: at.x, y: world.heightAt(at.x, at.z), z: at.z, yaw: 0 };
    M.stepOutside(p, { x: v.door[0], z: v.door[1], yaw: straight }, world);
    const { y, yaw } = p;
    at.set(p.x, 0, p.z);
    const walked = Math.hypot(p.x - from.x, p.z - from.z);
    const cam = new M.PerspectiveCamera(65);
    const rig = new M.CameraRig(cam);
    rig.autoFollow = false;
    rig.yaw = yaw;
    rig.pitch = 0.22;
    const back = () => Math.hypot(cam.position.x - at.x, cam.position.z - at.z);
    const down = () => Math.asin(-cam.getWorldDirection(new M.Vector3()).y) * DEG;
    const hat = () => {
      cam.updateMatrixWorld();
      return new M.Vector3(at.x, y + 1.95, at.z).project(cam).y;
    };
    const frame = (i) => rig.update(at.x, y, at.z, { ...player, yaw }, { dx: 0, dy: 0, wheel: 0 }, 1 / 60, i / 60, 0, world.heightAt, blocked);
    frame(0);
    const first = down();
    for (let i = 1; i < 60; i++) frame(i);
    const name = `${v.id} ${v.name}, ${out} m out`;

    if (down() > 40) steep++;
    check(Math.abs(first - down()) < 6 && down() < 58, `${name}: the view goes along the street (${first.toFixed(0)} then ${down().toFixed(0)} degrees down)`);
    check(hat() > -0.9 && hat() < 0.9, `${name}: the head is in the picture (${hat().toFixed(2)})`);
    check(ahead(at.x, at.z, yaw) >= Math.min(3, ahead(at.x, at.z, straight)), `${name}: something stands right in front`);
    check(walked < 1.01 && (!free || !world.collide(probe.set(p.x, 0, p.z), 0.35)), `${name}: left standing in something`);
    if (yaw === straight) check(ahead(at.x, at.z, yaw) >= 3 || out > 2, `${name}: faces a wall`);
    else turned++;
    backs.push(back());
    doors++;
  }
}
check(doors > 100 && turned > 0 && turned < doors / 4, `only the doors with something in front turn you (${turned} of ${doors})`);

check(backs.filter((b) => b < 0.7).length < 10, `the camera has room behind the player (${backs.filter((b) => b < 0.7).length} doorsteps without)`);

check(steep < 6, `right against a wall the view tips down to keep the head in it (${steep} doorsteps)`);

if (bad) process.exit(1);
console.log(`wayout-unit ok (${doors} doorsteps, ${turned} turned)`);
