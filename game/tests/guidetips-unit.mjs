import { anything, loadFeature } from "./helpers/featureCtx.mjs";

const { M } = await loadFeature(
  `
export { Guide } from "./src/guide/index.ts";
export { Notifier } from "./src/ui/notif.ts";
export { newState } from "./src/sim/state.ts";
export { seasonFrame } from "./src/season/index.ts";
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

/** The first tip a player of the second day hears, standing by the rental, half a village from the square. */
function firstTip() {
  new M.Notifier(anything());
  const s = M.newState();
  Object.assign(s, { time: 1440 + 600, interior: null });
  Object.assign(s.player, { x: 0, z: 0, mode: "walk" });
  const guide = new M.Guide({
    ...{ scene: { add() {} }, world, getState: () => s, commands: [], toast() {}, places: null, target() {}, targeted: none },
    ...{ arriving: () => false, online: () => true, tourStart: null, tourDesk: none, ice: none, molkky: none, fightSpot: none },
    ...{ fireworks: none, meet: none, lessons: () => [{ x: 50, z: 0 }], helipad: none, cabins: () => [], hut: none, dayRun: none },
    ...{ coldPost: none, newsStand: none, coldNight: () => false, weather: none, downhillM: () => 0, crawlBest: () => 0 },
    ...{ ach: () => false, pb: () => false, live: () => false, picture: none },
  });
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

console.log(bad ? `guide tips: ${bad} FAILED` : "guide tips: all passed");
process.exit(bad ? 1 : 0);
