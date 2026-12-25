import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const M = await bundleWorld(`
export { seasonAt } from "./src/season/calendar.ts";
export { seasonFrame, onSeasonChange } from "./src/season/index.ts";
export { dayPlan, seedDay } from "./src/events/schedule.ts";
export { livePos } from "./src/events/rules.ts";
export { drawnDoor } from "./src/cabins/door.ts";
export { CABINS, shownDecor } from "./src/cabins/catalogue.ts";
export { wallsOf } from "./src/npc/walls.ts";
export { flushIdle } from "./src/idle.ts";
export { worldMinutes } from "./src/net/worldMinutes.ts";
export { validQuest } from "./src/net/protocol.ts";
export { doneEncounters } from "./src/events/done.ts";
export * from "./src/nuutti/rules.ts";
export * from "./src/nuutti/route.ts";
export * from "./src/nuutti/wire.ts";
export { newPose } from "./src/npc/rig.ts";
export { toLook } from "./src/net/identity.ts";
export { NuuttiGoats } from "./src/nuutti/nuutti.feature.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const helsinki = (d, h, mi = 0) => Date.UTC(2027, 0, d, h - 2, mi);
const on = (...t) => M.seasonAt(helsinki(...t)).nuutti;
ok(!on(12, 23, 59) && on(13, 0) && on(13, 23, 59) && !on(14, 0), "the day is 13 January in Finland, midnight to midnight");
let changes = 0;
M.seasonFrame(helsinki(12, 23, 59), 1);
M.onSeasonChange(() => changes++);
M.seasonFrame(helsinki(13, 0), 1);
M.seasonFrame(helsinki(14, 0), 1);
ok(changes === 2, "a game left running makes new plans when the day begins and when it ends");

const r = await readVillage();
const W = { ...r.world, doors: r.town.doors };
const goatsOn = (d) => {
  M.seasonFrame(helsinki(d, 12), 1);
  return Array.from({ length: 40 }, (_, i) => M.dayPlan(i + 2, r.places).filter((h) => h.kind === "nuutti"));
};
ok(goatsOn(12).flat().length === 0 && goatsOn(14).flat().length === 0, "no goats on the 12th or the 14th");
ok(
  goatsOn(13).every((p) => p.length === 1),
  "one band of goats on every game day of the 13th",
);

const cabins = M.CABINS.map((c) => ({
  id: c.id,
  ...M.drawnDoor(r.f.buildings.find((b) => b.id === c.building).points, r.town.doors, (p, q) => W.collide(p, q)),
}));
const EVENING = 960;
const free = (x, z) => !M.wallsOf(W).pushOut(x, z, 0.6);
const planned = () => {
  const plan = new M.RoutePlan(r.f.roads, cabins, EVENING, free, r.town.doors);
  let route = null;
  while (!route) route = plan.step();
  return route;
};
const route = planned();
ok(JSON.stringify(route) === JSON.stringify(planned()), "everybody works out the same route");
ok(
  route.stops
    .map((s) => s.cabin)
    .sort()
    .join() === "-1,0,1,2,3",
  "it calls at every cabin once",
);
const { hypot } = Math;
const rounds = [(...d) => hypot(...d), (...d) => Math.sqrt(d.reduce((t, v) => t + v * v, 0)), (...d) => hypot(...d) * (1 + 1e-12 * Math.sin(d[0] * 1e4))].map(
  (measure) => {
    Math.hypot = measure;
    return planned()
      .stops.map((s) => s.cabin)
      .join();
  },
);
Math.hypot = hypot;
ok(
  rounds.every((r) => r === "-1,0,1,2,3"),
  `and goes the same way round in browsers that round numbers differently (${rounds.join(" / ")})`,
);
const walked = route.legs.reduce((t, l) => t + l.secs, 0);
ok(
  route.staySecs > 45 && Math.abs(walked + route.staySecs * 4 - EVENING) < 1,
  `they stay ${Math.round(route.staySecs)} s at each door and are done by midnight`,
);

const phase = {};
const spot = {};
const last = [];
let longest = 0;
let inWall = 0;
let samples = 0;
const doorsSeen = new Set();
let doorInWall = 0;
for (let t = 0; t < EVENING; t += 0.25) {
  M.phaseAt(route, t, phase);
  if (phase.atDoor) doorsSeen.add(route.stops[phase.leg + 1].cabin);
  for (let i = 0; i < M.GOATS; i++) {
    M.goatAt(route, phase, i, spot);
    if (last[i]) longest = Math.max(longest, Math.hypot(spot.x - last[i][0], spot.z - last[i][1]));
    last[i] = [spot.x, spot.z];
    samples++;
    if (!M.wallsOf(W).pushOut(spot.x, spot.z, 0.3)) continue;
    inWall++;
    if (phase.atDoor && !spot.walking) doorInWall++;
  }
}
ok(longest < 1.2, `nobody jumps: ${longest.toFixed(2)} m is the most in a quarter of a second`);
ok(inWall / samples < 0.02, `they keep out of houses (${inWall} of ${samples} spots touch a wall)`);
ok(doorInWall === 0, `and nobody waits at a door in a neighbour's wall (${doorInWall})`);
ok(doorsSeen.size === 4, "the evening is long enough for every door");
M.phaseAt(route, route.legs[0].secs + 5, phase);
const atDoor = Array.from({ length: M.GOATS }, (_, i) => ({ ...M.goatAt(route, phase, i, {}) }));
const first = route.stops[1];
ok(phase.atDoor && atDoor.every((g) => !g.walking && Math.hypot(g.x - first.x, g.z - first.z) > 1.8), "at a door they leave room to come out");
ok(
  atDoor.every((g) => (first.x - g.x) * -Math.sin(g.yaw) + (first.z - g.z) * -Math.cos(g.yaw) > 0),
  "and look at it",
);
const northDoors = r.town.doors.filter((d) => Math.hypot(d.x - cabins[0].door[0], d.z - cabins[0].door[1]) < 150);
const fromNorth = new M.RoutePlan(r.f.roads, cabins, EVENING, free, northDoors);
let turned = null;
while (!turned) turned = fromNorth.step();
ok(route.porch && turned.porch && turned.stops[1].cabin === 0, "they set out from the end of the round that has a house to come out of");
const doorless = new M.RoutePlan(r.f.roads, cabins, EVENING, free);
let plain = null;
while (!plain) plain = doorless.step();
ok(!plain.porch && plain.stops.length === 5, "without one they start in the road");
ok(new M.RoutePlan(r.f.roads, cabins.slice(0, 1), EVENING, free).step().stops.length === 2, "a place with one cabin works too");

const kept = { day: 619000, met: 1, took: "", coat: true, asked: 5 };
ok(JSON.stringify(M.readEvening(JSON.parse(JSON.stringify(kept)))) === JSON.stringify(kept), "an evening survives a reload");
ok(
  [undefined, null, 3, {}, { ...kept, day: -1 }, { ...kept, met: 4 }, { ...kept, asked: "x" }].every((v) => M.readEvening(v) === null),
  "a save without it, or a damaged one, starts afresh",
);
ok(M.readEvening({ ...kept, met: 2 }).coat === false, "nobody has the coat without feeding the goats");

const wire = (op, data) => {
  const q = M.validQuest(op, M.NUUTTI_QID, data);
  return !!q && M.validNuutti(q.op, q.data);
};
ok(wire("prog", [1]) && wire("prog", [0]) && wire("open", [3]) && wire("done", [812]), "the three messages pass the room");
ok(
  !wire("prog", [2]) && !wire("prog", []) && !wire("open", [-1]) && !wire("open", ["a"]) && !wire("done", [0]) && !wire("done", [5, 1]) && !wire("join", [1]),
  "anything else does not",
);

M.seasonFrame(helsinki(13, 12), 1);
const sharedDay = Math.floor(M.worldMinutes(Date.now()) / 1440) + 1;
const eveningOf = (day) => ({ id: `${day}:nuutti:0`, kind: "nuutti", start: (day - 1) * 1440 + 960, end: day * 1440, x: 0, z: 0 });
let today = null;
let errand = null;
const sent = [];
const pushed = [];
const toasts = [];
let refreshed = 0;
let state = null;
let refuses = false;
const sendQuest = (op, qid, data) => !refuses && sent.push([op, qid, ...data]) > 0;
const net = { selfId: 7, remotes: { map: new Map() }, sendQuest, sendCatchUp: sendQuest };
const handles = {
  events: { rules: { active: () => today }, places: r.places, setErrand: (_, t) => (errand = t) },
  net,
  cabins: { doors: cabins, refreshRooms: () => refreshed++ },
};
const extras = [];
const goats = new M.NuuttiGoats({
  get: (k) => handles[k],
  npcs: { extras, bubbles: { say() {} } },
  scene: { add() {}, remove() {} },
  world: W,
  toast: (t) => toasts.push(t),
  push: (c) => pushed.push(c),
  state: () => state,
});
const trip = (extra = {}) => ({
  time: eveningOf(sharedDay).start + (route.legs[0].secs + 5) * 0.5,
  clockShared: true,
  interior: null,
  player: { mode: "walk", x: 0, z: 0 },
  stats: { fun: 50, energy: 50, money: 40 },
  ...extra,
});
const go = (s, t = s.time) => {
  state = s;
  s.time = t;
  today = eveningOf(Math.floor(t / 1440) + 1);
  goats.update(0.016, s);
  M.flushIdle();
  goats.update(0.016, s);
};
const beside = (s) => {
  s.player.x = goats.spots[0].x + 0.5;
  s.player.z = goats.spots[0].z;
};
const doorTime = (k) => {
  let t = 0;
  for (let i = 0; i <= k; i++) t += route.legs[i].secs + (i < k ? route.staySecs : 5);
  return eveningOf(sharedDay).start + t * 0.5;
};

const a = trip();
go(a);
ok(goats.doorNow === first.cabin && goats.meetLabel(a) === null, "from afar there is nothing to do");
const out = [0, 0, 0, 0];
M.livePos(r.places, today, a.time, out);
ok(Math.hypot(out[0] - goats.spots[0].x, out[1] - goats.spots[0].z) < 0.01, "the marker on the map follows the goats");
beside(a);
ok(/nothing left/.test(goats.meetLabel(a)) && goats.meet(a), "with empty hands you can only say so");
ok(pushed.at(-1).cmd.a === "pay" && pushed.at(-1).cmd.amount === M.BUS_FARE && a.nuutti.met === 2, "and they take the bus fare");
ok(goats.meetLabel(a) === null && !goats.meet(a), "but only once");
a.loot = {
  pocket: [
    { id: "headlamp", n: 0 },
    { id: "pulla", n: 1 },
  ],
};
ok(
  goats.meetLabel(a) === "Give the goats your pulla" && goats.meet(a) && a.loot.pocket.length === 1 && a.nuutti.met === 1,
  "food found later still counts, and is eaten",
);
ok(M.doneEncounters.has(today.id), "fed goats are done on the Today card");
ok(goats.meet(a) && goats.inCoat && !goats.canAsk(a), "then the spare coat is yours, and this door has already paid");

const doorAt = (s, k) => {
  go(s, doorTime(k));
  [s.player.x, s.player.z] = cabins[route.stops[k + 1].cabin].door;
};
doorAt(a, 1);
ok(errand && Math.hypot(errand.x - a.player.x, errand.z - a.player.z) < 0.1, "the marker shows the next door");
ok(goats.canAsk(a) && goats.ask(a) && pushed.at(-1).cmd.amount === M.SHARE, "a goat gets a share at the next door");
ok(!goats.canAsk(a) && !goats.ask(a) && errand === null, "once a door");
const b = trip({ nuutti: { ...a.nuutti } });
doorAt(b, 1);
ok(goats.inCoat && !goats.canAsk(b), "a reload keeps the coat and the doors");
const offline = trip({ nuutti: { ...a.nuutti }, clockShared: false });
go(offline, 1440 + 1000);
beside(offline);
ok(
  goats.meetLabel(offline) === null && !goats.meet(offline) && offline.nuutti.day === a.nuutti.day,
  "just after a load, before the shared clock, nothing is started over",
);

const rich = trip({ cabins: { v: 1, owned: ["cabin1"], decor: ["bear", "rug"], away: [] } });
go(rich);
beside(rich);
const before = pushed.length;
goats.meet(rich);
ok(
  M.shownDecor(rich).length === 1 && rich.cabins.decor.length === 2 && refreshed === 1 && pushed.length === before,
  "with a cabin of your own they carry a decoration off instead, and it stays yours",
);
rich.carry = { hand: { item: "glogi", sips: 3, total: 4 } };
ok(goats.meet(rich) && rich.carry.hand === null && M.shownDecor(rich).length === 2 && refreshed === 2, "a warm drink brings it back");

const friend = { id: 9, nick: "Testi", cur: { interior: `${cabins[2].id}:abcdef`, x: 0, z: 0, mode: "walk" } };
net.remotes.map.set(9, friend);
goats.meet(rich);
[rich.player.x, rich.player.z] = cabins[2].door;
sent.length = 0;
goats.update(0.016, rich);
ok(
  sent.some((m) => m[0] === "prog" && m[2] === 1),
  "the others are told about the coat",
);
sent.length = 0;
goats.update(0.016, rich);
ok(!sent.length, "but not every frame");
net.remotes.map.set(11, { id: 11, nick: "Late", cur: { interior: "", x: 0, z: 0, mode: "ski" } });
refuses = true;
goats.update(0.016, rich);
refuses = false;
goats.update(0.016, rich);
ok(sent.length === 1 && sent[0][0] === "prog", "a newcomer is told too, also when the first try is refused");
net.remotes.map.delete(11);
ok(goats.friendsDoor(rich) === 2 && goats.knock(rich) && sent.at(-1).join() === "open,nuutti,2", "a goat can knock where a friend is inside");
ok(goats.friendsDoor(rich) < 0 && !goats.knock(rich), "then the door works as usual for a while");
goats.hear(9, "Testi", "done", [7]);
goats.hear(9, "Testi", "done", [7]);
ok(rich.stats.fun < 85 && rich.stats.energy === 60, "a friend's leftovers count once");

const host = trip({ interior: { id: `${cabins[1].id}:xyz` }, loot: { pocket: [{ id: "sausage", n: 1 }] } });
go(host);
toasts.length = 0;
goats.hear(9, "Testi", "open", [1]);
const stranger = toasts.length;
goats.hear(9, "Testi", "prog", [1]);
goats.hear(9, "Testi", "open", [0]);
goats.hear(9, "Testi", "open", [1]);
const heardBefore = toasts.length;
for (let i = 0; i < 10; i++) goats.hear(9, "Testi", "open", [1]);
ok(toasts.length - heardBefore <= 1, "somebody who keeps knocking is soon left standing");
toasts.length = heardBefore;
const L = M.LINES;
const messages = [
  L.gave("glühwein"),
  L.back("sausage", "fireside armchair"),
  L.tookDecor("fireside armchair"),
  L.tookFare(13),
  L.broke,
  L.coat,
  L.off,
  L.gone,
  L.heard,
  L.heardBand,
  L.gaveFriend("sausage", "SneakyReindeer40"),
  L.gotFromFriend("SneakyReindeer40"),
  ...L.share.map((line) => line(15)),
];
ok(
  messages.every((m) => m.length <= 80),
  `every message fits two lines on a phone: ${messages.filter((m) => m.length > 80).join(" | ")}`,
);
ok(stranger === 0 && toasts.length === 1 && toasts[0] === M.LINES.heard, "only the cabin knocked on hears it, and only from a goat");
goats.hear(9, "Testi", "prog", [0]);
const bare = goats.friends.size;
goats.hear(9, "Testi", "prog", [1]);
host.interior = null;
friend.cur = { interior: "", x: host.player.x + 1, z: host.player.z, mode: "walk" };
goats.update(0.016, host);
sent.length = 0;
ok(bare === 0, "a coat taken off is gone for the others too");
friend.cur.interior = "cabin1:abcdef";
ok(goats.friendAtHand(host) === 0, "a friend indoors cannot be fed through the wall");
friend.cur.interior = "";
ok(
  goats.friendAtHand(host) === 9 && goats.feedFriend(host) && sent.at(-1).join() === "done,nuutti,9" && !host.loot.pocket.length,
  "and its host can feed the friend outside",
);
host.loot.pocket.push({ id: "pulla", n: 1 });
ok(goats.friendAtHand(host) === 0, "one meal a friend");
net.remotes.map.delete(9);
goats.update(0.016, host);
ok(goats.friends.size === 0, "a friend who leaves is forgotten");

const guest = trip({ interior: { id: `${cabins[route.stops[1].cabin].id}:xyz` } });
toasts.length = 0;
go(guest);
for (let i = 0; i < 40; i++) goats.update(0.5, guest);
ok(toasts.join() === M.LINES.heardBand, "whoever is inside hears the band at that door, once");
const other = trip({ interior: { id: `${cabins[route.stops[2].cabin].id}:xyz` } });
toasts.length = 0;
go(other);
for (let i = 0; i < 40; i++) goats.update(0.5, other);
ok(!toasts.length, "and nobody hears it in another cabin");

const worn = { day: 0, met: 1, took: "", coat: true, asked: 1 };
const keeper = trip();
go(keeper);
keeper.nuutti = { ...worn, day: M.seedDay(today) };
const night = { ...keeper };
go(night);
beside(night);
ok(goats.inCoat && goats.meetLabel(night) === "Give the goat coat back", "the coat is on");
goats.hear(9, "Testi", "done", [8]);
ok(night.stats.fun === 50, "a meal for another goat is not mine");
goats.meet(night);
goats.hear(9, "Testi", "done", [7]);
ok(night.stats.fun === 50 && !goats.canAsk(night), "without the coat there is no meal and no share");
goats.meet(night);
const endOf = (s, day) => {
  s.time = eveningOf(day).end + 1;
  today = null;
  goats.update(0.016, s);
};
toasts.length = 0;
endOf(night, sharedDay);
ok(toasts.join() === M.LINES.gone, "at midnight the coat leaves with the bus");
go(night, eveningOf(sharedDay + 1).start + (route.legs[0].secs + 5) * 0.5);
beside(night);
ok(!goats.inCoat && /nothing left/.test(goats.meetLabel(night)), "the next evening starts from nothing");
toasts.length = 0;
endOf(night, sharedDay + 1);
ok(!toasts.length, "and a coat that was not worn does not leave again");

const early = trip({ clockShared: false, loot: { pocket: [{ id: "pulla", n: 1 }] } });
go(early, 1440 * 2 + 1000);
beside(early);
goats.meet(early);
goats.meet(early);
early.clockShared = true;
go(early, trip().time);
ok(goats.inCoat && early.nuutti.day === M.seedDay(today), "going online the same evening keeps the coat");

const watcher = trip();
const start = eveningOf(sharedDay).start;
go(watcher, start);
const drawnAt = [];
const putOn = goats.costumes.put.bind(goats.costumes);
goats.costumes.put = (kind, x, y, z, ...rest) => {
  drawnAt.push({ x, z });
  putOn(kind, x, y, z, ...rest);
};
const inView = {
  fill: false,
  cam: { x: 0, y: 0, z: 0 },
  frustum: { intersectsSphere: () => true },
  world: W,
  batch: { glow: { value: 0 }, add() {} },
  bodies: [],
  dt: 0.016,
  time: 0,
};
const seenFrom = () => {
  beside(watcher);
  Object.assign(inView.cam, { x: watcher.player.x, z: watcher.player.z, y: W.heightAt(watcher.player.x, watcher.player.z) + 2 });
  extras[0](inView);
  return goats.costumes.worn;
};
ok(route.porch && seenFrom() === 0 && goats.meetLabel(watcher) === null, "at 16:00 they are still indoors, and nobody unseen offers anything");
const porch = r.town.doors.reduce((a, d) => {
  const near = (q) => Math.hypot(q.x - route.stops[0].x, q.z - route.stops[0].z);
  return near(d) < near(a) ? d : a;
});
const cameOut = [];
let farthest = 0;
for (let t = 0; t < 10; t += 0.05) {
  go(watcher, start + t * 0.5);
  const n = seenFrom();
  while (cameOut.length < n) {
    const g = goats.spots[cameOut.length];
    cameOut.push(t);
    farthest = Math.max(farthest, Math.hypot(g.x - porch.x, g.z - porch.z));
  }
}
ok(
  cameOut.length === M.GOATS && farthest < 1 && cameOut.every((t, i) => !i || t - cameOut[i - 1] > 0.5),
  `watched from close by, they come out of a door one by one (${farthest.toFixed(2)} m from it)`,
);
ok(goats.meetLabel(watcher) !== null, "then there is something to do");
let missing = 0;
let astray = 0;
for (let t = 10; t < route.legs[0].secs + 5; t += 0.05) {
  go(watcher, start + t * 0.5);
  drawnAt.length = 0;
  seenFrom();
  if (goats.meetLabel(watcher) === null || drawnAt.length !== M.GOATS) missing++;
  for (const [i, a] of drawnAt.entries()) astray = Math.max(astray, Math.hypot(a.x - goats.spots[i].x, a.z - goats.spots[i].z));
}
ok(missing === 0 && astray < 0.01, `nobody leaves the band when it reaches the first cabin (${missing} times, ${astray.toFixed(2)} m)`);
go(watcher, start);
seenFrom();
go(watcher, doorTime(1));
ok(seenFrom() === M.GOATS && goats.meetLabel(watcher) !== null, "whoever loads the game facing them sees them at once");

const roomScene = {
  children: [],
  add(o) {
    this.children.push(o);
  },
};
handles.interiors = { scene: roomScene };
const figure = (id, extra) => ({ id, x: 1, y: 0, z: 1, yaw: 0, pose: M.newPose(), look: M.toLook([1, 2, 3, 4, 5, 0, 0]), flags: 0, bare: false, ...extra });
const visitor = trip({ interior: { id: `${cabins[1].id}:xyz` } });
go(visitor);
goats.dressRoom([figure(-1), figure(9)]);
ok(!goats.indoors && !roomScene.children.length, "nothing is made for a room where nobody wears the coat");
visitor.nuutti = { ...worn, day: M.seedDay(today) };
const inside = { ...visitor };
go(inside);
net.remotes.map.set(9, friend);
goats.hear(9, "Testi", "prog", [1]);
goats.dressRoom([figure(-1), figure(9), figure(10)]);
ok(goats.indoors.worn === 2 && roomScene.children.length === 1, "in a room both goats keep the coat on, and a third guest does not get one");
goats.dressRoom([figure(-1, { bare: true }), figure(9, { bare: true })]);
ok(goats.indoors.worn === 0, "nobody wears it in the sauna");
goats.dressRoom([figure(9)]);
goats.hear(9, "Testi", "prog", [0]);
goats.dressRoom([figure(9)]);
ok(goats.indoors.worn === 0 && goats.indoors.group.children.every((m) => !m.visible), "a coat taken off, or taken out of the room, is not drawn");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
