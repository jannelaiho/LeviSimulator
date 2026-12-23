import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [`export { placeBetween, restAt, weaponModel } from "./src/player/weaponView.ts";`, `export * as THREE from "three";`].join("\n"),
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
const { placeBetween, restAt, weaponModel, THREE } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const HAND = new THREE.Vector3(3, 1, 4.4);
const world = { heightAt: () => 0.1 };
const TOP = new THREE.Vector3(0, 1, 0);

function held(id) {
  const m = weaponModel(id);
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  m.obj.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -2);
  m.obj.position.copy(m.grip).applyQuaternion(m.obj.quaternion).multiplyScalar(-1);
  holder.add(m.obj);
  holder.matrix.makeRotationY(0.4).setPosition(HAND);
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
  const there = held(id);
  const grip = shape(there);
  placeBetween(there, 1, stood, 0.1, 0);
  ok(apart(shape(there), grip) < 1e-6, `${id}: ends exactly in the grip`);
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

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
