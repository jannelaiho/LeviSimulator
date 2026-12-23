import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export { groundFollow } from "./src/sim/carCrash.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { groundFollow } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const FPS = [144, 120, 60, 30];
const RAMP_M = 18;
const jump = (z) => (z <= -RAMP_M ? 0 : z < 0 ? 3.5 * ((z + RAMP_M) / RAMP_M) ** 1.35 : 3.5);
const bumps = (z) => 0.25 * Math.sin(z / 4);

/** Metres past the lip at which the vehicle leaves the snow, or null when it never does. */
function leaves(kind, speed, fps, height, { bank = () => 0, piste = true } = {}) {
  const w = { heightAt: (_x, z) => height(-z), snowBankAt: (_x, z) => bank(-z), pisteAt: () => (piste ? { id: "p" } : null) };
  const v = { id: 1, kind, x: 0, z: 40, yaw: 0, vx: 0, vz: -speed, speed, steer: 0, vy: 0, y: height(-40) };
  const s = { stats: { fun: 0 }, drive: { current: 1, vehicles: [v] }, seed: 1 };
  const dt = 1 / fps;
  while (v.z > -60) {
    const oz = v.z;
    v.z += v.vz * dt;
    groundFollow(s, v, w, dt, 0, oz);
    if (v.air) return -v.z;
  }
  return null;
}

for (const fps of FPS) {
  const at = leaves("snowmobile", 17, fps, jump);
  check(at !== null && at >= 0 && at < 0.7, `a snowmobile at full speed leaves the lip of a big jump at ${fps} frames a second (${at?.toFixed(2)} m)`);
}
check(
  FPS.every((fps) => leaves("snowmobile", 8, fps, jump) === null),
  "a slow one rolls over it",
);
check(
  FPS.every((fps) => leaves("snowmobile", 17, fps, bumps) === null),
  "small bumps do not throw it",
);
const alongBank = (z) => 0.8 + 0.05 * Math.sin(z * 2);
check(
  FPS.every((fps) => leaves("snowmobile", 17, fps, () => 0, { bank: alongBank }) === null),
  "riding along a deep, rippled roadside bank does not throw it",
);
check(leaves("snowmobile", 17, 60, jump, { piste: false }) === null, "off the pistes a snowmobile keeps the old rule");
check(leaves("car", 17, 60, jump) === null, "a car on the road keeps its wheels down as before");
check(leaves("snowcat", 17, 60, jump) === null && leaves("kicksled", 17, 60, jump) === null, "groomers and kick sleds never fly");
if (failures) process.exit(1);
