import { build } from "./helpers/build.mjs";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const out = await build({
  stdin: {
    contents: [
      `export { idlePose } from "./src/npc/anim.ts";`,
      `export { newPose, NUMERIC_POSE_KEYS } from "./src/npc/rig.ts";`,
      `export { angleTo, speak, takePart } from "./src/npc/converse.ts";`,
      `export { newArmFrame, newBodyFrame, placeArm, placeBody, FARM } from "./src/npc/skeleton.ts";`,
      `export { Vector3 } from "three";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};

/** Where a wrist is, in metres from the middle of the hips; forward is -z. */
function wrist(pose, left) {
  const body = M.newBodyFrame();
  const arm = M.newArmFrame();
  M.placeBody(body, pose, 0);
  M.placeArm(arm, body.torso, pose, left, 1);
  return new M.Vector3(0, -M.FARM, 0).applyMatrix4(arm.fore);
}
const FPS = 60;
const SECONDS = 90;
const people = [0.3, 1.9, 4.4, 7.7].map((seed, i) => {
  const a = (i / 4) * Math.PI * 2;
  const x = Math.cos(a) * 0.8,
    z = Math.sin(a) * 0.8;
  return { x, z, seed, yaw: Math.atan2(x, z) };
});
const near = (a, b) => Math.abs(a - b) < 1e-6;

let heldOut = 0;
for (let t = 0; t < 60; t += 0.1) {
  const p = M.idlePose(M.newPose(), t, 5, 3.1);
  if (p.rest === 1 && Math.min(wrist(p, true).z, wrist(p, false).z) < -0.2) heldOut++;
}
check(heldOut === 0, "arms at rest hang: no forearm is held out in front");

const crossed = M.idlePose(M.newPose(), 1, 2, 0.4);
check(wrist(crossed, true).x > 0 && wrist(crossed, false).x < 0, "folded arms cross: each wrist is on the other side of the chest");
check(M.idlePose(M.newPose(), 1, 4, 0.4).phone, "somebody looking at a phone has one");

let speakers = 0,
  both = 0,
  astray = 0,
  settled = 0,
  jump = 0;
const last = people.map(() => null);
const everSpoke = new Set();
for (let f = 0; f < SECONDS * FPS; f++) {
  const t = f / FPS;
  const moving = [];
  people.forEach((o, me) => {
    const p = M.idlePose(M.newPose(), t, 5, o.seed);
    const hung = { ...p };
    M.takePart(p, t, people[0].seed, people, 0, people.length, me, o.yaw, o.seed);
    if (!near(p.elbowL, hung.elbowL) || !near(p.elbowR, hung.elbowR)) moving.push(me);
    if (last[me])
      for (const k of ["headYaw", "headPitch", "torsoYaw", "shL", "shR", "elbowL", "elbowR", "twistL", "twistR"])
        jump = Math.max(jump, Math.abs(p[k] - last[me][k]));
    last[me] = p;
  });
  for (const m of moving) everSpoke.add(m);
  if (moving.length) speakers++;
  if (moving.length > 1) both++;
  if (moving.length === 1 && t % 5.8 > 0.6) {
    const s = people[moving[0]];
    people.forEach((o, me) => {
      if (o === s) return;
      settled++;
      const to = M.angleTo(s, o.x, o.z, o.yaw);
      if (Math.abs(to) > 0.1 && Math.sign(last[me].headYaw) !== Math.sign(to)) astray++;
    });
  }
}
check(speakers > SECONDS * FPS * 0.3 && speakers < SECONDS * FPS * 0.9, "hands move with some of the words, not all the time");
check(both === 0, "only one of a group speaks at a time");
check(everSpoke.size === people.length, "everybody gets a turn");
check(settled > 0 && astray === 0, "the others look at whoever speaks");
check(jump < 0.12, `nothing jumps from one frame to the next (most ${jump.toFixed(3)})`);

let spilled = 0;
for (let t = 0; t < 60; t += 0.05) {
  const p = M.idlePose(M.newPose(), t, 1, 2.2);
  const { shR, elbowR } = p;
  M.speak(p, t, 2.2, true);
  if (!near(p.shR, shR) || !near(p.elbowR, elbowR)) spilled++;
}
check(spilled === 0, "a hand with a drink keeps still while its owner speaks");

if (failed) process.exitCode = 1;
