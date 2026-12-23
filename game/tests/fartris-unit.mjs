import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/world/farTris.ts"; export * as THREE from "three";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { THREE, FarLod, thinGeometry, farTrisFrame, FAR_PROPS } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

function soup(big, small) {
  const pos = [];
  const idx = [];
  const tri = (s) => {
    const i = pos.length / 3;
    pos.push(0, 0, 0, s, 0, 0, 0, s, 0);
    idx.push(i, i + 1, i + 2);
  };
  for (let i = 0; i < big; i++) tri(1);
  for (let i = 0; i < small; i++) tri(0.1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(pos.slice(), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

const g = soup(10, 90);
const thin = thinGeometry(g, 0.02);
ok(thin && thin.index.count === 30, "tiny triangles (area 0.005) are dropped and the 0.5 m² ones kept");
ok(
  thin.getAttribute("position") === g.getAttribute("position") && thin.getAttribute("color") === g.getAttribute("color"),
  "the thinned geometry shares the vertex attributes",
);
ok(
  thin.boundingSphere !== g.boundingSphere && thin.boundingSphere.radius === g.boundingSphere.radius,
  "it keeps the bounding sphere so culling does not change",
);
ok(thinGeometry(soup(100, 2), 0.02) === null, "when almost nothing would go, the full geometry is used");
ok(thinGeometry(g, 0.0001) === null, "a threshold below every triangle changes nothing");

const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
const lod = new FarLod(FAR_PROPS, 0, 0, 37.5);
const T1 = FAR_PROPS[0].from;
const T2 = FAR_PROPS[1].from;
farTrisFrame();
lod.apply(mesh, 37.5 + T1 - 20, 0);
ok(mesh.geometry === g, "inside the first range the chunk keeps its full geometry");
lod.apply(mesh, 37.5 + T1 + 5, 0);
ok(mesh.geometry !== g && mesh.geometry.index.count === 30, "past the first range it draws the thinned geometry");
const first = mesh.geometry;
lod.apply(mesh, 37.5 + T1 - 5, 0);
ok(mesh.geometry === first, "hysteresis: just inside the range it keeps the far geometry");
lod.apply(mesh, 37.5 + T1 - 30, 0);
ok(mesh.geometry === g, "well inside it goes back to full detail");
ok(lod.nearGeometry(mesh) === g, "the full geometry is still reachable while a far one shows");
lod.apply(mesh, 37.5 + T2 + 10, 0);
ok(mesh.geometry.index.count === 30, "past the second range it thins again, and never to more triangles");

farTrisFrame();
lod.apply(mesh, 37.5 + T1 + 5, 0);
ok(mesh.geometry !== g, "far geometry is showing before the reset");
lod.reset(mesh);
ok(mesh.geometry === g, "reset puts the full geometry back");
farTrisFrame();
lod.apply(mesh, 37.5 + T1 + 5, 0);
ok(mesh.geometry !== g && mesh.geometry.index.count === 30, "and the thinned one is built again from the edited vertices");

const meshes = [0, 1, 2, 3, 4].map(() => new THREE.Mesh(soup(10, 90), new THREE.MeshBasicMaterial()));
const lods = meshes.map(() => new FarLod(FAR_PROPS, 0, 0, 37.5));
farTrisFrame();
meshes.forEach((m, i) => lods[i].apply(m, 37.5 + T1 + 5, 0));
const done = meshes.filter((m) => m.geometry.index.count === 30).length;
ok(done === 3, `only a few chunks are thinned in one frame (${done})`);
farTrisFrame();
meshes.forEach((m, i) => lods[i].apply(m, 37.5 + T1 + 5, 0));
ok(
  meshes.every((m) => m.geometry.index.count === 30),
  "the rest follow on the next frame",
);

process.exit(bad ? 1 : 0);
