import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `
      export { CameraGate } from "./src/world/cameraGate.ts";
      export * as THREE from "three";
    `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { CameraGate, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const cam = new THREE.PerspectiveCamera();
const place = (x, yaw = 0) => {
  cam.position.set(x, 10, 0);
  cam.rotation.set(0, yaw, 0);
  cam.updateMatrixWorld(true);
};
const gate = new CameraGate();
place(0);
ok(gate.open(cam, 1000), "first call opens");
ok(!gate.open(cam, 1016), "a still camera stays closed within 50 ms");
place(1);
ok(!gate.open(cam, 1032), "a 1 m step stays closed within 50 ms");
ok(gate.open(cam, 1060), "opens after 50 ms");
place(5);
ok(gate.open(cam, 1062), "a 4 m move opens at once");
place(5, 0.2);
ok(gate.open(cam, 1064), "an 11 degree turn opens at once");
place(5, 0.21);
ok(!gate.open(cam, 1066), "a half degree turn stays closed");

if (failed) process.exit(1);
