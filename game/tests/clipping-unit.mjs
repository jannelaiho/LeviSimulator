import { build } from "./helpers/build.mjs";
import { installBody } from "./helpers/body.mjs";
import { ClipMeter } from "./helpers/clip.mjs";

const noop = () => {};
const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : k in t ? t[k] : noop), set: (t, k, v) => ((t[k] = v), true) });
globalThis.window = globalThis;
globalThis.document = {
  createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx }),
  addEventListener: noop,
  documentElement: { classList: { add: noop } },
};
Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null, setItem: noop }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };
const out = await build({
  stdin: {
    contents: [
      `export { installBody, bodyData, TEXELS } from "./src/npc/body/mesh.ts";`,
      `export { CharacterBatch, newPose } from "./src/npc/rig.ts";`,
      `export { boardPose, idlePose, skiPose, walkPose } from "./src/npc/anim.ts";`,
      `export { newXcAnim, xcPose } from "./src/npc/xcAnim.ts";`,
      `export { makeLook, playerLook } from "./src/npc/look.ts";`,
      `export { Rng } from "./src/npc/rng.ts";`,
      `export { applyEmote } from "./src/player/emotes.ts";`,
      `export { guardArms, movePose } from "./src/combat/poses.ts";`,
      `export { MOVES } from "./src/combat/moves.ts";`,
      `export { speak } from "./src/npc/converse.ts";`,
      `export { tossPose } from "./src/player/throwables.ts";`,
      `export { placeArm, newArmFrame, newBodyFrame, placeBody } from "./src/npc/skeleton.ts";`,
      `export { gunPose } from "./src/combat/weapons.ts";`,
      `export { WeaponView } from "./src/player/weaponView.ts";`,
      `export { handPose } from "./src/hands/pose.ts";`,
      `export { newAct } from "./src/hands/timing.ts";`,
      `export { VESSEL } from "./src/hands/proto.ts";`,
      `export { boardUnderArm, skisOnShoulder } from "./src/npc/equipment.ts";`,
      `export { Matrix4, Scene, Vector3 } from "three";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
installBody(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let now = 1000;
performance.now = () => now;
const meter = new ClipMeter(M, { every: 5 });
const looks = { player: M.playerLook(), child: M.makeLook(new M.Rng(3), "kid") };
const scene = new M.Scene();
const weapons = new M.WeaponView(scene, null, null);
const spread = (from, to, n) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
const stand = (p) => M.idlePose(p, 2, 5, 1);

/** Metres a coat gives way before it looks like a hole. */
const LIMIT = { head: 0.04, trunk: 0.055, legs: 0.05, arm: 0.06 };
const faultsOf = (p, look, gun) => {
  now += 5000;
  for (let i = 0; i < 12; i++) {
    now += 60;
    meter.batch.begin();
    meter.batch.add(0, 0, 0, 0, p, look);
  }
  meter.place(p, look);
  if (gun) {
    weapons.updateOther(1, gun, 0, 0, 0, 0, p, look);
    scene.updateMatrixWorld(true);
    scene.traverseVisible((o) => {
      if (o.isMesh) meter.addGear(gun, o.geometry, o.matrixWorld);
    });
  }
  return meter.faults(0.02).filter(([what, deep]) => deep > (LIMIT[what.split(" ").at(-1)] ?? Infinity));
};
const clear = (name, times, pose, gun = null) => {
  const found = [];
  for (const [who, look] of Object.entries(looks))
    for (const t of times) {
      const p = M.newPose();
      pose(p, t, look);
      for (const [what, deep] of faultsOf(p, look, gun)) found.push(`${who} at ${t.toFixed(2)}: ${what} ${(deep * 100).toFixed(1)} cm`);
    }
  ok(!found.length, `${name}${found.length ? `: ${found.slice(0, 3).join(", ")}` : ""}`);
};

const through = M.newPose();
stand(through);
Object.assign(through, { shR: 0.3, elbowR: 1.2, armOutR: -0.4, twistR: 1.4 });
ok(faultsOf(through, looks.player, null).length > 0, "the meter finds an arm laid through the chest");

for (const [name, variant] of [
  ["folded arms", 2],
  ["hands on hips", 3],
])
  clear(name, spread(0, 12, 5), (p, t) => M.idlePose(p, t, variant, 1.3));
clear("walking", spread(0, 6.28, 9), (p, t) => M.walkPose(p, t, 1.5));
clear("running", spread(0, 6.28, 9), (p, t) => M.walkPose(p, t, 5));
clear("skis on the shoulder", spread(0, 6.28, 9), (p, t) => M.skisOnShoulder(M.walkPose(p, t, 1.5)));
clear("a board under the arm", spread(0, 6.28, 9), (p, t) => M.boardUnderArm(M.walkPose(p, t, 1.5)));
for (const [name, id, seconds] of [
  ["waving", 1, 2.5],
  ["pointing", 2, 2],
  ["cheering", 4, 2],
  ["a hand over the face", 5, 2],
  ["a toast", 7, 3],
  ["six seven", 16, 3],
])
  clear(name, spread(0.05, seconds, 12), (p, t) => {
    stand(p);
    M.applyEmote(p, id, t);
  });
for (const kind of ["eat", "drink", "pickup", "putdown"])
  for (const vessel of ["mug", "bottle"])
    for (const side of [1, -1])
      clear(`${kind}, ${vessel} in the ${side > 0 ? "right" : "left"} hand`, spread(0.05, 0.95, 9), (p, t) => {
        stand(p);
        const act = M.newAct(kind, M.VESSEL[vessel]);
        Object.assign(act, { side, style: M.VESSEL[vessel], t: t * act.dur });
        M.handPose(p, act, { yaw: 0, turn: false });
      });
clear("the guard", [1], (p) => M.guardArms(stand(p), 1));
for (const move of ["jab", "cross", "hook"]) clear(`a ${move}`, spread(0.1, 1, 9), (p, t) => M.movePose(stand(p), move, t * M.MOVES[move].dur));
for (const gun of ["rifle", "shotgun"]) {
  clear(`raising a ${gun}`, [0, 0.5, 1], (p, t) => M.gunPose(stand(p), gun, t), gun);
  clear(`aiming a ${gun} up and down`, spread(-0.7, 0.9, 7), (p, t) => M.gunPose(stand(p), gun, 1, t), gun);
}
for (const [name, lean, tuck] of [
  ["skiing", 0, 0],
  ["a turn on skis", 0.5, 0],
  ["a tuck", 0, 1],
  ["a turn in a tuck", 0.4, 1],
])
  clear(name, [0, 1, 2], (p, t) => M.skiPose(p, lean, tuck, 0, -0.2, t, 1, 12));
for (const tech of [1, 3, 5, 7])
  clear(`cross-country style ${tech}`, spread(0, 0.95, 9), (p, t) =>
    M.xcPose(p, M.newXcAnim(), { tech, phase: t, lean: 0, slopePitch: 0, across: 0, speed: 3, time: 1, seed: 1, sink: 0, tired: 0 }, 1),
  );

let clenched = 0;
let talking = 0;
for (let t = 0; t < 60; t += 0.2) {
  const p = M.idlePose(M.newPose(), t, 3, 1.3);
  const before = [p.elbowL, p.elbowR];
  M.speak(p, t, 1.3);
  if (Math.abs(p.elbowL - before[0]) > 0.4) talking++;
  if (Math.abs(p.elbowL - before[0]) > 0.4 && p.fistL > 0.75) clenched++;
}
ok(talking > 5 && !clenched, `hands that leave the hips to talk open (${talking} frames, ${clenched} clenched)`);

const handsOf = (wind, rel) => {
  const p = stand(M.newPose());
  M.tossPose(p, true, wind, rel);
  const body = M.newBodyFrame();
  body.root.identity();
  M.placeBody(body, p, 0);
  return [true, false].map((left) => {
    const arm = M.newArmFrame();
    M.placeArm(arm, body.torso, p, left, 1);
    return new M.Vector3().setFromMatrixPosition(arm.fore);
  });
};
const [wound, loosed] = [handsOf(1, -1), handsOf(-1, 0)];
ok(
  wound.every((at, i) => at.distanceTo(loosed[i]) < 0.06),
  "a two-handed throw lets go from where it was wound up",
);

console.log(bad ? `SOME FAILED (${bad})` : "ALL OK");
if (bad) process.exit(1);
