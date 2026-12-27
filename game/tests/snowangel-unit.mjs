import assert from "node:assert/strict";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundle } from "./helpers/bundle.mjs";

installBrowserStubs();
const M = await bundle(`
export * from "./src/snowangel/pose.ts";
export * from "./src/snowangel/shape.ts";
export * from "./src/snowangel/rules.ts";
export { AngelMarks, MAX_MARKS, MARK_LIFE_S } from "./src/snowangel/marks.ts";
export { initSnowDepth } from "./src/fx/snowDepth.ts";
export { TiledMask } from "./src/world/tiledMask.ts";
export { newPose } from "./src/npc/rig.ts";
export { POSES, emoteToBits, emoteFromBits, isEmoting } from "./src/player/emotes.ts";
export { newState } from "./src/sim/state.ts";
export * as THREE from "three";
`);

const N = 32;
const HALF = 100;
const map = (stride, at) => ({ value: { image: { data: Uint8Array.from({ length: N * N * stride }, (_, i) => at((i / stride) | 0, i % stride)), width: N } } });
/** Untouched snow west of x = 0, a yard east of it. */
const ground = {
  pistesAndRoads: new M.TiledMask(map(4, (_, c) => (c < 2 ? 128 : 0)).value.image.data, N),
  uniforms: { uYard: map(1, (i) => (i % N >= N / 2 ? 255 : 0)), uLake: map(1, () => 0) },
  hf: { half: HALF },
};
M.initSnowDepth(ground);

const posed = (at) => {
  const p = M.newPose();
  M.angelPose(p, at);
  return p;
};
assert.ok(Math.abs(posed(0).rootPitch) < 1e-9, "somebody who has just started still stands");
assert.ok(Math.abs(posed(M.DOWN_S + 0.4).rootPitch - Math.PI / 2) < 1e-9, "after falling back they lie flat on their back");
assert.ok(Math.abs(posed(M.ANGEL_S).rootPitch) < 1e-9, "and stand again at the end");
assert.ok(posed(M.DOWN_S + M.SWEEP_S / 2).armOutL > 2.3, "the arms are up beside the head half way through a sweep");
assert.ok(posed(M.DOWN_S + M.SWEEP_S).armOutL < 0.5, "and back at the sides after it");
assert.ok(posed(M.DOWN_S + M.SWEEP_S / 2).legOutR > 0.4, "the legs spread with the arms");
assert.equal(posed(M.DOWN_S + 1).skis, 0, "nobody lies down with skis on the shoulder");
for (let at = 0; at <= M.ANGEL_S; at += 0.05) {
  const p = posed(at);
  assert.ok(p.armOutL === p.armOutR && p.legOutL === p.legOutR, "both sides move alike");
  assert.ok(p.rootPitch >= 0 && p.rootPitch <= Math.PI / 2 + 1e-9, `the body never tips past flat (${at.toFixed(2)} s)`);
}

assert.equal(M.pressedAt(M.DOWN_S - 0.01), 0, "nothing is pressed before the back lands");
let before = 0;
for (let at = M.DOWN_S; at <= M.ANGEL_S; at += 0.05) {
  const now = M.pressedAt(at);
  assert.ok(now >= before && now <= 1, "the shape only grows");
  before = now;
}
assert.equal(M.pressedAt(M.DOWN_S + M.SWEEP_S / 2 + 0.001), 1, "the whole shape is there when the arms first reach the top");

assert.ok(M.ANGEL_EMOTE in M.POSES, "friends see the pose by its id");
assert.equal(M.emoteFromBits(M.emoteToBits(M.ANGEL_EMOTE)), M.ANGEL_EMOTE, "the id comes through what is sent");
assert.ok(M.isEmoting(M.emoteToBits(M.ANGEL_EMOTE)));

