import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { fallRecovery, stepFall, wearingSkis } from "./src/sim/fall.ts";`,
      `export { knockdownDuration } from "./src/sim/brawl.ts";`,
      `export { walkCollisionDownTime } from "./src/sim/impacts.ts";`,
      `export { playerBump, seriousCollision, selfFalls, skiCrash, staggerFromBump } from "./src/sim/impacts.ts";`,
      `export { crash } from "./src/sim/physics.ts";`,
      `export { applySkiStashCommand } from "./src/sim/skiStash.ts";`,
      `export { xcBalanceLimit } from "./src/sim/xc.ts";`,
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
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const {
  newState,
  stepFall,
  wearingSkis,
  crash,
  applySkiStashCommand,
  fallRecovery,
  knockdownDuration,
  xcBalanceLimit,
  walkCollisionDownTime,
  playerBump,
  seriousCollision,
  selfFalls,
  skiCrash,
  staggerFromBump,
} = M;

let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};

const world = {
  heightAt: () => 0,
  normalAt: (_x, _z, out) => {
    out.x = 0;
    out.y = 1;
    out.z = 0;
  },
  pisteAt: () => null,
  isOnRoad: () => false,
  collide: () => false,
};

function getUpTime(initialMode) {
  const s = newState(0, 0, 1);
  s.stats.hasSkis = true;
  applySkiStashCommand(s, { a: "away", on: true });
  s.player.mode = initialMode;
  crash(s);
  stepFall(s, world, 1 / 60);
  return s.player.fall.up;
}

function recover(hasSkis, skisAway = false, initialMode = "walk", hitAgain = false) {
  const s = newState(0, 0, 1);
  s.stats.hasSkis = hasSkis;
  if (skisAway) applySkiStashCommand(s, { a: "away", on: true });
  s.player.mode = initialMode;
  crash(s);
  if (hitAgain) crash(s);
  s.player.crashT = 1;
  s.player.fall = {
    t: 0,
    sev: 0,
    phase: 2,
    pt: 1,
    lie: 0,
    up: 1,
    back: false,
    feet: true,
    roll: false,
    h: 0,
    ct: 1,
  };
  stepFall(s, world, 1 / 60);
  return s.player.mode;
}

check(recover(true, true) === "walk", "stored skis stay put after an on-foot fall");
check(recover(true, true, "ski") === "ski", "skier with stored-skis preference recovers on skis");
check(recover(true, true, "ski", true) === "ski", "another impact preserves the skis worn at the start of the fall");
check(recover(true, true, "lift") === "ski", "lift fall preserves worn skis despite the stored-skis preference");
check(getUpTime("ski") === getUpTime("walk") + 0.15, "skiers take longer to get up even with the stored-skis preference");
check(recover(true, false, "ski") === "ski", "worn skis are restored after a fall");
check(recover(true) === "walk", "skis carried on the shoulder stay off the feet after an on-foot fall");
{
  const s = newState(0, 0, 1);
  s.stats.hasSkis = true;
  s.player.mode = "walk";
  crash(s);
  check(!wearingSkis(s), "an on-foot fall with carried skis throws nothing (no yard sale)");
  const w = newState(0, 0, 1);
  w.stats.hasSkis = true;
  w.player.mode = "ski";
  crash(w);
  check(wearingSkis(w), "a crash on skis scatters them");
}
check(recover(false) === "walk", "a player without skis recovers on foot");

const minor = fallRecovery(0, 0, false);
const hard = fallRecovery(1, 0, false);
check(minor.lie < hard.lie && minor.up < hard.up, "hard falls recover more slowly than minor falls");
const skiRecovery = fallRecovery(0, 0, true);
check(Math.abs(skiRecovery.up - minor.up - 0.15) < 1e-9, "skis add only a short recovery penalty");
check(
  knockdownDuration(1, 0, 1, false) < knockdownDuration(3, 0, 1, false) && knockdownDuration(3, 0, 1, false) < knockdownDuration(3, 0, 1, true),
  "fight recovery is longer for heavier hits and knockouts",
);
const flatLimit = xcBalanceLimit(false, 0, 0);
check(xcBalanceLimit(false, 0, -0.25) > flatLimit && xcBalanceLimit(true, 0, 0) > flatLimit, "XC skis tolerate downhill corners and an active plough");
check(xcBalanceLimit(false, 0.5, 0) < flatLimit, "intoxication still reduces XC balance margin");
check(
  walkCollisionDownTime(4.8) === 0 && walkCollisionDownTime(7.8) === 0 && walkCollisionDownTime(11) > 0,
  "walking and sprinting bumps stagger, only a fast impact knocks you down",
);
check(!seriousCollision("ski", 6.9) && seriousCollision("ski", 7), "slow ski bumps stay soft below the crash threshold");
check(!seriousCollision("vehicle", 4.9) && seriousCollision("vehicle", 5), "a slow vehicle brush is not a run-over");
check(!seriousCollision("ride", 6.9) && seriousCollision("ride", 7), "a slow reindeer bump stays soft below the crash threshold");
check(!selfFalls(7, 0) && !selfFalls(12, 0) && selfFalls(14, 0), "running into a person takes you down only at about 50 km/h");
check(selfFalls(10.5, 1) && !selfFalls(10.5, 0), "drunk, a smaller bump takes you down");

function skiInto(speed, into, person, intox = 0) {
  const s = newState(0, 0, 1);
  s.stats.hasSkis = true;
  s.stats.intox = intox;
  s.player.mode = "ski";
  s.player.vz = -speed;
  const fell = skiCrash(s, into, 0, -speed * 0.45, person);
  return { fell, mode: s.player.mode, wobble: s.player.wobble ?? 0, vz: s.player.vz };
}
const bump = skiInto(9, "person", true);
check(
  !bump.fell && bump.mode === "ski" && bump.wobble > 0.4 && bump.vz > -9,
  `skiing into a person at 32 km/h staggers you and slows you (${JSON.stringify(bump)})`,
);
check(skiInto(15, "person", true).mode === "crashed", "skiing into a person at 54 km/h is still a yard sale");
check(skiInto(9, "deer", true).mode === "crashed", "a reindeer stands its ground: skiing into one at 32 km/h still takes you down");
check(skiInto(9, "tree", false).mode === "crashed", "a tree still takes you down");
{
  const s = newState(0, 0, 1);
  s.player.mode = "walk";
  staggerFromBump(s, 1, 0, 9);
  check(
    s.player.mode === "walk" && !!s.player.trip && Math.abs(s.player.trip.ang - Math.PI / 2) < 1e-9,
    "a skier bumping you on foot makes you stumble the way you were pushed, not fall",
  );
}
check(playerBump(3, 3, 0) === "nudge", "walking into a friend who stands still does not shove them");
check(playerBump(6, 6, 5.5) === "nudge", "running or gliding alongside a friend does not shove them");
check(playerBump(12, 1, 0) === "nudge", "skiing side by side at speed does not knock a friend down");
check(playerBump(2.5, 2.5, -6) === "nudge", "being run into does not count as shoving back");
check(playerBump(5, 5, 0) === "shove", "running straight into a friend shoves them");
check(playerBump(10, 9, 0) === "crash", "skiing into a friend at speed is still a crash");

if (failed) {
  console.log(`${failed} test(s) failed`);
  process.exit(1);
}
console.log("ALL OK");
