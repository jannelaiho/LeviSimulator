import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/season/treeGeo.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const THREE = await import("three");
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const g = m.buildTreeGeometry();
const pos = g.getAttribute("position");
check(
  pos.count % 3 === 0 && g.getAttribute("color").count === pos.count && g.getAttribute("normal").count === pos.count,
  "the tree is plain triangles with colours and normals",
);
g.computeBoundingBox();
check(g.boundingBox.min.y >= -0.001 && g.boundingBox.max.y < 5 && g.boundingBox.max.x < 1.7, "the tree stands on the ground and stays within its footprint");

const downward = (() => {
  const n = g.getAttribute("normal");
  let down = 0;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < -0.5) down++;
  return down;
})();
check(downward >= 4 * 16 * 3, "the underside of every tier faces down so it is not culled from below");

const v = new THREE.Vector3();
let worst = 0;
for (let k = 0; k < m.TREE_LIGHTS - 1; k++) {
  m.treeLightLocal(k, v);
  const r = Math.hypot(v.x, v.z);
  worst = Math.max(worst, r - 1.6);
  if (v.y < 0.5 || v.y > 4.4) worst = 9;
}
check(worst <= 0, "every light sits on a branch tier, none floats outside the tree");
m.treeLightLocal(m.TREE_LIGHTS - 1, v);
check(v.x === 0 && v.z === 0 && v.y === m.TREE_STAR_Y, "the last light is the star on top");

if (failures) {
  console.log(`${failures} tree check(s) failed`);
  process.exit(1);
}
