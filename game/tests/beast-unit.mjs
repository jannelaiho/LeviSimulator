import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import * as THREE from "three";
import { installBeasts } from "./helpers/beasts.mjs";

const out = await build({
  stdin: {
    contents: `
      export { BEASTS } from "./src/npc/beast/list.ts";
      export { moosePose, mooseStride } from "./src/npc/beast/moose.ts";
      export { bearPose, bearStride } from "./src/npc/beast/bear.ts";
      export { BONE, BONES, installBeast } from "./src/npc/beast/data.ts";
      export { newBeastPose, resetBeastPose, solveBeast } from "./src/npc/beast/pose.ts";
      export { newDogPose, solveDog } from "./src/npc/beast/dogSolve.ts";
      export { antlersOf, deerPose, deerStunt, fallenDeerPose } from "./src/npc/beast/deer.ts";
      export { REINDEER_COATS, reindeerTintOf } from "./src/npc/beast/coats.ts";
      export { solveYeti, yetiPose, YETI_COATS } from "./src/npc/beast/yeti.ts";`,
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
const SOLVERS = { yeti: [M.solveYeti, M.newBeastPose()], husky: [M.solveDog, M.newDogPose()] };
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
  const [solve, neutral] = SOLVERS[kind] ?? [M.solveBeast, M.newBeastPose()];
  solve(b, neutral, bones);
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

for (const [kind, posed, stride, speeds, still, acts] of [
  [
    "moose",
    M.moosePose,
    M.mooseStride,
    [0.7, 1.3, 7],
    { rear: 0, roll: 0, kicking: false, stamp: 0, kick: -1, stumble: 0, earBack: 0 },
    [{ kick: 0.55 }, { rear: 1 }, { stamp: 1 }],
  ],
  ["bear", M.bearPose, M.bearStride, [0.7, 1.3, 9], { rear: 0, sit: 0, roll: 0, kicking: false, swipe: -1 }, [{ swipe: 0.6 }, { rear: 1 }, { sit: 1 }]],
]) {
  const b = body[kind];
  const mood = (m) => ({ phase: 0, v: 0, time: 0, seed: 0.3, headPitch: 0, headYaw: 0, ...still, ...m });
  const at = new THREE.Vector3();
  const sole = (k) => at.copy(b.pivots[BONE.foot[k]]).applyMatrix4(bones[BONE.foot[k]]);
  const rests = [0, 1, 2, 3].map((k) => b.pivots[BONE.foot[k]].y);
  for (const v of speeds) {
    const N = 80;
    let under = 0;
    const slip = [];
    let last = null;
    for (let i = 0; i <= N; i++) {
      M.solveBeast(b, posed(pose, mood({ phase: i / N, v, time: 1 })), bones);
      const now = [0, 1, 2, 3].map((k) => ({ y: sole(k).y, z: sole(k).z, down: pose.legs[k].l < 0.01 }));
      for (let k = 0; k < 4; k++) {
        under = Math.max(under, rests[k] - now[k].y);
        if (last?.[k].down && now[k].down) slip.push(((now[k].z - last[k].z) * N) / stride(v));
      }
      last = now;
    }
    const passed = slip.reduce((s, d) => s + d, 0) / slip.length;
    ok(under < 0.05, `${kind} at ${v} m/s: no foot goes through the snow (${under.toFixed(3)} m)`);
    ok(Math.abs(passed - 1) < 0.12, `${kind} at ${v} m/s: its planted feet move with the ground (${passed.toFixed(2)})`);
  }
  for (const act of acts) {
    M.solveBeast(b, posed(pose, mood(act)), bones);
    const [name] = Object.keys(act);
    ok(Math.max(sole(1).y - rests[1], sole(0).y - rests[0], name === "sit" ? 1 : 0) > 0.2, `${kind} ${name}: a front foot is off the snow`);
  }
  const lying = [0, 4, 9].map((time) =>
    JSON.stringify([posed(pose, mood({ roll: 1, time })).jaw, pose.headYaw, pose.headRoll, pose.neckYaw, pose.earBack, pose.earOut]),
  );
  ok(new Set(lying).size === 1, `${kind}: a dead one keeps its head still`);
}

{
  const yeti = body.yeti;
  const near = yeti.levels[0];
  const count = (level) => yeti.levels[level].index.count / 3;
  ok(count(0) <= 4500 && count(1) <= 1150, `yeti: ${count(0)} triangles near, ${count(1)} far`);
  ok(
    M.YETI_COATS.every((c) => c.length === 8),
    "yeti: its coats fill every colour slot",
  );
  const [pos, bone, weight] = ["position", "aBone", "aWeight"].map((k) => near.getAttribute(k));
  const at = new THREE.Vector3();
  const sum = new THREE.Vector3();
  /** Highest and lowest point of the posed body, and the lowest of its hands. */
  const extent = () => {
    const r = { top: -9, low: 9, hands: 9 };
    for (let i = 0; i < pos.count; i++) {
      sum.set(0, 0, 0);
      let hand = 0;
      for (let k = 0; k < 4; k++) {
        const w = weight.getComponent(i, k),
          b = bone.getComponent(i, k);
        if (!w) continue;
        sum.addScaledVector(at.fromBufferAttribute(pos, i).applyMatrix4(bones[b]), w);
        if (b === BONE.foot[0] || b === BONE.foot[1]) hand += w;
      }
      r.top = Math.max(r.top, sum.y);
      r.low = Math.min(r.low, sum.y);
      if (hand > 0.5) r.hands = Math.min(r.hands, sum.y);
    }
    return r;
  };
  const mood = (m) => ({ phase: 0, v: 0, wave: 0, time: 0, ahead: 0, right: 0, ...m });
  const pivot = (b, by = b) => yeti.pivots[b].clone().applyMatrix4(bones[by]);
  M.solveYeti(yeti, M.yetiPose(pose, mood({})), bones);
  let e = extent();
  ok(e.top > 2.6 && e.top < 3 && Math.abs(e.low) < 0.03, `yeti: stands ${e.top.toFixed(2)} m tall on the snow`);
  for (const [name, v] of [
    ["rolling walk", 1.1],
    ["walking off", 2.2],
    ["bolt", 6.5],
  ]) {
    let low = 9;
    let hands = 9;
    let floating = 0;
    let apart = 0;
    for (let i = 0; i < 40; i++) {
      M.solveYeti(yeti, M.yetiPose(pose, mood({ phase: i / 40, v, time: i })), bones);
      e = extent();
      low = Math.min(low, e.low);
      hands = Math.min(hands, e.hands);
      for (const k of [2, 3]) {
        const [hip, knee, ankle] = [BONE.upper[k], BONE.lower[k], BONE.foot[k]];
        apart = Math.max(
          apart,
          pivot(hip).distanceTo(pivot(hip, BONE.hips)),
          pivot(knee).distanceTo(pivot(knee, hip)),
          pivot(ankle).distanceTo(pivot(ankle, knee)),
        );
        if (pose.legs[k].l === 0 && Math.abs(pose.legs[k].a) < 0.1) floating = Math.max(floating, Math.abs(pivot(ankle).y - yeti.pivots[ankle].y));
      }
    }
    ok(low > -0.06, `yeti ${name}: nothing goes through the snow (${low.toFixed(3)} m)`);
    ok(hands > 0.02 && (v > 3 || hands < 0.35), `yeti ${name}: its knuckles stay near the snow and out of it (${hands.toFixed(2)} m)`);
    let jolt = 0;
    let lowest = 9;
    for (const [ahead, right] of [
      [0, 0],
      [0.4, 0],
      [-0.4, 0],
      [0, 0.6],
    ]) {
      let before = null;
      for (let i = 0; i <= 400; i++) {
        M.solveYeti(yeti, M.yetiPose(pose, mood({ phase: i / 400, v, time: 1, ahead, right })), bones);
        const y = pivot(BONE.hips).y;
        if (before !== null) jolt = Math.max(jolt, Math.abs(y - before));
        lowest = Math.min(lowest, y);
        before = y;
      }
    }
    ok(jolt < 0.012, `yeti ${name}: its body never jumps, slopes included (${jolt.toFixed(3)} m)`);
    ok(lowest > 0.5, `yeti ${name}: it stays out of the snow on slopes (hips at ${lowest.toFixed(2)} m)`);
    ok(floating < 0.02, `yeti ${name}: the standing foot is on the ground (${floating.toFixed(3)} m)`);
    ok(apart < 1e-6, `yeti ${name}: the legs stay joined`);
  }
  M.solveYeti(yeti, M.yetiPose(pose, mood({ wave: 1 })), bones);
  ok(pivot(BONE.foot[1]).y > pivot(BONE.tailTip).y && pivot(BONE.foot[0]).y < 1, "yeti: it waves with the right hand above its crown, the left one down");
  for (const right of [-0.6, 0.6]) {
    M.solveYeti(yeti, M.yetiPose(pose, mood({ right })), bones);
    const [l, r] = [2, 3].map((k) => pivot(BONE.foot[k]).y - yeti.pivots[BONE.foot[k]].y);
    ok(Math.abs(r - l - right * 0.42) < 0.03, `yeti: across a slope each foot is at its own height (${l.toFixed(2)}, ${r.toFixed(2)})`);
  }
  M.resetBeastPose(pose);
  ok(JSON.stringify(pose) === JSON.stringify(M.newBeastPose()), "yeti: a reset pose carries nothing over");
}

process.exit(bad ? 1 : 0);
