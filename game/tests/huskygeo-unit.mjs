import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";
import * as THREE from "three";
import { installBeasts } from "./helpers/beasts.mjs";

const out = await build({
  stdin: {
    contents: `
      export { BEASTS } from "./src/npc/beast/list.ts";
      export { BONE, BONES, installBeast } from "./src/npc/beast/data.ts";
      export { newDogPose, solveDog } from "./src/npc/beast/dogSolve.ts";
      export * from "./src/npc/beast/husky.ts";`,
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
const bundle = new URL("../node_modules/.cache/huskygeo-bundle.mjs", import.meta.url);
writeFileSync(bundle, out.outputFiles[0].text);
const M = await import(bundle.href);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { BONE, BONES } = M;
const body = installBeasts(M).husky;
const bones = Array.from({ length: BONES }, () => new THREE.Matrix4());
const pose = M.newDogPose();
const show = (mood) => M.solveDog(body, M.huskyPose(pose, { ...M.newDogMood(), ...mood }), bones);

const box = new THREE.Box3().setFromBufferAttribute(body.levels[0].getAttribute("position"));
const tall = box.max.y,
  long = box.max.z - box.min.z;
ok(tall > 0.8 && tall < 0.95 && box.min.y > -0.02 && box.min.y < 0.02, `a dog stands on the snow, ears at ${tall.toFixed(2)} m`);
ok(long < 1.25 && box.max.x < 0.2 && box.min.x > -0.2, `it fits its place in the team (${long.toFixed(2)} m long)`);
ok(body.levels[0].index.count / 3 < 4000 && body.levels[1].index.count / 3 < 1000, "the two bodies stay within their triangle budgets");

const pads = [0, 1, 2, 3].map((k) => {
  const p = body.pivots[BONE.foot[k]];
  return new THREE.Vector3(p.x, 0, p.z - 0.03);
});
const at = new THREE.Vector3();
const pad = (k) => at.copy(pads[k]).applyMatrix4(bones[BONE.foot[k]]).y;
const joined = () => {
  let apart = 0;
  for (let k = 0; k < 4; k++)
    for (const [a, b] of [
      [BONE.upper[k], BONE.lower[k]],
      [BONE.lower[k], BONE.foot[k]],
    ])
      apart = Math.max(apart, body.pivots[b].clone().applyMatrix4(bones[a]).distanceTo(at.copy(body.pivots[b]).applyMatrix4(bones[b])));
  return apart;
};

for (const [name, v] of [
  ["trot", 3],
  ["lope", 5],
  ["gallop", 9],
]) {
  let sunk = 0,
    floating = 0,
    apart = 0;
  const landed = [false, false, false, false];
  for (const seed of [0, 1.37, 2.74])
    for (let i = 0; i < 48; i++) {
      show({ v, strides: i / 48, seed });
      for (let k = 0; k < 4; k++) {
        const y = pad(k);
        sunk = Math.max(sunk, -y);
        if (pose.legs[k].l < 0.01) {
          floating = Math.max(floating, y);
          landed[k] = true;
        }
      }
      apart = Math.max(apart, joined());
    }
  ok(sunk < 0.03, `${name}: no paw goes through the snow (${sunk.toFixed(3)} m)`);
  ok(landed.every(Boolean) && floating < 0.06, `${name}: every paw comes down and stays down (${floating.toFixed(3)} m)`);
  ok(apart < 1e-6, `${name}: the legs stay joined`);
}

for (const mood of [{}, { keen: 1 }, { sit: 1 }, { down: 1 }, { curl: 1 }]) {
  let off = 0;
  for (let i = 0; i < 30; i++) {
    show({ time: i * 0.7, seed: 1.37, ...mood });
    for (let k = 0; k < 4; k++) if (pose.legs[k].l < 0.01) off = Math.max(off, Math.abs(pad(k)));
  }
  ok(off < 0.04, `${Object.keys(mood)[0] ?? "stand"}: the paws rest on the snow (${off.toFixed(3)} m)`);
}

const where = (bone, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(bones[bone]);
show({ curl: 1 });
const nose = where(BONE.head, 0, 0.71, -0.58),
  tail = where(BONE.tailTip, 0, 0.4, 0.465);
ok(nose.distanceTo(tail) < 0.2 && nose.y < 0.35, `asleep it curls up, nose to tail (${nose.distanceTo(tail).toFixed(2)} m)`);

let highest = 0;
for (let i = 0; i < 60; i++) {
  show({ hype: 1, seed: 0, time: i / 30 });
  highest = Math.max(highest, Math.min(pad(0), pad(1)));
}
ok(highest > 0.25, `before the start it leaps against the tug (${highest.toFixed(2)} m)`);

show({});
const clip = M.tugClip(new THREE.Vector3()).applyMatrix4(bones[BONE.hips]);
ok(clip.y > 0.55 && clip.y < 0.65 && clip.z > 0.2, "the tug line clips on over the root of the tail");
const team = [0, 1, 2, 3, 4, 5];
ok(new Set(team.map((i) => `${M.HUSKY_COATS.indexOf(M.huskyCoat(i))}`)).size === 6, "no two dogs of a team have the same coat");
ok(new Set(team.map((i) => M.huskyWears(i, false, false))).size >= 3, "ears differ within a team");
ok(M.huskyStride(9) > M.huskyStride(3) * 1.8, "a faster dog takes longer strides");
process.exit(bad ? 1 : 0);
