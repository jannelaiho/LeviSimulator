// builders let go of their arrays once built: held, they were several hundred MB and got the page killed on iPhones
import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { MeshBuilder, Proto, C, Chunked, DeferredMeshes, vertexSlice } from "./src/world/mesh.ts"; export * as THREE from "three";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { MeshBuilder, Proto, C, Chunked, DeferredMeshes, vertexSlice, THREE } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) fails++;
};

const proto = new Proto([{ geo: new THREE.BoxGeometry(1, 1, 1), color: C("#ff0000") }], true);
const b = new MeshBuilder(true, true);
b.add(proto, new THREE.Matrix4().makeTranslation(5, 0, 0), null, null, [1, 2, 3, 4]);
b.add(proto, new THREE.Matrix4().makeTranslation(-5, 0, 0), null, null, [1, 2, 3, 4]);
const nv = proto.pos.length / 3;
const g = b.geometry();
check(g.getAttribute("position").count === nv * 2, `geometry has both copies (${g.getAttribute("position").count} vertices)`);
check(g.getAttribute("uv").count === nv * 2 && g.getAttribute("aExtra").count === nv * 2, "uv and extra attributes kept");
check(g.index.count === proto.idx.length * 2, "index covers both copies");
check(Math.abs(g.boundingBox.max.x - 5.5) < 1e-6 && Math.abs(g.boundingBox.min.x + 5.5) < 1e-6, "bounds computed before the arrays are released");
const held = b.pos.length + b.nor.length + b.col.length + b.uv.length + b.idx.length + b.extra.length;
check(held === 0, `builder holds no vertex data after building (${held} numbers left)`);

const nor = g.getAttribute("normal"),
  col = g.getAttribute("color");
check(nor.array instanceof Int8Array && nor.itemSize === 4 && nor.normalized, "normals are normalised bytes, padded to 4");
check(col.array instanceof Uint16Array && col.itemSize === 4 && col.normalized, "colours are normalised 16-bit, padded to 4");
let nErr = 0,
  cErr = 0;
for (let i = 0; i < nv; i++) {
  for (let k = 0; k < 3; k++) nErr = Math.max(nErr, Math.abs(nor.getComponent(i, k) - proto.nor[i * 3 + k]));
  cErr = Math.max(cErr, Math.abs(col.getX(i) - 1), Math.abs(col.getY(i)), Math.abs(col.getW(i) - 1));
}
check(nErr <= 0.5 / 127 + 1e-6, `normals within half a step (${nErr.toFixed(4)})`);
check(cErr < 1e-6, "colours exact, alpha 1");
const part = vertexSlice(nor, 2, 5);
check(part.array instanceof Int8Array && part.count === 3 && part.normalized && part.getX(0) === nor.getX(2), "a slice keeps the type, layout and values");

const turned = new MeshBuilder();
const rot = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.4, 0.4, 0));
turned.add(proto, rot, new THREE.Color(0.3, 0.55, 0.07));
const tg = turned.geometry();
const tn = tg.getAttribute("normal"),
  tc = tg.getAttribute("color");
const want = new THREE.Vector3();
const nm = new THREE.Matrix3().getNormalMatrix(rot);
let tnErr = 0,
  tcErr = 0;
for (let i = 0; i < nv; i++) {
  want
    .set(proto.nor[i * 3], proto.nor[i * 3 + 1], proto.nor[i * 3 + 2])
    .applyMatrix3(nm)
    .normalize();
  tnErr = Math.max(tnErr, Math.abs(tn.getX(i) - want.x), Math.abs(tn.getY(i) - want.y), Math.abs(tn.getZ(i) - want.z));
  tcErr = Math.max(tcErr, Math.abs(tc.getX(i) - 0.3), Math.abs(tc.getY(i)), Math.abs(tc.getZ(i)));
}
check(tnErr > 0 && tnErr <= 0.5 / 127 + 1e-6, `turned normals round to the nearest step (${tnErr.toFixed(4)})`);
check(tcErr <= 0.5 / 65535 + 1e-7, `a mid colour keeps 16-bit precision (${tcErr.toExponential(1)})`);

const bad = new MeshBuilder();
bad.add(proto, new THREE.Matrix4(), new THREE.Color(Number.NaN, 1, 1));
check(bad.geometry().getAttribute("color").array instanceof Float32Array, "a NaN colour falls back to float");

const hot = new MeshBuilder();
hot.add(proto, new THREE.Matrix4(), new THREE.Color(3, 1, 1));
const hg = hot.geometry();
check(hg.getAttribute("color").array instanceof Float32Array && Math.abs(hg.getAttribute("color").getX(0) - 3) < 1e-6, "colours above 1 stay float");
const hotPart = vertexSlice(hg.getAttribute("color"), 1, 4);
check(hotPart.array instanceof Float32Array && hotPart.itemSize === 3 && !hotPart.normalized && hotPart.count === 3, "a slice of float colours stays float");

