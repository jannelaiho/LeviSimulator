import { build } from "./helpers/build.mjs";

const noop = () => {};
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ style: {}, getContext: () => null }), addEventListener: noop, documentElement: { classList: { add: noop } } };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "?lowgfx=1", href: "http://localhost/?lowgfx=1" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/render/budget.ts"; export * as THREE from "three";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { THREE } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const scene = new THREE.Scene();
const world = new THREE.Group();
world.name = "world";
scene.add(world);
const mat = new THREE.MeshBasicMaterial();
const stand = (name, x, z) => {
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), mat, 2);
  im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(x, 0, z));
  im.setMatrixAt(1, new THREE.Matrix4().makeTranslation(x + 5, 0, z));
  im.name = name;
  world.add(im);
  return im;
};
const near = stand("near-props", 1000, 1000);
const far = stand("far-props", -1000, -1000);
const treeNear = stand("trees-hi", 1000 + 150, 1000);
const camera = new THREE.PerspectiveCamera();
camera.position.set(1000, 5, 1000);

ok(M.BUDGET.on, "the budget is on for a low-end device");
M.distanceCull(scene, camera, 5000);
ok(near.visible, "an instanced mesh round the camera stays drawn, far from the world origin");
ok(!far.visible, "an instanced mesh far from the camera is skipped");
ok(!treeNear.visible, "trees have a shorter reach than other chunks");
M.restoreCull();
ok(near.visible && far.visible && treeNear.visible, "restoreCull puts every mesh back");

const grove = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), mat, 60);
for (let i = 0; i < 60; i++) grove.setMatrixAt(i, new THREE.Matrix4().makeTranslation(1000, 0, 1300));
grove.name = "trees-mid";
world.add(grove);
let now = 8000;
const drawn = () => {
  M.distanceCull(scene, camera, (now += 1000 / 60));
  const n = grove.visible ? grove.count : 0;
  M.restoreCull();
  return n;
};
camera.position.set(1000, 5, 1180);
ok(drawn() === 0, "a forest out of reach is not drawn");
const ride = (z, frames) => {
  let was = drawn(),
    most = 0;
  camera.position.z = z;
  for (let i = 0; i < frames; i++) {
    const n = drawn();
    most = Math.max(most, Math.abs(n - was));
    was = n;
  }
  return { most, n: was };
};
const come = ride(1205, 90);
ok(come.n === 60 && come.most <= 2, `a forest that comes within reach fills in tree by tree (${come.most} at most in a frame)`);
const go = ride(1180, 90);
ok(go.n === 0 && go.most <= 2, `and thins out the same way behind (${go.most})`);
camera.position.z = 1290;
ok(drawn() === 60, "after a far jump it stands there at once");
grove.visible = false;
M.distanceCull(scene, camera, (now += 16));
M.restoreCull();
grove.visible = true;
ok(drawn() === 60, "and so it does when another level of detail hands over to it");

const part = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), mat, 30);
for (let i = 0; i < 30; i++) part.setMatrixAt(i, new THREE.Matrix4().makeTranslation(1000, 0, 1420));
part.name = "trees-lo";
part.visible = false;
part.userData.whole = grove;
world.add(part);
M.distanceCull(scene, camera, (now += 2100));
M.restoreCull();
drawn();
grove.visible = false;
part.visible = true;
const parts = [];
for (let i = 0; i < 90; i++) {
  M.distanceCull(scene, camera, (now += 1000 / 60));
  parts.push(part.visible ? part.count : 0);
  M.restoreCull();
  grove.visible = false;
}
ok(
  parts[0] === 30 && parts.at(-1) === 0 && parts.every((n, i) => !i || parts[i - 1] - n <= 1),
  "a part out of reach that takes over from a whole forest thins out instead of vanishing",
);

const cell = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), mat, 30);
for (let i = 0; i < 30; i++) cell.setMatrixAt(i, new THREE.Matrix4().makeTranslation(1000, 0, 1420));
cell.name = "trees-lo";
cell.visible = false;
cell.userData.whole = part;
world.add(cell);
grove.visible = true;
part.visible = false;
M.distanceCull(scene, camera, (now += 2100));
M.restoreCull();
drawn();
grove.visible = false;
cell.visible = true;
M.distanceCull(scene, camera, (now += 1000 / 60));
ok(cell.visible && cell.count >= 29, `and so does a part of a part that was not drawn itself (${cell.count} of 30)`);
M.restoreCull();

process.exit(bad ? 1 : 0);
