// Node unit checks for the wall-trim quad writers (src/world/buildingTrim.ts): the one-colour quad is the per-corner
// quad with four equal colours, and the winding follows the requested normal.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { quadN, quadCols } from "./src/world/buildingTrim.ts"; export { MeshBuilder } from "./src/world/mesh.ts"; export * as THREE from "three";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { quadN, quadCols, MeshBuilder, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const P = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
];
const red = new THREE.Color(1, 0, 0);
const blue = new THREE.Color(0, 0, 1);
const one = new MeshBuilder(false, false);
quadN(one, ...P, red, [0, 0, 1]);
const four = new MeshBuilder(false, false);
quadCols(four, ...P, red, red, red, red, [0, 0, 1]);
ok(same(one.pos, four.pos) && same(one.col, four.col) && same(one.nor, four.nor) && same(one.idx, four.idx), "quadN is quadCols with four equal colours");
ok(same(one.idx, [0, 1, 2, 0, 2, 3]), "a quad facing +z is wound a, b, c");
const back = new MeshBuilder(false, false);
quadN(back, ...P, red, [0, 0, -1]);
ok(same(back.idx, [0, 2, 1, 0, 3, 2]), "a quad facing -z is wound the other way");
const grad = new MeshBuilder(false, false);
quadCols(grad, ...P, red, red, blue, blue, [0, 0, 1]);
ok(same(grad.col, [1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1]), "each corner keeps its own colour");
ok(grad.count === 4 && grad.nor.length === 12, "four vertices with a normal each");
process.exit(failed ? 1 : 0);
