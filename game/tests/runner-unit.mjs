import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { Runners } from "./src/drive/runner.ts";`,
      `export { makeLook } from "./src/npc/look.ts";`,
      `export { Rng } from "./src/npc/rng.ts";`,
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
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {} }, location: { search: "", hash: "", href: "http://x/" } });
const { Runners, makeLook, Rng, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const npcs = { extras: [] };
const runners = new Runners(npcs);
const drawn = [];
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
camera.updateMatrixWorld();
const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
const frame = () => {
  drawn.length = 0;
  const batch = { add: (x, y, z, yaw, pose, look, lod) => drawn.push({ x, z, yaw, look, lod, shL: pose.shL, hipL: pose.hipL }) };
  for (const draw of npcs.extras) draw({ time: 1, dt: 0.1, cam: camera.position, frustum, batch });
};

const look = makeLook(new Rng(3), "local");
const r = runners.add(look);
r.z = -10;
frame();
ok(drawn.length === 1 && drawn[0].look === look && drawn[0].lod === 0, "a runner is drawn with the villagers, as the person they were in the vehicle");
const standing = drawn[0].hipL;

r.speed = 5;
frame();
const stride = drawn[0].hipL;
frame();
ok(stride !== standing && drawn[0].hipL !== stride, "somebody who runs moves their legs");

r.speed = 0;
r.armsUp = true;
frame();
ok(drawn[0].shL > 2, "an angry owner throws both arms up");

r.z = 10;
frame();
ok(drawn.length === 0, "nobody behind the camera is drawn");

r.z = -10;
runners.remove(r);
frame();
ok(drawn.length === 0, "a runner who is gone is not drawn");

if (failed) process.exit(1);
