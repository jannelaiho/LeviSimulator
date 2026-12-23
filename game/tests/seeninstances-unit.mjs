import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { SeenInstances, seesInstance, shapeSphere } from "./src/render/seenInstances.ts";
export { DrawnViews } from "./src/render/drawnViews.ts"; export * as THREE from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { SeenInstances, seesInstance, shapeSphere, DrawnViews, THREE } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};
let seed = 11;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 900);
camera.position.set(10, 30, -5);
camera.lookAt(80, 12, 60);
const sun = new THREE.DirectionalLight();
sun.position.set(300, 90, 120);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 900 });
sun.shadow.camera.updateProjectionMatrix();

const tree = new THREE.ConeGeometry(0.4, 1, 7).translate(0, 0.5, 0);
const shape = shapeSphere(tree);
const p = tree.getAttribute("position");
const inside = (view, matrix) => {
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) if (view.containsPoint(v.fromBufferAttribute(p, i).applyMatrix4(matrix))) return true;
  return false;
};

const views = new DrawnViews().take(camera, sun);
ok(views.shade !== null, "a shadow map that is drawn again gets a view");
const spots = Array.from({ length: 6000 }, () => {
  const h = 2 + random() * 14;
  return new THREE.Matrix4().compose(
    new THREE.Vector3((random() - 0.5) * 700, random() * 40, (random() - 0.5) * 700),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), random() * 6),
    new THREE.Vector3(h * 0.7, h, h * 0.7),
  );
});
for (const [name, view] of [
  ["picture", views.picture],
  ["shadow map", views.shade],
]) {
  let kept = 0,
    lost = 0,
    shown = 0;
  for (const m of spots) {
    const keep = seesInstance(view, m.elements, 0, shape);
    const seen = inside(view, m);
    if (keep) kept++;
    if (seen) shown++;
    if (seen && !keep) lost++;
  }
  ok(!lost && shown > 100, `no tree that shows in the ${name} is left out (${shown} of ${spots.length})`);
  ok(kept < shown * 1.6, `few others are drawn for it (${kept})`);
}

{
  const before = sun.shadow.matrix.clone();
  sun.shadow.autoUpdate = false;
  sun.position.x += 40;
  const held = new DrawnViews().take(camera, sun);
  ok(sun.shadow.matrix.equals(before), "a shadow map that is kept keeps its place");
  sun.shadow.needsUpdate = true;
  held.take(camera, sun);
  ok(held.shade !== null && !sun.shadow.matrix.equals(before), "and moves when it is drawn again");
  sun.castShadow = false;
  ok(held.take(camera, sun).shade === null, "without shadows there is nothing to see to");
}

{
  const set = new SeenInstances(tree, new THREE.MeshLambertMaterial(), 3, "seen", { colored: true });
  const matrices = new Float32Array(5 * 16).map((_, i) => i);
  const colors = new Float32Array(5 * 3).map((_, i) => i);
  const { mesh } = set;
  ok(!mesh.visible, "nothing is drawn before the first pick");
  set.clear();
  set.add(matrices, colors, 4);
  set.add(matrices, colors, 1);
  set.send();
  ok(
    mesh.visible && mesh.count === 2 && mesh.instanceMatrix.array[0] === 64 && mesh.instanceMatrix.array[16] === 16,
    "the picked ones stand one after the other",
  );
  ok(mesh.instanceColor.array[0] === 12 && mesh.instanceColor.array[3] === 3, "each with its own colour");
  ok(mesh.instanceMatrix.updateRanges[0].count === 32 && mesh.instanceMatrix.updateRanges.length === 1, "only those are sent");
  for (let i = 0; i < 5; i++) set.add(matrices, colors, i);
  set.send();
  ok(mesh.count === 3, "a full set takes no more");
  set.clear();
  set.send();
  ok(!mesh.visible, "an empty set is not drawn");
}
{
  const set = new SeenInstances(tree, new THREE.MeshLambertMaterial(), 3, "shade", { shade: true });
  set.add(new Float32Array(16), null, 0);
  set.send();
  set.mesh.onBeforeRender();
  const inPicture = set.mesh.count;
  set.mesh.onBeforeShadow();
  ok(set.mesh.castShadow && inPicture === 0 && set.mesh.count === 1, "a shadow set throws shadows and is left out of the picture only");
}

process.exit(bad ? 1 : 0);
