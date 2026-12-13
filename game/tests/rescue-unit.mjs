// Node unit checks for the injured skier: fees and ranges, the rope trailing behind the player, and the standing the rescues add.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/rescue/rules.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { HELP_CAP, addHelp, standingOf, legendOf } from "./src/legend/state.ts";`,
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

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const c = { x: 0, z: 0, yaw: 0, phase: "down", wait: 0 };
ok(M.canReach(c, 2, 0) && !M.canReach(c, M.REACH_M + 0.5, 0), "the skier can be reached only from a few metres");
ok(M.TOW_FEE > M.PATROL_FEE, "towing pays more than calling the patrol");

// the player skis +x (east) at 10 m/s from x=20; the skier ends up ROPE_M behind
const t = { x: 10, z: 3, yaw: 0, phase: "loaded", wait: 0 };
for (let i = 0; i < 120; i++) M.trail(t, 20, 0, 10, 0, 1 / 60);
ok(Math.abs(t.x - (20 - M.ROPE_M)) < 0.05 && Math.abs(t.z) < 0.05, "a towed skier settles ROPE_M behind the player along the heading");
const still = { x: 20 - 6, z: 0, yaw: 0, phase: "loaded", wait: 0 };
for (let i = 0; i < 120; i++) M.trail(still, 20, 0, 0, 0, 1 / 60);
ok(Math.abs(still.x - (20 - M.ROPE_M)) < 0.05, "with the player standing still the skier closes in from where they lie");
ok(Number.isFinite(still.yaw), "a standing player gives a finite skier yaw");

ok(M.delivered({ x: 100, z: 100 }, 110, 100) && !M.delivered({ x: 100, z: 100 }, 200, 100), "delivery counts near the base only");

const s = M.newState(1);
const before = M.standingOf(s);
let gave = 0;
for (let i = 0; i < 5; i++) if (M.addHelp(s)) gave++;
ok(gave === M.HELP_CAP && M.standingOf(s) === before + M.HELP_CAP, "rescues add standing up to the cap");
s.legend.help = 99;
M.legendOf(s);
ok(s.legend.help === M.HELP_CAP, "a help count above the cap in a save is clamped");
s.legend.help = "x";
M.legendOf(s);
ok(s.legend.help === undefined, "a help count that is not a number is dropped");
process.exit(bad ? 1 : 0);
