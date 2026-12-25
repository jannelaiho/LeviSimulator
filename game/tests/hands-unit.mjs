import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/hands/timing.ts";`,
      `export * from "./src/hands/proto.ts";`,
      `export { handPose, clearHeld } from "./src/hands/pose.ts";`,
      `export { startNpcHand, stepNpcHands, npcHandPose, npcHandCount } from "./src/hands/npcActs.ts";`,
      `export { validQuest, SERVER_FX, FX_BEND } from "./src/net/protocol.ts";`,
      `export { LocalHands } from "./src/hands/local.ts";`,
      `export { RemoteHands } from "./src/hands/remote.ts";`,
      `export { cueBend, cueHand, cueReach, handCue } from "./src/hands/cue.ts";`,
      `export { Lifting } from "./src/hands/lifting.ts";`,
      `export { applyCrimeCommand, crimeOf } from "./src/sim/crime.ts";`,
      `export { FARM, newArmFrame, newBodyFrame, placeArm, placeFigure } from "./src/npc/skeleton.ts";`,
      `export { newPose } from "./src/npc/rig.ts";`,
      `export { Vector3 } from "three";`,
      `export { ITEMS } from "./src/sim/items.ts";`,
      `export { POCKET } from "./src/loot/defs.ts";`,
      `export { GiveNet } from "./src/social/give.ts";`,
      `export { applyCarryCommand, noteHand, HAND_RING } from "./src/sim/carry.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { vesselOf, consumeKind, actDur, heldAt, canPlay, roomBusy, roomSide, drinkTilt, newAct, ActQueue, RELEASE_AT, GRIP_AT, GIVE_S, TAKE_S } = M;
const { startNpcHand, stepNpcHands, npcHandPose, npcHandCount } = M;
const { VESSEL, ACT, HANDS_QID, validHands, handsToWire, handsFromWire, handPose, validQuest, ITEMS, POCKET, GiveNet, noteHand, HAND_RING } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const NOT_CONSUMED = new Set([
  "carrot",
  "smokes",
  ...Object.entries(ITEMS)
    .filter(([, d]) => d.cat === "skis")
    .map(([id]) => id),
]);
const wrong = [];
for (const [id, d] of Object.entries(ITEMS)) {
  if (NOT_CONSUMED.has(id)) {
    if (consumeKind(id) !== null) wrong.push(`${id} would be consumed`);
    continue;
  }
  const k = consumeKind(id);
  const drinky = (d.intox ?? 0) > 0 || ["water", "coffee", "glogi", "kaakao", "patteri", "matepakkanen"].includes(id);
  if (k !== (drinky ? "drink" : "eat")) wrong.push(`${id}: ${k}`);
}
ok(!wrong.length, `every item is drunk / eaten / only taken as it should (${wrong.join(", ") || "all fine"})`);
ok(vesselOf("kossu") === VESSEL.shot && vesselOf("coffee") === VESSEL.mug && vesselOf("patteri") === VESSEL.can, "shots, mugs and cans");
ok(vesselOf("beer") === VESSEL.bottle && vesselOf("kuohari") === VESSEL.sparkling && vesselOf("flask") === VESSEL.thermos, "bottles, sparkling, the hip flask");
ok(vesselOf("wine") === VESSEL.glass && vesselOf("gt") === VESSEL.glass, "glasses");
ok(vesselOf("makkara") === VESSEL.sausage && vesselOf("korvapuusti") === VESSEL.bun && vesselOf("stew") === VESSEL.meal, "sausage, bun, a meal");
const lootFood = ["thermos", "sausage", "pulla"].filter((id) => POCKET[id]);
ok(
  lootFood.length === 3 && consumeKind("thermos") === "drink" && consumeKind("sausage") === "eat" && consumeKind("pulla") === "eat",
  "found food: thermos drunk, makkara and pulla eaten",
);
ok(
  vesselOf("cig") === VESSEL.cig &&
    vesselOf("pack") === VESSEL.pack &&
    vesselOf("eur") === VESSEL.cash &&
    vesselOf("gift") === VESSEL.gift &&
    vesselOf("coal") === VESSEL.coal &&
    vesselOf("rocket") === VESSEL.rocket,
  "hand-over things",
);

ok(GIVE_S >= 0.8 && GIVE_S <= 1.2 && TAKE_S >= 0.8 && TAKE_S <= 1.2, `a hand-over takes ~1 s (${GIVE_S} / ${TAKE_S})`);
ok(actDur("light", VESSEL.rocket) > TAKE_S && actDur("light", VESSEL.rocket) < 1.4, "lighting a rocket is a short hand action");
const eats = [VESSEL.bun, VESSEL.sausage, VESSEL.meal].map((v) => actDur("eat", v));
ok(
  eats.every((d) => d >= 1.5 && d <= 2.5),
  `eating 1.5–2.5 s (${eats.join(", ")})`,
);
const drinks = [VESSEL.shot, VESSEL.mug, VESSEL.thermos, VESSEL.can, VESSEL.glass, VESSEL.bottle, VESSEL.sparkling].map((v) => actDur("drink", v));
ok(drinks.every((d) => d >= 0.6 && d <= 1.8) && drinks[0] === Math.min(...drinks), `drinking 0.6–1.8 s by vessel, a shot quickest (${drinks.join(", ")})`);

const release = RELEASE_AT * GIVE_S,
  grip = GRIP_AT * TAKE_S;
ok(Math.abs(release - grip) <= 0.1, `giver lets go at ${release.toFixed(2)} s, taker grips at ${grip.toFixed(2)} s`);
let both = 0,
  none = 0;
for (let t = 0; t <= 1.2; t += 0.01) {
  const g = heldAt("give", t, GIVE_S, true),
    k = heldAt("take", t, TAKE_S, true);
  if (g && k) both++;
  if (!g && !k && t > release && t < grip) none++;
}
ok(both <= 0.05 / 0.01 + 1 && none <= 0.06 / 0.01 + 1, `the item is never in both hands (or neither) for long (${both} / ${none} samples)`);
ok(!heldAt("take", 0.98 * TAKE_S, TAKE_S, true) && heldAt("take", 0.98 * TAKE_S, TAKE_S, false), "into a pocket: gone at the end; into the hand: still there");
ok(
  heldAt("light", 0.5, actDur("light", VESSEL.rocket), false) && !heldAt("light", 1, actDur("light", VESSEL.rocket), false),
  "the rocket leaves the hand as it launches",
);

{
  const q = new ActQueue();
  const started = [];
  const a1 = newAct("drink", VESSEL.shot),
    a2 = newAct("drink", VESSEL.shot),
    a3 = newAct("eat", VESSEL.bun);
  if (q.push(a1)) started.push(a1);
  ok(q.push(a2) === null && q.push(a3) === null && q.wait.length === 2, "eating / drinking while busy waits its turn");
  let t = 0;
  while ((q.cur || q.wait.length) && t < 20) {
    const n = q.step(1 / 60, true);
    if (n) started.push(n);
    t += 1 / 60;
  }
  const total = a1.dur + a2.dur + a3.dur;
  ok(started.length === 3 && Math.abs(t - total) < 0.05, `three in a row play back to back (${t.toFixed(2)} s, expected ${total.toFixed(2)} s)`);
  q.push(newAct("drink", VESSEL.mug));
  q.push(newAct("drink", VESSEL.mug));
  const g = newAct("take", VESSEL.cig, 0, true);
  ok(q.push(g) === g && q.cur === g && q.wait.length === 0, "a hand-over never waits: it takes over at once");
  q.push(newAct("drink", VESSEL.mug));
  q.step(0.1, false);
  ok(!q.cur && q.wait.length === 0, "running / fighting drops what was playing and waiting");
  const off = newAct("offer", VESSEL.cash, 0, false, "give:5:9");
  q.push(off);
  q.step(3, true);
  ok(q.cur === off, "an offer is held while waiting for the other player");
  q.end("give:5:9");
  ok(!q.cur, "and put away when it falls through");
  for (let i = 0; i < 6; i++) q.push(newAct("drink", VESSEL.shot));
  ok(q.wait.length <= 3, "at most three wait in line");
}

const G = (o) => ({ mode: "walk", speed: 0, grounded: true, fighting: false, down: false, busy: false, ...o });
ok(
  canPlay(G({})) && canPlay(G({ speed: 2.5 })) && canPlay(G({ mode: "inside" })) && canPlay(G({ mode: "lift" })),
  "standing, walking, indoors, on a chairlift: yes",
);
ok(canPlay(G({ mode: "ski", speed: 0.5 })) && !canPlay(G({ mode: "ski", speed: 8 })), "standing on skis yes, skiing at speed no");
ok(!canPlay(G({ speed: 7 })) && !canPlay(G({ grounded: false })), "running or in the air: no");
ok(!canPlay(G({ mode: "drive" })) && !canPlay(G({ mode: "ride" })) && !canPlay(G({ mode: "crashed" })), "driving, riding, crashed: no");
ok(!canPlay(G({ fighting: true })) && !canPlay(G({ down: true })) && !canPlay(G({ busy: true })), "fighting, knocked down, climbing / riding a reindeer: no");
const inRoom = (anim) => canPlay(G({ mode: "inside", busy: roomBusy(anim) }));
ok(
  inRoom("") && inRoom("loyly") && !inRoom("dance") && !inRoom("sleep") && !inRoom("plunge"),
  "indoors: free or throwing löyly plays a sip; dancing, sleeping, a plunge do not",
);
const clubOut = await build({
  stdin: {
    contents: `export { ClubFx } from "./src/interiors/clubFx.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "stub-heavy",
      setup(b) {
        b.onResolve({ filter: /^three$|\/audio$/ }, (a) => ({ path: a.path, namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({
          contents: a.path === "three" ? "export class Color {} export class HemisphereLight {}" : "export const audio = { play() {} };",
          loader: "js",
        }));
      },
    },
  ],
});
globalThis.document = { createElement: () => ({ style: {} }) };
globalThis.window = { setTimeout: () => 0 };
const { ClubFx } = await import("data:text/javascript;base64," + Buffer.from(clubOut.outputFiles[0].text).toString("base64"));
const lugePushed = [];
let lugeAnim = 0;
const lugeTold = [];
const clubHooks = (sells) => ({
  push: (c) => lugePushed.push(c),
  toast: (text) => lugeTold.push(text),
  sells: () => sells,
  startAnim: () => lugeAnim++,
  sfx() {},
  parent: { append() {} },
});
new ClubFx(clubHooks(true)).interact({ kind: "luge" }, null, null);
ok(
  consumeKind("jaalasi") === "drink" && lugePushed.length === 1 && lugePushed[0].type === "buy" && lugePushed[0].item === "jaalasi" && lugeAnim === 0,
  "the ice luge is a bought shot, drunk by the hand pose and not held off by a room animation",
);
new ClubFx(clubHooks(false)).interact({ kind: "luge" }, null, null);
ok(lugePushed.length === 2 && lugeTold.length === 1, "a declined ice luge shot is not poured in words");
const tiltOut = { tilt: 0, head: 0 };
const shotTip = drinkTilt(VESSEL.shot, tiltOut).tilt;
ok(
  drinkTilt(VESSEL.mug, tiltOut) === tiltOut && shotTip > tiltOut.tilt,
  "drink tilt fills the caller's object (no allocation per frame); a shot tips further than a mug",
);

