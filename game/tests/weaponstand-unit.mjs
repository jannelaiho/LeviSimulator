import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: [
      `export { WeaponView, placeBetween, restAt, weaponModel } from "./src/player/weaponView.ts";`,
      `export { newPose } from "./src/npc/rig.ts";`,
      `export * as THREE from "three";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const { WeaponView, newPose, placeBetween, restAt, weaponModel, THREE } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const HAND = new THREE.Vector3(3, 1, 4.4);
const world = { heightAt: () => 0.1 };
const TOP = new THREE.Vector3(0, 1, 0);

function held(id, scale = 1) {
  const m = weaponModel(id);
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  m.obj.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -2);
  m.obj.position.copy(m.grip).applyQuaternion(m.obj.quaternion).multiplyScalar(-1);
  holder.add(m.obj);
  holder.matrix
    .makeRotationY(0.4)
    .scale(new THREE.Vector3(scale, scale, scale))
    .setPosition(HAND);
  return { id, m, holder };
}
function shape(h) {
  h.m.obj.updateMatrix();
  return h.holder.matrix.clone().multiply(h.m.obj.matrix);
}
const apart = (a, b) => Math.max(...a.elements.map((v, i) => Math.abs(v - b.elements[i])));

for (const id of ["shovel", "pole", "ski", "chair", "chicken"]) {
  const stood = { x: 3.1, y: 0.1, z: 4, yaw: 0.7 };
  const lying = restAt(weaponModel(id), world, stood.x, stood.z, stood.yaw);
  lying.updateMatrixWorld(true);
  const from = held(id);
  placeBetween(from, 0, stood, 0.1, 0);
  ok(apart(shape(from), lying.children[0].matrixWorld) < 1e-6, `${id}: starts exactly as it stood`);
  const there = held(id, 0.8);
  const grip = shape(there);
  placeBetween(there, 1, stood, 0.1, 0);
  ok(apart(shape(there), grip) < 1e-6, `${id}: ends exactly in the grip`);
  const turn = (k) => {
    const h = held(id);
    placeBetween(h, k, stood, 0.1, 0);
    return new THREE.Quaternion().setFromRotationMatrix(shape(h));
  };
  const whole = turn(0).angleTo(turn(1));
  ok(Math.abs(turn(0).angleTo(turn(0.5)) - whole / 2) < 1e-4, `${id}: turns evenly on the way`);
}
{
  const friend = held("shovel");
  placeBetween(friend, 0, null, 0.1, 0);
  const at = shape(friend);
  const top = TOP.clone().transformDirection(at);
  const foot = new THREE.Vector3().applyMatrix4(at);
  const along = HAND.clone().sub(foot);
  ok(
    top.y > 0.9 && along.clone().cross(top).length() < 1e-6 && Math.abs(foot.y - (0.1 - 0.12)) < 1e-6,
    "a friend's shovel stands on the ground with its shaft in the hand",
  );
  ok(top.z < 0, "and leans away from the friend, towards the wall");
}

{
  const stood = { x: 3, y: 0, z: 4, yaw: 0 };
  const half = held("chair");
  placeBetween(half, 0.5, stood, 0, 0);
  const back = half.m.grip.clone().applyMatrix4(shape(half));
  const before = half.m.grip.clone().add(new THREE.Vector3(stood.x, stood.y, stood.z));
  ok(back.distanceTo(before.lerp(HAND, 0.5)) < 1e-6, "a chair's back moves evenly from where it stood to the hand");
}

{
  const avatar = { root: new THREE.Group(), pose: newPose(), look: { scale: 1, bulk: 1 } };
  const view = new WeaponView(new THREE.Scene(), world, avatar);
  const at = (id, carried) => {
    view.updateHeld(id, true, 0, carried);
    return view.heldItem.holder.matrix.clone();
  };
  view.stood = { w: "chair", x: 0, y: 0, z: -0.8, yaw: 0 };
  ok(apart(at("axe", 0.2), at("axe", 1)) < 1e-9, "another weapon taken meanwhile is simply in the grip");
  ok(apart(at("chair", 0.2), at("chair", 1)) > 0.1, "the chair is on its way");
}
{
  const avatar = { root: new THREE.Group(), pose: newPose(), look: { scale: 1, bulk: 1 } };
  const open = { heightAt: () => 0, normalAt: (_x, _z, o) => o.set(0, 1, 0), collide: () => false, isOnRoad: () => false };
  const view = new WeaponView(new THREE.Scene(), open, avatar);
  const from = new THREE.Vector3(0, 1.5, 0);
  for (const [id, far] of [
    ["snowball", 15],
    ["bottle", 8],
    ["baguette", 12],
  ]) {
    const target = new THREE.Vector3(0, 1.2, -far);
    view.throwFrom(id, from, 0, target);
    let miss = Infinity;
    let top = 0;
    let landed = [];
    for (let t = 0; t < 5 && !landed.length; t += 1 / 60)
      landed = view.updateProjectiles(1 / 60, (h) => {
        miss = Math.min(miss, target.distanceTo(new THREE.Vector3(h.x, h.y, h.z)));
        top = Math.max(top, h.y);
        return false;
      });
    ok(miss < 0.3 && top > 1.6 && landed[0]?.y < 0.1, `a thrown ${id} arcs up, passes its target ${far} m away and falls (${miss.toFixed(2)} m off)`);
  }
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
