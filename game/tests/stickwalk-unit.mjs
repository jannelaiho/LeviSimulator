import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export { stepInside, stepWalk } from "./src/sim/physics.ts"; export { MOOSE_CALM_SPEED } from "./src/npc/moose.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  define: { "import.meta.env": '{"DEV":false}' },
  logLevel: "silent",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};

const world = {
  heightAt: () => 0,
  normalAt: (_x, _z, out) => Object.assign(out, { x: 0, y: 1, z: 0 }),
  pisteAt: () => null,
  isOnRoad: () => true,
  collide: () => false,
};

function speed(forward, right = 0, run = false) {
  const s = M.newState(0, 0, 1);
  s.player.mode = "walk";
  s.player.grounded = true;
  for (let i = 0; i < 180; i++) M.stepWalk(s, { forward, right, run, jump: false, camYaw: 0 }, world, 1 / 60);
  return Math.hypot(s.player.vx, s.player.vz);
}

const keys = speed(1);
check(keys > 2.5, `the keys walk at ${keys.toFixed(1)} m/s`);
check(Math.abs(speed(1, 1) - keys) < 0.01, "two keys at once are no faster");
check(Math.abs(speed(0.7) - keys) < 0.01, "a stick pushed most of the way walks as fast as the keys");
const slow = speed(0.3);
check(slow > 0.5 && slow < M.MOOSE_CALM_SPEED, `a stick pushed a little is slow enough for a moose (${slow.toFixed(1)} m/s)`);
check(speed(0.02) > 0.5, "the smallest push still gets somewhere");
check(Math.abs(speed(0.3, 0, true) - speed(1, 0, true)) < 0.01, "running is not slowed");

const room = { ...world, interior: () => ({ seats: [], floorAt: () => 0, collide: () => false }) };
function indoors(forward) {
  const s = M.newState(0, 0, 1);
  s.player.mode = "inside";
  s.interior = { id: "v0", x: 0, y: 0, z: 0, yaw: 0, seat: -1 };
  for (let i = 0; i < 180; i++) M.stepInside(s, { forward, right: 0, run: false, jump: false, camYaw: 0 }, room, 1 / 60);
  return Math.hypot(s.player.vx, s.player.vz);
}
check(
  indoors(0.3) > 0.4 && indoors(0.3) < indoors(1) * 0.6 && indoors(0.7) === indoors(1),
  `indoors too (${indoors(0.3).toFixed(1)} of ${indoors(1).toFixed(1)} m/s)`,
);
if (failed) process.exit(1);
