import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/fx/spindrift.ts"; export { fellY } from "./src/world/fell.ts"; export * as THREE from "three";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [`${root}node_modules`],
  write: false,
  logLevel: "silent",
});
const { Spindrift, driftAmount, fellY, THREE } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const TOP = fellY(500);
const VALLEY = fellY(250);
const light = { hemi: new THREE.HemisphereLight(), dir: new THREE.DirectionalLight() };
let samples = 0;
let base = TOP;
const height = (x, z) => base + x * 0.05 + z * 0.02;
const make = (woods = () => 0) => {
  samples = 0;
  return new Spindrift(
    new THREE.Texture(),
    (x, z) => {
      samples++;
      return height(x, z);
    },
    woods,
  );
};
const windy = { windMs: 5, tempC: -8, blowX: 6, blowZ: 0 };
const cam = new THREE.Vector3(10, TOP + 3, 20);
const uniform = (d, name) => d.mesh.material.uniforms[name].value;

ok(driftAmount(0.5, -10) === 0 && driftAmount(1.2, -10) === 0, "calm air lifts no snow");
ok(driftAmount(2, -10) < driftAmount(3, -10) && driftAmount(3, -10) < driftAmount(4.2, -10), "more wind lifts more snow");
ok(driftAmount(8, 2) === 0, "wet snow in a thaw stays put");

const d = make();
d.update(1 / 60, cam, { ...windy, windMs: 0.4 }, light);
ok(!d.mesh.visible && samples === 0, "calm: nothing drawn, no ground sampled");
base = VALLEY;
d.update(1 / 60, new THREE.Vector3(10, VALLEY + 3, 20), windy, light);
ok(!d.mesh.visible && samples === 0, "below the tree line: nothing drawn, no ground sampled");
base = TOP;

d.update(1 / 60, cam, windy, light);
ok(d.mesh.visible && samples > 0, "wind on the open fell: drawn");
samples = 0;
d.update(1 / 60, cam, windy, light);
ok(samples <= 1, "standing still samples no more ground");

const rowsMatch = (drift) => {
  const g = drift.mesh.geometry.attributes.ground.array;
  const p = drift.mesh.geometry.attributes.position.array;
  const o = drift.mesh.position;
  for (let i = 0; i < g.length / 2; i++) if (Math.abs(g[i * 2] - height(p[i * 3] + o.x, p[i * 3 + 2] + o.z)) > 1e-3) return false;
  return true;
};
for (const [dx, dz] of [
  [3, 0],
  [-3, 0],
  [0, 6],
  [0, -9],
  [6, -3],
  [-6, 3],
  [500, 500],
]) {
  cam.x += dx;
  cam.z += dz;
  samples = 0;
  d.update(1 / 60, cam, windy, light);
  ok(rowsMatch(d), `every corner sits on the ground after moving ${dx}, ${dz} (${samples} samples)`);
}
cam.x += 3;
samples = 0;
d.update(1 / 60, cam, windy, light);
ok(samples < 60, "a step resamples one row, not the whole sheet");

const at = (drift, x, z) => {
  const { x: cx, y: cz } = uniform(drift, "uDir");
  const pan = uniform(drift, "uPan");
  const c = uniform(drift, "uCam");
  return [(x - c.x) * cx + (z - c.z) * cz + pan.x, -(x - c.x) * cz + (z - c.z) * cx + pan.y];
};
const gap = (a, b) => {
  const m = (((a - b) % 240) + 240) % 240;
  return Math.min(m, 240 - m);
};
const still = { ...windy, blowX: 0.02, blowZ: 0 };
let before = at(d, cam.x + 5, cam.z + 5);
const spot = [cam.x + 5, cam.z + 5];
cam.x += 11;
cam.z -= 7;
d.update(1 / 60, cam, still, light);
let after = at(d, ...spot);
ok(gap(before[0], after[0]) < 1e-3 && gap(before[1], after[1]) < 1e-3, "the pattern stays on the ground when the camera moves");

before = at(d, cam.x + 40, cam.z);
d.update(1 / 60, cam, { ...windy, blowX: 0, blowZ: 6 }, light);
after = at(d, cam.x + 40, cam.z);
ok(gap(before[0], after[0]) < 0.05 && gap(before[1], after[1]) < 0.05, "a wind shift turns the ribbons slowly");
for (let i = 0; i < 60 * 40; i++) d.update(1 / 60, cam, { ...windy, blowX: 0, blowZ: 6 }, light);
ok(uniform(d, "uDir").y > 0.999, "the ribbons end up running with the new wind");

const woods = make(() => 1);
woods.update(1 / 60, cam, windy, light);
const cover = woods.mesh.geometry.attributes.ground.array;
ok(
  cover.every((v, i) => i % 2 === 0 || v === 0),
  "no ribbons among trees",
);

d.hide();
ok(!d.mesh.visible, "hidden indoors and on low graphics");
process.exit(bad ? 1 : 0);
