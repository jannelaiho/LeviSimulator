import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: `
export * as THREE from "three";
export { GeoBag } from "./src/interiors/geo.ts";
export { DINING_KEEPSAKES } from "./src/interiors/keepsakesDining.ts";
`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { THREE, GeoBag, DINING_KEEPSAKES } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (cond, msg) => {
  if (!cond) bad++;
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
};
const LIMIT = 4000;
const material = new THREE.MeshBasicMaterial();

/** Three of a kind hang in a room, `w` metres each; the widest room that has them is the measure. */
for (const [t, w, y] of [
  ["breadPole", 9.4, 2.72],
  ["ties", 14, 3],
]) {
  const b = new GeoBag();
  DINING_KEEPSAKES[t]({ b }, { t, x: 0, z: 0, w, y, h: 3.2 });
  const { geometry } = b.build({ solid: material }).children[0];
  const index = geometry.getIndex().array;
  const pos = geometry.getAttribute("position");
  const nor = geometry.getAttribute("normal");
  const each = index.length / 3;
  ok(each * 3 < LIMIT, `three ${t} stay under ${LIMIT} triangles (${each * 3})`);

  const [a, c, d, n] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  let turned = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [i0, i1, i2] = index.slice(i, i + 3);
    a.fromBufferAttribute(pos, i0);
    c.fromBufferAttribute(pos, i1).sub(a);
    d.fromBufferAttribute(pos, i2).sub(a);
    c.cross(d);
    n.set(0, 0, 0);
    for (const k of [i0, i1, i2]) n.add(d.fromBufferAttribute(nor, k));
    if (c.dot(n) <= 0) turned++;
  }
  ok(turned === 0, `every side of ${t} faces outwards (${turned} do not)`);

  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  ok(min.x >= -w / 2 - 0.05 && max.x <= w / 2 + 0.05, `${t} keeps to its ${w} m (${min.x.toFixed(2)} to ${max.x.toFixed(2)})`);
}
process.exit(bad ? 1 : 0);
