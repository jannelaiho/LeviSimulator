import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { stepFall } from "./src/sim/fall.ts";`,
      `export { crash } from "./src/sim/physics.ts";`,
      `export { applySkiStashCommand } from "./src/sim/skiStash.ts";`,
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
const { newState, stepFall, crash, applySkiStashCommand } = M;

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
check(getUpTime("ski") === getUpTime("walk") + 0.25, "skiers take longer to get up even with the stored-skis preference");
check(recover(true) === "ski", "worn skis are restored after a fall");
check(recover(false) === "walk", "a player without skis recovers on foot");

if (failed) {
  console.log(`${failed} test(s) failed`);
  process.exit(1);
}
console.log("ALL OK");
