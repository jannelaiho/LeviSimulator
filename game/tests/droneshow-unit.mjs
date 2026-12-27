import { build } from "./helpers/build.mjs";
import { anything, loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/droneShow/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const p = [0, 0];
let inside = true;
for (let shape = 0; shape < M.SHAPES; shape++)
  for (let k = 0; k < M.DRONES; k++) {
    M.shapePoint(shape, k, M.DRONES, p);
    if (!(Math.abs(p[0]) <= 1.001 && Math.abs(p[1]) <= 1.001)) inside = false;
  }
ok(inside, "every formation point stays inside the unit square");

const drop = { sx: 0, sy: 60, sz: 0, lx: 100, lz: 0, ground: 10 };
const o = [0, 0, 0];
ok(M.rogueAt(1, drop, o) === "formation" && o[1] === 60, "the drone stays in the formation until the glitch");
ok(M.rogueAt(M.GLITCH_S + 0.01, drop, o) === "fall" && o[1] > 55, "it starts its fall at the formation height");
M.rogueAt(M.GLITCH_S + M.FALL_S - 0.001, drop, o);
ok(Math.hypot(o[0] - 100, o[2]) < 0.5 && o[1] < 12, "it arrives at the landing point");
ok(M.rogueAt(M.GLITCH_S + M.FALL_S + 1, drop, o) === "limp" && Math.abs(o[1] - 11.2) < 0.4, "it hovers low for the catch window");
ok(M.rogueAt(M.GLITCH_S + M.FALL_S + M.LIMP_S + 1, drop, o) === "wreck" && o[1] < 10.5, "it crashes if nobody catches it");
let mono = true;
let last = 1e9;
for (let t = M.GLITCH_S; t < M.GLITCH_S + M.FALL_S; t += 0.5) {
  M.rogueAt(t, drop, o);
  if (o[1] > last + 1e-6) mono = false;
  last = o[1];
}
ok(mono, "it never climbs while falling");
ok(M.payout("sell", false) > M.payout("return", false), "selling pays more than returning");
ok(M.payout("sell", true) < M.payout("sell", false) && M.payout("return", true) < M.payout("return", false), "a wreck pays less than a whole drone");
const DEG = 180 / Math.PI;
const lowest = Math.atan((M.SHOW_ALT - M.SPAN * 0.8) / M.SHOW_OFF) * DEG;
const highest = Math.atan((M.SHOW_ALT + M.SPAN * 0.8) / M.SHOW_OFF) * DEG;
ok(lowest > 8 && highest < 30, "from the square the whole show is above the roofs and a small look up away");
ok(M.asideAt(null) === 0 && M.asideAt(10) === 0 && M.asideAt(-20) === 0, "the show hangs over the slope on every other evening, and leaves it without a jump");
ok(M.asideAt(9) === M.ASIDE && M.asideAt(0) === M.ASIDE && M.asideAt(-19) === M.ASIDE, "at the real New Year it stands aside for the fireworks");
ok(M.ASIDE * DEG > 2 * Math.asin(M.SPAN / M.SHOW_OFF) * DEG && M.ASIDE * DEG < 40, "far enough to clear the sign, and still in the picture");
ok(M.LAND_MIN > M.TRIGGER_R && M.LAND_MAX > M.LAND_MIN, "the landing is further out than the trigger ring");
ok(M.LINES.sold(100).includes("100") && M.LINES.returned(80).includes("80"), "the payout lines name the amount");

const { M: F } = await loadFeature(
  `export { default as droneShow } from "./src/droneShow/droneShow.feature.ts"; export { actionById } from "./src/player/actions.ts";`,
);
{
  const state = { time: 1200, player: { x: 30, z: 0, y: 0, mode: "walk" }, stats: {} };
  let mark = null;
  const show = { id: "620000:drone:0", kind: "drone", start: 1190, end: 1300 };
  const events = anything({
    places: { square: [0, 0], torch: { path: { total: 100, at: () => [-200, 0] } } },
    rules: { active: (t) => (t >= show.start && t < show.end ? show : null) },
    setErrand: (_owner, target, uninvited) => (mark = target && { ...target, uninvited }),
  });
  const world = anything({ heightAt: () => 0, collide: () => false, isOnRoad: () => false });
  const { handle, run } = mountFeature(F.droneShow, state, { own: { world }, handles: { events } });
  run(M.GLITCH_S - 1);
  ok(mark === null, "nothing is marked while the show still looks whole");
  run(2);
  ok(mark?.label === "Lost drone" && mark.uninvited, "the landing place is marked once the drone falls");
  const at = [mark.x, mark.z];
  run(M.FALL_S);
  ok(handle.phase === "limp" && Math.hypot(handle.rogue[0] - at[0], handle.rogue[2] - at[1]) < 0.5, "the drone lands at the marker");
  state.player.x = at[0];
  state.player.z = at[1];
  F.actionById("droneShow.catch").run(state, []);
  run(1);
  ok(handle.held === "whole" && mark?.label === "Crew chief with the show", "after the catch the marker leads to the crew chief");
  state.time = show.end + 5;
  run(1);
  ok(handle.held === "whole" && mark !== null, "a drone in hand can still be delivered after the show has ended");
  state.time = show.end + 200;
  run(1);
  ok(handle.held === null && mark === null, "a drone kept for hours is given up");
}
{
  const state = { time: 1200, player: { x: 0, z: 0, mode: "walk" } };
  let mark = null;
  const show = { id: "620001:drone:0", kind: "drone", start: 1190, end: 1300 };
  const events = anything({
    places: { square: [0, 0], torch: { path: { total: 100, at: () => [-200, 0] } } },
    rules: { active: (t) => (t < show.end ? show : null) },
    setErrand: (_owner, target) => (mark = target),
  });
  const world = anything({ heightAt: () => 0, collide: () => false, isOnRoad: () => false });
  const { handle, run } = mountFeature(F.droneShow, state, { own: { world }, handles: { events } });
  run(M.GLITCH_S + 1);
  state.time = show.end + 5;
  run(1);
  ok(mark !== null && handle.phase === "fall", "a marked drone still comes down when the show ends meanwhile");
  run(M.MARK_S);
  ok(mark === null, "nobody came: the marker goes away");
}
{
  ok(M.markLost(M.GLITCH_S) && M.markLost(M.GLITCH_S + M.FALL_S + M.LIMP_S) && !M.markLost(M.MARK_S), "the marker outlives the crash and then goes away");
}

process.exit(bad ? 1 : 0);