const base0 = () => ({
  rootPitch: 0,
  rootRoll: 0,
  rootY: 0,
  rootYaw: 0,
  rootX: 0,
  rootZ: 0,
  crouch: 0,
  pelvisYaw: 0,
  torsoPitch: 0,
  torsoRoll: 0,
  torsoYaw: 0,
  headPitch: 0,
  headYaw: 0,
  hipL: 0,
  hipR: 0,
  legOutL: 0,
  legOutR: 0,
  kneeL: 0,
  kneeR: 0,
  footPitch: 0,
  footL: 0,
  footR: 0,
  shL: 0.1,
  shR: 0.1,
  armOutL: 0.12,
  armOutR: 0.12,
  elbowL: 0.15,
  elbowR: 0.15,
  twistL: 0,
  twistR: 0,
  poleL: 0,
  poleR: 0,
  skiYawL: 0,
  skiYawR: 0,
  skis: 0,
  poles: false,
  board: false,
  sled: false,
  cup: true,
  badge: false,
  akja: false,
  shovel: false,
  phone: false,
  flag: false,
  counter: false,
  expr: 0,
  xc: false,
  xcSkiL: 0,
  xcSkiR: 0,
  held: 0,
  heldL: false,
  heldTilt: 0,
});
{
  const base = base0;
  const F = { yaw: 0, turn: true };
  let finite = true,
    mouth = 0,
    tipped = 0;
  for (const [kind, v] of [
    ["give", VESSEL.cash],
    ["take", VESSEL.pack],
    ["eat", VESSEL.bun],
    ["drink", VESSEL.shot],
    ["drink", VESSEL.mug],
    ["offer", VESSEL.cig],
    ["light", VESSEL.rocket],
  ]) {
    const a = newAct(kind, v, Math.PI / 2);
    for (let t = 0; t < Math.min(a.dur, 3); t += 0.05) {
      a.t = t;
      const p = base();
      const r = handPose(p, a, F);
      for (const k of Object.keys(p)) if (typeof p[k] === "number" && !Number.isFinite(p[k])) finite = false;
      if (!Number.isFinite(r)) finite = false;
      if ((kind === "eat" || kind === "drink") && p.shR > 0.75 && p.elbowR > 1.9) mouth++;
      if (kind === "drink" && p.heldTilt > 1) tipped++;
    }
  }
  ok(finite, "every pose value stays finite");
  ok(mouth > 10 && tipped > 2, `food and drink reach the mouth (${mouth} frames) and drinks tip up (${tipped})`);
  const p = base();
  const rocket = newAct("light", VESSEL.rocket);
  rocket.t = 0.7;
  handPose(p, rocket, F);
  ok(p.held === VESSEL.rocket && p.shR > 0.8, "lighting: the rocket is visible in the outstretched hand");
  p.held = 0;
  const a = newAct("give", VESSEL.cash, Math.PI / 2);
  a.t = 0.5;
  handPose(p, a, F);
  ok(
    p.held === VESSEL.cash && p.shR > 1 && p.cup === false && Math.abs(p.rootYaw - Math.PI / 2) < 0.05,
    "giving: the note is in the reaching hand, the body turns to the other",
  );
  const l = base();
  const b = newAct("eat", VESSEL.bun);
  b.side = -1;
  b.t = 0.9;
  handPose(l, b, { yaw: 0, turn: false });
  ok(l.heldL === true && l.shR === 0.1 && l.cup === true, "with a drink in the right hand, the left one eats and the drink stays");
  const ly = base();
  ly.shR = 1.4;
  const c = newAct("drink", VESSEL.bottle);
  c.side = roomSide("loyly", 1);
  c.t = 0.6;
  handPose(ly, c, { yaw: 0, turn: false });
  ok(
    roomSide("", 1) === 1 && roomSide("", -1) === -1 && c.side === -1 && ly.heldL === true && ly.shR === 1.4 && ly.shL > 0.5,
    "throwing löyly: the sip is in the left hand and the right arm keeps throwing",
  );
}