const t = { deep: 0, lip: 0, when: 0, sd: 0 };
const at = (x, v) => ({ ...M.angelAt(x, v, t) });
assert.ok(at(0, 1.15).deep > 0.95 && at(0, 1.15).when === 0, "the back is pressed deepest and at once");
assert.ok(at(0, 1.62).deep > 0.9, "the head leaves its hollow");
assert.equal(at(1.05, 0.2).deep, 0, "beside the feet the snow is untouched");
assert.equal(at(0, -0.15).deep + at(0, -0.15).lip, 0, "and beyond them");
const low = at(0.45, 1.05);
const level = at(0.7, 1.4);
const high = at(0.5, 1.78);
assert.ok(low.deep > 0.5 && level.deep > 0.5 && high.deep > 0.5, "the arms sweep a wing from the hips to above the head");
assert.ok(low.when < level.when && level.when < high.when && high.when <= 1, "which is pressed from the hips upwards as the arms rise");
assert.ok(Math.abs(level.when - (0.12 + 0.88 * 0.5)) < 0.08, "level with the shoulders half way through the sweep");
assert.ok(at(0.3, 0.3).deep > 0.5 && at(0.3, 0.3).when > 0.5, "the legs sweep a skirt");
for (const [x, v] of [
  [0.3, 0.4],
  [0.62, 1.7],
  [0.21, 1.1],
  [0.9, 1.3],
]) {
  assert.deepEqual(at(x, v), at(-x, v), "left and right are alike");
  assert.ok(at(x, v).deep === 0 || at(x, v).sd < 0.05, "only the shape itself is pressed");
}
assert.ok(at(0, 2.0).lip === 0 && at(0.215, 1.15).lip > 0.5, "a rim of pushed snow runs along the outline only");
const reach = M.MARK_W / 2 - 0.02;
for (let v = -M.FEET_M; v < M.MARK_L - M.FEET_M; v += 0.05) assert.equal(at(reach, v).deep + at(reach, v).lip, 0, "nothing reaches the picture's side");
for (let x = -1; x <= 1; x += 0.05)
  assert.equal(
    at(x, -M.FEET_M + 0.01).deep + at(x, -M.FEET_M + 0.01).lip + at(x, M.MARK_L - M.FEET_M - 0.01).deep + at(x, M.MARK_L - M.FEET_M - 0.01).lip,
    0,
    "or its ends",
  );
const px = M.angelPixels();
assert.equal(px.length, M.TEXELS * M.TEXELS * 4);
assert.equal(px[3], 255, "a corner is as far outside the outline as the picture says");
const mid = (Math.round(((1.15 + M.FEET_M) / M.MARK_L) * M.TEXELS) * M.TEXELS + M.TEXELS / 2) * 4;
assert.ok(px[mid] > 240 && px[mid + 3] < 30, "the middle of the back is deep inside it");

assert.ok(M.deepSnow(-50, 0, 0) && M.deepSnow(-50, 0, 2), "untouched snow is deep whichever way one lies");
assert.ok(!M.deepSnow(50, 0, 0), "a yard is not");
assert.ok(!M.deepSnow(-1, 0, Math.PI / 2), "nor is lying back from the snow onto the yard");
assert.ok(M.deepSnow(-3, 0, -Math.PI / 2), "lying away from it is");

const world = { normalAt: (_x, _z, out) => out.set(0, 1, 0), collide: () => false };
const standing = (change = () => {}) => {
  const s = M.newState();
  Object.assign(s.player, { x: -50, z: 0, yaw: 0, mode: "walk", grounded: true });
  s.interior = null;
  change(s);
  return s;
};
assert.equal(M.whyNot(standing(), world), null, "somebody standing in deep snow with empty hands may lie down");
assert.equal(
  M.whyNot(
    standing((s) => void (s.player.x = 50)),
    world,
  ),
  "find deep, untouched snow",
);
assert.equal(
  M.whyNot(
    standing((s) => void (s.player.mode = "ski")),
    world,
  ),
  "on your own two feet first",
);
assert.equal(
  M.whyNot(
    standing((s) => void (s.interior = { id: "v1", seat: -1 })),
    world,
  ),
  "outdoors only",
);
assert.equal(
  M.whyNot(
    standing((s) => void (s.crime = { ...s.crime, weapon: { id: "snowball" } })),
    world,
  ),
  "empty your hands first",
);
assert.equal(M.whyNot(standing(), { ...world, normalAt: (_x, _z, out) => out.set(0.5, 0.86, 0) }), "too steep here");
assert.equal(M.whyNot(standing(), { ...world, collide: (p) => p.z > 1.2 }), "no room behind you", "a wall where the head would lie");

