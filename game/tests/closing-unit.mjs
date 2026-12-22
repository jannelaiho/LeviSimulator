import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { tickClosing } from "./src/sim/closing.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { newState, tickClosing, applyCommand } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const venue = (id, kind, x) => ({ id, name: id, kind, x: x - 6, z: 0, door: [x, 0] });
const venues = [venue("club", "club", 10), venue("bar", "bar", 40)];
const room = (id) => ({ id, name: id, greeting: "", door: { x: 0, z: 0, yaw: 1 }, spawn: { x: 0, z: 0, yaw: 0 }, seats: [], floorAt: () => 0 });
const world = { features: { venues }, interior: room, heightAt: () => 0 };
const DAY = 1440;
const inside = (id, time) => {
  const s = newState(venues.find((v) => v.id === id).door[0], 0, 7);
  s.time = time;
  s.player.mode = "walk";
  applyCommand(s, { type: "enter", venueId: id }, world);
  s.events = [];
  return s;
};
const isIn = (s) => s.player.mode === "inside" && !!s.interior;
const said = (s) => s.events.map((t) => t.text).join(" ");
const jacket = (s, cmd) => applyCommand(s, { type: "coat", cmd }, world);

const late = inside("club", DAY + 209);
tickClosing(late, world);
ok(isIn(late), "a club keeps its guests until 03:30");
late.time = DAY + 210;
tickClosing(late, world);
ok(!isIn(late) && late.player.mode === "walk" && late.player.venueId === null, "at 03:30 everybody in the club is out");

const bar = inside("bar", DAY + 215);
tickClosing(bar, world);
ok(isIn(bar), "a bar does not close with the clubs");

ok(!isIn(inside("club", DAY + 215)), "the club door stays shut after closing");
ok(isIn(inside("club", DAY + 360)), "the club lets people in again from 06:00");

const contest = inside("club", DAY + 200);
contest.party = { contest: {} };
contest.time = DAY + 215;
tickClosing(contest, world);
ok(isIn(contest), "a drinking contest under way is finished before closing");

const brawler = inside("club", DAY + 200);
brawler.brawl = { calm: 1 };
brawler.time = DAY + 215;
tickClosing(brawler, world);
ok(isIn(brawler), "a fight under way is finished before closing");
brawler.brawl.calm = 4;
tickClosing(brawler, world);
ok(!isIn(brawler), "once the fight is over the club closes");

const checked = inside("club", DAY - 60);
checked.stats.money = 100;
jacket(checked, "check");
ok(checked.coat.at === "club", "the jacket is on the rack");
checked.time = DAY + 60;
checked.events = [];
jacket(checked, "collect");
ok(!said(checked).includes("spent the night"), "a jacket fetched after midnight has not spent the night");

const kept = inside("club", DAY - 60);
kept.stats.money = 100;
jacket(kept, "check");
kept.time = DAY + 600;
kept.events = [];
jacket(kept, "collect");
ok(said(kept).includes("spent the night"), "a jacket fetched after closing has spent the night");

const forgot = inside("club", DAY + 100);
forgot.stats.money = 100;
jacket(forgot, "check");
forgot.time = DAY + 215;
tickClosing(forgot, world);
ok(!isIn(forgot) && forgot.coat.at === null, "closing hands the jacket back at the door");

process.exit(bad ? 1 : 0);
