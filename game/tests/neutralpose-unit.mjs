// Node unit checks for the shared neutral pose (src/npc/rig.ts): every rig starts from it, newPose adds only the
// smoking and holding fields on top, and a new pose is its own object.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { NEUTRAL_POSE, newPose } from "./src/npc/rig.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
// the rig pulls in modules that read saved settings when they load
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { NEUTRAL_POSE, newPose } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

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
ok(extra.join() === "cig,cigPuff,held,heldL,heldTilt", `a new pose adds only the held and smoking fields (${extra})`);
ok(NEUTRAL_POSE.legOutL === 0.03 && NEUTRAL_POSE.poleL === -1.2 && NEUTRAL_POSE.skis === 0, "the neutral stance is pinned");
p.crouch = 1;
ok(NEUTRAL_POSE.crouch === 0 && newPose().crouch === 0, "changing one pose never changes the neutral one or the next");
process.exit(failed ? 1 : 0);
