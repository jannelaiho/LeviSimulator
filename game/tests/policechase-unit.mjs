import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const M = await bundleWorld(`
export { PoliceForce } from "./src/npc/police.ts";
export { PoliceGlue } from "./src/player/police.ts";
export { newState } from "./src/sim/state.ts";
export { applyCrimeCommand } from "./src/sim/crime.ts";
export { kindToTake } from "./src/drive/npcBridge.ts";
export { NpcShare } from "./src/npcshare/share.ts";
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

const arrest = (pmode, stopped, doorR = 1.7, wall = () => false) => {
  const f = force();
  f.world = { ...world, collide: wall };
  let caught = 0;
  f.onCaught = () => caught++;
  f.setOrders({ active: true, phase: "chase", stars: 2, seeing: true, stopped, doorR, talk: false });
  const c = { dt: 0.05, px: 0, py: 0, pz: 0, pyaw: 0, pmode, bodies: [], obstacles: [], say: () => {}, cam: { x: 0, z: 0 } };
  f.spawnVan(c, 0, 30, 0);
  const of = f.vans[0].officers[0];
  Object.assign(of, { x: 0.5, y: 0, z: -12, mode: "chase" });
  f.nav.clear = () => true;
  f.steer = (o) => [o.tx, o.tz];
  f.rng.chance = () => false;
  for (let t = 0; t < 12 && !caught; t += c.dt) f.updateOfficer(c, of, true);
  return { caught, x: +of.x.toFixed(2), z: +of.z.toFixed(2) };
};
const inCar = arrest("drive", true);
ok(
  inCar.caught === 1 && Math.abs(inCar.x - 1.7) < 0.3 && Math.abs(inCar.z) < 0.4,
  `an officer runs up and arrests you from beside the car door (${JSON.stringify(inCar)})`,
);
const groomer = arrest("drive", true, 2.9);
ok(groomer.caught === 1 && groomer.x > 2.6, `beside the tracks of a piste groomer, not in them (${JSON.stringify(groomer)})`);
const walled = arrest("drive", true, 1.7, (p) => p.x > 1);
ok(walled.caught === 1 && walled.x < -1.4, `at the other door when a wall is in the way (${JSON.stringify(walled)})`);
const gap = arrest("drive", true, 1.7, (p) => Math.abs(p.x) > 1.2);
ok(gap.caught === 1 && Math.hypot(gap.x, gap.z) > 1.7, `outside the car when both doors are blocked (${JSON.stringify(gap)})`);
ok(arrest("drive", false).caught === 0, "not while you are driving");
ok(arrest("walk", false).caught === 1, "and on foot as before");

{
  const f = force();
  f.nav.clear = () => true;
  f.steer = (o) => [o.tx, o.tz];
  const said = [];
  const c = { dt: 0.05, px: 0, py: 0, pz: 0, pyaw: 0, pmode: "walk", bodies: [], obstacles: [], say: (t) => said.push(t), cam: { x: 0, z: 0 } };
  c.frustum = { intersectsSphere: () => true };
  const kind = (v) => M.kindToTake({ police: f }, v);
  const empties = () => {
    const list = [];
    f.addEmptyVans(list);
    return list;
  };
  f.spawnVan(c, 0, 30, 0);
  const van = f.vans[0];
  const car = van.v;
  f.lastC = c;
  ok(kind(car) === null && empties().length === 0, "a police van with an officer aboard is not given up");
  for (const o of van.officers) Object.assign(o, { mode: "chase", x: o.side * 3, z: 20 });
  ok(kind(car) === "police" && empties()[0] === car, "one its officers have left can be taken");
  van.officers[1].mode = "board";
  ok(kind(car) === null, "not while one of them climbs back in");
  van.officers[1].mode = "chase";

  f.setOrders({ active: true, phase: "chase", stars: 3, seeing: true });
  f.vehicles.police = car;
  f.steal(car);
  const shared = [];
  f.shared(
    (v) => shared.push(v),
    () => {},
  );
  ok(said.length === 1 && shared.length === 0 && f.vehicles.police === null && f.debug().vans.length === 0, "a stolen van is gone from the officers' side");
  ok(!f.pushOut({ x: 0, z: 30 }), "and nobody bumps into it there");
  ok(f.officerCount === 2 && kind(car) === null, "its officers stay, and it cannot be taken twice");
  const spawned = [];
  f.spawnVan = (_, x, z, yaw) => spawned.push([x, z, yaw]) > 0;
  f.canSee = () => false;
  f.vehicles.drawExtra = () => {};
  f.update(c);
  ok(spawned.length === 1 && f.vans.length === 1, "another van is sent for");

  let caught = null;
  f.onCaught = (...at) => (caught = at);
  Object.assign(van.officers[0], { mode: "chase", x: 0, z: 1, grabT: 1.59 });
  f.updateOfficer(c, van.officers[0], true);
  ok(caught?.length === 0, "an arrest is not walked to a van that is not there");

  f.setOrders({ active: false, phase: "none", stars: 0, seeing: false });
  for (const o of van.officers) Object.assign(o, { mode: "chase", x: o.side * 3, z: 20, spd: 0, windT: 0 });
  for (let t = 0; t < 10; t += c.dt) f.update(c);
  ok(f.officerCount === 2 && van.officers.every((o) => o.z > 30), "when it is over they walk off while somebody looks");
  c.frustum.intersectsSphere = () => false;
  f.update(c);
  ok(f.officerCount === 0 && f.vans.length === 0, "and are gone once nobody does");
}

{
  const copy = () => ({ x: 0, y: 0, z: 0, yaw: 0, sx: 0, sz: 0, syaw: 0, sv: 0, st: 0, age: 0, fresh: false, stolen: false });
  const left = (kind, x, age) => {
    const key = 7 * 256 + 3;
    const vans = new Map([[key, { ...copy(), age }]]);
    const remotes = { serverNow: () => 0, map: new Map([[7, { car: kind && { kind, x, z: 0 } }]]) };
    const sight = { cam: { x: 0, z: 0 }, frustum: { intersectsSphere: () => true } };
    const share = Object.assign(Object.create(M.NpcShare.prototype), { vans, sight, stats: {}, d: { net: { remotes }, world, npcs: { drawVan: () => {} } } });
    share.drawVans(0.05, false);
    return vans.size;
  };
  ok(left("police", 2, 1) === 0, "the copy of a van goes when its owner drives it away");
  ok(left("police", 2, 0) === 1 && left("police", 30, 1) === 1, "but not a second van that is still reported, or one further off");
  ok(left("car", 2, 1) === 1 && left(null, 0, 1) === 1, "nor beside another car, or none");
}

for (const midStop of [false, true]) {
  const f = force();
  const c = { dt: 0.05, px: 0, py: 0, pz: 0, pyaw: 0, pmode: "walk", bodies: [], obstacles: [], say: () => {}, cam: { x: 0, z: 0 } };
  const shared = () => {
    const list = [];
    f.shared(
      (v) => list.push(v),
      () => {},
    );
    return list;
  };
  f.setOrders({ active: true, phase: "chase", stars: 2, dvan: { x: 5, z: 6, yaw: 1, speed: 0, phase: "chase" } });
  f.updateStop(c);
  const before = shared()[0];
  if (midStop) f.stopCop = { van: f.stopVan, mode: "ride" };
  f.updateStop = f.updateVan = f.updateOfficer = f.publish = f.canSee = f.witness = () => false;
  f.setOrders({ dvan: null, driving: false, handoff: { x: 5, z: 6, yaw: 1 } });
  f.update(c);
  const after = shared();
  ok(!midStop || f.stopCop.van === f.vans[0], "an officer already out belongs to the van that stays");
  ok(after.length === 1 && after[0] === before && before.r === 2, "running from the car: the same van goes on, so friends see no second one");
}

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
const car = (speed) => ({ vehicles: [{ id: 7, kind: "car", x: 0, z: 0, speed }], current: 7 });
ok(!orders({ taxi: { phase: "riding", speed: 0 }, current: -1 }).stopped, "nobody is pulled out of a taxi");
const van = { x: 9, z: 0, yaw: 0, speed: 5, phase: "chase", seq: null };
let o = orders(car(0));
ok(!o.driving && o.stopped, "sitting still in a car: officers on foot carry on");
o = orders(car(9));
ok(!o.driving && !o.stopped, "driving, no van behind yet: the other vans keep coming, nobody opens the door");
o = orders({ ...car(0), police: van });
ok(o.driving && !o.stopped, "with the pursuing van there, the traffic stop has it");
ok(orders({ ride: { kind: "car", speed: 0 } }).stopped && !orders({ ride: { kind: "car", speed: -8 } }).stopped, "a passenger goes by the speed of the ride");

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
