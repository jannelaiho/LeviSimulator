import { build } from "esbuild";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const out = await build({
  stdin: {
    contents: [`export { skiPose } from "./src/npc/anim.ts";`, `export { newPose } from "./src/npc/rig.ts";`].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { skiPose, newPose } = M;
let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};
const pose = (lean, tuck = 0, plough = 0) => skiPose(newPose(), lean, tuck, plough, 0, 0, 0);
const left = pose(0.5),
  right = pose(-0.5),
  hardLeft = pose(0.65),
  hardRight = pose(-0.65),
  flat = pose(0),
  wedge = pose(0, 0, 1),
  tuck = pose(0, 1);

check(left.kneeL > left.kneeR && left.hipL > left.hipR, "a left turn flexes the inside leg and leaves the outside leg longer");
check(right.kneeR > right.kneeL && right.hipR > right.hipL, "a right turn mirrors outside-leg loading");
check(hardLeft.kneeL > hardLeft.kneeR && hardRight.kneeR > hardRight.kneeL, "outside-leg loading holds through the maximum turn lean");
check(left.rootRoll > 0 && left.torsoRoll < 0 && left.skiYawL === 0, "turn lean edges the body while the torso counters and skis keep their line");
check(wedge.legOutL > flat.legOutL && wedge.armOutL > flat.armOutL, "snowplough stance widens the skis and arms");
check(tuck.torsoPitch > flat.torsoPitch && tuck.crouch > flat.crouch, "tuck lowers and folds the skier");
const before = pose(0.149),
  after = pose(0.151);
check(Math.abs(before.shL - after.shL) < 0.002 && Math.abs(before.poleL - after.poleL) < 0.002, "arm and pole transitions stay smooth through shallow turns");

if (failed) process.exitCode = 1;
