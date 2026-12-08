import { skiCrestLaunch, skiCrestPop, SKI_CREST_GAP_M, SKI_CREST_MIN_SPEED } from "../src/sim/slopeLaunch.ts";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const dt = 1 / 60;
ok(!skiCrestLaunch(0.2, 0, 7, dt), "a shallow slow crest below the launch gap stays grounded");
ok(skiCrestLaunch(SKI_CREST_GAP_M + 0.01, 0, SKI_CREST_MIN_SPEED + 0.1, dt), "a fast skier gets over the tuned crest gap");
ok(!skiCrestLaunch(SKI_CREST_GAP_M + 0.01, 0, SKI_CREST_MIN_SPEED - 1, dt), "walking speed does not create a massive automatic jump");

const slowFlat = skiCrestPop(8, 1);
const fastFlat = skiCrestPop(20, 1);
const fastSteep = skiCrestPop(20, 0.65);
const steepest = skiCrestPop(30, 0);
ok(fastFlat > slowFlat * 1.5, "approach speed materially increases the crest pop");
ok(fastSteep > fastFlat * 1.25, "a steep shaped slope produces a stronger pop");
ok(fastSteep < 4.6, "the boosted crest pop stays below the existing full charged-ski take-off scale");
ok(steepest === 4.6, "the steepest high-speed crest caps at 4.6 m/s");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
