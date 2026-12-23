import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { BONES, installBody } from "./src/npc/body/mesh.ts";`,
      `import "./src/render/flagSim.ts";`,
      `export { CharacterBatch, HELD_TORCH, NUMERIC_POSE_KEYS, PART, newPose, resetPose, torchTip } from "./src/npc/rig.ts";`,
      `export { copyPose } from "./src/npc/copyPose.ts";`,
      `export { mixPose } from "./src/npc/mixPose.ts";`,
      `export { makeLook } from "./src/npc/look.ts";`,
      `export { Rng } from "./src/npc/rng.ts";`,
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
const { BONES, CharacterBatch, copyPose, mixPose, NUMERIC_POSE_KEYS, resetPose, HELD_TORCH, PART, newPose, torchTip, makeLook, Rng } = M;

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const look = makeLook(new Rng(5), "street");
const bodies = (b) => b.body.meshes.map((m) => m.geometry.instanceCount).join();
const colorAt = (b, slot) => Array.from(b.body.bones.value.image.data.subarray((BONES * 3 + slot) * 4, (BONES * 3 + slot) * 4 + 3)).join();
const asDrawn = (c) => [c.r, c.g, c.b].map(Math.fround).join();
const batch = new CharacterBatch(20, "t");
batch.liteR2 = 30 * 30;
const pose = newPose();

batch.begin();
batch.add(10, 0, 0, 0, pose, look, 0);
batch.end();
ok(bodies(batch) === "1,0,0", "a full-detail figure within the lite radius gets the finest body");

batch.begin();
batch.add(50, 0, 0, 0, pose, look, 0);
batch.end();
ok(bodies(batch) === "0,1,0", "a full-detail figure beyond the lite radius gets the lighter body");
ok(colorAt(batch, 0) === asDrawn(look.jacket) && colorAt(batch, 1) === asDrawn(look.pants), "the lite figure keeps its jacket and legs");

batch.begin();
ok(batch.resume() === true && batch.resume() === false, "a batch can be appended to once per frame");
batch.add(10, 0, 0, 0, pose, look, 0);
batch.end();
ok(bodies(batch) === "1,0,0", "an appended figure is drawn with the others");

const bearer = newPose();
bearer.shR = 2.7;
bearer.elbowR = 0.2;
bearer.held = HELD_TORCH;
for (const yaw of [0, 1.8, -2.5]) {
  torchTip.set(0, 0, 0);
  batch.begin();
  batch.add(12, 5, -7, yaw, bearer, look, 0);
  batch.end();
  const aside = Math.hypot(torchTip.x - 12, torchTip.z + 7);
  ok(
    aside < 0.8 && torchTip.y - 5 > 1.9 && torchTip.y - 5 < 3,
    `a raised torch burns over the bearer's own hand, turned ${yaw} (${aside.toFixed(2)} m aside, ${(torchTip.y - 5).toFixed(2)} m up)`,
  );
}

const plain = new CharacterBatch(20, "p");
plain.begin();
plain.add(500, 0, 0, 0, pose, look, 0);
plain.end();
ok(bodies(plain) === "1,0,0", "a batch without a lite radius always draws the finest body");
const far = new CharacterBatch(20, "f");
far.begin();
far.add(0, 0, 0, 0, pose, look, 1);
far.add(0, 0, 0, 0, pose, look, 2);
far.end();
ok(bodies(far) === "0,0,1" && far.countOf(PART.LowFull) === 1, "somebody far away gets the coarsest body, and further off a single plain shape");

const skier = Object.assign(newPose(), { skis: 1, poles: true });
const slope = new CharacterBatch(20, "s");
slope.begin();
slope.add(0, 0, 0, 0, skier, look, 0);
slope.end();
const every = newPose();
Object.keys(every).forEach((k, i) => {
  every[k] = typeof every[k] === "boolean" ? !every[k] : i + 0.5;
});
const copied = copyPose(newPose(), every);
const missed = Object.keys(every).filter((k) => copied[k] !== every[k]);
ok(missed.length === 0, `a copied pose has every field of the pose${missed.length ? `, but not ${missed}` : ""}`);
const start = newPose();
Object.keys(start).forEach((k, i) => {
  if (typeof start[k] === "number") start[k] = 100 - 3 * i;
});
const mixed = mixPose(copyPose(newPose(), start), every, 0.3);
const unmixed = NUMERIC_POSE_KEYS.filter((k) => mixed[k] !== start[k] + (every[k] - start[k]) * 0.3);
ok(unmixed.length === 0, `two poses are mixed in every number${unmixed.length ? `, but not ${unmixed}` : ""}`);
const bare = newPose();
delete bare.held;
ok(
  mixPose(bare, every, 0.5).held === undefined && mixPose(newPose(), { ...every, held: undefined }, 0.5).held === 0,
  "a field that one of them lacks stays as it was",
);
const reset = resetPose(copied);
const fresh = newPose();
ok(
  Object.keys(every).every((k) => reset[k] === fresh[k]),
  "a pose that is reset is like a new one",
);

const shared = slope.group.children.find((c) => c.visible && c.count === 4);
ok(
  shared && [0, 1, 2, 3].map((i) => shared.geometry.getAttribute("instanceColor2").array[i * 4 + 3]).join() === "1,0,1,0",
  "skis and poles share one mesh and each instance selects its own part",
);
process.exit(failed ? 1 : 0);
