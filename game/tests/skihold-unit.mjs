import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { newState, TICK } from "./src/sim/state.ts";`,
      `export { step } from "./src/sim/index.ts";`,
      `export { driveOf } from "./src/sim/vehicle.ts";`,
      `export { skisAway, stashOf } from "./src/sim/skiStash.ts";`,
      `export { holdSkis, skisHoldLabel } from "./src/player/skiHold.ts";`,
      `export { registerBuiltinActions } from "./src/player/builtinActions.ts";`,
      `export { ActionKeys } from "./src/player/actions.ts";`,
      `export { propsRegistry } from "./src/world/props.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const { newState, TICK, step, driveOf, skisAway, stashOf, holdSkis, skisHoldLabel, registerBuiltinActions, ActionKeys, propsRegistry } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let road = false;
const world = {
  features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [] },
  heightAt: () => 0,
  normalAt: (_x, _z, o) => ((o.x = 0), (o.y = 1), (o.z = 0), o),
  pisteAt: () => null,
  isOnRoad: () => road,
  collide: () => false,
  liftPath: () => null,
  venueNear: () => null,
};
const input = { forward: 0, right: 0, run: false, jump: false, jumpHeld: false, jumpCharge: false, jumpRelease: false, camYaw: 0 };
const run = (s, commands) => step(s, input, commands, world, TICK);
const hold = (s) => {
  const commands = [];
  holdSkis(s, commands);
  run(s, commands);
};
const fresh = (gear = {}) => {
  const s = newState(0, 0, 11);
  s.player.mode = "walk";
  s.stats.hasSkis = true;
  Object.assign(s.stats, gear);
  run(s, []);
  return s;
};

for (const onRoad of [true, false]) {
  road = onRoad;
  const where = onRoad ? "on a street" : "on snow";
  const s = fresh();
  ok(skisHoldLabel(s) === "put skis away", `${where} a hold offers to put the skis away`);
  hold(s);
  ok(skisAway(s) && s.stats.hasSkis && !stashOf(s), `${where} they are away, still yours and not left behind`);
  ok(skisHoldLabel(s) === "carry skis", `${where} the next hold offers them back`);
  hold(s);
  ok(!skisAway(s) && s.stats.hasSkis, `${where} they are back on the shoulder`);
}

let s = fresh();
run(s, [{ type: "toggleSkis" }]);
ok(s.player.mode === "ski" && skisHoldLabel(s) === "put skis away", "standing on skis a hold offers to put them away");
hold(s);
ok(s.player.mode === "walk" && skisAway(s), "one hold takes them off and puts them away");
run(s, [{ type: "toggleSkis" }]);
ok(s.player.mode === "ski", "a tap puts them straight on from there");
hold(s);
ok(s.player.mode === "walk" && skisAway(s), "and a hold puts them away again, not on the shoulder");

s = fresh();
run(s, [{ type: "toggleSkis" }]);
s.player.speed = 3;
ok(skisHoldLabel(s) === null, "nothing is offered while gliding");
s = fresh();
s.player.mode = "ski";
s.player.butt = true;
ok(skisHoldLabel(s) === null, "nor on a butt-slide");
for (const mode of ["lift", "drive", "inside", "crashed"]) {
  s = fresh();
  s.player.mode = mode;
  ok(skisHoldLabel(s) === null, `nor in the mode ${mode}`);
}
s = fresh({ hasSkis: false });
ok(skisHoldLabel(s) === null, "nor without skis");

s = fresh({ board: true });
ok(skisHoldLabel(s) === "put snowboard away", "a snowboard is called one");
hold(s);
ok(skisAway(s) && skisHoldLabel(s) === "carry snowboard", "and goes away the same way");
s = fresh({ xcSkis: "classic" });
hold(s);
ok(skisAway(s) && s.stats.xcSkis === "classic", "cross-country skis stay cross-country skis");

road = false;
s = fresh();
driveOf(s).skis = { itemId: 1, label: "borrowed skis", kind: "normal" };
ok(skisHoldLabel(s) === "plant skis in the snow", "borrowed skis cannot be put away, only planted");
hold(s);
ok(!s.stats.hasSkis && stashOf(s)?.stolen, "and a hold plants them");
road = true;
s = fresh();
driveOf(s).skis = { itemId: 1, label: "borrowed skis", kind: "normal" };
ok(skisHoldLabel(s) === null, "on a street borrowed skis stay on the shoulder");

const quiet = new Proxy({}, { get: () => () => null });
let venue = null;
const entered = [];
const doors = { doorNear: () => venue, requestEnter: (id) => entered.push(id) };
const interiors = new Proxy(doors, { get: (d, k) => d[k] ?? (() => null) });
registerBuiltinActions({ world, npcs: quiet, drive: quiet, events: { rules: quiet }, interiors, openBooth: () => {} });
const press = (key, s, seconds, during = () => {}) => {
  const commands = [];
  const keys = new ActionKeys(commands);
  keys.press(key, s, 100);
  during();
  keys.tick(s, 100 + seconds);
  keys.release(key, s);
  run(s, commands);
};
const pressC = (...how) => press("C", ...how);
road = true;
s = fresh();
pressC(s, 0.1);
ok(s.player.mode === "ski" && !skisAway(s), "a tap of C on a street puts the skis on");
pressC(s, 0.1);
ok(s.player.mode === "walk" && !skisAway(s), "and the next tap takes them off, to the shoulder");
pressC(s, 1);
ok(s.player.mode === "walk" && skisAway(s), "a long C on a street puts them away");
pressC(s, 0.1);
pressC(s, 1, () => (s.player.speed = 2));
ok(s.player.mode === "walk" && skisAway(s), "a hold begun while still counts, also when the skis start to glide under it");

s = fresh();
press("E", s, 0.1);
ok(!entered.length, "E away from any door enters nothing");
venue = { id: "v7", name: "Bistro", door: [0, -1] };
press("E", s, 0.1);
ok(entered.join() === "v7", "E at a door enters the venue");
run(s, [{ type: "toggleSkis" }]);
press("E", s, 0.1);
ok(entered.join() === "v7,v7" && s.player.mode === "walk", "and on skis takes them off on the way in");
venue = null;

propsRegistry.current = { takeables: () => [{ kind: "skis", rack: 0, x: 0, z: 0, yaw: 0 }] };
s = fresh();
Object.assign(s.player, { x: 0, z: 1 });
ok(skisHoldLabel(s) === "stash skis in the rack", "beside a rack a hold offers the rack");
run(s, [{ type: "skiHire", a: "away", on: true }]);
ok(skisHoldLabel(s) === "carry skis", "with the skis away it offers them back, also beside a rack");
hold(s);
hold(s);
ok(!s.stats.hasSkis && stashOf(s)?.rack === true, "and the hold after that uses the rack");

console.log(bad ? "SOME FAILED" : "ALL OK");
if (bad) process.exit(1);
