import { anything, loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const { M } = await loadFeature(
  `
export { Guide } from "./src/guide/index.ts";
export { Notifier } from "./src/ui/notif.ts";
export { newState } from "./src/sim/state.ts";
export { seasonFrame } from "./src/season/index.ts";
export { default as arrival } from "./src/arrival/arrival.feature.ts";
export { default as hotelstay } from "./src/hotelstay/hotelstay.feature.ts";
export { markTinCast } from "./src/newyeartin/castMark.ts";
`,
  { define: { "import.meta.env.DEV": "false" } },
);

document.getElementById = () => null;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const day = (y, m, d) => M.seasonFrame(Date.UTC(y, m - 1, d, 10), 1);
const none = () => null;
const world = {
  features: { venues: [{ id: "v1", name: "Ski Rental", kind: "rental", door: [0, 60] }], spawns: [], lifts: [], pistes: [] },
  stats: { square: [-1339, -1671] },
  heightAt: () => 0,
  collide: () => true,
  isOnRoad: () => false,
  pisteAt: none,
};

/** A player of the second day, standing by the rental, half a village from the square. */
function newPlayer() {
  new M.Notifier(anything());
  const s = M.newState();
  Object.assign(s, { time: 1440 + 600, interior: null });
  Object.assign(s.player, { x: 0, z: 0, mode: "walk" });
  const player = { s, target: null, arriving: () => false };
  player.guide = new M.Guide({
    ...{ scene: { add() {} }, world, getState: () => s, commands: [], toast() {}, places: null, closePhone() {} },
    ...{ target: (t) => (player.target = t), targeted: () => player.target, arriving: () => player.arriving() },
    ...{ online: () => true, tourStart: null, tourDesk: none, ice: none, molkky: none, fightSpot: none },
    ...{ fireworks: none, meet: none, lessons: () => [{ x: 50, z: 0 }], helipad: none, cabins: () => [], hut: none, dayRun: none },
    ...{ coldPost: none, newsStand: none, coldNight: () => false, weather: none, downhillM: () => 0, crawlBest: () => 0 },
    ...{ ach: () => false, pb: () => false, live: () => false, picture: none },
  });
  return player;
}
function firstTip({ guide } = newPlayer()) {
  for (let t = 0; t < 130; t++) guide.update(1, true, false);
  return guide.log[0] ?? "";
}
const isTin = (text) => text.includes("New Year's tin");

day(2026, 12, 20);
const usual = firstTip();
ok(usual && !isTin(usual), "before the stand is there the nearest job is the first tip");
localStorage.clear();
day(2026, 12, 28);
const tin = firstTip();
ok(isTin(tin) && /\d (m|km) /.test(tin), "while it is there its tip comes before a nearer job's, and says how far it is");
day(2027, 1, 3);
ok(!isTin(firstTip()), "it comes once a winter, also over the change of the year");
day(2027, 12, 28);
ok(isTin(firstTip()), "and again the next winter");
localStorage.clear();
M.markTinCast();
ok(!isTin(firstTip()), "never to who has cast tin");

/** A player with the arrival steps open. `arrival` is what the save holds of them: nothing for a new player. */
function withSteps(arrival) {
  localStorage.clear();
  const player = newPlayer();
  Object.assign(player.s, { arrival });
  const steps = mountFeature(M.arrival, player.s, { handles: { guide: player.guide, events: {} } });
  player.arriving = () => steps.handle.firstDay();
  steps.run(1);
  return player;
}
const openSteps = () => ({ v: 1, done: [], d0: 0, k0: 0 });
document.pointerLockElement = {};
const back = withSteps(openSteps());
ok(back.target?.label === "Skis and a lift pass", "on a computer an open arrival step marks its place after a return");
ok(isTin(firstTip(back)), "and that mark does not hold the tips back");
ok(back.target?.label === "Skis and a lift pass", "nor does the tip take the mark away");
const fresh = withSteps();
ok(fresh.target?.label === "Skis and a lift pass" && !firstTip(fresh), "a new player's step is marked too, and no tip comes during the steps");
const own = withSteps(openSteps());
own.guide.setWaypoint({ id: "bar", name: "A bar", icon: "b" }, { x: 900, z: 900 });
ok(!firstTip(own), "a mark the player asked for holds the tips back");
document.pointerLockElement = null;
const phone = withSteps(openSteps());
ok(!phone.target && isTin(firstTip(phone)), "a phone has no such mark, and its tips come after a return");
ok(!firstTip(withSteps()), "but not to a new player on a phone");

const hotel = { id: "v10", name: "Hotel", kind: "hotel", door: [500, 0] };
const hut = { x: 100, z: 0 };
for (const [step, huts, place] of [
  ["ski", [], "Hotel"],
  ["ski", [hut], "SkiBuddy hut"],
  ["desk", [], "Hotel"],
]) {
  localStorage.clear();
  const guest = newPlayer();
  Object.assign(guest.s, { stay: { v: 1, step, by: "helicopter" } });
  const own = { world: { features: { venues: [hotel] } }, ui: { overlayOpen: () => false } };
  mountFeature(M.hotelstay, guest.s, { own, handles: { guide: guest.guide, skiHire: { huts } } }).run(1);
  ok(guest.target?.label === place && isTin(firstTip(guest)), `an open check-in (${step}) marks the ${place} and lets the tips come`);
}

console.log(bad ? `guide tips: ${bad} FAILED` : "guide tips: all passed");
process.exit(bad ? 1 : 0);
