import { build } from "./helpers/build.mjs";
import { installBody } from "./helpers/body.mjs";
import { ClipMeter } from "./helpers/clip.mjs";
import { DRAWN_FIGURE, drawFigure } from "./helpers/drawnFigure.mjs";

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
      `export { placeBody } from "./src/npc/skeleton.ts";`,
      DRAWN_FIGURE,
      `export { gunPose } from "./src/combat/weapons.ts";`,
      `export { WeaponView } from "./src/player/weaponView.ts";`,
      `export { handPose } from "./src/hands/pose.ts";`,
      `export { newAct } from "./src/hands/timing.ts";`,
      `export { VESSEL } from "./src/hands/proto.ts";`,
      `export { boardUnderArm, skisOnShoulder } from "./src/npc/equipment.ts";`,
      `export { DRILL_DEEP, drillPose } from "./src/minigames/poses.ts";`,
      `export { holdLoad, holdTool, loadPose } from "./src/player/loadPose.ts";`,
      `export { TOOL } from "./src/npc/loads.ts";`,
      `export { CHOP_S, chopPose } from "./src/hut/pose.ts";`,
      `export { mushPose } from "../places/levi/content/tours/pose.ts";`,
      `export { shovelPose } from "./src/player/shovelPose.ts";`,
      `export { newSkiPlace, shotSkiPose, SKI_SHORTEST, skiAt, skiRate } from "./src/player/shotskiPose.ts";`,
      `export { GO_T } from "./src/sim/shotski.ts";`,
      `export { FEAT } from "./src/npc/rig.ts";`,
      `export { Matrix4, Scene } from "three";`,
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
const faultsOf = (p, look, gun, limit = LIMIT) => {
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
  return meter.faults(0.02).filter(([what, deep]) => deep > (limit[what.split(" ").at(-1)] ?? Infinity));
};
const clear = (name, times, pose, { gun = null, limit = LIMIT, who: people = looks } = {}) => {
  const found = [];
  for (const [who, look] of Object.entries(people))
    for (const t of times) {
      const p = M.newPose();
      pose(p, t, look);
      for (const [what, deep] of faultsOf(p, look, gun, limit)) found.push(`${who} at ${t.toFixed(2)}: ${what} ${(deep * 100).toFixed(1)} cm`);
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
  clear(`raising a ${gun}`, [0, 0.5, 1], (p, t) => M.gunPose(stand(p), gun, t), { gun });
  clear(`aiming a ${gun} up and down`, spread(-0.7, 0.9, 7), (p, t) => M.gunPose(stand(p), gun, 1, t), { gun });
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

const HELD = { ...LIMIT, arm: 0.04 };
const player = { player: looks.player };
const SIZES = { small: { scale: 0.9, bulk: 0.95 }, average: { scale: 1, bulk: 1.05 }, large: { scale: 1.1, bulk: 1.18 } };
const PLAYERS = Object.fromEntries(Object.entries(SIZES).map(([size, build]) => [size, { ...looks.player, ...build }]));
for (const deep of spread(0, 1, 5))
  clear(
    `turning the ice drill, ${deep * 100}% down`,
    spread(0, 6.1, 24),
    (p, t, look) => {
      M.drillPose(p, 1, deep * M.DRILL_DEEP, t, look.scale, look.bulk);
      M.holdTool(p, M.TOOL.auger);
    },
    { limit: HELD, who: PLAYERS },
  );
clear("chopping firewood", spread(0, 0.95, 16), (p, t, look) => (M.chopPose(p, t * M.CHOP_S, look.scale, look.bulk), M.holdTool(p, M.TOOL.axe)), {
  limit: HELD,
  who: PLAYERS,
});
clear("on the husky sled", [0, 4, 8], (p, speed, look) => M.mushPose(p, { lean: 0, brake: 0, kick: -1, running: false, speed, dist: 0, time: 0 }, look), {
  limit: HELD,
  who: PLAYERS,
});
{
  const small = { ...looks.player, ...SIZES.small };
  let face = Infinity;
  for (const deep of spread(0, 1, 5))
    for (const turn of spread(0, 5.9, 8)) {
      const p = M.newPose();
      M.drillPose(p, 1, deep * M.DRILL_DEEP, turn, small.scale, small.bulk);
      const { body, arm } = drawFigure(M, p, small);
      const elbow = new M.Vector3().setFromMatrixPosition(arm(true).fore);
      face = Math.min(face, new M.Vector3(0, 0.08, 0).applyMatrix4(body.head).y - elbow.y);
    }
  ok(face > 0, `a small player's elbow stays under their face at the ice drill (${(face * 100).toFixed(1)} cm)`);
}
clear("shovelling", spread(0, 0.95, 16), (p, t, look) => M.shovelPose(p, t, look.scale, look.bulk), { limit: HELD, who: player });
for (const [name, cup] of [
  ["pizza boxes on both hands", false],
  ["pizza boxes on one hand", true],
])
  for (const speed of [0, 1.5, 4])
    clear(
      `${name} at ${speed} m/s`,
      spread(0, 6.28, 9),
      (p, t, look) => {
        if (speed) M.walkPose(p, t, speed);
        else stand(p);
        if (cup) Object.assign(p, { cup, shR: 0.35, elbowR: 1.5, armOutR: 0.22 });
        M.holdLoad(p, M.loadPose(p, "pizzas", look.bulk));
      },
      { limit: HELD, who: player },
    );
const ponytail = { ...looks.player, feat: (looks.player.feat ?? 0) | M.FEAT.HAIR | M.FEAT.PONYTAIL };
clear("a ponytail in a tuck", [0, 1, 2], (p, t) => M.skiPose(p, 0, 1, 0, -0.2, t, 1, 18), { limit: { trunk: 0.03 }, who: { ponytail } });
{
  const at = M.newSkiPlace();
  const ski = new M.Matrix4();
  const v = new M.Vector3();
  const { wrist, arm } = meter.j;
  let off = 0;
  let deep = 0;
  let glass = 0;
  for (const scale of [M.SKI_SHORTEST, 1, 1.1]) {
    const look = { ...looks.player, scale };
    const p = M.newPose();
    const state = { phase: "count", t: 0, out: 1, off: 0, seed: 1 };
    M.shotSkiPose(p, state, 0, scale, look.bulk);
    for (let frame = 1; frame / 60 < M.GO_T + 1.3; frame++) {
      const t = (state.t = frame / 60);
      const wanted = M.shotSkiPose(M.newPose(), state, t, scale, look.bulk);
      for (const k of Object.keys(p)) if (typeof p[k] === "number") p[k] += (wanted[k] - p[k]) * (1 - Math.exp(-M.skiRate(state) / 60));
      if (frame % (t > M.GO_T - 0.3 ? 2 : 24)) continue;
      faultsOf(p, look, null);
      M.skiAt("count", t, at);
      ski.makeRotationX(at.tilt).setPosition(0, at.up, -at.ahead);
      for (const x of spread(-0.27, 0.27, 19))
        for (const z of [-0.037, 0, 0.037]) {
          v.set(x, 0.009, z).applyMatrix4(ski);
          deep = Math.max(deep, meter.inHead(v), meter.inTrunk(v));
          for (const side of [0, 1]) if (meter.aboveWrist(v, side)) deep = Math.max(deep, meter.inArm(v, side));
        }
      if (t > M.GO_T + 0.2 && t < M.GO_T + 0.7) {
        const mouth = new M.Vector3(0, meter.j.neckY + 0.08, -0.15).applyMatrix4(meter.bone[2]);
        glass = Math.max(glass, mouth.distanceTo(v.set(0, 0.09, 0).applyMatrix4(ski)));
      }
      ski.invert();
      for (const side of [0, 1]) {
        const s = side ? 1 : -1;
        v.set(s * (wrist[0] + 0.05 * Math.sin(arm)), wrist[1] - 0.05 * Math.cos(arm), 0);
        v.applyMatrix4(meter.bone[23 + side]).applyMatrix4(ski);
        off = Math.max(off, Math.hypot(v.y, v.z));
      }
    }
  }
  ok(off < 0.09, `both hands stay on the shot ski (${(off * 100).toFixed(1)} cm)`);
  ok(deep < 0.02, `the shot ski goes through nobody (${(deep * 100).toFixed(1)} cm)`);
  ok(glass < 0.1, `the glass comes to the mouth (${(glass * 100).toFixed(1)} cm)`);
}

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
