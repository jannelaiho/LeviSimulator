import { build } from "./helpers/build.mjs";

globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.location = { search: "", hash: "", href: "http://localhost/" };
globalThis.document = { createElement: () => ({ style: {}, getContext: () => null }), addEventListener() {} };
globalThis.addEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false });
globalThis.screen = { width: 1920, height: 1080 };

const out = await build({
  stdin: {
    contents: [
      `export { loc } from "./src/npc/localMatrix.ts";`,
      `export { carrierMatrix } from "./src/world/lifts.ts";`,
      `export { fuse } from "./src/render/fuse.ts";`,
      `export { restAt, weaponModel } from "./src/player/weaponView.ts";`,
      `export * as THREE from "three";`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { loc, carrierMatrix, fuse, restAt, weaponModel, THREE } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const apart = (a, b) => Math.max(...Array.from(a, (v, i) => Math.abs(v - b[i])));
const turned = (x, y, z, order, at) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z, order)).setPosition(at);

const parent = turned(0.4, 1.9, -0.7, "ZXY", new THREE.Vector3(12, 3, -8)).scale(new THREE.Vector3(1.1, 1.1, 1.1));
const at = new THREE.Vector3(0.2, -0.4, 0.1);
let worst = 0;
for (const rx of [-2.5, -0.3, 0, 0.9, 3]) {
  const long = new THREE.Matrix4().multiplyMatrices(parent, turned(rx, 0, 0, "XYZ", at));
  worst = Math.max(worst, apart(loc(new THREE.Matrix4(), parent, at.x, at.y, at.z, rx, 0, 0, "ZYX").elements, long.elements));
  worst = Math.max(worst, apart(loc(parent.clone(), parent, at.x, at.y, at.z, rx, 0, 0, "XYZ").elements, long.elements));
  const own = parent.clone();
  worst = Math.max(worst, apart(loc(own, own, at.x, at.y, at.z, rx, 0, 0, "XYZ").elements, long.elements));
}
ok(worst < 1e-12, "a limb that only bends gets the same matrix by the short way, also when it is written over its parent");

worst = 0;
for (const lean of [0, -0.5])
  for (let yaw = -3; yaw < 3; yaw += 0.37) {
    const long = new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, yaw, 0, "YXZ")), new THREE.Vector3(1, 1, 1));
    const row = new Float32Array(32);
    carrierMatrix(row, 16, at, new THREE.Vector3(Math.sin(yaw) * 4, 1.5, Math.cos(yaw) * 4), Math.cos(lean), Math.sin(lean));
    worst = Math.max(worst, apart(row.subarray(16), long.elements));
  }
ok(worst < 1e-6, "a lift carrier faces along its cable, and one on a drag lift leans back as before");

const world = { heightAt: () => 7 };
const corners = (o) => {
  const found = [];
  const v = new THREE.Vector3();
  o.updateMatrixWorld(true);
  o.traverse((m) => {
    const p = m.geometry?.attributes.position;
    if (!p) return;
    const own = m.geometry.attributes.color;
    const index = m.geometry.index;
    for (let i = 0; i < (index?.count ?? p.count); i++) {
      const k = index ? index.getX(i) : i;
      const c = own ? [own.getX(k), own.getY(k), own.getZ(k)] : m.material.color.toArray();
      found.push([...v.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld).toArray(), ...c].map((n) => (Math.round(n * 1e3) / 1e3 + 0).toFixed(3)).join());
    }
  });
  return found.sort().join(";");
};
const meshes = (o) => {
  let n = 0;
  o.traverse((m) => (n += m.isMesh ? 1 : 0));
  return n;
};
const kinds = ["pole", "ski", "shovel", "baguette", "chair", "sign", "bottle"];
ok(
  kinds.every((k) => corners(fuse(restAt(weaponModel(k), world, 30, -20, 0.8))) === corners(restAt(weaponModel(k), world, 30, -20, 0.8))),
  "a thing lying on the ground keeps every corner and colour when its parts become one mesh",
);
const parts = kinds.map((k) => meshes(fuse(restAt(weaponModel(k), world, 0, 0, 0))));
ok(
  parts.slice(0, 6).every((n) => n === 1),
  "a solid thing is drawn in one go",
);
ok(parts[6] === 3, "see-through parts stay on their own");

const lamp = new THREE.Group();
const part = (emissive) => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: "#e0b030", emissive }));
lamp.add(part(0), part(0), part(0x3a2a00), part(0x3a2a00));
fuse(lamp);
ok(lamp.children.length === 2 && lamp.children.some((m) => m.material.emissive.getHex() === 0x3a2a00), "parts that glow keep their glow");

console.log(failed ? `${failed} checks failed` : "all checks passed");
process.exit(failed ? 1 : 0);
