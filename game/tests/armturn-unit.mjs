import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { DRAWN_FIGURE } from "./helpers/drawnFigure.mjs";
import { installBody } from "./helpers/body.mjs";
import { friendState } from "./helpers/friend.mjs";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

installStorageStub();
installBrowserStubs();
globalThis.matchMedia ??= () => ({ matches: false });
const out = await buildArt({
  contents: `${DRAWN_FIGURE}
    export { ArmTracks, easeBody, mixPose } from "./src/npc/mixPose.ts";
    export { installBody } from "./src/npc/body/mesh.ts";
    export { newPose } from "./src/npc/rig.ts";
    export { Avatar } from "./src/player/avatar.ts";
    export { RemotePlayer, sampleFrom } from "./src/net/remotes.ts";
    export { F } from "./src/net/protocol.ts";
    export { emoteToBits, POSES } from "./src/player/emotes.ts";
    export { SAW_EMOTE } from "./src/fallentree/pose.ts";
    export { DRILL_DEEP, drillPose } from "./src/minigames/poses.ts";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

installBody(M);

const HZ = 60;
const SIZES = [
  { scale: 0.9, bulk: 0.95 },
  { scale: 1, bulk: 1.05 },
  { scale: 1.1, bulk: 1.18 },
];
const elbowAndPalm = (pose, left, look) => {
  const body = M.newBodyFrame();
  const { pose: drawn, ...motion } = M.placeFigure(body, 0, 0, 0, 0, pose, look);
  const arm = M.newArmFrame();
  M.placeArm(arm, body.torso, drawn, left, look.bulk, motion);
  return [new M.Vector3().setFromMatrixPosition(arm.fore), new M.Vector3(0, -M.FARM - 0.06, 0).applyMatrix4(arm.fore)];
};
const farthest = (a, b) => Math.max(...a.map((p, i) => p.distanceTo(b[i])));

/** The most that an arm of `drawn` moves in a frame, and the most that `asked` does. */
function fastest(look) {
  const last = {};
  const most = { drawn: 0, asked: 0, leaps: 0, off: 0 };
  let angles = null;
  return {
    most,
    see(drawn, asked) {
      for (const left of [true, false]) {
        const now = { drawn: elbowAndPalm(drawn, left, look), asked: elbowAndPalm(asked, left, look) };
        const before = last[left];
        if (before) for (const who of ["drawn", "asked"]) most[who] = Math.max(most[who], farthest(now[who], before[who]));
        most.off = Math.max(most.off, farthest(now.drawn, now.asked));
        last[left] = now;
      }
      const next = [asked.armOutL, asked.twistL, asked.armOutR, asked.twistR];
      if (angles) most.leaps += next.filter((a, i) => Math.abs(a - angles[i]) > Math.PI).length;
      angles = next;
    },
  };
}
const held = ({ most }) => most.asked > 0 && most.drawn < most.asked * 1.5 + 0.002;
const said = ({ most }) => `${(most.drawn * 100).toFixed(1)} cm a frame, the pose ${(most.asked * 100).toFixed(1)}, ${most.leaps} leaps`;

const look = SIZES[1];
const eased = (poseAt, { rate = 14, frames = 240, ease = M.easeBody } = {}) => {
  const seen = fastest(look);
  const tracks = new M.ArmTracks();
  const body = poseAt(0);
  for (let i = 0; i < frames; i++) {
    const target = poseAt(i);
    ease(body, target, 1 - Math.exp(-rate / HZ), tracks);
    seen.see(body, target);
  }
  return seen;
};
const arms = (sh, out, twist) => {
  const p = M.newPose();
  p.shL = p.shR = sh;
  p.armOutL = p.armOutR = out;
  p.twistL = p.twistR = twist;
  p.elbowL = p.elbowR = 0.8;
  return p;
};
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const swing = (i) => 3.14 + 0.3 * Math.sin(i * 0.06);
for (const [name, poseAt] of [
  ["armOut leaps a full turn", (i) => arms(1.2, wrap(swing(i)), -2.4)],
  ["twist leaps a full turn", (i) => arms(1.2, 2.4, wrap(-swing(i)))],
  ["both leap a full turn", (i) => arms(1.2, wrap(swing(i)), wrap(swing(i)))],
  ["the arm points straight ahead and both leap half a turn", (i) => (i % 40 < 20 ? arms(1.56, 1.5, -1.5) : arms(1.56, 1.5 - Math.PI, Math.PI - 1.5))],
  ["and when they leap half a turn the same way", (i) => (i % 40 < 20 ? arms(1.56, 1.5, 1.4) : arms(1.56, 1.5 - Math.PI, 1.4 - Math.PI))],
  ["the arm points straight back and both leap half a turn", (i) => (i % 40 < 20 ? arms(-1.56, 1.5, 1.4) : arms(-1.56, 1.5 - Math.PI, Math.PI + 1.4))],
]) {
  const seen = eased(poseAt);
  ok(held(seen), `${name}: the arm does not whirl (${said(seen)})`);
}
ok(!held(eased((i) => arms(1.2, wrap(swing(i)), -2.4), { ease: M.mixPose })), "plain mixing does whirl it, so this test sees it");

{
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const plain = (poseAt) => {
    const tracks = new M.ArmTracks();
    const [a, b] = [arms(0.1, 0.12, 0), arms(0.1, 0.12, 0)];
    let alike = true;
    for (let i = 0; i < 60; i++) {
      const target = poseAt(i);
      M.easeBody(a, target, 0.2, tracks);
      M.mixPose(b, target, 0.2);
      alike &&= [a, b].every((p) => (p.swingL = p.swingR = 0) === 0) && same(a, b);
    }
    return alike;
  };
  ok(
    plain((i) => arms(Math.sin(i * 0.2), 0.4 + Math.sin(i * 0.3), Math.cos(i * 0.1))),
    "a pose without a leap is drawn exactly as before",
  );
  ok(
    plain((i) => (i < 10 ? arms(0.1, 0.12, 0) : arms(0.3, 4, 0))),
    "an arm lifted sideways over the head still goes up at the side, not down through the body",
  );
}

const real = performance.now;
let now = 5000;
performance.now = () => now;
for (const size of SIZES)
  for (const [what, pose] of [
    ["turns the ice drill all the way down", (t, i) => M.drillPose(t, 1, (M.DRILL_DEEP * i) / 900, (i * 8) / HZ, size.scale, size.bulk)],
    ["saws", (t, i) => M.POSES[M.SAW_EMOTE].pose(t, i / HZ, 14, size)],
  ]) {
    const seen = fastest(size);
    const asked = M.newPose();
    let frame = 0;
    const avatar = new M.Avatar();
    Object.assign(avatar.look, size);
    avatar.emote = (t) => {
      const rate = pose(t, frame);
      Object.assign(asked, t);
      return rate;
    };
    const player = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, speed: 0, steer: 0, grounded: true, mode: "walk", stumbleX: 0, stumbleZ: 0 };
    for (; frame < 900; frame++, now += 1000 / HZ) {
      avatar.update(player, { hasSkis: false, intox: 0, warmth: 80 }, 1 / HZ, 0, frame / HZ);
      if (frame > 30) seen.see(avatar.pose, asked);
    }
    ok(
      held(seen) && seen.most.off < 0.1,
      `a player of size ${size.scale} ${what} without whirling an arm (${said(seen)}, ${(seen.most.off * 100).toFixed(1)} cm behind)`,
    );
  }

for (const size of SIZES) {
  const seen = fastest(size);
  const r = new M.RemotePlayer(7, "x", [1, 1, 1, 1, 1, 0, 0]);
  Object.assign(r.look, size);
  const asked = M.newPose();
  const saw = M.POSES[M.SAW_EMOTE];
  const { pose } = saw;
  saw.pose = (p, ...rest) => {
    const rate = pose(p, ...rest);
    Object.assign(asked, p);
    return rate;
  };
  const world = { heightAt: () => 0, features: { lifts: [] } };
  const batch = { groundAt: null, add: () => {} };
  for (let i = 0; i < 360; i++, now += 1000 / HZ) {
    if (i % 6 === 0) r.hear(M.sampleFrom(now, friendState({ mode: "walk", flags: M.F.grounded | M.emoteToBits(M.SAW_EMOTE) })), now);
    r.update(r.renderTime(now, 1 / HZ), 1 / HZ, now / 1000, world, new M.Vector3(0, 2, 6), batch, false, null);
    if (i > 60) seen.see(r.drawnPose, asked);
  }
  saw.pose = pose;
  ok(held(seen), `a friend of size ${size.scale} saws without whirling an arm (${said(seen)})`);
}
performance.now = real;

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
