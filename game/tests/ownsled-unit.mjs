import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const g = await bundleWorld(`
export * from "./src/ownsled/rules.ts";
export * from "./src/ownsled/paints.ts";
export * from "./src/ownsled/spot.ts";
export * from "./src/ownsled/share.ts";
export { offerMending } from "./src/ownsled/mend.ts";
export { ActionKeys, HOLD_S, PRIORITY, promptFor, registerAction } from "./src/player/actions.ts";
export { ParkedSleds, standClear } from "./src/ownsled/parked.ts";
export { ownersKit } from "./src/ownsled/kit.ts";
export { makeVehicleModel } from "./src/drive/models.ts";
export { CABINS, BUY_PRICE, cabinOf } from "./src/cabins/catalogue.ts";
export { drawnDoor } from "./src/cabins/door.ts";
export { validQuest } from "./src/net/protocol.ts";
export { applyDriveCommand, driveOf, currentVehicle } from "./src/sim/vehicle.ts";
export { newState, serialize, deserialize, day } from "./src/sim/state.ts";
export { Color, Scene } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const flat = { heightAt: () => 0, collide: () => false, isOnRoad: () => false, features: { spawns: [] } };
const HOME = { x: 0, z: 0, yaw: 0 };
const OTHER = { x: 300, z: 0, yaw: 1 };
const spotOf = (c) => (c === "cabin1" ? HOME : c === "cabin2" ? OTHER : null);
const fresh = (money = 10000) => {
  const s = g.newState();
  s.stats.money = money;
  s.player.mode = "walk";
  s.player.x = s.player.z = 0;
  return s;
};
const owner = () => {
  const s = fresh();
  g.buySled(s, "cabin1", 1, HOME, flat);
  return s;
};
const clock = (s, day, hour) => {
  s.time = day * 1440 + hour * 60;
};
const tomorrow = (s) => {
  s.time += 1440;
};
const away = (s) => {
  s.player.x = 5000;
};

{
  const s = fresh(g.SLED_PRICE - 1);
  ok(g.buySled(s, "cabin1", 0, HOME, flat).why === "money" && s.stats.money === g.SLED_PRICE - 1 && !g.sledOf(s), "too little money buys nothing");
  s.stats.money = g.SLED_PRICE + 5;
  ok(
    g.buySled(s, "cabin1", 9, HOME, flat).why === "unknown" && g.buySled(s, "nowhere", 0, HOME, flat).why === "unknown",
    "an unknown paint or cabin is refused",
  );
  ok(g.buySled(s, "cabin1", 0, HOME, flat).ok && s.stats.money === 5, "buying takes the price once");
  s.stats.money = 99999;
  ok(g.buySled(s, "cabin1", 1, HOME, flat).why === "owned" && s.stats.money === 99999, "a second one is not sold");
  ok(g.SLED_PRICE > 2 * g.BUY_PRICE, "it is the dearest thing in the village");
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  ok(v.kind === "snowmobile" && v.color === g.SLED_PAINTS[1].hex && g.standsAt(s, HOME), "the new sled stands on its place in the chosen paint");
  g.applyDriveCommand(s, { a: "enterOwn", id: v.id }, flat);
  ok(s.player.mode === "drive" && g.currentVehicle(s) === v, "the owner can ride it");
  ok(g.driveOf(s).heat === 0 && !v.stolen, "riding your own sled is no theft");
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  v.x = 900;
  away(s);
  g.keepSled(s, spotOf, flat);
  ok(v.x === 900, "a sled left somewhere stays there the same day");
  tomorrow(s);
  s.player.x = 900;
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).x === 900, "it does not vanish while the player looks at it");
  s.player.x = 20;
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).x === 900, "nor appear in front of the player");
  away(s);
  ok(g.keepSled(s, spotOf, flat) && g.standsAt(s, HOME), "the next day it is back at the cabin");
  ok(g.driveOf(s).vehicles.filter((q) => q.own).length === 1, "there is only one of it");
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  g.driveOf(s).current = v.id;
  v.x = 900;
  tomorrow(s);
  g.keepSled(s, spotOf, flat);
  g.driveOf(s).current = -1;
  away(s);
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).x === 900, "a sled ridden past midnight counts as used today");
}
{
  const s = fresh();
  clock(s, 3, 20);
  g.buySled(s, "cabin1", 1, HOME, flat);
  g.ownVehicle(s).x = 900;
  s.player.x = 905;
  s.interior = { id: "v12" };
  s.player.mode = "inside";
  clock(s, 4, 0.1);
  ok(!g.keepSled(s, spotOf, flat) && g.ownVehicle(s).x === 900, "midnight in a bar does not take the sled from the door");
  clock(s, 4, 7);
  ok(!g.keepSled(s, spotOf, flat) && g.ownVehicle(s).x === 900, "nor does the morning while the player is still in there");
  s.player.x = 10;
  ok(g.keepSled(s, spotOf, flat) && g.standsAt(s, HOME), "it comes home while the player sleeps in the cabin");
}
{
  const ridden = (hour) => {
    const s = fresh();
    clock(s, 3, 20);
    g.buySled(s, "cabin1", 1, HOME, flat);
    const v = g.ownVehicle(s);
    g.driveOf(s).current = v.id;
    clock(s, 4, hour);
    g.keepSled(s, spotOf, flat);
    g.driveOf(s).current = -1;
    v.x = 900;
    away(s);
    return s;
  };
  const s = ridden(5.9);
  clock(s, 4, 5.95);
  g.keepSled(s, spotOf, flat);
  clock(s, 4, 6.1);
  ok(!g.keepSled(g.deserialize(g.serialize(s)), spotOf, flat), "nor after a reload in between");
  ok(!g.keepSled(s, spotOf, flat) && g.ownVehicle(s).x === 900, "a sled left just before the rounds is not taken home minutes later");
  clock(s, 5, 6.1);
  ok(g.keepSled(s, spotOf, flat) && g.standsAt(s, HOME), "it comes home the morning after");
  const early = ridden(3);
  clock(early, 4, 6.1);
  ok(g.keepSled(early, spotOf, flat) && g.standsAt(early, HOME), "one left in the small hours comes home the same morning");
  for (const [hour, home] of [
    [3.98, true],
    [4, false],
  ]) {
    const edge = ridden(hour);
    clock(edge, 4, 6.1);
    ok(g.keepSled(edge, spotOf, flat) === home, `left at ${hour}: ${home ? "home the same morning" : "it waits for the next one"}`);
  }
  for (const [what, harm] of [
    ["sunk", (q) => (g.driveOf(q).vehicles = [])],
    ["wrecked", (q) => (g.ownVehicle(q).damage = 80)],
    ["flipped", (q) => (g.ownVehicle(q).flip = { rest: true })],
  ]) {
    const q = ridden(5.9);
    harm(q);
    g.keepSled(q, spotOf, flat);
    clock(q, 4, 6.1);
    ok(g.keepSled(q, spotOf, flat) && g.standsAt(q, HOME), `one ${what} just before the rounds is back in the morning, as promised`);
  }
  const back = ridden(5.9);
  clock(back, 1, 3);
  g.keepSled(back, spotOf, flat);
  clock(back, 1, 6.1);
  ok(g.keepSled(back, spotOf, flat) && g.standsAt(back, HOME), "a clock set back does not keep it out for days");
}
for (const [what, harm] of [
  ["wrecked", { damage: 80 }],
  ["flipped", { flip: { rest: true } }],
]) {
  const s = owner();
  Object.assign(g.ownVehicle(s), harm);
  tomorrow(s);
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).damage > 0 || g.ownVehicle(s).flip, `${what} at the cabin: not mended before the player's eyes`);
  away(s);
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).damage === 0 && !g.ownVehicle(s).flip, `${what} at the cabin: sound again the next morning`);
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  v.x = 900;
  g.driveOf(s).tow = { id: v.id };
  const money = s.stats.money;
  ok(g.fetchSled(s, "cabin1", HOME, flat).why === "towed" && s.stats.money === money, "a sled already being towed is not paid for twice");
  tomorrow(s);
  away(s);
  ok(!g.keepSled(s, spotOf, flat) && g.ownVehicle(s) === v, "nor taken home from under the tow truck");
  g.driveOf(s).tow = null;
  g.driveOf(s).current = v.id;
  ok(g.fetchSled(s, "cabin1", HOME, flat).why === "owned" && s.stats.money === money, "nor fetched from under its rider");
  g.driveOf(s).current = -1;
  g.driveOf(s).vehicles.push({ id: 99, kind: "car", x: 1, z: 1 });
  ok(g.fetchSled(s, "cabin1", HOME, flat).why === "blocked" && s.stats.money === money, "a car on the place blocks the fetch and takes no money");
  g.driveOf(s).vehicles = g.driveOf(s).vehicles.filter((q) => !q.own);
  g.keepSled(s, spotOf, flat);
  s.events = [];
  tomorrow(s);
  g.keepSled(s, spotOf, flat);
  g.keepSled(s, spotOf, flat);
  ok(!g.ownVehicle(s) && s.events.length === 1, "a blocked place is told once a morning");
  g.driveOf(s).vehicles = [];
  tomorrow(s);
  ok(g.keepSled(s, spotOf, flat) && g.standsAt(s, HOME), "and the sled comes the morning after it is free");
}
for (const [what, harm, told] of [
  ["wrecked", { damage: 80 }, 1],
  ["flipped", { flip: { rest: true } }, 1],
  ["sound", {}, 0],
]) {
  const s = owner();
  Object.assign(g.ownVehicle(s), { x: 900, ...harm });
  g.driveOf(s).vehicles.push({ id: 99, kind: "car", x: 1, z: 1 });
  away(s);
  tomorrow(s);
  s.events = [];
  g.keepSled(s, spotOf, flat);
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).x === 900 && s.events.length === told, `${what} with its place taken: ${told ? "the player is told once" : "it stays without a word"}`);
}
{
  const s = owner();
  g.ownVehicle(s).damage = 80;
  g.driveOf(s).vehicles.push({ id: 99, kind: "car", x: 2.9, z: 0 });
  away(s);
  tomorrow(s);
  s.events = [];
  g.keepSled(s, spotOf, flat);
  g.keepSled(s, spotOf, flat);
  ok(
    s.events.length === 1 && /too close to your/.test(s.events[0].text),
    "a wreck at the cabin that something stands against: the player is told why it is not mended, once",
  );
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  s.stats.money = 249;
  Object.assign(v, { damage: 100, dent: [1, 0, 0, 0], x: HOME.x + 1 });
  g.driveOf(s).vehicles.push({ id: 99, kind: "car", x: 2.9, z: 0 });
  ok(g.mendSled(s, HOME).why === "money" && s.stats.money === 249 && v.damage === 100, "too little money mends nothing and takes nothing");
  s.stats.money = 300;
  ok(!g.canMend(s, OTHER), "a wreck is mended only where it stands at a cabin place");
  v.flip = { rest: true };
  ok(!g.canMend(s, HOME), "one on its side is pushed up first");
  v.flip = null;
  ok(g.canMend(s, HOME) && g.mendSled(s, HOME).ok, "a wreck at its place is mended at once, even with something parked beside it");
  ok(s.stats.money === 50 && g.ownVehicle(s) === v && v.damage === 0 && v.dent.every((n) => !n) && v.x === HOME.x + 1, "for 250 euros, where it stands");
  s.stats.money = 1000;
  ok(!g.mendSled(s, HOME).ok && s.stats.money === 1000, "a sound sled is not mended again");
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  Object.assign(v, { damage: 100, x: HOME.x, z: HOME.z - 1.2, flip: { rest: true } });
  s.player.yaw = 0;
  const log = [];
  const brush = () => (v.flip ? "Push it up" : v.snow > 0.15 ? "Brush off the snow" : null);
  const vehicle = {
    id: "vehicle",
    priority: g.PRIORITY.vehicle,
    label: () => (v.flip ? "" : "Drive it"),
    run: () => void log.push("drive"),
    holdLabel: brush,
    hold: () => void log.push(brush()),
    at: () => ({ x: v.x, z: v.z }),
  };
  const off = g.registerAction(vehicle);
  g.offerMending(
    vehicle,
    {
      spotOf: () => (g.canMend(s, HOME) ? HOME : null),
      near: () => ({ x: v.x, z: v.z }),
      busy: () => brush() !== null,
      settle: (_s, r) => void log.push(r.ok ? "mended" : r.why),
    },
    () => s,
  );
  const keys = new g.ActionKeys([]);
  let t = 100;
  const prompt = () => {
    let l = "";
    for (let i = 0; i < 20; i++) l = g.promptFor("E", s, (t += 0.05));
    return l.replace(/<[^>]+>/g, "");
  };
  const press = (sec) => {
    log.length = 0;
    keys.press("E", s, t);
    for (const end = t + sec; t < end; ) keys.tick(s, (t += 0.05));
    keys.release("E", s);
    return log.join();
  };
  const long = g.HOLD_S + 0.2;
  ok(/Push it up/.test(prompt()) && press(long) === "Push it up", "a wreck on its side: Hold E pushes it up");
  v.flip = null;
  v.snow = 0.5;
  ok(/Brush/.test(prompt()) && press(long) === "Brush off the snow", "snow on the wreck: Hold E still brushes it off and costs nothing");
  v.snow = 0;
  const p = prompt();
  ok(p === "E: Drive it · Hold E: Have it mended (€250)", `standing beside it after that: the mending is offered (${p})`);
  ok(press(0.1) === "drive", "a press still drives it");
  s.stats.money = 100;
  ok(press(long) === "money" && s.stats.money === 100, "too little money: the player is told");
  s.stats.money = 300;
  ok(press(long) === "mended" && s.stats.money === 50 && v.damage === 0, "one held E mends it and is paid once");
  ok(!/mended/.test(prompt()), "and the offer is gone");
  off();
}
{
  const still = { speed: 0 };
  ok(!g.isMoving(still) && g.isMoving({ speed: -2 }), "a sled that rolls is moving, one that stands is not");
  ok(
    ["loose", "rolling", "air"].every((k) => g.isMoving({ ...still, [k]: true })),
    "so is one sliding, rolling or in the air",
  );
  ok(
    g.isMoving({ speed: 0, loose: true, flip: { rest: false } }) && !g.isMoving({ speed: 0, loose: true, flip: { rest: true } }),
    "a flipped sled is moving until it rests",
  );
}
for (const [i, q] of g.SLED_PAINTS.entries()) {
  const s = fresh();
  g.buySled(s, "cabin1", i, HOME, flat);
  const bought = g.ownVehicle(s).color;
  g.driveOf(s).vehicles = [];
  tomorrow(s);
  away(s);
  g.keepSled(s, spotOf, flat);
  g.keepSled(s, spotOf, flat);
  const back = g.deserialize(g.serialize(s));
  g.cleanSled(back);
  ok(bought === q.hex && g.ownVehicle(back).color === q.hex, `${q.name} stays ${q.name}`);
}
for (const [what, lose] of [
  ["sunk", (s) => (g.driveOf(s).vehicles = [])],
  ["impounded", (s) => (g.ownVehicle(s).impounded = true)],
]) {
  const s = owner();
  lose(s);
  away(s);
  s.events = [];
  g.keepSled(s, spotOf, flat);
  g.keepSled(s, spotOf, flat);
  ok(g.sledOf(s).gone && s.events.length === 1, `${what}: the player is told once when it will be back`);
  ok(g.fetchPrice(s) === g.RESCUE_PRICE, `${what}: having it back at once costs more than a ride home`);
  tomorrow(s);
  g.keepSled(s, spotOf, flat);
  ok(g.standsAt(s, HOME) && !g.sledOf(s).gone && !g.ownVehicle(s).impounded, `${what}: it is back the next morning`);
}
{
  const s = owner();
  Object.assign(g.ownVehicle(s), { x: 900, damage: 80 });
  ok(g.fetchPrice(s) === g.RESCUE_PRICE, "a wreck costs the higher fee");
  g.ownVehicle(s).damage = 0;
  s.stats.money = 10;
  ok(g.fetchSled(s, "cabin1", HOME, flat).why === "money" && g.ownVehicle(s).x === 900, "without money nobody fetches it");
  s.stats.money = 100;
  ok(g.fetchSled(s, "cabin2", OTHER, flat).ok && g.standsAt(s, OTHER) && s.stats.money === 100 - g.FETCH_PRICE, "it can be brought to another cabin");
  ok(!g.fetchSled(s, "cabin2", OTHER, flat).ok && s.stats.money === 100 - g.FETCH_PRICE, "a sled that stands there is not paid for again");
  tomorrow(s);
  away(s);
  g.ownVehicle(s).x = 900;
  g.keepSled(s, spotOf, flat);
  ok(g.standsAt(s, OTHER), "and that cabin is its home from then on");
}
{
  const s = fresh();
  g.driveOf(s).vehicles.push({ id: 99, kind: "car", x: 1, z: 1 });
  ok(g.buySled(s, "cabin1", 0, HOME, flat).why === "blocked" && s.stats.money === 10000, "a car on the place blocks the delivery and takes no money");
}
{
  const s = owner();
  const back = g.deserialize(g.serialize(s));
  g.cleanSled(back);
  ok(g.sledOf(back).paint === 1 && g.standsAt(back, HOME), "the sled survives saving and loading");
  back.drive.vehicles.push({ ...g.ownVehicle(back), id: 77 });
  g.cleanSled(back);
  ok(back.drive.vehicles.filter((v) => v.own).length === 1, "a doubled sled in a save is thrown out");
  for (const junk of [7, null, [], "sled"]) {
    const q = owner();
    q.ownSled = junk;
    g.cleanSled(q);
    ok(!g.sledOf(q) && !g.ownVehicle(q), `an unreadable record is dropped: ${JSON.stringify(junk)}`);
  }
  for (const patch of [{ paint: 44 }, { paint: "x" }, { cabin: "x" }, { cabin: 3 }, { day: undefined }, { v: 2 }]) {
    const q = owner();
    g.cabinOf(q).owned.push("cabin3");
    Object.assign(q.ownSled, patch);
    g.cleanSled(q);
    const o = g.sledOf(q);
    const whole = o && o.v === 1 && Number.isFinite(o.day) && g.ownVehicle(q)?.color === g.SLED_PAINTS[o.paint].hex;
    ok(whole && o.cabin === ("cabin" in patch ? "cabin3" : "cabin1"), `one damaged value does not cost the sled: ${Object.keys(patch)}`);
  }
  const old = fresh();
  delete old.drive;
  g.cleanSled(old);
  ok(!("ownSled" in old) && !old.drive, "a save from before the sled is left as it was");
}
{
  const p = { x: 123.45, z: -678.9, yaw: 7, paint: 2 };
  const wire = g.validQuest("prog", g.OWNSLED_QID, g.encodeSled(p));
  const d = g.decodeSled(wire?.data);
  ok(
    wire && Math.abs(d.x - p.x) < 0.01 && Math.abs(d.z - p.z) < 0.01 && Math.abs(Math.sin(d.yaw - p.yaw)) < 0.01 && d.paint === 2,
    "a parked place passes the server's check and comes back the same",
  );
  for (const junk of [null, [], [1, 2, 3], [1, 2, 3, 99], ["a", 2, 3, 0], [1e9, 0, 0, 0], [0, 0, 999, 0], [0.5, 0, 0, 0]])
    ok(g.decodeSled(junk) === null, `junk is refused: ${JSON.stringify(junk)}`);
  for (const q of g.SLED_PAINTS)
    ok(g.isSledPaint(`#${new g.Color(q.hex).getHex().toString(16).padStart(6, "0")}`), `${q.name} keeps its exact colour on the wire`);
}
{
  const sent = [];
  let open = true;
  const share = new g.SledShare(
    (op, data) => open && !!sent.push([op, ...data]),
    () => 0,
  );
  const here = { x: 1, z: 2, yaw: 0, paint: 0 };
  share.welcome();
  share.tick(null, 0);
  ok(sent.length === 1 && sent[0][0] === "join", "a player without a sled only asks for the others'");
  sent.length = 0;
  open = false;
  share.tick(here, 10);
  open = true;
  share.tick(here, 20);
  share.tick(here, 30);
  ok(sent.length === 1 && sent[0][0] === "prog", "a refused message is tried again, a sent one is not repeated");
  share.receive(5, "join", [], 1000);
  share.tick(here, 1100);
  ok(sent.length === 1, "a newcomer's question is answered after a moment");
  share.tick(here, 1400);
  share.tick(here, 1500);
  ok(sent.length === 2, "and answered once");
  share.tick(null, 1600);
  ok(sent.at(-1)[0] === "leave", "riding off takes the parked sled away");
  share.tick(here, 1700);
  sent.length = 0;
  share.welcome();
  share.tick(null, 1800);
  ok(sent.map((m) => m[0]).join() === "join,leave", "a sled ridden off during a dropout is taken away afterwards");
  share.tick(here, 1900);
  sent.length = 0;
  share.receive(9, "prog", g.encodeSled(here), 0);
  share.welcome();
  ok(share.others.size === 0, "a new connection starts from an empty list");
  share.tick(here, 2000);
  ok(sent.map((m) => m[0]).join() === "join,prog", "a parked sled is told again after a dropout");
  share.tick(null, 2100);
  sent.length = 0;
  share.welcome();
  share.tick(null, 2200);
  ok(sent.map((m) => m[0]).join() === "join,leave", "a leave lost in a dying connection is sent again");
  sent.length = 0;
  share.welcome();
  share.tick(here, 2300, true);
  ok(sent.map((m) => m[0]).join() === "join", "a sliding sled holds back its place but not the question");
  share.receive(5, "prog", g.encodeSled(here), 0);
  share.receive(6, "prog", [1, 2], 0);
  ok(share.others.size === 1 && share.others.get(5).x === 1, "a friend's place is kept, a broken one is not");
  share.receive(6, "prog", g.encodeSled(here), 0);
  share.receive(6, "leave", [], 0);
  share.forget((id) => id !== 5);
  ok(share.others.size === 0, "it goes when the friend rides off or leaves");
}
{
  const p = { x: 0, z: 0, yaw: 0, paint: 0 };
  const taken = [{ x: 0, z: 0 }];
  const open = () => true;
  const a = g.standClear(p, taken, open);
  const b = g.standClear(p, [...taken, a], open);
  ok(Math.hypot(a.x, a.z) > 1.5 && Math.hypot(b.x - a.x, b.z - a.z) > 1.5, "sleds of friends who share a cabin stand side by side");
  ok(g.standClear(p, taken, (x) => x < 0.5).x < -1, "with a wall on one side the friend's sled takes the other");

  const scene = new g.Scene();
  const parked = new g.ParkedSleds(scene, flat, open);
  const others = new Map([5, 6].map((id) => [id, { ...p }]));
  const riding = new Set();
  const show = (mine) => parked.refresh(others, mine, 0, 0, 12, (id) => riding.has(id));
  const places = () => scene.children[0].children.map((m) => m.position.x.toFixed(1)).sort();
  show(p);
  const shown = places();
  ok(shown.length === 2 && new Set([...shown, "0.0"]).size === 3, "two friends' sleds and mine stand on three places");
  show(null);
  ok(places().join() === shown.join(), "riding off does not make a friend's sled jump into the free place");
  riding.add(5);
  show(null);
  ok(parked.count === 1, "a sled is not drawn parked while its owner rides it");
  parked.dispose();
}
{
  const kit = g.ownersKit();
  const tris = (kit.body.getAttribute("position").count + kit.bar.getAttribute("position").count) / 3;
  console.log(`kit: ${tris} triangles`);
  ok(tris < 1600, "the owner's kit stays light");
  const meshes = (hex) => {
    let n = 0;
    g.makeVehicleModel("snowmobile", hex).root.traverse((o) => (n += o.isMesh ? 1 : 0));
    return n;
  };
  ok(meshes(g.SLED_PAINTS[0].hex) === meshes("#d12a2a") + 2, "only an own sled carries it");
}
{
  const { world, f, town } = await readVillage();
  const sp = f.spawns.find((q) => q.id === "village");
  for (const c of g.CABINS) {
    const b = f.buildings.find((q) => q.id === c.building);
    const d = g.drawnDoor(b.points, town.doors, (p, r) => world.collide(p, r));
    const at = d && g.findSledSpot(world, d.door, d.yaw);
    console.log(
      c.id,
      d?.door.map(Math.round),
      at && [at.x.toFixed(1), at.z.toFixed(1), at.yaw.toFixed(2)],
      sp && Math.round(Math.hypot(d.door[0] - sp.x, d.door[1] - sp.z)),
    );
    ok(!!at, `${c.name} has room for a sled`);
    if (!at) continue;
    const along = (q, f) => [q.x - Math.sin(at.yaw) * f, q.z - Math.cos(at.yaw) * f];
    const free = (x, z, r) => !world.collide({ x, y: 0, z }, r);
    ok(
      [-1, 0, 1].every((m) => free(...along(at, m), 0.8) && !world.isOnRoad(...along(at, m))),
      `${c.name}: nothing stands in the sled and it is off the road`,
    );
    ok(
      [2, 3, 4, 5].every((m) => free(...along(at, m), 0.6)),
      `${c.name}: it can be ridden straight out`,
    );
    ok(Math.abs(world.heightAt(...along(at, 1.4)) - world.heightAt(...along(at, -1.4))) < 0.6, `${c.name}: it stands level`);
    const friend = g.standClear({ ...at, paint: 0 }, [at], (x, z) => free(x, z, 0.7));
    ok(
      Math.hypot(friend.x - at.x, friend.z - at.z) > 1.5 && [-1, 0, 1].every((m) => free(...along(friend, m), 0.55)),
      `${c.name}: a friend's sled fits beside it`,
    );
  }
}
console.log(bad ? `${bad} failed` : "ownsled ok");
process.exit(bad ? 1 : 0);
