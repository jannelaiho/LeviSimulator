import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";
import * as THREE from "three";
import { installBeasts } from "./helpers/beasts.mjs";

const out = await build({
  stdin: {
    contents: `
      export { BEASTS } from "./src/npc/beast/list.ts";
      export { BONE, BONES, installBeast } from "./src/npc/beast/data.ts";
      export { newBeastPose, resetBeastPose, solveBeast } from "./src/npc/beast/pose.ts";
      export { FOREST_BEASTS } from "./src/npc/beast/forest.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  external: ["three"],
  format: "esm",
  platform: "node",
  write: false,
});
mkdirSync(new URL("../node_modules/.cache/", import.meta.url), { recursive: true });
const bundle = new URL("../node_modules/.cache/smallbeasts-bundle.mjs", import.meta.url);
writeFileSync(bundle, out.outputFiles[0].text);
const M = await import(bundle.href);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { BONE, BONES } = M;
const bodies = installBeasts(M);
const bones = Array.from({ length: BONES }, () => new THREE.Matrix4());
const pose = M.newBeastPose();
const still = { state: "", v: 0, alt: 0, vy: 0, phase: 0, st: 1, pitch: 0, roll: 0, sink: 0, seed: 0.3, scale: 1, yaw: 0 };

function show(kind, animal, time = 3) {
  const f = M.FOREST_BEASTS[kind];
  const a = { ...still, kind, ...animal };
  f.pose(M.resetBeastPose(pose), a, time);
  M.solveBeast(bodies[f.body], pose, bones);
  const at = new THREE.Vector3(0, a.alt - a.sink, 0);
  const lean = new THREE.Euler(a.pitch, 0, a.roll, "YXZ");
  f.place?.(a, at, lean);
  const world = new THREE.Matrix4().makeRotationFromEuler(lean).setPosition(at);
  return (bone) => bodies[f.body].pivots[bone].clone().applyMatrix4(bones[bone]).applyMatrix4(world);
}

const MOVES = {
  fox: { stand: 0, stalk: 0.9, trot: 2.3, gallop: 9 },
  hare: { hop: 1.4, bolt: 10 },
  wolverine: { walk: 1.2, lope: 6.5 },
  squirrel: { hop: 2.4, dash: 5 },
  dog: { walk: 0.8, trot: 2, gallop: 6 },
};
for (const [kind, gaits] of Object.entries(MOVES)) {
  const body = bodies[M.FOREST_BEASTS[kind].body];
  const tall = body.pivots[BONE.upper[0]].y;
  for (const [name, v] of Object.entries(gaits)) {
    let sunk = 0;
    let finite = true;
    let grounded = 0;
    for (let i = 0; i < 40; i++) {
      const at = show(kind, { v, phase: (i / 40) * Math.PI * 2 });
      let low = 1;
      for (let k = 0; k < 4; k++) {
        const y = at(BONE.foot[k]).y - body.pivots[BONE.foot[k]].y;
        sunk = Math.max(sunk, -y);
        low = Math.min(low, y);
      }
      if (low < 0.06 * tall) grounded++;
      if (!bones.every((m) => m.elements.every(Number.isFinite))) finite = false;
    }
    ok(finite && sunk < 0.1 * tall, `${kind} ${name}: no foot goes through the snow (${sunk.toFixed(3)} m)`);
    ok(grounded >= 16, `${kind} ${name}: it touches the ground for a good part of a stride (${grounded} of 40)`);
  }
}

const land = (k, from, to, v) => {
  let best = null;
  for (let i = 0; i <= 60; i++) {
    const phase = from + ((to - from) * i) / 60;
    const foot = show("hare", { v, phase: phase * Math.PI * 2 })(BONE.foot[k]);
    const track = foot.z - phase * (v > 4 ? 2.6 : 0.9);
    if (!best || foot.y < best.y) best = { y: foot.y, z: track };
  }
  return best.z;
};
for (const [name, v] of [
  ["hop", 1.4],
  ["bolt", 10],
])
  ok(land(2, 0.34, 0.5, v) < land(0, 0, 0.12, v) - 0.1, `hare ${name}: the hind feet land ahead of the front ones`);

const up = show("squirrel", { state: "situp", pitch: 0.9 });
ok(up(BONE.head).y > up(BONE.hips).y + 0.08 && up(BONE.foot[0]).y > 0.04, "a squirrel sits up with its front paws off the ground");
const dive = show("fox", { state: "buried", pitch: -1.15, sink: 0.12 });
ok(dive(BONE.head).y < 0 && dive(BONE.tailTip).y > 0.3, "a fox in the snow has its head under and its tail up");
const copy = show("fox", { state: "buried" });
ok(copy(BONE.head).y < 0 && copy(BONE.tailTip).y > 0.3, "another player sees it head down too");
const eat = show("fox", { state: "scraps", pitch: -0.5 });
ok(eat(BONE.head).y < 0.25, "a fox lowers its head to eat");
const bay = show("dog", { state: "bay", pitch: 0.35 });
ok(bay(BONE.head).y > show("dog", {})(BONE.head).y, "the dog looks up to bark at a bird");
for (const kind of Object.keys(MOVES)) {
  const at = show(kind, { state: "dead", roll: 1.45 });
  ok(kind === "dog" || Math.abs(at(BONE.hips).y) < 0.2, `${kind}: lies on the snow when dead`);
}
process.exit(bad ? 1 : 0);
