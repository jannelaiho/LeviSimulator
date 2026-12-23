import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { tickClosing } from "./src/sim/closing.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
      `export { stepBrawl } from "./src/sim/brawl.ts";`,
      `export { TIME_SCALE } from "./src/sim/state.ts";`,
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
const { newState, tickClosing, applyCommand, stepBrawl, TIME_SCALE } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const venue = (id, kind, x) => ({ id, name: id, kind, x: x - 6, z: 0, door: [x, 0] });
const venues = [venue("club", "club", 10), venue("bar", "bar", 40)];
const room = (id) => ({ id, name: id, greeting: "", door: { x: 0, z: 0, yaw: 1 }, spawn: { x: 0, z: 0, yaw: 0 }, seats: [], floorAt: () => 0 });
const world = { features: { venues }, interior: room, heightAt: () => 0, collide: () => false };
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

const landed = (more) => ({
  type: "brawl",
  cmd: { a: "landed", hit: true, knockedDown: false, deer: false, venueId: "club", venueName: "club", indoor: true, ...more },
});
const fighter = (secondsBeforeClosing, more) => {
  const s = inside("club", DAY + 210 - secondsBeforeClosing * TIME_SCALE);
  applyCommand(s, landed(more), world);
  s.events = [];
  return s;
};
const STEP = 0.1;
const run = (s, seconds, each = () => {}) => {
  let t = 0;
  for (; t < seconds && isIn(s); t += STEP) {
    each(t);
    stepBrawl(s, world, STEP);
    s.time += STEP * TIME_SCALE;
    tickClosing(s, world);
  }
  return t;
};
const strikes = (s) => s.rep?.venues?.club?.n ?? s.brawl.barOut?.club ?? 0;

const slowStaff = fighter(1);
run(slowStaff, 12);
ok(isIn(slowStaff), "after a blow just before 03:30 the club waits for the bouncer");
applyCommand(slowStaff, { type: "brawl", cmd: { a: "eject", why: "for throwing punches" } }, world);
run(slowStaff, 12);
ok(!isIn(slowStaff) && said(slowStaff).includes("Thrown out of club for throwing punches"), "and the bouncer throws the fighter out");
ok(strikes(slowStaff) > 0, "with the usual strike");

const noStaff = fighter(1);
const took = run(noStaff, 60);
ok(!isIn(noStaff) && took < 32 && said(noStaff).includes("Thrown out"), `a fight nobody came to break up still ends in a throw-out (${took.toFixed(0)} s)`);
ok(strikes(noStaff) > 0, "strike included");

const blockedBlow = fighter(1, { hit: false, blocked: true });
run(blockedBlow, 60);
ok(said(blockedBlow).includes("Thrown out"), "a blow that was blocked counts as fighting");

const bottle = fighter(1, { hit: false });
applyCommand(bottle, { type: "brawl", cmd: { a: "rowdy", venueId: "club" } }, world);
run(bottle, 60);
ok(said(bottle).includes("Thrown out") && strikes(bottle) > 0, "a bottle thrown just before 03:30 ends in a throw-out too");

const moved = fighter(1, { venueId: "bar" });
run(moved, 60);
ok(!isIn(moved) && !said(moved).includes("Thrown out"), "a blow in a bar is no reason to throw anybody out of the club");

const settled = fighter(120);
run(settled, 180);
ok(!isIn(settled) && !said(settled).includes("Thrown out"), "a blow long before closing is not brought up again");

const shadow = inside("club", DAY + 209.9);
applyCommand(shadow, landed({ hit: false }), world);
const boxed = run(shadow, 120, () => applyCommand(shadow, landed({ hit: false }), world));
ok(!isIn(shadow) && boxed > 15 && boxed < 25, `punching the air holds the club open for a while only (${boxed.toFixed(0)} s)`);
ok(!said(shadow).includes("Thrown out"), "and ends in the polite walk to the door");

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
