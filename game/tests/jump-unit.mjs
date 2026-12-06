// Node unit checks for the charged jump (src/sim/jumpCharge.ts): tap = the plain jump, the cap is reached and held
// flat, odd inputs are clamped, and the press / hold / release decision gives one jump per press.
//   node tests/jump-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { JUMP_CAP_SKI, JUMP_CAP_WALK, JUMP_FULL_S, JUMP_TAP_S, jumpLevel, jumpSpeedMul, tickJumpCharge } from "../src/sim/jumpCharge.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
const DT = 1 / 60;

// ---- level and take-off speed
ok(jumpLevel(0) === 0 && jumpLevel(0.05) === 0 && jumpLevel(JUMP_TAP_S) === 0, "a tap (up to 0.12 s) is level 0");
ok(jumpSpeedMul(0, JUMP_CAP_WALK) === 1 && jumpSpeedMul(0, JUMP_CAP_SKI) === 1, "level 0 = today's take-off speed exactly");
ok(jumpLevel(JUMP_FULL_S) === 1 && jumpLevel(3) === 1 && jumpLevel(1e9) === 1, "full at 0.9 s, flat after that");
const mid = jumpLevel((JUMP_TAP_S + JUMP_FULL_S) / 2);
ok(near(mid, 0.5), `half way through the ramp is level 0.5 (${mid})`);
let up = true;
for (let t = 0, prev = -1; t <= 1.5; t += 0.01) {
  const l = jumpLevel(t);
  if (l < prev) up = false;
  prev = l;
}
ok(up, "the level never drops as the hold grows");
ok(jumpLevel(Number.NaN) === 0 && jumpLevel(-1) === 0 && jumpLevel(Number.POSITIVE_INFINITY) === 1, "NaN / negative / infinite holds are clamped");
ok(
  near(jumpSpeedMul(1, JUMP_CAP_WALK) ** 2, JUMP_CAP_WALK) && near(jumpSpeedMul(5, JUMP_CAP_WALK), jumpSpeedMul(1, JUMP_CAP_WALK)),
  "level is clamped to 1: height never above the cap",
);
ok(jumpSpeedMul(-3, JUMP_CAP_SKI) === 1 && jumpSpeedMul(Number.NaN, JUMP_CAP_SKI) === 1, "negative / NaN level = a tap");

// apex of the take-off speed as the sim steps it (sim/physics.ts: semi-implicit Euler at 60 Hz, g = 9.81). On skis the
// take-off tick moves before gravity starts (the airborne branch runs from the next tick).
const apex = (v, ski) => {
  let y = ski ? v * DT : 0,
    vy = v,
    top = y;
  for (let i = 0; i < 600 && y >= 0; i++) {
    vy -= 9.81 * DT;
    y += vy * DT;
    top = Math.max(top, y);
  }
  return top;
};
const tapW = apex(3.3, false),
  capW = apex(3.3 * jumpSpeedMul(1, JUMP_CAP_WALK), false),
  tapS = apex(3.6, true),
  capS = apex(3.6 * jumpSpeedMul(1, JUMP_CAP_SKI), true);
console.log(`apex on foot: tap ${tapW.toFixed(3)} m, cap ${capW.toFixed(3)} m; on skis: tap ${tapS.toFixed(3)} m, cap ${capS.toFixed(3)} m`);
// today's numbers, measured in the game before the charge: a tap, and Space held through the old 0.28 s boost
ok(near(tapW, 0.528, 0.005) && near(tapS, 0.691, 0.005), "tap apexes are today's plain jumps (0.53 m on foot, 0.69 m on skis)");
ok(near(capW, 0.951, 0.01) && near(capS, 1.162, 0.01), "cap apexes are today's held-Space maxima (0.95 m on foot, 1.16 m on skis)");

// ---- press / hold / release, tick by tick
const run = (ticks) => {
  // ticks: [press, held, release, mode]
  const p = {};
  const out = [];
  for (const [press, held, release, mode] of ticks) out.push(tickJumpCharge(p, press, held, release, mode, DT));
  return { p, out };
};
const jumps = (out) => out.filter((l) => l >= 0);
let r = run([[true, false, true, "walk"]]);
ok(r.out[0] === 0 && !r.p.jumpCharge, "press and release inside one tick: a tap jump, nothing left charging");
r = run([[true, true, false, "walk"], ...Array(5).fill([false, true, false, "walk"]), [false, false, true, "walk"]]);
ok(jumps(r.out).length === 1 && r.out[6] === 0, "a short hold: one jump on the release tick, at tap height");
const long = (n) => [[true, true, false, "walk"], ...Array(n).fill([false, true, false, "walk"]), [false, false, true, "walk"]];
r = run(long(60));
ok(jumps(r.out).length === 1 && near(r.out[r.out.length - 1], jumpLevel(61 * DT), 1e-9), "1 s hold: one jump, level from the ticks held");
r = run(long(600));
ok(jumps(r.out).length === 1 && r.out[r.out.length - 1] === 1, "10 s hold: one jump, at the cap");
const p = {};
tickJumpCharge(p, true, true, false, "walk", DT);
for (let i = 0; i < 600; i++) tickJumpCharge(p, false, true, false, "walk", DT);
ok(p.jumpCharge.t <= JUMP_FULL_S, `the charge time never passes 0.9 s (${p.jumpCharge.t})`);
r = run([[true, true, false, "walk"], ...Array(30).fill([false, true, false, "walk"]), [false, false, false, "walk"], [false, false, true, "walk"]]);
ok(jumps(r.out).length === 0, "let go without a release (blur, menu): no jump, and a stray release after it does nothing");
r = run([
  [true, true, false, "walk"],
  [false, true, false, "walk"],
  [false, true, false, "ski"],
  [false, false, true, "ski"],
]);
ok(jumps(r.out).length === 0, "skis on (or any mode change) while held: dropped");
r = run([
  [true, true, false, "walk"],
  [false, true, false, null],
  [false, true, false, "walk"],
  [false, false, true, "walk"],
]);
ok(jumps(r.out).length === 0, "a moment where jumping is impossible (knocked down, a vehicle, a lift) drops it for good");
r = run([
  [true, true, false, null],
  [false, true, false, "walk"],
  [false, false, true, "walk"],
]);
ok(jumps(r.out).length === 0, "a press that began where jumping was impossible never jumps");
r = run([
  [false, true, false, "walk"],
  [false, false, true, "walk"],
]);
ok(jumps(r.out).length === 0, "a release with no press before it does nothing");
r = run([...long(20), ...Array(30).fill([false, false, false, "walk"]), [false, false, true, "walk"]]);
ok(jumps(r.out).length === 1, "one press, one jump: a second release does nothing");
r = run([[true, true, false, "ski"], ...Array(120).fill([false, true, false, "ski"]), [false, false, true, "ski"]]);
ok(jumps(r.out).length === 1 && r.out[r.out.length - 1] === 1, "on skis the same: one jump at the cap");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