const sphereProto = new Proto([{ geo: new THREE.SphereGeometry(0.7, 7, 5), color: C("#ff00ff") }], true);
const fill = (b) => {
  const tint = new THREE.Color(0.5, 0.25, 1),
    paint = new THREE.Color(0.1, 0.9, 0.3),
    m = new THREE.Matrix4(),
    extra = [7, 8, 9, 10];
  for (let i = 0; i < 6; i++) {
    m.makeRotationFromEuler(new THREE.Euler(i * 0.3, i * 0.7, 0)).setPosition(i * 1.37, i * 0.11, -i * 2.9);
    b.add(i % 2 ? sphereProto : proto, m, i % 3 ? tint : null, i % 2 ? paint : null, i % 4 ? extra : undefined);
    // a caller's scratch values change after the call: a deferred builder must have copied them
    tint.r += 0.05;
    paint.g -= 0.1;
    extra[0]++;
    m.identity();
    if (i % 2) {
      const base = b.count;
      b.pos.push(i, 0, 0, i, 1, 0, i + 1, 1, 0);
      b.nor.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
      b.col.push(0.2, 0.4, 0.6, 0.2, 0.4, 0.6, 0.2, 0.4, 0.6);
      b.uv.push(0, 0, 0, 1, 1, 1);
      b.extra.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      b.idx.push(base, base + 1, base + 2);
    } else b.tri([i, 2, 0], [i, 3, 0], [i + 1, 3, 1], new THREE.Color(0.9, 0.8, 0.7));
  }
  return b;
};
const eager = fill(new MeshBuilder(true, true));
const lazy = fill(new MeshBuilder(true, true, true));
check(
  lazy.count === eager.count && !lazy.empty && lazy.pos.length < eager.pos.length,
  `a deferred builder counts its vertices before making them (${lazy.count})`,
);
const eg = eager.geometry(),
  lg = lazy.geometry();
const same = (a, b) =>
  a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;
for (const k of ["position", "normal", "color", "uv", "aExtra"])
  check(same(eg.getAttribute(k).array, lg.getAttribute(k).array), `deferred ${k} matches the eager build byte for byte`);
check(same(eg.index.array, lg.index.array), "deferred index matches the eager build byte for byte");
check(lazy.pos.length + lazy.idx.length === 0 && lazy.count === 0, "a deferred builder lets go of everything once built");

const dm = new DeferredMeshes();
const set = new Chunked(100, 1000, false, false, true);
const mat = new THREE.MeshBasicMaterial();
const at = (x, z) => set.at(x, z).add(proto, new THREE.Matrix4().makeTranslation(x, 0, z));
at(50, 50); // the camera's chunk
at(50, -350); // ahead, 300 m off
at(50, 650); // behind, out of reach
at(-850, 50); // far to the side
const meshes = new Map();
for (const k of set.map.keys()) meshes.set(k, dm.mesh(set, k, mat, 400));
const meshAt = (x, z) => meshes.get(set.key(x, z));
check(dm.waiting === 4 && !meshAt(50, 50).geometry.getAttribute("position"), "deferred chunks start unbuilt");
const cam = new THREE.PerspectiveCamera(60, 1, 0.3, 3000);
cam.position.set(50, 10, 60);
cam.lookAt(50, 10, -1000);
cam.updateProjectionMatrix();
// the show window is 8 ms of the wall clock: hold the clock still so a busy machine cannot let it lapse mid-loop
const realNow = performance.now.bind(performance);
const frozen = realNow();
performance.now = () => frozen;
dm.look(cam);
for (const [k, m] of meshes) dm.show(m, Math.hypot(...set.centre(k).map((v, i) => v - (i ? 60 : 50))) < 450);
check(
  !!meshAt(50, 50).geometry.getAttribute("position") && !!meshAt(50, -350).geometry.getAttribute("position"),
  "chunks in range and in view are built when shown",
);
performance.now = realNow;
check(meshAt(50, 50).geometry.boundingSphere.radius > 0, "a built chunk has real bounds");
check(!meshAt(50, 650).geometry.getAttribute("position") && !meshAt(-850, 50).geometry.getAttribute("position"), "chunks out of range stay unbuilt");
dm.update(50, 60);
check(dm.waiting === 1 && !!meshAt(50, 650).geometry.getAttribute("position"), "the background builder takes what is within reach");
dm.drawRange = 100;
const lazy2 = new Chunked(100, 1000, false, false, true);
lazy2.at(50, -550).add(proto, new THREE.Matrix4().makeTranslation(50, 0, -550));
const k2 = lazy2.key(50, -550);
const m2 = dm.mesh(lazy2, k2, mat, 1000);
dm.show(m2, true);
check(!m2.geometry.getAttribute("position"), "a chunk beyond the phones' draw range waits even when in view");
dm.buildAll();
check(dm.waiting === 0 && !!m2.geometry.getAttribute("position") && !!meshAt(-850, 50).geometry.getAttribute("position"), "buildAll builds the rest");

{
  const parts = new MeshBuilder(false, false, true);
  const cube = new Proto([{ geo: new THREE.BoxGeometry(1, 1, 1), color: C("#ffffff") }]);
  parts.add(cube, new THREE.Matrix4().makeTranslation(0, 5, 0));
  const mark = parts.mark();
  parts.add(cube, new THREE.Matrix4().makeTranslation(0, 5, 0));
  parts.bend(mark, (pos, i) => void (pos[i + 1] -= 2));
  const y = parts
    .geometry()
    .getAttribute("position")
    .array.filter((_, i) => i % 3 === 1);
  check(
    Math.max(...y.slice(0, y.length / 2)) === 5.5 && Math.max(...y.slice(y.length / 2)) === 3.5,
    "a ready-made part bends whole, and only the ones added after the mark",
  );
}

if (fails) {
  console.log(`${fails} failed`);
  process.exit(1);
}
console.log("meshbuilder: all ok");
