import { installBrowserStubs } from "./helpers/browser.mjs";
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const M = await bundleWorld(`export { groundTilt } from "./src/sledhill/models.ts"; export { Euler, Vector3 } from "three";`);

let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};

const slope = (x, z) => 0.3 * x + 0.2 * z;
for (const yaw of [0, 0.8, 2, 3.1, 4.5]) {
  const tilt = M.groundTilt(slope, 0, 0, yaw);
  const turn = new M.Euler(tilt.pitch, yaw, tilt.roll, "YXZ");
  let off = 0;
  for (const corner of [
    [-0.26, -0.5],
    [0.26, -0.5],
    [-0.26, 0.5],
    [0.26, 0.5],
  ]) {
    const p = new M.Vector3(corner[0], 0, corner[1]).applyEuler(turn);
    off = Math.max(off, Math.abs(p.y - slope(p.x, p.z)));
  }
  check(off < 0.02, `a sled heading ${yaw} lies flat on a side slope (corner off by ${(off * 100).toFixed(1)} cm)`);
}

if (failed) {
  console.log(`${failed} sled tilt check(s) failed`);
  process.exit(1);
}
console.log("sled tilt: all checks passed");
