import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const M = await bundleWorld(`
export { PoliceForce } from "./src/npc/police.ts";
export { PoliceGlue } from "./src/player/police.ts";
export { newState } from "./src/sim/state.ts";
export { applyCrimeCommand } from "./src/sim/crime.ts";
export { wantedOf } from "./src/sim/wanted.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0, collide: () => false, isOnRoad: () => true, features: { venues: [] } };
const force = () => new M.PoliceForce(world, {}, {}, 1);

{
  const f = force();
  f.setOrders({ dvan: { x: 5, z: 6, yaw: 1, speed: 12, phase: "chase" }, stop: null });
  f.updateStop({ dt: 0.1 });
  const vans = [];
  f.shared(
    (v, state) => vans.push([v.x, v.z, v.v, state]),
    () => {},
  );
  ok(vans.length === 1 && vans[0].join() === "5,6,12,0", `friends are sent the van in a car chase (${vans})`);
  f.setOrders({ dvan: { x: 5, z: 6, yaw: 1, speed: 0, phase: "stop" } });
  vans.length = 0;
  f.shared(
    (_, state) => vans.push(state),
    () => {},
  );
  ok(vans.join() === "1", "and it is parked at the stop");
  f.setOrders({ dvan: null });
  vans.length = 0;
  f.shared(
    () => vans.push(1),
    () => {},
  );
  ok(vans.length === 0, "and is gone when the chase is over");
}

const grabSeconds = (pmode, distance) => {
  const f = force();
  let caught = 0;
  f.onCaught = () => caught++;
  f.sideOf = () => 1;
  f.door = () => [0, 0];
  const of = { x: 0, y: 0, z: 0, h: 1.8, yaw: 0, grabT: 0, touchT: 0, slipT: 0, spd: 0 };
  const c = { dt: 0.1, px: distance, pz: 0, pmode, bodies: [], obstacles: [], say: () => {} };
  let t = 0;
  while (t < 5 && !caught && of.grabT !== undefined) {
    f.grabHold(c, of, "chase", c.px - of.x, 0, c.px - of.x, true);
    t += 0.1;
  }
  return { caught, x: of.x };
};
const inCar = grabSeconds("drive", 3);
ok(inCar.caught === 1 && inCar.x <= 1.3, `an officer at the door of a stopped car makes the arrest, from beside it (${JSON.stringify(inCar)})`);
ok(grabSeconds("walk", 3).caught === 0, "on foot three metres is out of reach");

const orders = (drive, mode = "drive") => {
  const s = M.newState(0, 0, 3);
  s.player.mode = mode;
  s.drive = { vehicles: [], current: null, ride: null, police: null, ...drive };
  Object.assign(M.wantedOf(s), { phase: "chase", level: 2, unseen: 0 });
  let got = null;
  const glue = Object.create(M.PoliceGlue.prototype);
  Object.assign(glue, {
    getState: () => s,
    world,
    cand: [],
    pts: [],
    scr: [],
    orders: {},
    cuffT0: null,
    hud: { update: () => {} },
    npcs: { setPolice: (o) => (got = o), police: { setOrders: (o) => (got = o) } },
  });
  glue.frame(true);
  return got ?? glue.orders;
};
const car = (speed) => ({ vehicles: [{ id: 7, x: 0, z: 0, speed }], current: 7 });
const van = { x: 9, z: 0, yaw: 0, speed: 5, phase: "chase", seq: null };
let o = orders(car(0));
ok(!o.driving && o.stopped, "sitting still in a car: officers on foot carry on");
o = orders(car(9));
ok(!o.driving && !o.stopped, "driving, no van behind yet: the other vans keep coming, nobody opens the door");
o = orders({ ...car(0), police: van });
ok(o.driving && !o.stopped, "with the pursuing van there, the traffic stop has it");
ok(orders({ ride: { speed: 0 } }).stopped && !orders({ ride: { speed: -8 } }).stopped, "a passenger goes by the speed of the ride");

const chat = (set, choice = "apologise") => {
  const s = M.newState(0, 0, 3);
  s.stats.money = 1000;
  s.brawl = { ...s.brawl, knockdowns: 9, heat: 40 };
  Object.assign(M.wantedOf(s), { phase: "chase", talk: true, level: 1 }, set);
  M.applyCrimeCommand(s, { a: "police", choice }, world);
  return s;
};
const s = chat({});
const once = s.stats.money;
ok(once < 1000, "a chat ends in a fine");
M.applyCrimeCommand(s, { a: "police", choice: "argue" }, world);
ok(s.stats.money === once, "answering again after it is settled costs nothing");
ok(chat({ talk: false }).stats.money === 1000, "no fine from a chat that turned into a chase");
ok(chat({ bust: { stage: "cuff", t: 0 } }).stats.money === 1000, "no second fine while being booked");

const thief = M.newState(0, 0, 3);
M.applyCrimeCommand(thief, { a: "gain", amount: 20, crime: true, wallet: true, text: "" }, null);
M.applyCrimeCommand(thief, { a: "gain", amount: 20, crime: true, text: "" }, null);
ok(thief.crime.wallets === 1, "a lifted wallet counts for the achievement and the daily tasks, other loot does not");

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