const sent = M.doneData({ x: -50.123, z: 0.456, yaw: -2.5, pressed: 1, depth: 0.2 });
assert.ok(sent.length <= 8 && sent.every(Number.isInteger), "the message is whole numbers and fits a quest message");
const read = M.readDone(sent);
assert.ok(
  Math.abs(read.x + 50.12) < 1e-9 && Math.abs(read.z - 0.46) < 1e-9 && Math.abs(read.yaw + 2.5) < 1e-9 && read.pressed === 1 && read.depth === 0.2,
  "and comes back as sent",
);
assert.equal(M.readDone(M.doneData({ x: 50, z: 0, yaw: 0, pressed: 1, depth: 0.2 })), null, "an angel on a yard is refused");
assert.equal(M.readDone([-5000, 0, 0, 0, 20]), null, "one of which nothing shows too");
assert.equal(M.readDone([-5000, 0, 0, 101, 20]), null);
assert.equal(M.readDone([-5000, 0, 99999, 100, 20]), null);
assert.equal(M.readDone([-5000, 0, 0, 100]), null, "a short message");
assert.equal(M.readDone([-5000, "0", 0, 100, 20]), null, "words for numbers");
assert.equal(M.readDone([Number.NaN, 0, 0, 100, 20]), null);
assert.equal(M.readDone([-5000, 0, 0, 100, 900]).depth, M.DEEP_M, "no angel is deeper than the deepest");
assert.equal(M.readDone([-5000, 0, 0, 100, -5]).depth, M.SHALLOW_M);

const tex = { value: null };
const marks = new M.AngelMarks(
  new M.THREE.Scene(),
  {
    uniforms: { uSurf: tex, uYard: tex, uLake: tex, uOff: { value: new M.THREE.Vector2() }, uDetailR: { value: 0 } },
    heightTex: null,
    detailTex: null,
    hf: { n: 8, cell: 1, half: 4 },
  },
  () => 0,
);
assert.ok(!marks.mesh.visible && marks.count === 0, "nothing is drawn before the first angel");
const first = marks.add(10, 20, 0, 1);
assert.ok(
  marks.mesh.visible && marks.count === 1 && marks.near(10, 20, 0.5) === first && marks.near(13, 20, 0.5) === -1,
  "a mark is found by where the feet were",
);
assert.equal(marks.near(10, 20 + M.MARK_L / 2 - M.FEET_M, 0.5), -1, "not by its middle");
marks.press(first, 0.6, 0.15);
marks.press(first, 0.3, 0.1);
assert.equal(Math.round(marks.pressedOf(first) * 10), 6, "a mark is never pressed less than it was");
for (let i = 0; i < M.MAX_MARKS; i++) marks.add(100 + i * 5, 0, 1, 1.1);
assert.ok(marks.count === M.MAX_MARKS && marks.near(10, 20, 0.5) === -1, "the oldest makes way for one too many");
assert.equal(marks.near(100 + 5 * 3, 0, 0.5) >= 0, true, "a larger player's mark is found at its feet too");
marks.update(M.MARK_LIFE_S + 1);
assert.equal(marks.count, 0, "marks are gone after their time");
for (let i = 0; i < 256; i++) marks.update(0.016);
assert.ok(!marks.mesh.visible, "and then nothing is drawn again");
marks.add(0, 0, 0, 1);
marks.clear();
assert.ok(marks.count === 0 && !marks.mesh.visible, "a new round starts without marks");

console.log("snowangel-unit: ok");
