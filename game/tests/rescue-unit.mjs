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
// the patrol: base to the south-east of a skier at (500, 400)
const run = M.planPatrol(500, 400, 800, 700);
const fr = M.newFrame();
M.patrolAt(run, 0, fr);
ok(
  fr.stage === "approach" && Math.hypot(fr.x - 500, fr.z - 400) > 100 && Math.hypot(fr.x - 500, fr.z - 400) <= M.APPROACH_M + 0.01,
  "the patrol starts out toward the base, at most APPROACH_M from the skier",
);
M.patrolAt(run, M.PATROL_WAIT_S - 0.01, fr);
ok(Math.hypot(fr.x - run.px, fr.z - run.pz) < 0.5 && fr.speed < 0.5, "the snowmobile eases to a stop at the stop point");
const sl = M.sledAt(fr.x, fr.z, fr.yaw, { x: 0, z: 0 });
ok(Math.hypot(sl.x - 500, sl.z - 400) < 2.5, "the rescue sled behind it lies beside the skier");
ok(Math.hypot(run.px - 500, run.pz - 400) > 2 && Math.hypot(run.px - 500, run.pz - 400) < 6, "it stops a few metres from the skier, not on them");
M.patrolAt(run, M.PATROL_WAIT_S + 1, fr);
ok(fr.stage === "tend" && fr.yaw === run.yawIn && fr.speed === 0, "it waits at the skier facing the way it came");
M.patrolAt(run, M.PATROL_WAIT_S + M.TEND_S - 0.001, fr);
ok(Math.abs(fr.yaw - (run.yawIn + Math.PI)) < 0.01, "it has turned round before it leaves");
const sx = M.patrolAt(run, M.PATROL_WAIT_S + M.TEND_S + M.LEAVE_S / 2, fr);
const away = -Math.sin(sx.yaw) * run.dx - Math.cos(sx.yaw) * run.dz;
ok(sx.stage === "leave" && away > 0.99 && Math.hypot(sx.x - run.px, sx.z - run.pz) > 5, "it drives off toward the base");
ok(M.patrolAt(run, 999, fr).stage === "gone", "after leaving it is gone");
ok(M.LOADED_AT_S < M.TURN_AT_S && M.TURN_AT_S < M.TEND_S, "the skier is loaded before the snowmobile turns");
const near = M.planPatrol(10, 10, 10, 10);
ok(Number.isFinite(near.px) && Number.isFinite(near.yawIn), "a base on top of the skier still gives a finite route");
process.exit(bad ? 1 : 0);
