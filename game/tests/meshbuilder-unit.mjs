// Node unit checks for MeshBuilder (src/world/mesh.ts): once a builder has made its geometry it lets go of its
// number arrays, which held several hundred MB on the title screen and got the page killed on iPhones.
import { build } from "esbuild";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { MeshBuilder, Proto, C, vertexSlice } from "./src/world/mesh.ts"; export * as THREE from "three";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { MeshBuilder, Proto, C, vertexSlice, THREE } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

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

if (fails) {
  console.log(`${fails} failed`);
  process.exit(1);
}
console.log("meshbuilder: all ok");
