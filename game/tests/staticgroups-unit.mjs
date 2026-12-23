import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/render/staticGroups.ts"; export * as THREE from "three";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { THREE } = M;
M.installStaticGroups();

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const scene = new THREE.Scene();
const world = new THREE.Group();
scene.add(world);
const meshes = [];
for (let i = 0; i < 100; i++) {
  const m = new THREE.Mesh();
  m.matrixAutoUpdate = false;
  m.position.set(i, 0, 0);
  m.updateMatrix();
  world.add(m);
  meshes.push(m);
}
const mover = new THREE.Mesh();
world.add(mover);

let mults = 0;
const mul = THREE.Matrix4.prototype.multiplyMatrices;
THREE.Matrix4.prototype.multiplyMatrices = function (a, b) {
  mults++;
  return mul.call(this, a, b);
};
const frame = () => {
  mults = 0;
  scene.updateMatrixWorld();
  return mults;
};

frame();
ok(meshes[42].matrixWorld.elements[12] === 42, "a static mesh gets its world position on the first frame");
const n = frame();
ok(n <= 2, `an unmoving scene recomputes only what updates itself (${n} multiplies for 101 objects)`);

world.position.set(0, 10, 0);
frame();
ok(meshes[42].matrixWorld.elements[13] === 10, "moving the group moves its children");
world.position.set(0, 0, 0);
frame();
ok(meshes[42].matrixWorld.elements[13] === 0, "and moving it back brings them back");

const late = new THREE.Mesh();
late.matrixAutoUpdate = false;
late.matrix.makeTranslation(5, 6, 7);
world.position.set(1, 0, 0);
frame();
world.add(late);
frame();
ok(late.matrixWorld.elements[12] === 6 && late.matrixWorld.elements[13] === 6, "a child added later with its own matrix gets a world matrix");

const other = new THREE.Group();
other.position.set(100, 0, 0);
scene.add(other);
frame();
other.attach(meshes[0]);
frame();
ok(Math.abs(meshes[0].matrixWorld.elements[12] - 1) < 1e-9, "a child moved to another group keeps its world position");

mover.position.set(3, 0, 0);
frame();
ok(mover.matrixWorld.elements[12] === 4, "a mesh that updates itself still moves under a static group");

const flagged = new THREE.Group();
scene.add(flagged);
frame();
flagged.matrixWorldNeedsUpdate = true;
flagged.updateMatrix();
ok(flagged.matrixWorldNeedsUpdate, "a group marked stale by other code stays marked");

const posed = new THREE.Group();
const leg = new THREE.Mesh();
leg.matrixAutoUpdate = false;
posed.add(leg);
scene.add(posed);
frame();
leg.matrix.makeTranslation(0, 3, 0);
leg.matrixWorldNeedsUpdate = true;
frame();
ok(leg.matrixWorld.elements[13] === 3, "a matrix written by hand and marked shows under an unmoving group");

const moved = new THREE.Group();
moved.add(new THREE.Mesh());
scene.add(moved);
frame();
moved.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, 9));
frame();
ok(moved.children[0].matrixWorld.elements[14] === 9, "applyMatrix4 on a group moves its children");

const car = new THREE.Group();
const body = new THREE.Group();
const panel = new THREE.Mesh();
body.add(panel);
car.add(body);
scene.add(car);
frame();
car.position.set(7, 0, 0);
const seat = car.localToWorld(new THREE.Vector3());
frame();
ok(seat.x === 7 && panel.matrixWorld.elements[12] === 7, "a group whose world matrix was read before the frame still moves its meshes");

const off = new THREE.Group();
const offKid = new THREE.Mesh();
off.add(offKid);
off.position.set(3, 0, 0);
scene.add(off);
frame();
offKid.matrixWorldNeedsUpdate = false;
off.localToWorld(new THREE.Vector3());
ok(!offKid.matrixWorldNeedsUpdate, "reading an unmoved group away from the origin does not mark its children");

const hid = new THREE.Group();
const hidKid = new THREE.Mesh();
hid.add(hidKid);
scene.add(hid);
frame();
hid.visible = false;
hidKid.position.set(1, 0, 0);
hid.position.set(5, 0, 0);
const hn = frame();
ok(hidKid.matrixWorld.elements[12] === 0 && hn < 5, `a hidden subtree is not recomputed (${hn} multiplies)`);
hid.visible = true;
frame();
ok(hidKid.matrixWorld.elements[12] === 6, "and catches up the frame it is shown");

const hidFar = new THREE.Group();
const hidFarKid = new THREE.Mesh();
hidFar.add(hidFarKid);
const holder = new THREE.Group();
holder.add(hidFar);
scene.add(holder);
frame();
hidFar.visible = false;
holder.position.set(0, 0, 9);
frame();
hidFar.visible = true;
frame();
ok(hidFarKid.matrixWorld.elements[14] === 9, "a hidden group still follows an ancestor that moved while it was hidden");

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
