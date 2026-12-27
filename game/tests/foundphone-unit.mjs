// A stranger's ringing phone: where it lies, who waits for it, and what each of the three choices brings.
import { loadFeature, mountFeature, anything } from "./helpers/featureCtx.mjs";
import { readVillage } from "./helpers/village.mjs";

const { M } = await loadFeature(`
export { default as feature } from "./src/foundphone/foundphone.late.feature.ts";
export * from "./src/foundphone/rules.ts";
export * from "./src/foundphone/places.ts";
export { OWNERS } from "./src/foundphone/owners.ts";
export { deserialize, newState, serialize } from "./src/sim/state.ts";
export { actionById, available, PRIORITY, registerAction } from "./src/player/actions.ts";
export { ACH_BY_ID } from "./src/achievements/catalogue.ts";
export * as THREE from "three";
`);

document.getElementById = () => document.body;
let dreaming = false;
document.documentElement = { classList: { contains: (c) => c === "dreaming" && dreaming } };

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
  ok(M.pass(s, 1e4) === null, "nothing comes before the choice");
  M.decide(s, "keep");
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
  ok(sent === M.SENT_EUR && o.messages.filter((m) => m.includes(`€${sent}`)).length === 1, `the €20 of ${o.name}'s third message comes once`);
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

const [sx, sz] = world.stats.square;
const buyer = { x: sx + 300, y: 0, z: sz };
const crime = { buyer };

function street(s = M.newState()) {
  Object.assign(s.player, { x: sx, z: sz, yaw: 0, mode: "walk", vx: 1.4, vz: 0 });
  s.interior = null;
  s.time = 12 * 60;
  const t = { s, pushed: [], marks: [], notes: [], wheels: [], saves: 0, busy: false, gearWheel: { equipExtras: [], isOpen: false }, overlay: false };
  const wheel = {
    isOpen: false,
    open: (c) => (t.wheels.push(c), (wheel.isOpen = true)),
  };
  t.wheel = wheel;
  t.pick = (id) => ((wheel.isOpen = false), t.wheels.at(-1).onPick({ id }));
  t.leave = () => ((wheel.isOpen = false), t.wheels.at(-1).onLeave());
  let note = () => null;
  t.gear = () => t.gearWheel.equipExtras.flatMap((f) => f(s));
  const camera = new M.THREE.PerspectiveCamera();
  t.camera = camera;
  const { handle, run } = mountFeature(M.feature, s, {
    own: {
      world,
      camera,
      scene: new M.THREE.Scene(),
      push: (c) => t.pushed.push(c),
      ui: anything({ choice: wheel, overlayOpen: () => t.overlay || wheel.isOpen }),
      npcs: anything({ extras: [] }),
      onPromptNote: (f) => (note = f),
    },
    handles: {
      crime,
      wheels: t.gearWheel,
      events: { holdSurprises: () => t.busy, setErrand: (_id, m) => t.marks.push(m && { ...m }) },
      profiles: { save: () => t.saves++ },
    },
  });
  t.handle = handle;
  t.run = (seconds, dt = 0.1) => {
    for (let k = 0; k < seconds; k += dt) {
      run(dt * 0.9, dt);
      const n = note(s);
      if (n && n !== t.notes.at(-1)) t.notes.push(n);
    }
  };
  t.stand = (q) => Object.assign(s.player, { x: q.x + 1, z: q.z });
  t.paid = () => t.pushed.filter((c) => c.cmd.a === "gain").map((c) => c.cmd.amount);
  t.heat = () => t.pushed.filter((c) => c.cmd.a === "heat").map((c) => c.cmd.amount);
  t.first = () => M.available("E", s)[0];
  t.find = () => {
    s.player.vx = 0;
    handle.ringNow();
    t.stand(handle.lying());
    t.press();
  };
  t.press = () => t.first().a.run(s, []);
  return t;
}

const rival = (id, priority) => M.registerAction({ id, priority, label: () => id, at: () => null, run: () => {} });
rival("rival:fence", M.PRIORITY.quest - 10);
rival("rival:sled", M.PRIORITY.vehicle);

