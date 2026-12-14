// Node unit checks for the runaway husky team's pure motion (src/huskyrun/sim.ts): a smooth run that tires and stops,
// bouncing between the ends of its stretch of road, the same on every client.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/huskyrun/sim.ts"; export { Path } from "./src/events/path.ts";`,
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
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const LEN = 180;
let smooth = true,
  slows = true,
  prev = 0,
  prevV = Infinity;
for (let t = 0; t <= LEN; t += 0.25) {
  const d = M.runDistance(t, LEN);
  const v = M.runSpeed(t, LEN);
  if (d < prev - 1e-9 || d - prev > M.V_START * 0.25 + 1e-6) smooth = false;
  if (v > prevV + 1e-9) slows = false;
  prev = d;
  prevV = v;
}
ok(smooth, "the leader's distance only grows, never faster than the top speed");
ok(slows, "the team only ever slows down");
ok(M.runSpeed(0, LEN) === M.V_START && M.runSpeed(LEN, LEN) === 0, "it starts flat out and stands still at the end");
ok(M.runSpeed(120, LEN) <= M.V_TIRED + 1e-9 && M.runSpeed(120, LEN) > 3, "once tired a person on foot can catch it (3.2 m/s)");

// a straight road, 1000 m along x, the stop in the middle
const road = new M.Path([
  [0, 0],
  [1000, 0],
]);
const o = [0, 0, 0, 0];
let inside = true,
  turns = false,
  headOk = true,
  startOk = true,
  bounds = true;
M.dogAt(road, 500, 0, LEN, 0, o);
startOk = Math.abs(o[0] - 500) < 1e-9 && o[2] === 1;
let lastDir = 1;
for (let t = 0; t <= LEN; t += 0.25) {
  for (let i = 0; i < M.TEAM_SIZE; i++) {
    M.dogAt(road, 500, t, LEN, i, o);
    if (Math.abs(Math.hypot(o[2], o[3]) - 1) > 1e-9) headOk = false;
    if (o[0] < 500 - M.RUN_REACH - 1e-6 || o[0] > 500 + M.RUN_REACH + 1e-6) bounds = false;
    if (Math.abs(o[1]) > 0.6) inside = false;
  }
  M.dogAt(road, 500, t, LEN, 0, o);
  if (o[2] !== lastDir) turns = true;
  lastDir = o[2];
}
ok(startOk, "the leader starts at the stop heading up the road");
ok(headOk, "every dog has a unit heading");
ok(bounds, `the team stays within ${M.RUN_REACH} m of the stop`);
ok(inside, "the dogs run side by side within about half a metre of the road line");
ok(turns, "the team turns round at the end of its stretch");

// a short road clamps the stretch instead of running off it
const short = new M.Path([
  [0, 0],
  [60, 0],
]);
let onRoad = true;
for (let t = 0; t <= LEN; t += 0.5) {
  M.dogAt(short, 30, t, LEN, 3, o);
  if (o[0] < -1e-6 || o[0] > 60 + 1e-6) onRoad = false;
}
ok(onRoad, "on a short road the team stays on it");

// i (the dog's rank) puts rows behind the leader
M.dogAt(road, 500, 5, LEN, 0, o);
const lead = o[0];
M.dogAt(road, 500, 5, LEN, 4, o);
ok(o[0] < lead, "later rows run behind the leader");

// happenings are timed in game minutes: one real second is 0.5 of them, and the team must still cover V_START m in it
ok(M.realSecs(0.5) === 1 && M.realSecs(180) === 360, "a game minute is two real seconds (TIME_SCALE 0.5)");
M.dogAt(road, 500, M.realSecs(0), M.realSecs(180), 0, o);
const x0 = o[0];
M.dogAt(road, 500, M.realSecs(0.5), M.realSecs(180), 0, o);
ok(Math.abs(o[0] - x0 - M.V_START) < 0.5, "in one real second the leader runs about V_START metres, whatever the day length");

process.exit(bad ? 1 : 0);
