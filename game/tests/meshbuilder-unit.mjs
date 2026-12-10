// Node unit checks for MeshBuilder (src/world/mesh.ts): once a builder has made its geometry it lets go of its
// number arrays, which held several hundred MB on the title screen and got the page killed on iPhones.
import { build } from "esbuild";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export { MeshBuilder, Proto, C } from "./src/world/mesh.ts"; export * as THREE from "three";`, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { MeshBuilder, Proto, C, THREE } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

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

if (fails) {
  console.log(`${fails} failed`);
  process.exit(1);
}
console.log("meshbuilder: all ok");
