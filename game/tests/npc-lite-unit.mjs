import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { CharacterBatch, HELD_TORCH, PART, newPose, torchTip } from "./src/npc/rig.ts";`,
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
const { CharacterBatch, HELD_TORCH, PART, newPose, torchTip, makeLook, Rng } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const look = makeLook(new Rng(5), "street");
const count = (b, part) => b.countOf(part);
const batch = new CharacterBatch(20, "t");
batch.liteR2 = 30 * 30;
const pose = newPose();

batch.begin();
batch.add(10, 0, 0, 0, pose, look, 0);
batch.end();
ok(
  count(batch, PART.Head) === 1 && count(batch, PART.Glove) === 2 && count(batch, PART.LowHead) === 0,
  "a full-detail figure within the lite radius keeps its face and gloves",
);

batch.begin();
batch.add(50, 0, 0, 0, pose, look, 0);
batch.end();
ok(
  count(batch, PART.Head) === 0 && count(batch, PART.Glove) === 0 && count(batch, PART.LowHead) === 1,
  "a full-detail figure beyond the lite radius uses the block head and no gloves",
);
ok(count(batch, PART.Torso) === 1 && count(batch, PART.Thigh) === 2, "the lite figure keeps its jacket and legs");

batch.begin();
ok(batch.resume() === true && batch.resume() === false, "a batch can be appended to once per frame");
batch.add(10, 0, 0, 0, pose, look, 0);
batch.end();
ok(count(batch, PART.Torso) === 1, "an appended figure is drawn with the others");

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
ok(count(plain, PART.Head) === 1, "a batch without a lite radius always draws the full head");
const far = new CharacterBatch(20, "f");
far.begin();
far.add(0, 0, 0, 0, pose, look, 1);
far.add(0, 0, 0, 0, pose, look, 2);
far.end();
const shared = far.group.children.find((c) => c.visible && c.count === 5);
ok(
  shared && shared.count === 5 && [0, 1, 2, 3, 4].map((i) => shared.geometry.getAttribute("instanceColor2").array[i * 4 + 3]).join() === "0,1,2,2,3",
  "far figures share one mesh and each instance selects its own part",
);
process.exit(failed ? 1 : 0);
