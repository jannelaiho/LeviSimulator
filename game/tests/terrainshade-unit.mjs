// Node unit checks for the terrain sun-shade map (src/render/next/terrainShadeMath.ts): a ridge shades the ground
// on its far side from the sun and not the near side, a higher sun shortens the shadow, and the soft edge is soft.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { shadeMap } from "./src/render/next/terrainShadeMath.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { shadeMap } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

// 2000 m square, flat at 0 with a 200 m high, 80 m wide ridge running east-west along z = 0
const n = 201,
  size = 2000;
const h = new Float32Array(n * n);
for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = Math.abs(r - 100) <= 4 ? 200 : 0;
const res = 100;
const at = (map, x, z) => map[Math.floor((z + size / 2) / (size / res)) * res + Math.floor((x + size / 2) / (size / res))];
const sun = (elev) => ({ id: 1, res, dx: 0, dy: Math.sin(elev), dz: Math.cos(elev), pen: 0.012 }); // sun to the south (+z)

const low = shadeMap(h, n, size, sun(0.2));
ok(at(low, 0, -300) === 0, "the ground north of the ridge lies in its shadow under a low southern sun");
ok(at(low, 0, 300) === 255, "the ground south of the ridge, facing the sun, is lit");
ok(at(low, 0, -900) === 0, "the shadow reaches far: 200 m under an 11.5 degree sun shades about 990 m behind the ridge");
const high = shadeMap(h, n, size, sun(0.8));
ok(at(high, 0, -300) === 255 && at(high, 0, -100) === 0, "a higher sun shortens the shadow to about 195 m");
let soft = 0;
for (let z = -1000; z < 0; z += 20) {
  const v = at(low, 0, z);
  if (v > 0 && v < 255) soft++;
}
ok(soft >= 1, `the shadow's edge is soft (${soft} texels between dark and lit)`);
const below = shadeMap(h, n, size, { ...sun(0.2), dy: -0.1 });
ok(
  below.every((v) => v === 0),
  "a light below the horizon lights nothing",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
