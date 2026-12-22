import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import * as THREE from "three";
import { installBeasts } from "./helpers/beasts.mjs";

const out = await build({
  stdin: {
    contents: `
      export { BEASTS } from "./src/npc/beast/list.ts";
      export { BONE, BONES, installBeast } from "./src/npc/beast/data.ts";
      export { newBeastPose, resetBeastPose, solveBeast } from "./src/npc/beast/pose.ts";
      export { antlersOf, deerPose, deerStunt, fallenDeerPose } from "./src/npc/beast/deer.ts";
      export { REINDEER_COATS, reindeerTintOf } from "./src/npc/beast/coats.ts";`,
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
const bundle = new URL("../node_modules/.cache/beast-bundle.mjs", import.meta.url);
writeFileSync(bundle, out.outputFiles[0].text);
const M = await import(bundle.href);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { BONE, BONES } = M;
const bones = Array.from({ length: BONES }, () => new THREE.Matrix4());
const body = installBeasts(M);
ok(
  [0, 1, 2, 3, 4].every((tint) => [0.86, 0.93, 1, 1.04].every((s) => M.antlersOf(tint, s) === M.antlersOf(tint, 0.7 + Math.round((s - 0.7) / 0.025) * 0.025))),
  "a ridden reindeer keeps its antlers on every player's screen",
);
for (const kind of M.BEASTS) {
  const b = body[kind];
  let exact = true;
  let known = true;
  for (const g of b.levels) {
    const w = g.getAttribute("aWeight").array;
    for (let i = 0; i < w.length; i += 4) if (w[i] + w[i + 1] + w[i + 2] + w[i + 3] !== 255) exact = false;
    if (g.getAttribute("aBone").array.some((v) => v >= BONES)) known = false;
    const top = g.getAttribute("position").count;
    if (g.index.array.some((v) => v >= top)) known = false;
  }
  ok(exact, `${kind}: every vertex's bone weights add up exactly`);
  ok(known, `${kind}: bones and corners exist`);
  ok(b.levels.length === 2 && b.levels[1].index.count < b.levels[0].index.count * 0.6, `${kind}: the far body is much lighter`);
  M.solveBeast(b, M.newBeastPose(), bones);
  const still = bones.every((m) => m.elements.every((v, i) => Math.abs(v - (i % 5 ? 0 : 1)) < 0.03));
  ok(still, `${kind}: a neutral pose leaves the sculpted body as it is`);
}

const deer = body.reindeer;
const foot = (k) => deer.pivots[BONE.foot[k]].clone().applyMatrix4(bones[BONE.foot[k]]);
const rest = deer.pivots[BONE.foot[0]].y;
const pose = M.newBeastPose();
for (const [name, v] of [
  ["walk", 1.4],
  ["trot", 4.5],
  ["gallop", 11],
]) {
  let sunk = 0;
  let floating = 0;
  let apart = 0;
  for (let i = 0; i < 40; i++) {
    M.solveBeast(deer, M.deerPose(pose, { phase: i / 40, v, time: i, seed: 0, graze: 0 }), bones);
    for (let k = 0; k < 4; k++) {
      const y = foot(k).y - rest;
      sunk = Math.max(sunk, -y);
      if (pose.legs[k].l < 0.01) floating = Math.max(floating, y);
      const knee = deer.pivots[BONE.lower[k]];
      apart = Math.max(apart, knee.clone().applyMatrix4(bones[BONE.lower[k]]).distanceTo(knee.clone().applyMatrix4(bones[BONE.upper[k]])));
    }
  }
  ok(sunk < 0.03, `${name}: no foot goes through the ground (${sunk.toFixed(3)} m)`);
  ok(floating < (v > 9 ? 0.2 : 0.03), `${name}: a standing foot is on the ground (${floating.toFixed(3)} m)`);
  ok(apart < 1e-6, `${name}: the legs stay joined at the knee`);
}

M.solveBeast(deer, M.deerPose(pose, { phase: 0, v: 0, time: 0, seed: 0, graze: 1 }), bones);
const muzzle = new THREE.Vector3(0, 1.2, -1.34).applyMatrix4(bones[BONE.head]);
ok(muzzle.y > -0.02 && muzzle.y < 0.2, `grazing: the muzzle reaches the snow (${muzzle.y.toFixed(2)} m)`);

M.deerPose(pose, { phase: 0, v: 3, time: 0, seed: 0, graze: 0 });
M.deerStunt(pose, { buck: 1, buckAt: -Math.PI / 2, hop: -1, hopH: 0.5, land: 0, turn: 0 });
M.solveBeast(deer, pose, bones);
ok(foot(2).y > 0.6 && foot(0).y - rest < 0.1, "a kick throws the hind feet up and keeps the front ones down");

for (const flail of [0, 1]) M.solveBeast(deer, M.fallenDeerPose(pose, { time: 3.3, seed: 1, flail, head: 0.4, foldF: 1, foldH: 1, slack: false }), bones);
ok(
  bones.every((m) => m.elements.every(Number.isFinite)),
  "a fallen deer has a finite pose",
);
M.resetBeastPose(pose);
ok(JSON.stringify(pose) === JSON.stringify(M.newBeastPose()), "a reset pose carries nothing over");

ok(
  [0, 1, 2, 3, 4].every((tint) => M.antlersOf(tint, 0.9) < 16),
  "antlers only name parts the body has",
);
ok(new Set(Array.from({ length: 60 }, (_, i) => M.antlersOf(i % 5, 0.85 + i / 300))).size >= 4, "a herd has mixed antlers");
ok(
  [0, 0.5, 0.7, 0.9, 0.99].every((r, i) => M.reindeerTintOf(r) === i),
  "every coat can come up",
);
process.exit(bad ? 1 : 0);
