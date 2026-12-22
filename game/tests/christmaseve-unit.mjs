import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld, buildWorld } = await import("./helpers/world.mjs");
const M = await bundleWorld(`
export * from "./src/season/christmasEve.ts";
export { seasonAt } from "./src/season/calendar.ts";
export { seasonFrame } from "./src/season/index.ts";
export { dayPlan } from "./src/events/schedule.ts";
export * from "./src/lastParcels/rules.ts";
export * from "./src/lastParcels/spots.ts";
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
ok(!M.eveCandles(at(13)) && M.eveCandles(at(14)) && M.eveCandles(at(24.5)) && !M.eveCandles(at(28)), "candles burn from 14:00 into the night");

const r = buildWorld(M);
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
const round = { id: "619000:lastparcels:0", delivered: 0b1011, unseen: 2, paid: false };
ok(JSON.stringify(M.loadRound(M.saveRound(round))) === JSON.stringify(round), "a started round survives a reload");
ok(M.deliveredCount(round) === 3 && !M.isDelivered(round, 2), "and knows which house is left");
ok(
  ["", "x", "x|99|0|0", "x|-1|0|0", "x|1|9|0", "x|1.5|0|0"].every((t) => M.loadRound(t) === null),
  "a damaged save is ignored",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
