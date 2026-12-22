import { build } from "./helpers/build.mjs";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const out = await build({
  stdin: {
    contents: [`export { idlePose, IDLE_WARM_HANDS } from "./src/npc/anim.ts";`, `export { newPose } from "./src/npc/rig.ts";`].join("\n"),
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
const { idlePose, IDLE_WARM_HANDS, newPose } = M;
let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};
const pose = (variant, t) => idlePose(newPose(), t, variant, 0.42);
const cold = pose(IDLE_WARM_HANDS, 1),
  coldLater = pose(IDLE_WARM_HANDS, 1.1),
  bartender = pose(1, 1),
  partier = pose(2, 1);

check(cold.torsoPitch > 0.05 && cold.headPitch > 0.1, "cold idle hunches the torso and lowers the head");
check(cold.shL > 0.4 && cold.shR > 0.4 && cold.elbowL > 0.8 && cold.elbowR > 0.8, "both gloved hands stay up near the chest");
check(cold.shL !== cold.shR && Math.abs(coldLater.shL - cold.shL) < 0.2, "hands rub in a soft, continuous loop");
check(bartender.cup && partier.elbowL === 1.65 && partier.elbowR === 1.65, "existing drink and party idle gestures remain intact");

check(pose(4, 1).elbowL < 0.8, "existing phone base idle keeps hands lowered");

if (failed) process.exitCode = 1;