{
  const nA = { yaw: 0 },
    nB = { yaw: 1 },
    nC = { yaw: 2 };
  startNpcHand(nA, newAct("take", VESSEL.cig, NaN, true));
  startNpcHand(nB, newAct("give", VESSEL.cash));
  startNpcHand(nC, newAct("take", VESSEL.glass));
  startNpcHand(nB, newAct("take", VESSEL.gift));
  const before = npcHandCount();
  stepNpcHands(0.5);
  nC.fight = {};
  stepNpcHands(0.6);
  const posedB = npcHandPose(nB, base0());
  ok(before === 3 && npcHandCount() === 0 && !posedB, "NPC halves: a restart replaces, each ends on time or when a fight starts");
  startNpcHand(nA, newAct("give", VESSEL.cash));
  const q = base0();
  ok(npcHandPose(nA, q) && q.held === VESSEL.cash && !npcHandPose(nB, base0()), "an NPC mid hand-over is posed with the thing in its hand; others are not");
  stepNpcHands(5);
}

{
  const s = { carry: undefined };
  for (let i = 0; i < 6; i++) noteHand(s, i % 2 ? "eat" : "drink", `x${i}`);
  ok(
    s.carry.act.seq === 6 && s.carry.act.ring[6 % HAND_RING] === "eat:x5" && s.carry.act.ring[5 % HAND_RING] === "drink:x4",
    "noteHand keeps the last few in a ring",
  );
}

