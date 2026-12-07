import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { stepFall } from "./src/sim/fall.ts";`,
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
const { newState, stepFall, applySkiStashCommand } = M;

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
};

function recover(hasSkis, skisAway = false) {
  const s = newState(0, 0, 1);
  s.stats.hasSkis = hasSkis;
  if (skisAway) applySkiStashCommand(s, { a: "away", on: true });
  s.player.mode = "crashed";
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
check(recover(true) === "ski", "worn skis are restored after a fall");
check(recover(false) === "walk", "a player without skis recovers on foot");

if (failed) {
  console.log(`${failed} test(s) failed`);
  process.exit(1);
}
console.log("ALL OK");
