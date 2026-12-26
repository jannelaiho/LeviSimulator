// A stranger's ringing phone: where it lies, who waits for it, and what each of the three choices brings.
import { loadFeature, mountFeature, anything } from "./helpers/featureCtx.mjs";
import { readVillage } from "./helpers/village.mjs";

const { M } = await loadFeature(`
export { default as feature } from "./src/foundphone/foundphone.feature.ts";
export * from "./src/foundphone/rules.ts";
export * from "./src/foundphone/places.ts";
export { OWNERS } from "./src/foundphone/owners.ts";
export { newState } from "./src/sim/state.ts";
export { actionById } from "./src/player/actions.ts";
export { ACH_BY_ID } from "./src/achievements/catalogue.ts";
export * as THREE from "three";
`);

document.getElementById = () => document.body;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const at = { x: 5, z: 6 };

{
  const s = M.newState();
  M.find(s, at, 0);
  M.decide(s, "back");
  ok(M.pass(s, 1e4) === null, "no messages come on the way to give it back");
  const back = M.giveBack(s);
  ok(back.eur === M.OWNERS[0].fee && back.line === M.OWNERS[0].thanks && s.deeds.phoneback === 1, "the owner pays the whole fee, and it counts as a deed");
  ok(M.giveBack(s) === null && M.sell(s) === null, "it cannot be handed over twice");
  M.find(s, at, 0);
  ok(s.foundPhone.held.owner === 1, "the next phone belongs to somebody else");
  ok(M.sell(s).eur === M.OWNERS[1].worth && !s.foundPhone.held && s.deeds.phoneback === 1, "a sold one pays its worth and is no good deed");
}
for (let n = 0; n < M.OWNERS.length; n++) {
  const s = M.newState();
  M.phoneOf(s).found = n;
  const h = M.find(s, at, 0);
  const o = M.OWNERS[n];
  const read = [];
  let sent = 0;
  let locked = 0;
  for (let t = 0; t < 1200; t++) {
    const news = M.pass(s, 1);
    if (news === "locked") locked = t;
    else if (news) read.push(news.text), (sent += news.eur);
  }
  ok(read.join() === o.messages.join(), `${o.name}'s messages come once each, in order`);
  ok(sent === M.SENT_EUR && o.messages.filter((m) => m.includes(`€${sent}`)).length === 1, `the €20 of ${o.name}'s third message is really paid`);
  ok(locked > 240 && locked < 420 && !s.foundPhone.held, `then ${o.name} locks the phone`);
  ok(h.read === o.messages.length && M.feeFor(h) < o.fee && o.worth > o.fee, "reading halves the fee, and selling tempts more than giving back");
}
ok(M.ACH_BY_ID.get("phoneback")?.m === "deed:phoneback", "an achievement counts the phones given back");

const { world } = await readVillage();
{
  const [sx, sz] = world.stats.square;
  let placed = 0;
  let asked = 0;
  let wrong = 0;
  for (const v of world.features.venues) {
    if (!M.inVillage(world, v.door[0], v.door[1]) || Math.hypot(v.door[0] - sx, v.door[1] - sz) > 600) continue;
    for (const yaw of [0, 1.6, 3.1, 4.7]) {
      asked++;
      const p = M.lyingPlace(world, v.door[0], v.door[1], yaw);
      if (!p) continue;
      placed++;
      const d = Math.hypot(p.x - v.door[0], p.z - v.door[1]);
      if (world.isOnRoad(p.x, p.z) || d < 18 || d > 36) wrong++;
      const w = M.waitingPlace(world, p.x, p.z, yaw / 5);
      const far = w && Math.hypot(w.x - p.x, w.z - p.z);
      if (!w || far < 120 || far > 460 || world.isOnRoad(w.x, w.z) || !M.venueAt(world, w)) wrong++;
    }
  }
  ok(placed > asked * 0.6, `a place is found for most ways to walk in the village (${placed} of ${asked})`);
  ok(wrong === 0, "always off the road, a little way ahead, with its owner a walk away beside a venue");
}

{
  const s = M.newState();
  const [sx, sz] = world.stats.square;
  Object.assign(s.player, { x: sx, z: sz, yaw: 0, mode: "walk", vx: 1.4, vz: 0 });
  s.interior = null;
  s.time = 12 * 60;
  const pushed = [];
  const marks = [];
  let choice = null;
  let busy = true;
  const buyer = { x: sx + 300, y: 0, z: sz };
  const { handle, run } = mountFeature(M.feature, s, {
    own: {
      world,
      camera: new M.THREE.PerspectiveCamera(),
      scene: new M.THREE.Scene(),
      push: (c) => pushed.push(c),
      ui: anything({ choice: { open: (c) => (choice = c), close: () => {} } }),
      npcs: anything({ extras: [] }),
    },
    handles: {
      crime: { buyer },
      wheels: { equipExtras: [] },
      events: { holdSurprises: () => busy, setErrand: (_id, m) => marks.push(m && { ...m }) },
      profiles: { save: () => {} },
    },
  });
  run(400, 0.5);
  ok(!handle.lying(), "nothing rings during the arrival steps");
  busy = false;
  run(100, 0.5);
  ok(!handle.lying(), "nor in the first minutes");
  s.player.vx = 0;
  run(400, 0.5);
  ok(!handle.lying(), "nor for somebody who stands still");
  s.player.vx = 1.4;
  run(100, 0.5);
  const lies = handle.lying();
  ok(!!lies, "then one rings ahead of a walker");

  const answer = M.actionById("foundphone:answer");
  const back = M.actionById("foundphone:back");
  const sell = M.actionById("foundphone:sell");
  ok(answer.label(s) === null, "it cannot be answered from afar");
  s.player.x = lies.x + 1;
  s.player.z = lies.z;
  ok(answer.label(s) !== null, "it can beside it");
  answer.run(s, []);
  ok(!handle.lying() && s.foundPhone.held, "answering takes it out of the snow");
  run(2);
  ok(choice?.choices.map((c) => c.id).join() === "back,sell,keep", "and offers the three choices");
  choice.onPick({ id: "back" });
  run(0.2);
  const h = s.foundPhone.held;
  ok(marks.at(-1)?.x === h.x && marks.at(-1).label === M.OWNERS[0].name, "the map marks the owner");
  choice.onPick({ id: "sell" });
  run(0.2);
  ok(marks.at(-1)?.x === buyer.x, "a change of mind marks the buyer");
  ok(sell.label(s) === null && back.label(s) === null, "nobody takes it from afar");
  s.player.x = h.x + 1;
  s.player.z = h.z;
  run(0.2);
  ok(back.label(s) !== null && sell.label(s) === null, "the owner takes it, whatever was chosen");
  s.player.x = buyer.x + 1;
  s.player.z = buyer.z;
  ok(sell.label(s) !== null, "so does the buyer");
  sell.run(s, []);
  const paid = pushed.find((c) => c.cmd.a === "gain");
  ok(paid.cmd.amount === M.OWNERS[0].worth && paid.cmd.heat > 0, "who pays, and the police hear of it");
  run(0.2);
  ok(marks.at(-1) === null && sell.label(s) === null, "then the mark and the offer are gone");
  run(1200, 0.5);
  ok(!handle.lying(), "the next one does not ring for a good while");
}
process.exit(bad ? 1 : 0);
