// The forest leaves alone the blocks it has already hidden: what is shown must stay the same as when every block is gone through.
import { build } from "./helpers/build.mjs";

globalThis.location = { search: "" };
globalThis.localStorage = { getItem: () => null };
const out = await build({
  stdin: {
    contents: `
      export { Forest } from "./src/world/trees.ts";
      export { SeenInstances } from "./src/render/seenInstances.ts";
      export { DrawnViews } from "./src/render/drawnViews.ts";
      export { ParkingGroup } from "./src/render/parking.ts";
      export * as THREE from "three";
    `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { Forest, ParkingGroup, SeenInstances, DrawnViews, THREE } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

const BIG = 512;
const SMALL = BIG / 4;
const CELL = SMALL / 2;
function forest(picked = null) {
  const group = new ParkingGroup();
  const all = [];
  const mesh = (name, visible = false) => {
    const m = new THREE.Object3D();
    m.name = name;
    m.visible = visible;
    group.add(m);
    all.push(m);
    return m;
  };
  const big = [];
  for (let i = 0; i < 36; i++) {
    const x0 = (i % 6) * BIG;
    const z0 = Math.floor(i / 6) * BIG;
    const small = Array.from({ length: 16 }, (_, j) => {
      const sx = x0 + (j % 4) * SMALL;
      const sz = z0 + Math.floor(j / 4) * SMALL;
      const cells = Array.from({ length: 4 }, (_, c) => ({
        hi: [mesh(`hi ${i} ${j} ${c}`)],
        lo: [mesh(`lo ${i} ${j} ${c}`)],
        mid: [mesh(`mid ${i} ${j} ${c}`)],
        x0: sx + (c % 2) * CELL,
        z0: sz + Math.floor(c / 2) * CELL,
      }));
      const box = new THREE.Box3(new THREE.Vector3(sx, 0, sz), new THREE.Vector3(sx + SMALL, 20, sz + SMALL));
      return { mid: [mesh(`small ${i} ${j}`)], cells, box, x0: sx, z0: sz };
    });
    big.push({ imp: mesh(`imp ${i}`, true), mid: [mesh(`big ${i}`)], small, x0, z0 });
  }
  let calls = 0;
  const show = group.show.bind(group);
  group.show = (o, on) => (calls++, show(o, on));
  const self = Object.assign(Object.create(Forest.prototype), {
    group,
    big,
    gate: { stale: () => true },
    hdActive: false,
    styled: false,
    picked,
    nearCells: [[], []],
    mergedChunks: [],
    seenFrom: new THREE.Matrix4(),
    shadeFrom: new THREE.Matrix4(),
  });
  return {
    update: (camera, dist) => ((calls = 0), Forest.prototype.update.call(self, camera, dist), calls),
    shown: () => all.filter((m) => m.visible).map((m) => m.name),
    toPick: () => self.nearCells.map((cells, level) => cells.map((c) => (level ? c.lo : c.hi)[0].name).sort()),
    merged: () => self.mergedChunks.length,
    drawn: () => group.children.map((m) => m.name).sort(),
  };
}

const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 4000);
const kept = forest();
let same = true;
let most = 0;
let every = 0;
const step = (x, z, yaw) => {
  camera.position.set(x, 15, z);
  camera.rotation.set(0, yaw, 0);
  camera.updateMatrixWorld();
  const fresh = forest();
  every = fresh.update(camera, 1800);
  const calls = kept.update(camera, 1800);
  same &&= String(kept.shown()) === String(fresh.shown()) && String(kept.drawn()) === String(fresh.drawn());
  return calls;
};
step(100, 100, 0);
for (let i = 1; i <= 60; i++) most = Math.max(most, step(100 + i * 45, 100 + 900 * Math.sin(i / 9) ** 2, i / 5));
ok(same, "after a walk across the map the same trees are shown and drawn as from scratch");
for (const [x, z] of [
  [2900, 2900],
  [100, 100],
  [1500, 1500],
])
  step(x, z, 1);
ok(same, "and after three jumps to the other end");
const turn = step(1500, 1500, 1.02);
ok(most < every / 10, `no step of the walk goes through more than ${most} groups of ${every}`);
ok(turn < every / 12, `a turn of the head goes through ${turn} groups of ${every}`);
{
  const byTree = forest({});
  const byCell = forest();
  let match = true;
  let near = 0;
  let merged = 0;
  for (const [x, z, yaw] of [
    [100, 100, 0],
    [1500, 1500, 1],
    [1540, 1480, 2.5],
    [2900, 2900, 4],
  ]) {
    camera.position.set(x, 15, z);
    camera.rotation.set(0, yaw, 0);
    camera.updateMatrixWorld();
    byTree.update(camera, 1800);
    byCell.update(camera, 1800);
    const names = (level) =>
      byCell
        .shown()
        .filter((n) => n.startsWith(level))
        .sort();
    match &&= String(byTree.toPick()) === String([names("hi "), names("lo ")]) && !byTree.shown().some((n) => /^(hi|lo) /.test(n));
    match &&= byTree.merged() === 16 * byTree.shown().filter((n) => n.startsWith("big ")).length;
    near += byTree.toPick().flat().length;
    merged += byTree.merged();
  }
  ok(match && near > 0 && merged > 0, "picked tree by tree, the near cells are the ones that would be drawn whole, and are not drawn twice");
}
{
  const tree = new THREE.ConeGeometry(0.4, 1, 5).translate(0, 0.5, 0);
  const material = new THREE.MeshLambertMaterial();
  const row = (z, xs) => {
    const m = new THREE.InstancedMesh(tree, material, xs.length);
    xs.forEach((x, i) => {
      m.setMatrixAt(i, new THREE.Matrix4().makeScale(8, 8, 8).setPosition(x, 0, z));
      m.setColorAt(i, new THREE.Color(1, 1, 1));
    });
    m.computeBoundingSphere();
    m.userData.type = 0;
    return m;
  };
  const set = (shade) => [new SeenInstances(tree, material, 9, "set", { colored: true, shade })];
  const picked = { picture: [set(false), set(false)], shade: [set(true), set(true), set(true)] };
  const wood = Object.assign(Object.create(Forest.prototype), {
    picked,
    close: null,
    nearCells: [[{ hi: [row(-30, [0, 200])] }], [{ hi: [row(-120, [3, -300])] }]],
    mergedChunks: [{ mid: [row(-400, [5, 40]), row(300, [6])] }],
    seenFrom: new THREE.Matrix4(),
    shadeFrom: new THREE.Matrix4(),
    lodMeshes: [],
    geos: [],
    liteGeos: [],
    styled: true,
  });
  const eye = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
  eye.position.set(0, 2, 0);
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.position.set(0, 60, -445);
  Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 70, bottom: -70, near: 1, far: 900 });
  sun.shadow.camera.updateProjectionMatrix();
  const views = new DrawnViews().take(eye, sun);
  const at = (sets) => sets.map(([s]) => Array.from({ length: s.mesh.count }, (_, i) => s.mesh.instanceMatrix.array[i * 16 + 12]));
  wood.pick(views);
  ok(JSON.stringify(at(picked.picture)) === "[[0],[3]]", "the picture gets the near trees in view, each level its own");
  ok(JSON.stringify(at(picked.shade)) === "[[0],[3],[5,6]]", "the shadow map gets those towards the sun, merged far ones too");
  wood.nearCells[0].push({ hi: [row(-20, [1])] });
  wood.pick(views);
  const held = JSON.stringify(at(picked.picture));
  wood.applyHd();
  wood.pick(views);
  ok(held === "[[0],[3]]" && JSON.stringify(at(picked.picture)) === "[[0,1],[3]]", "a still view keeps its trees until the models change");
}
if (failed) process.exit(1);
console.log("ALL OK");
