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
const sun = (slope, { shown = 1, sunlight = 0 } = {}) => {
  const out = new THREE.Vector4(9, 9, 9, 9);
  const uniforms = { uSunDir: { value: new THREE.Vector3(0, slope, 1).normalize() }, uSunAmt: { value: shown } };
  placeSun({ uniforms, sun: sunlight, group: { position: new THREE.Vector3(0, 210, 0) } }, R, out);
  return out;
};
const edge = (share) => sun(land + GAME_R * (1.9 * share - 1));

check("a sun that does not show has no strength", sun(land, { shown: 0 }).w === 0, sun(land, { shown: 0 }).w);
check("the edge starts with the whole disc under the land", Math.abs(edge(0).z + R) < 1e-6, edge(0).z);
check("the edge peaks at about half a disc", edge(1).z > 0 && edge(1).z < 0.2 * R, edge(1).z);
check("the edge climbs", edge(0.3).z < edge(0.6).z && edge(0.6).z < edge(0.9).z, [edge(0.3).z, edge(0.6).z, edge(0.9).z]);
check("the sun of a full day stands at its true height", Math.abs(sun(0.4, { sunlight: 1 }).y + sun(0.4, { sunlight: 1 }).z - Math.atan(0.4)) < 1e-6);
check("a sun in the south has the azimuth of the south", Math.abs(Math.abs(edge(1).x) - Math.PI) < 1e-6, edge(1).x);
process.exit(failed ? 1 : 0);