{
  const t = street();
  const { s, handle, run } = t;
  t.busy = true;
  run(400, 0.5);
  ok(!handle.lying(), "nothing rings during the arrival steps");
  t.busy = false;
  run(100, 0.5);
  ok(!handle.lying(), "nor in the first minutes");
  s.player.vx = 0;
  run(400, 0.5);
  ok(!handle.lying(), "nor for somebody who stands still");
  s.player.vx = 1.4;
  s.time = 3 * 60;
  run(100, 0.5);
  ok(!handle.lying(), "nor at three in the night");
  s.time = 12 * 60;
  run(100, 0.5);
  const lies = handle.lying();
  ok(!!lies, "then one rings ahead of a walker");

  ok(t.first().a.id !== "foundphone:answer", "it cannot be answered from afar");
  t.stand(lies);
  ok(t.first().a.id === "foundphone:answer", "it can beside it");
  t.overlay = true;
  t.press();
  ok(!handle.lying() && s.foundPhone.held, "answering takes it out of the snow");
  const inTheWay = {
    "another question, the phone or the map is open": (on) => (t.overlay = on),
    "the Gear wheel is open": (on) => (t.gearWheel.isOpen = on),
    "the player drives": (on) => (s.player.mode = on ? "drive" : "walk"),
    "the player has blacked out": (on) => (s.blackout = on ? {} : null),
    "a film runs": (on) => (dreaming = on),
  };
  for (const [when, set] of Object.entries(inTheWay)) {
    set(true);
    run(5);
    set(false);
    ok(!t.wheels.length, `the question waits while ${when}`);
  }
  run(2);
  ok(t.wheels[0]?.choices.map((c) => c.id).join() === "back,sell,keep", "and offers the three choices");
  const { call, name } = M.OWNERS[0];
  ok(t.wheels[0].line.includes(call) && t.wheels[0].line.includes(M.venueAt(world, s.foundPhone.held)), "with the owner's words and where the owner is");
  t.pick("back");
  run(0.2);
  const h = s.foundPhone.held;
  ok(t.marks.at(-1)?.x === h.x && t.marks.at(-1).label === M.OWNERS[0].name, "the map marks the owner");
  t.gear()[0].run();
  ok(t.wheels[1].line.startsWith(`${name} waits`), "the call is not heard again in the Gear wheel");
  t.pick("sell");
  run(0.2);
  ok(t.marks.at(-1)?.x === buyer.x, "a change of mind in the Gear wheel marks the buyer");
  ok(t.first().a.id.startsWith("rival"), "nobody takes it from afar");
  t.stand(h);
  run(0.2);
  ok(t.first().a.id === "foundphone:back", "the owner takes it, whatever was chosen");
  t.stand(buyer);
  ok(t.first().a.id === "foundphone:sell", "so does the buyer");
  t.press();
  ok(t.paid().join() === `${M.OWNERS[0].worth}` && t.pushed[0].cmd.heat > 0, "who pays, and the police hear of it");
  run(2);
  ok(t.marks.at(-1) === null && !t.gear().length && t.first().a.id.startsWith("rival"), "then the mark and the offer are gone");
  Object.assign(s.player, { x: sx, z: sz, vx: 1.4 });
  let rang = false;
  for (let i = 0; i < 24; i++) run(50, 0.5), (rang ||= !!handle.lying());
  ok(!rang, "the next one does not ring for a good while");
}

{
  const t = street();
  t.find();
  t.run(2);
  t.pick("back");
  const saved = M.deserialize(M.serialize(t.s));
  const u = street(saved);
  u.run(0.2);
  const h = saved.foundPhone.held;
  ok(u.marks.at(-1)?.x === h.x && !u.wheels.length, "after a reload the phone and the choice are still there");
  u.stand(h);
  u.run(0.2);
  const saves = u.saves;
  u.press();
  ok(u.paid().join() === `${M.OWNERS[0].fee}` && u.heat()[0] < 0 && saved.deeds.phoneback === 1, "the owner pays the fee and speaks well of you");
  ok(u.saves === saves, "it is not saved before the money has come");
  u.run(2);
  ok(u.saves === saves + 1 && u.marks.at(-1) === null, "but right after it");
}

{
  const t = street();
  t.find();
  const u = street(M.deserialize(M.serialize(t.s)));
  u.run(2);
  ok(u.wheels.length === 1, "a reload before the choice asks again");
  u.leave();
  u.run(1);
  ok(
    u.s.foundPhone.held.plan === "keep" && u.notes.at(-1)?.includes("Hold I to give it back"),
    "leaving the wheel keeps the phone, and says how to choose later",
  );
  u.gearWheel.isOpen = true;
  u.run(200, 0.5);
  ok(u.s.foundPhone.held.read === 0, "no message comes while a wheel hides it");
  u.gearWheel.isOpen = false;
  u.run(420);
  ok(
    M.OWNERS[0].messages.every((m) => u.notes.includes(m)),
    "a kept phone shows every message",
  );
  ok(u.paid().join() === `${M.SENT_EUR}`, "the €20 is really paid, once");
  ok(
    u.heat().join() === `${M.LOCKED_HEAT}` && u.notes.at(-1).includes("locks the phone") && !u.s.foundPhone.held,
    "then the owner locks it, and the player is told",
  );
}

{
  const t = street();
  t.s.foundPhone = { wait: 1, found: 0 };
  t.run(10, 0.5);
  const lies = t.handle.lying();
  t.stand(lies);
  t.run(300, 0.5);
  ok(t.first().a.id !== "foundphone:answer", "nobody rings for ever");
  Object.assign(t.s.player, { x: lies.x + 200, z: lies.z });
  t.run(1, 0.5);
  ok(!t.handle.lying() && t.s.foundPhone.wait > 1200, "after one left lying the next takes as long as after any other");
}
process.exit(bad ? 1 : 0);