const msg = { act: "drink", vessel: VESSEL.bottle, face: 1.25, pocket: false };
const w = handsToWire(msg);
const back = handsFromWire("pass", w);
ok(
  w.length === 4 && w[0] === ACT.drink && back && back.act === "drink" && back.vessel === VESSEL.bottle && Math.abs(back.face - 1.25) < 0.002 && !back.pocket,
  `round trip ${JSON.stringify(w)}`,
);
ok(
  handsToWire({ act: "take", vessel: VESSEL.pack, face: NaN, pocket: true })[2] === -1 && Number.isNaN(handsFromWire("pass", [2, 12, -1, 1]).face),
  "no facing: -1",
);
const walk = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""],
  inside = [0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, "v1"],
  drive = [0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, ""];
ok(validHands("pass", w, walk) && validHands("pass", w, inside), "new server: accepted on foot and indoors");
const lit = handsToWire({ act: "light", vessel: VESSEL.rocket, face: NaN, pocket: false });
ok(validHands("pass", lit, walk) && handsFromWire("pass", lit).act === "light", "new server and client: rocket-light action round trips");
ok(
  !validHands("pass", handsToWire({ act: "light", vessel: VESSEL.rocket, face: NaN, pocket: true }), walk) &&
    !validHands("pass", handsToWire({ act: "light", vessel: VESSEL.bottle, face: NaN, pocket: false }), walk) &&
    !validHands("pass", lit, inside) &&
    !validHands("pass", handsToWire({ act: "light", vessel: VESSEL.rocket, face: 0, pocket: false }), walk),
  "new server: malformed rocket-light actions are refused",
);
ok(!validHands("pass", w, drive) && !validHands("pass", w, null), "new server: refused while driving / without a state");
ok(
  !validHands("mark", w, walk) &&
    !validHands("pass", [1, 2, 3], walk) &&
    !validHands("pass", [9, 1, 0, 0], walk) &&
    !validHands("pass", [1, 99, 0, 0], walk) &&
    !validHands("pass", [1, 1, 5000, 0], walk) &&
    !validHands("pass", [1, 1, 0, 2], walk) &&
    !validHands("pass", [1.5, 1, 0, 0], walk),
  "new server: malformed ones refused",
);
{
  const down = handsToWire({ act: "putdown", vessel: VESSEL.glass, face: 1, pocket: false });
  const up = handsToWire({ act: "pickup", vessel: VESSEL.none, face: 1, pocket: false });
  ok(validHands("pass", down, walk) && validHands("pass", up, walk) && handsFromWire("pass", down).act === "putdown", "picking up and putting down round trip");
  ok(
    !validHands("pass", down, inside) &&
      !validHands("pass", [6, VESSEL.rocket, 0, 0], walk) &&
      !validHands("pass", [7, VESSEL.glass, 0, 1], walk) &&
      validHands("pass", [6, 0, 0, 1], walk),
    "and only on foot, with a glass or nothing",
  );
  ok(M.SERVER_FX & M.FX_BEND, "the server announces that it takes them");
}
{
  const cues = [];
  const player = { mode: "walk", bench: null, speed: 0, grounded: true, x: 0, y: 0, z: 0, yaw: 0 };
  const state = { player, carry: null, interior: null };
  const right = { cup: false, weapon: false };
  let known = false;
  let swing = false;
  let hot = false;
  const local = new M.LocalHands({
    getState: () => state,
    bodies: () => [],
    rightHand: (o) => Object.assign(o, right),
    fight: (o) => Object.assign(o, { swing, down: false, hot }),
    roomAnim: () => "",
    send: (d) => cues.push(d),
    sendsBends: () => known,
  });
  M.handCue.fn = (c) => local.cue(c);
  const at = { x: 0, y: 0, z: -0.6 };
  ok(M.cueBend("pickup", "beer", at, "glass") && cues.length === 0, "an older server is not sent a move it does not know");
  known = true;
  local.update(0, false);
  local.q.clear();
  const put = M.cueBend("putdown", "beer", at, "glass");
  ok(cues.length === 1 && cues[0][0] === ACT.putdown, "a newer one is");
  local.update(M.BEND_GRIP_S - 0.05, false);
  local.update(1, true);
  ok(!put(), "nothing changes place before the hand is there, nor in a pause");
  local.update(0.1, false);
  ok(put(), "then it does");
  local.q.clear();
  const cut = M.cueBend("putdown", "beer", at, "glass");
  local.q.clear();
  ok(cut(), "a bend cut short leaves the thing where it belongs");
  right.weapon = true;
  M.cueBend("pickup", "wallet", at, "pocket");
  ok(local.q.cur.side === -1 && !local.reachingForWeapon, "with a weapon in hand the other hand takes a wallet, and the weapon stays");
  local.q.clear();
  M.cueBend("pickup", "axe", at, "weapon");
  ok(local.q.cur.side === 1 && local.reachingForWeapon, "a new weapon comes up in the hand that will hold it");
  right.weapon = false;
  M.cueBend("pickup", "wallet", at, "pocket");
  ok(local.q.cur.side === -1, "and what comes right after it goes in the other hand");
  local.q.clear();
  right.weapon = true;
  const down = M.cueBend("putdown", "shovel", at, "weapon");
  ok(local.q.cur.side === 1 && !local.reachingForWeapon && !down(), "a weapon is put down by the hand that holds it, which keeps it on the way");
  swing = true;
  local.update(0.01, false);
  ok(down() && !local.q.cur, "a blow ends the bend at once");
  swing = false;
  hot = true;
  ok(!M.cueBend("pickup", "shovel", at, "weapon") && !local.q.cur, "and in a fight nobody kneels: the weapon is in the hand at once");
  hot = false;
  right.weapon = false;
  local.q.clear();
  ok(!M.cueBend("pickup", "beer", { x: 0, y: 1, z: -0.6 }, "glass"), "nobody kneels for what lies high up");
  M.cueHand({ kind: "eat", item: "makkara" });
  const eating = local.q.cur;
  ok(!M.cueBend("pickup", "beer", at, "glass") && local.q.cur === eating, "a bite is not cut off");
  local.q.clear();
  player.speed = 3;
  ok(!M.cueBend("pickup", "beer", at, "glass") && !local.q.cur, "nobody bends down at a walk");
  player.speed = 0;
  player.mode = "ski";
  ok(!M.cueBend("pickup", "beer", at, "glass"), "nor on skis");
  ok(M.cueReach("take", "ski", at) && local.reachingForWeapon, "but a ski that leans there is reached for");
  local.q.clear();
  player.mode = "walk";
  cues.length = 0;
  known = false;
  const take = M.cueReach("take", "shovel", at);
  ok(
    cues.length === 1 && cues[0][0] === ACT.take && cues[0][1] === VESSEL.none && validHands("pass", cues[0], walk),
    "a reach goes to every server, as a take of nothing",
  );
  known = true;
  ok(local.q.cur.side === 1 && local.reachingForWeapon && local.carried === 0 && !take(), "what stands stays there until the hand is at it");
  local.update(M.REACH_GRIP_S + 0.01, false);
  const slow = local.carried;
  ok(take() && !local.reachingForWeapon && slow < 0.05, "then it comes along from where it stood");
  local.update(0.12, false);
  ok(local.carried > 0.2 && local.carried < 0.9, "on its way into the grip");
  swing = true;
  local.update(0.01, false);
  ok(local.carried === 1 && !local.q.cur, "a blow puts it in the grip at once");
  swing = false;
  hot = true;
  ok(!M.cueReach("take", "shovel", at) && !M.cueReach("give", "chair", at) && !local.q.cur, "nobody reaches slowly in a fight");
  hot = false;
  player.speed = 3;
  ok(!M.cueReach("take", "shovel", at), "nor on the run");
  player.speed = 0;
  right.weapon = true;
  const stand = M.cueReach("give", "chair", at);
  ok(local.q.cur.side === 1 && local.carried === 1 && !stand(), "a chair is stood down by the hand that holds it");
  local.update(M.REACH_GRIP_S - 0.01, false);
  ok(local.carried < 0.05 && !stand(), "and is upright as it touches the ground");
  local.update(0.02, false);
  ok(stand(), "where it then stays");
  right.weapon = false;
  ok(M.actPace(local.q.cur, 3) > 1, "walking off hurries it");
  local.q.clear();
  M.handCue.fn = null;
}
{
  const lifting = new M.Lifting();
  let there = false;
  let taken = 0;
  ok(
    lifting.start(
      "can",
      () => there,
      () => taken++,
    ) && lifting.has("can"),
    "a thing being picked up still lies there",
  );
  ok(!lifting.step() && taken === 0, "until the hand is at it");
  there = true;
  ok(lifting.step() && taken === 1 && !lifting.has("can") && !lifting.step(), "then it leaves the ground, once");
  ok(!lifting.start("can", null, () => taken++) && taken === 2 && !lifting.has("can"), "without a bend it leaves at once");
}
{
  const s = { player: { mode: "walk", x: 0, y: 0, z: 0, yaw: 0, speed: 0 }, stats: {}, time: 0, events: [], carry: null, interior: null };
  const c = M.crimeOf(s);
  c.weapon = { id: "shovel", dur: 5 };
  M.applyCrimeCommand(s, { a: "drop" }, null);
  const put = c.ground[0];
  ok(c.put === put.id && Math.abs(put.z + 0.58) < 0.01, "a weapon is put down where the hand reaches");
  c.weapon = { id: "pole", dur: 5 };
  M.applyCrimeCommand(s, { a: "take", w: "shovel", ground: put.id }, null);
  ok(
    c.weapon.id === "shovel" && c.ground.length === 1 && c.ground[0].w === "pole" && c.put === put.id,
    "a weapon let go for another one was not put down by hand",
  );
}
{
  const remote = new M.RemoteHands();
  const gate = { mode: "walk", speed: 0, grounded: true, fighting: false, down: false, busy: false, yaw: 0, turn: true, armed: false, cup: false };
  const side = (pocket, armed) => {
    remote.announced(1, { act: "pickup", vessel: VESSEL.none, face: 0, pocket });
    gate.armed = armed;
    const p = M.newPose();
    remote.pose(1, p, gate);
    return remote.map.get(1).q.cur.side;
  };
  remote.announced(1, { act: "putdown", vessel: VESSEL.none, face: 0, pocket: false });
  gate.armed = true;
  remote.pose(1, M.newPose(), gate);
  ok(remote.map.get(1).q.cur.side === 1 && !remote.hidesWeapon(1, "axe"), "a friend puts a weapon down with the hand that holds it");
  ok(side(false, false) === 1 && side(false, true) === 1 && remote.hidesWeapon(1, "axe"), "a friend's arm stays the same when the weapon arrives mid-bend");
  remote.announced(1, { act: "take", vessel: VESSEL.none, face: 0, pocket: false });
  gate.armed = false;
  remote.pose(1, M.newPose(), gate);
  ok(
    remote.map.get(1).q.cur.side === 1 && remote.hidesWeapon(1, "axe") && remote.carried(1) === 0 && remote.carried(2) === 1,
    "a friend reaches for what stands, and it is not in the hand yet",
  );
  for (const [act, grip] of [
    ["give", M.REACH_GRIP_S],
    ["putdown", M.BEND_GRIP_S],
  ]) {
    remote.announced(1, { act, vessel: VESSEL.none, face: 0, pocket: false });
    gate.armed = true;
    remote.pose(1, M.newPose(), gate);
    ok(!remote.hidesWeapon(1, "chair"), `${act}: a friend's weapon is in the hand on the way down`);
    const { q } = remote.map.get(1);
    q.cur.t = grip + 0.01;
    ok(remote.hidesWeapon(1, "chair"), `${act}: and gone from it once it is on the ground, though the state still says otherwise`);
    q.cur.t = 5;
    remote.pose(1, M.newPose(), gate);
    ok(!q.cur && remote.hidesWeapon(1, "chair") && !remote.hidesWeapon(1, "axe"), `${act}: also after the move, but not a new weapon`);
    remote.announced(1, { act, vessel: VESSEL.none, face: 0, pocket: false });
    remote.pose(1, M.newPose(), gate);
    remote.hidesWeapon(1, "chair");
    remote.map.get(1).q.cur.t = grip + 0.01;
    const gone = remote.hidesWeapon(1, "chair");
    remote.hidesWeapon(1, null);
    ok(gone && !remote.hidesWeapon(1, "pistol"), `${act}: a gun drawn while the arm is still down shows at once`);
    ok(!remote.hidesWeapon(1, "chair"), `${act}: picked up again it shows at once`);
    Object.assign(remote.map.get(1), { laid: "chair", laidAt: performance.now() / 1000 - 2 });
    ok(!remote.hidesWeapon(1, "chair"), `${act}: and only for a moment`);
  }
  gate.armed = false;
  ok(side(true, true) === -1 && !remote.hidesWeapon(1, "axe"), "and a friend with a weapon pockets things with the other hand");
}
{
  const s = { player: { mode: "walk", x: 0, y: 0, z: 0, yaw: 0 }, stats: {}, time: 0, events: [], carry: null, interior: null };
  M.noteHand(s, "take", "beer");
  s.carry.hand = { item: "beer", sips: 2, total: 4 };
  const world = { heightAt: () => 0 };
  M.applyCarryCommand(s, { a: "drop", put: true }, world);
  const put = s.carry.put;
  M.applyCarryCommand(s, { a: "tossLand", item: "beer", x: 0.5, y: 0, z: 0, yaw: 0, total: 4 }, world);
  ok(put === s.carry.ground[0].id && s.carry.put === put && s.carry.ground.length === 2, "a thrown glass that lands close by was not put down by hand");
}
{
  const hand = new M.Vector3();
  const body = M.newBodyFrame();
  const arm = M.newArmFrame();
  for (const side of [1, -1]) {
    const reach = (t, vessel = VESSEL.glass, kind = "pickup") => {
      const a = newAct(kind, vessel);
      a.t = t;
      a.side = side;
      const p = M.newPose();
      handPose(p, a, { yaw: 0, turn: true });
      M.placeFigure(body, 0, 0, 0, 0, p, null);
      M.placeArm(arm, body.torso, p, side < 0, 1);
      return { y: hand.set(0, -M.FARM, 0).applyMatrix4(arm.fore).y, z: hand.z, held: p.held };
    };
    const low = reach(M.BEND_GRIP_S);
    ok(low.y > 0.05 && low.y < 0.25 && low.z < -0.3, `the ${side < 0 ? "left" : "right"} hand reaches the ground in front (${low.y.toFixed(2)} m up)`);
    const armed = reach(M.BEND_GRIP_S, VESSEL.none);
    ok(armed.y > 0.05 && armed.y < 0.25 && armed.z < -0.3, `also for a weapon (${armed.y.toFixed(2)} m up, ${(-armed.z).toFixed(2)} m ahead)`);
    ok(reach(0.2).held === 0 && low.held === VESSEL.glass, "and the glass is in it only from there on");
    ok(Math.abs(reach(0).y - reach(M.BEND_S).y) < 0.02, "starts and ends upright");
    const across = reach(M.REACH_GRIP_S, VESSEL.none, "take");
    ok(
      across.y > 0.8 && across.y < 1.2 && across.z < -0.45,
      `standing, it reaches the shaft or the back of a chair (${across.y.toFixed(2)} m up, ${(-across.z).toFixed(2)} m ahead)`,
    );
  }
}
// new client -> old server: the generic quest check alone relays it unchanged
const vq = validQuest("pass", HANDS_QID, w);
ok(!!vq && vq.qid === HANDS_QID && JSON.stringify(vq.data) === JSON.stringify(w), "old server: relays it as a plain quest message");
// old server relays junk too: the new client drops what it cannot read
ok(
  handsFromWire("pass", [8, 1, 0, 0]) === null && handsFromWire("pass", [1, 40, 0, 0]) === null && handsFromWire("open", w) === null,
  "new client: ignores what it does not know",
);
// old client <- new client: an unknown quest id falls through its handlers (the give relay ignores it, nothing else reads it)
const gn = new GiveNet({ send: () => true, selfId: () => 1, getState: () => ({}), toast: () => {} });
ok(gn.receive(2, "B", "pass", HANDS_QID, w) === false, "old client: the hand-over handler ignores the new quest id");
// old client -> new client: old clients never send it; the give relay alone still plays both halves (no new data)
ok(validQuest("done", "give", [1, 7, "drink", "beer", 1, 3, 5]) !== null, "player-to-player hand-overs use the existing give relay");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
