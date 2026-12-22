import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `
      export { placeSun } from "./src/art/sunDisc.ts";
      export { skylineSlope } from "./src/world/skyline.ts";
      export * as THREE from "three";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  nodePaths: [`${process.cwd()}/node_modules`],
  define: { "import.meta.env": '{"DEV":false}' },
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { placeSun, skylineSlope, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const check = (name, ok, got) => {
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : got);
  if (!ok) failed++;
};

const R = 0.05;
const GAME_R = 0.0215;
const land = skylineSlope(0, 210, 0, 0, 1);
const sun = (slope, { shown = 1, sunlight = 0, clear = 1 } = {}) => {
  const out = new THREE.Vector4(9, 9, 9, 9);
  const uniforms = { uSunDir: { value: new THREE.Vector3(0, slope, 1).normalize() }, uSunAmt: { value: shown } };
  placeSun({ uniforms, sun: sunlight, sunClear: clear, group: { position: new THREE.Vector3(0, 210, 0) } }, R, out);
  return out;
};
const edge = (share) => sun(land + GAME_R * (1.9 * share - 1));

check("a sun that does not show has no strength", sun(land, { shown: 0 }).w === 0, sun(land, { shown: 0 }).w);
check("the edge starts with the whole disc under the land", Math.abs(edge(0).y + R) < 1e-6, edge(0).y);
check("the edge peaks at about half a disc", edge(1).y > 0 && edge(1).y < 0.2 * R, edge(1).y);
check("the edge climbs", edge(0.3).y < edge(0.6).y && edge(0.6).y < edge(0.9).y, [edge(0.3).y, edge(0.6).y, edge(0.9).y]);
check("the edge stands on the style's own land", edge(0.5).z === 1, edge(0.5).z);
const day = (slope) => sun(slope, { shown: 0.05, sunlight: 0.05 });
check("a high sun stands at its true height", Math.abs(day(0.4).y - Math.atan(0.4)) < 1e-6 && day(0.4).z === 0, [day(0.4).y, day(0.4).z]);
check("a dim but clear January day shows the whole sun", day(0.04).w === 1, day(0.04).w);
check("a cloud over a low January sun hides it", sun(0.04, { shown: 0.3, sunlight: 0.05, clear: 0.05 }).w === 0.05);
const LAND = 0.14;
let last = -1;
let climbs = true;
for (let slope = 0; slope < 0.6; slope += 0.002) {
  const p = day(slope);
  const height = p.y + LAND * p.z;
  climbs &&= height > last && (last < 0 || height - last < 0.004);
  last = height;
}
check("the sun climbs without a hop, also over the highest land", climbs);
check("a sun in the south has the azimuth of the south", Math.abs(Math.abs(edge(1).x) - Math.PI) < 1e-6, edge(1).x);
check("a sky with no sun values is fine", (placeSun({ uniforms: {} }, R, new THREE.Vector4()), true));
process.exit(failed ? 1 : 0);
