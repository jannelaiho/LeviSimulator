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

let gapOk = M.musherGap(0) === M.MUSHER_START && Math.abs(M.musherGap(M.MUSHER_ARRIVE_SECS) - M.MUSHER_HOLD) < 1e-9;
for (let c = 0.1; c <= M.MUSHER_ARRIVE_SECS; c += 0.1) if (M.musherGap(c) > M.musherGap(c - 0.1) + 1e-9) gapOk = false;
ok(gapOk, "the musher's gap to the sled only closes, from her start to the hold spot");
let driveOk = M.driveAway(0).dist === 0;
for (let u = 0.1; u <= M.MUSHER_DRIVE_SECS; u += 0.1) {
  const a = M.driveAway(u - 0.1),
    b = M.driveAway(u);
  if (b.dist < a.dist || b.speed < a.speed - 1e-9 || Math.abs(b.dist - a.dist - b.speed * 0.1) > 1.2) driveOk = false;
}
ok(driveOk, "driving off starts from rest and only speeds up, without jumps");
M.dogAt(road, 500, 20, LEN, 2, o);
const viaT = [o[0], o[1]];
M.dogAtDist(road, 500, M.runDistance(20, LEN), 2, o);
ok(o[0] === viaT[0] && o[1] === viaT[1], "dogAtDist is dogAt for the distance run at that time");

const pay = (chased, teamSpeed, approachSpeed) => M.calmPay({ chased, teamSpeed, approachSpeed });
const floor = pay(0, M.V_TIRED, 9);
const ceil = pay(5000, M.V_START, 0);
ok(floor === M.PAY_BASE, "a team calmed with no chase, tired, by someone charging in pays only the base");
ok(ceil === M.PAY_BASE + M.PAY_CHASE_MAX + M.PAY_FAST_MAX + M.PAY_GENTLE_MAX, "the pay is capped at base plus every bonus");
ok(pay(400, 5, 2) > pay(100, 5, 2), "a longer chase pays more");
ok(pay(300, 8, 2) > pay(300, 4, 2), "calming a faster team pays more");
ok(pay(300, 5, 1) > pay(300, 5, 6), "walking up gently pays more than charging in");
ok(floor < 40 && ceil > 40, "the old flat 40 now sits between the worst and best outcomes");

process.exit(bad ? 1 : 0);
