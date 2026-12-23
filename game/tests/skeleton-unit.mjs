import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { BONE, installBody } from "./src/npc/body/mesh.ts";`,
      `import "./src/render/flagSim.ts";`,
      `export { CharacterBatch, newPose, NUMERIC_POSE_KEYS } from "./src/npc/rig.ts";`,
      `export * from "./src/npc/skeleton.ts";`,
      `export { limbTip } from "./src/combat/hit.ts";`,
      `export { makeLook } from "./src/npc/look.ts";`,
      `export { Rng } from "./src/npc/rng.ts";`,
      `export { Matrix4, Vector3 } from "three";`,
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
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const look = { ...M.makeLook(new M.Rng(5), "street"), scale: 1.07, bulk: 1.1, stoop: 0.12 };
const pose = M.newPose();
let v = 3;
for (const k of M.NUMERIC_POSE_KEYS)
  if (!["skis", "expr", "cig", "cigPuff", "held", "heldTilt"].includes(k)) pose[k] = (((v = (v * 16807) % 2147483647) % 1000) / 1000 - 0.5) * 0.9;

const drawn = [];
const batch = new M.CharacterBatch(2, "t");
const set = batch.body.set.bind(batch.body);
batch.body.set = (bone, m, ...rest) => {
  if (M.BONE.foreArm.includes(bone)) drawn[M.BONE.foreArm.indexOf(bone)] = m.clone();
  set(bone, m, ...rest);
};
batch.begin();
batch.add(12, 3, -7, 0.8, pose, look, 0);
batch.end();

const body = M.newBodyFrame();
const arm = M.newArmFrame();
const apart = (m, n) => Math.max(...m.elements.map((e, i) => Math.abs(e - n.elements[i])));
const motion = M.placeFigure(body, 12, 3, -7, 0.8, pose, look);
for (const [i, left] of [true, false].entries()) {
  M.placeArm(arm, body.torso, motion.pose, left, look.bulk, motion);
  ok(apart(arm.fore, drawn[i]) < 1e-6, `the ${left ? "left" : "right"} hand used by held items is the drawn hand, with the whole body turned and shifted`);
}

const level = { ...pose, rootYaw: 0, rootX: 0, rootZ: 0 };
M.placeFigure(body, 12, 3, -7, 0.8, level, { scale: 1.07 });
M.placeArm(arm, body.torso, level, false, 1);
const hand = new M.Vector3(0, -M.FARM - 0.04, 0).applyMatrix4(arm.fore);
ok(M.limbTip(new M.Vector3(), level, 12, 3, -7, 0.8, "handR", 1.07, 1).distanceTo(hand) < 1e-6, "a punch lands from the hand of the same skeleton");

process.exit(failed ? 1 : 0);
