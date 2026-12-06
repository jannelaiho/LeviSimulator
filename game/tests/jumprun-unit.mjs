// Node unit checks for a charged jump taken at a sprint (src/sim/physics.ts stepWalk with src/sim/jumpCharge.ts):
// charging never slows you, so a tap and a full charge leave the ground at the sprint speed a jump on press did.
//   node tests/jumprun-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { step } from "./src/sim/index.ts"; export { newState, TICK } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { step, newState, TICK } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// flat, open, gritted road: nothing in the way
const world = {
  features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [] },
  heightAt: () => 0,
  normalAt: (_x, _z, o) => ((o.x = 0), (o.y = 1), (o.z = 0), o),
  pisteAt: () => null,
  isOnRoad: () => true,
  collide: () => false,
  liftPath: () => null,
};
const input = (o = {}) => ({ forward: 1, right: 0, run: true, jump: false, jumpHeld: false, jumpCharge: false, jumpRelease: false, camYaw: 0, ...o });
const hspeed = (p) => Math.hypot(p.vx, p.vz);

/** sprint for 3 s, then hold the jump for `hold` ticks (still sprinting), let go, run on to the landing */
function sprintJump(hold) {
  const s = newState(0, 0, 7);
  s.player.mode = "walk";
  for (let i = 0; i < 180; i++) step(s, input(), [], world, TICK);
  const sprint = hspeed(s.player);
  let minDuring = sprint;
  step(s, input({ jump: true, jumpHeld: true, jumpCharge: true }), [], world, TICK);
  for (let i = 0; i < hold; i++) {
    step(s, input({ jumpHeld: true, jumpCharge: true }), [], world, TICK);
    minDuring = Math.min(minDuring, hspeed(s.player));
  }
  step(s, input({ jumpCharge: true, jumpRelease: true }), [], world, TICK);
  let off = null;
  for (let i = 0; i < 300; i++) {
    const p = s.player;
    if (!p.grounded && !off) off = { x: p.x, z: p.z, v: hspeed(p) };
    if (p.grounded && off) return { sprint, minDuring, off: off.v, dist: Math.hypot(p.x - off.x, p.z - off.z) };
    step(s, input(), [], world, TICK);
  }
  return { sprint, minDuring, off: off?.v ?? 0, dist: 0 };
}

const tap = sprintJump(0);
const full = sprintJump(90);
console.log(
  `sprint ${tap.sprint.toFixed(2)} m/s; tap: take-off ${tap.off.toFixed(2)} m/s, ${tap.dist.toFixed(2)} m; full: lowest while charging ${full.minDuring.toFixed(2)} m/s, take-off ${full.off.toFixed(2)} m/s, ${full.dist.toFixed(2)} m`,
);
ok(tap.sprint > 7.5, `3 s of sprinting on a road reaches sprint speed (${tap.sprint.toFixed(2)} m/s)`);
ok(Math.abs(tap.off - tap.sprint) < 0.05, "a tap at a sprint leaves the ground at sprint speed (as a jump on press did)");
ok(full.minDuring > full.sprint - 0.05, "a full charge at a sprint never slows you down");
ok(Math.abs(full.off - full.sprint) < 0.05, "a full charge at a sprint leaves the ground at sprint speed");
ok(full.dist > tap.dist * 1.2, "a full charge at a sprint carries further than a tap");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
