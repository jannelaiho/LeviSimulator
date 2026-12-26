import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const M = await bundleWorld(`
export * from "./src/season/christmasEve.ts";
export { seasonAt } from "./src/season/calendar.ts";
export { seasonFrame } from "./src/season/index.ts";
export { dayPlan, mmToClock } from "./src/events/schedule.ts";
export * from "./src/lastParcels/rules.ts";
export * from "./src/lastParcels/spots.ts";
export { LastParcels } from "./src/lastParcels/lastParcels.feature.ts";
export { wx } from "./src/weather/state.ts";
export { worldMinutes } from "./src/net/worldMinutes.ts";
export * from "./src/season/market.ts";
export { ENTRIES } from "./src/guide/catalogue.ts";
export { EMPTY_WORLD, scriptFor } from "./src/radio/scripts.ts";
export { bustle, occupancy } from "./src/interiors/life.ts";
export { EventSystem } from "./src/events/index.ts";
export { PerspectiveCamera } from "three";
export { stageOffer } from "./src/interiors/arena.ts";
export { gigOn } from "../places/levi/content/interiors/band.ts";
export { Vector3 } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const helsinki = (mo, d, h, mi = 0) => Date.UTC(2026, mo - 1, d, h - 2, mi);
const eveAt = (...t) => M.seasonAt(helsinki(...t)).christmasEve;
ok(!eveAt(12, 23, 23, 59) && eveAt(12, 24, 0) && eveAt(12, 24, 23, 59) && !eveAt(12, 25, 0), "Christmas Eve is 24 December in Finland, midnight to midnight");
ok(M.seasonAt(helsinki(12, 24, 12)).id === "xmas", "it stays inside the Christmas weeks");

const at = (h) => 5 * 1440 + h * 60;
ok(M.eveBustle(at(9)) === 1 && M.eveBustle(at(12)) === 1, "the streets are as busy as ever until the Christmas peace at noon");
ok(M.eveBustle(at(13.5)) < 1 && M.eveBustle(at(13.5)) > M.eveBustle(at(15)), "they empty bit by bit");
ok(M.eveBustle(at(15)) === M.eveBustle(at(23)) && M.eveBustle(at(23)) < 0.5, "and stay quiet for the evening");
ok(M.eveBustle(at(24.1)) === M.eveBustle(at(23)) && M.eveBustle(at(29)) < 0.5 && M.eveBustle(at(30)) === 1, "through the night until morning");

const days = { usual: M.seasonAt(helsinki(12, 23, 12)), eve: M.seasonAt(helsinki(12, 24, 12)), january: M.seasonAt(helsinki(1, 20, 12)) };
const market = (day) => [9.9, 10, 14.9, 15, 20.9, 21].map((h) => +M.marketOpen(days[day], h)).join("");
ok(
  market("usual") === "011110" && market("eve") === "011000" && market("january") === "000000",
  "the market sells from 10 to 21, on the 24th to 15, and not in January",
);
const news = (day, h) => M.marketNews(days[day], h);
ok(news("eve", 14).includes("are open") && news("eve", 16).includes("shut for Christmas Eve"), "the radio news knows that the market shuts at 15 on the 24th");
ok(
  news("usual", 16).includes("are open") && news("usual", 22).includes("shut for the night") && news("usual", 3).includes("opens at ten"),
  "and its hours on other days",
);
const newsItem = { kind: "news", start: 0, dur: 60, seed: 1, presenter: "unto", block: 0, idx: 0, nth: 0 };
const said = (market) => M.scriptFor(newsItem, { ...M.EMPTY_WORLD, market }).map((l) => l.text);
ok(said(news("eve", 16)).includes(news("eve", 16)) && !said("").some((t) => /market/i.test(t)), "and reads out just that");
const guideTime = (id, day) => {
  M.seasonFrame(helsinki(12, day, 12), 1);
  return M.ENTRIES.find((e) => e.id === id).when;
};
ok(
  ["gig", "bigair"].every((id) => guideTime(id, 24) === "Not on Christmas Eve" && /\d\d:00/.test(guideTime(id, 25))),
  "the phone guide does not promise the gig or the Big Air on the 24th",
);
ok(M.bustle("bar", 23) === M.occupancy("bar", 23), "a bar looks and sounds full from the street on a usual night");
M.wx.season = days.eve;
ok(M.bustle("bar", 23) < 0.3 && M.bustle("bar", 11.5) === M.occupancy("bar", 11.5), "and nearly empty on the night of the 24th, but not before noon");
M.wx.season = days.usual;
ok(!M.eveCandles(at(13)) && M.eveCandles(at(14)) && M.eveCandles(at(24.5)) && !M.eveCandles(at(28)), "candles burn from 14:00 into the night");

const r = await readVillage();
const plansOn = (mo, d) => {
  M.seasonFrame(helsinki(mo, d, 12), 1);
  return Array.from({ length: 60 }, (_, i) => M.dayPlan(i + 2, r.places));
};
const usual = plansOn(12, 23);
const eve = plansOn(12, 24);
const after = plansOn(12, 25);
const count = (plans, kind) => plans.flat().filter((h) => h.kind === kind).length;
ok(count(usual, "lastparcels") === 0 && count(after, "lastparcels") === 0, "no parcels on the 23rd or the 25th");
ok(
  eve.every((p) => p.filter((h) => h.kind === "lastparcels").length === 1),
  "parcels on every game day of the 24th",
);
ok(
  ["foam", "polttarit", "fireworks", "live", "bigair", "celeb", "impostor"].every((k) => count(usual, k) > 0 && count(eve, k) === 0),
  "the loud happenings are off on the 24th",
);
ok(count(usual, "santa") === 180 && count(eve, "santa") === 60, "Joulupukki keeps only his midday visit to the square");
const [before, first, last, nuutti] = [plansOn(11, 22), plansOn(11, 23), plansOn(1, 6), plansOn(1, 7)];
const april = plansOn(4, 10);
const july = plansOn(7, 1);
const santas = (plans) => count(plans, "santa");
ok(
  [before, nuutti, april, july].every((p) => santas(p) === 0 && count(p, "impostor") === 0),
  "no Joulupukki and no fake ones on 22 November, 7 January, 10 April and 1 July",
);
ok(santas(first) === 60 && santas(last) === 60 && count(first, "impostor") > 0 && count(last, "impostor") > 0, "he comes from 23 November to 6 January");
const without = (plans) => JSON.stringify(plans.map((p) => p.filter((h) => h.kind !== "santa" && h.kind !== "impostor")));
ok(without(last) === without(nuutti) && without(before) === without(first), "nothing else in the programme moves when he comes or goes");
ok(JSON.stringify(after) === JSON.stringify(usual), "the 25th has the same plan as the 23rd");
const quietKeys = new Set(eve.flat().map((h) => `${h.id}:${h.start}`));
ok(
  usual.flat().every((h) => quietKeys.has(`${h.id}:${h.start}`) || !M.keepsChristmasPeace(h.kind, (((h.start % 1440) + 1440) % 1440) / 60)),
  "everything else keeps its id and its time",
);

const doors = r.town.doors;
const W = r.world;
const homes = doors.filter(M.isHome);
const from = { x: r.places.santa[0], z: r.places.santa[1] };
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
let fine = true;
for (let seed = 0; seed < 200; seed++) {
  const picked = M.pickHouses(homes, from, seed);
  if (picked.length !== M.HOUSES) fine = false;
  for (const a of picked) {
    if (gap(a, from) > 260 || gap(a, from) < 60) fine = false;
    if (picked.some((b) => b !== a && gap(a, b) < 30)) fine = false;
  }
}
ok(fine, "four homes within a walk of the square, never next door to each other");
const lists = new Set(Array.from({ length: 20 }, (_, seed) => JSON.stringify(M.pickHouses(homes, from, seed))));
ok(lists.size > 5, "another day has other houses");

const [sx, sz] = W.stats.square;
const free = (x, z) => Math.hypot(x - sx, z - sz) < 420 && !W.isOnRoad(x, z) && !W.collide(new M.Vector3(x, W.heightAt(x, z), z), 0.3);
const spots = M.lanternSpots(doors, free);
ok(spots.length > 150 && spots.length < 700, `lanterns around the village (${spots.length})`);
ok(
  spots.every((s) => {
    const d = doors[s.door];
    return Math.abs((s.x - d.x) * -d.nz + (s.z - d.z) * d.nx) > 1;
  }),
  "no lantern stands in front of a door",
);

ok(M.pay(0) === 40 && M.pay(4) === 80 && M.pay(9) === 80, "pay rises with every house that saw nobody");
ok(M.gotAway(M.HIDE_M) && !M.gotAway(M.HIDE_M - 0.1), "away means the full distance");
const round = { day: 619000, delivered: 0b1011, unseen: 2, paid: false };
ok(JSON.stringify(M.readRound(JSON.parse(JSON.stringify(round)))) === JSON.stringify(round), "a started round survives a reload");
ok(M.deliveredCount(round) === 3 && !M.isDelivered(round, 2), "and knows which house is left");
const damaged = [undefined, null, "x", {}, { ...round, day: -1 }, { ...round, delivered: 99 }, { ...round, unseen: 9 }, { ...round, delivered: 1.5 }];
ok(
  damaged.every((v) => M.readRound(v) === null),
  "a new character has no round, and a damaged save is ignored",
);
const onDay = (h) => (round.day - 1) * 1440 + h * 60;
M.seasonFrame(helsinki(12, 25, 0), 1);
ok(M.isUnderWay(round, onDay(14)) && M.isUnderWay(round, onDay(26.9)), "a round goes on after the 24th has ended, three hours past midnight");
ok(!M.isUnderWay(round, onDay(27)) && !M.isUnderWay(round, onDay(13.9)) && !M.isUnderWay(round, 700), "but not the next day, nor in another world");
ok(!M.isUnderWay({ ...round, paid: true }, onDay(15)) && !M.isUnderWay(null, onDay(15)), "a paid round is over");
const unpaidOrPaid = [round, { ...round, paid: true }];
ok(
  unpaidOrPaid.every((r) => M.waitsForSharedClock(r, false, onDay(15))),
  "after a reload the sack is not handed out again before the client is connected",
);
ok(
  unpaidOrPaid.every((r) => !M.waitsForSharedClock(r, true, onDay(15)) && !M.waitsForSharedClock(r, false, onDay(27))) &&
    !M.waitsForSharedClock({ ...round, day: 1 }, false, onDay(15)) &&
    !M.waitsForSharedClock(null, false, onDay(15)),
  "a connected client, an old round and an offline round do not wait",
);
ok(M.newRound(5).delivered === 0 && !M.newRound(5).paid, "a new round starts empty");

M.seasonFrame(helsinki(12, 24, 12), 1);
ok(![21, 23, 0.5].some(M.gigOn), "no gig in the arena on the 24th");
ok(!/song|€/.test(M.stageOffer(M.gigOn(22))), "so its stage sells no song");
M.seasonFrame(helsinki(12, 25, 12), 1);
ok([21, 23, 0.5].every(M.gigOn) && !M.gigOn(15), "the band is back on the 25th");
ok(M.stageOffer(M.gigOn(22)).includes("€20") && !/song|€/.test(M.stageOffer(M.gigOn(15))), "and takes requests while it plays, not by day");

const sharedDay = Math.floor(M.worldMinutes(Date.now()) / 1440) + 1;
const happening = (day) => ({ id: `${day}:lastparcels:0`, kind: "lastparcels", start: 14 * 60, shift: day - 1, x: from.x, z: from.z });
let today = happening(sharedDay);
let noonVisit = null;
const events = {
  rules: { active: (_, kind) => (kind === "santa" ? noonVisit : today) },
  places: { santa: [from.x, from.z], square: [from.x, from.z - 5] },
  setErrand() {},
};
const parcels = new M.LastParcels({
  get: () => events,
  npcs: { extras: [], bubbles: { say() {} } },
  scene: { add() {}, remove() {} },
  world: { doors, heightAt: () => 0, collide: () => false },
});
const saved = { day: sharedDay, delivered: 0b0011, unseen: 1, paid: false };
const trip = (clockShared) => ({ time: 900, clockShared, interior: "bar", player: { mode: "walk", x: from.x, z: from.z }, lastParcels: { ...saved } });
const sharedNow = (sharedDay - 1) * 1440 + 900;
const frame = (s, now) => {
  M.wx.now = now;
  s.interior = "bar";
  parcels.update(0.016, s);
  s.interior = null;
};
const refused = (s) => !parcels.canTake(s) && !parcels.take(s) && JSON.stringify(s.lastParcels) === JSON.stringify(saved);

const a = trip(false);
today = happening(1);
frame(a, 900);
ok(refused(a), "offline just after a load the sack waits");
a.clockShared = true;
ok(refused(a), "and on the very frame the client connects");
today = happening(sharedDay);
frame(a, sharedNow);
ok(refused(a) && JSON.stringify(parcels.round) === JSON.stringify(saved), "once connected the saved round goes on");
a.clockShared = false;
M.wx.now = 900;
ok(refused(a), "nor is it handed out on the frame the connection drops");
const b = { ...trip(true), interior: null, lastParcels: undefined };
M.wx.now = sharedNow;
const door = parcels.houses[2];
b.player.x = door.x + door.nx * 0.9;
b.player.z = door.z + door.nz * 0.9;
ok(parcels.houseInReach(b) < 0 && !parcels.knock(b) && !b.lastParcels, "a new character does not knock with the last one's parcels");
b.player.x = from.x;
b.player.z = from.z;
frame(b, sharedNow);
ok(parcels.canTake(b), "but may take a sack of their own");

const pushed = [];
parcels.ctx.push = (e) => pushed.push(e);
const c = { ...trip(true), interior: null, lastParcels: { ...saved, delivered: 0b1111 } };
frame(c, sharedNow);
frame(c, sharedNow);
ok(c.deeds?.parcels === 1 && c.lastParcels.paid && pushed.length === 1, "an emptied sack pays once and counts towards the achievement once");

const stops = () => M.collideDyn({ x: from.x + 0.1, z: from.z + 0.1 }, 0.35, 0);
const out = (x, more) => ({ ...trip(true), interior: null, player: { mode: "walk", x, y: 0, z: from.z, grounded: true }, ...more });
const tick = (s) => parcels.update(0.016, s);
M.wx.now = sharedNow;
tick(out(from.x));
ok(!stops(), "a sled that arrives on top of the player stays open");
tick(out(from.x + 6, { drive: { current: -1, vehicles: [{ id: 1, kind: "car", x: from.x, z: from.z, yaw: 0 }] } }));
ok(!stops(), "and on top of a parked car");
tick(out(from.x + 6));
ok(stops(), "it is solid once they are clear");
today = null;
tick({ ...out(from.x + 6), time: 901 });
ok(stops(), "it stays solid while still on the square");
ok(M.collideDyn({ x: from.x + 0.1, z: from.z + 0.1 }, 0.35, 1.2), "nobody hops over it into Joulupukki's lap");
tick({ ...out(from.x + 6, { drive: { current: -1, vehicles: [{ id: 1, kind: "car", x: from.x, z: from.z, yaw: 0 }] } }), time: 901 });
ok(!stops(), "after the round it still opens for a vehicle that is deep in it");
tick({ ...out(from.x + 6), time: 901 });
ok(stops(), "and closes when that has gone");
tick({ ...out(from.x + 200), time: 901 });
ok(!stops(), "a sled that has left stops nobody");
today = happening(sharedDay);
tick({ ...out(from.x + 6), time: 901 });
today = null;
tick({ ...out(from.x + 6), time: 901 });
ok(stops(), "beside someone who waits past midnight it is still there");
noonVisit = { id: "9:santa:0", kind: "santa" };
tick({ ...out(from.x + 6), time: 901 });
ok(!stops(), "and it is gone once the sleigh comes at noon");
noonVisit = null;

const visit = { id: "9:santa:0", kind: "santa", x: 0, z: 0, start: 720, end: 810 };
const sack = { id: "9:lastparcels:0", kind: "lastparcels", x: 0, z: 0, start: 840, end: 1440 };
/** Game minute at which a visitor who stays beside a finished scene sees it start to leave. */
const leavesAt = (scene, plan) => {
  const held = { h: scene, t: 809.9, x: 0, z: 0, hold: 0, leave: 0, gone: new Set() };
  const camera = new M.PerspectiveCamera();
  const events = Object.assign(Object.create(M.EventSystem.prototype), {
    stage: { camPos: new M.Vector3(0, 2, 8), actors: {}, props: { setGate() {} } },
    drawn: new Map(),
    drawnPrev: new Map(),
    linger: new Map([[scene.id, held]]),
    rules: { around: () => plan },
    scene: () => true,
    scenes: { santaLeave() {} },
  });
  const state = { interior: null, player: { x: 0, z: 8 } };
  for (let now = 810; now < 1000; now += 0.5) {
    events.windDown(state, now, camera, 1);
    if (held.leave > 0) return now;
  }
  return Infinity;
};
const goes = leavesAt(visit, [visit, sack]);
ok(
  goes > 820 && goes <= sack.start - 10,
  `Joulupukki waves goodbye to those who wait, and his sleigh leaves before he sits there with the sack (${M.mmToClock(goes)})`,
);
ok(leavesAt(visit, [visit]) >= 899, "on other days he stays for them as long as before");
const foam = { ...visit, id: "9:foam:0", kind: "foam" };
ok(leavesAt(foam, [foam, sack]) >= 899, "and so do other happenings on Christmas Eve");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
