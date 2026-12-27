import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { NEUTRAL_POSE, newPose, NUMERIC_POSE_KEYS } from "./src/npc/rig.ts";
export { ArmTracks, easeBody, mixPose } from "./src/npc/mixPose.ts";
export { NUM_KEYS, STEP_KEYS } from "./src/player/poseKeys.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
// the rig pulls in modules that read saved settings when they load
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { NEUTRAL_POSE, newPose, ArmTracks, easeBody, mixPose, NUMERIC_POSE_KEYS, NUM_KEYS, STEP_KEYS } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const p = newPose();
ok(
  Object.entries(NEUTRAL_POSE).every(([k, v]) => p[k] === v),
  "a new pose starts from the neutral pose",
);
const extra = Object.keys(p)
  .filter((k) => !(k in NEUTRAL_POSE))
  .sort();
ok(extra.join() === "cig,cigPuff,held,heldL,heldTilt,rest,restArms,steady", `a new pose adds only the held, smoking and resting fields (${extra})`);
ok(NEUTRAL_POSE.legOutL === 0.03 && NEUTRAL_POSE.poleL === -1.2 && NEUTRAL_POSE.skis === 0, "the neutral stance is pinned");
p.crouch = 1;
ok(NEUTRAL_POSE.crouch === 0 && newPose().crouch === 0, "changing one pose never changes the neutral one or the next");

const numbered = (from) => {
  const pose = newPose();
  let n = from;
  for (const key of Object.keys(pose)) if (typeof pose[key] === "number") pose[key] = n += 0.37;
  return pose;
};
const [body, before, target] = [numbered(1), numbered(1), numbered(-40)];
easeBody(body, target, 0.3, new ArmTracks());
const eased = (keys) => keys.every((k) => body[k] === before[k] + (target[k] - before[k]) * 0.3);
ok(eased([...NUM_KEYS, "rest", "restArms"]), "a player's body goes part of the way in every number that is eased");
ok(
  STEP_KEYS.every((k) => body[k] === target[k]),
  "where a foot is in its step goes over as it is",
);
ok(body.cig === before.cig && body.cigPuff === before.cigPuff, "a cigarette is left alone");
const mixed = mixPose(numbered(1), target, 0.35);
ok(
  NUMERIC_POSE_KEYS.every((k) => mixed[k] === before[k] + (target[k] - before[k]) * 0.35),
  "mixing two poses moves every number of a pose",
);
process.exit(failed ? 1 : 0);
