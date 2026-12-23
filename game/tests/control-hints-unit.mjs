import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export { actionHintRows } from "./src/controlHints/actionRows.ts"; export { hintMode, HintTimer, wholeRide } from "./src/controlHints/mode.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { newState, actionHintRows, hintMode, HintTimer, wholeRide } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);
let failures = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failures++;
};
const s = newState(0, 0, 1);
check(hintMode(s) === "walk", "on-foot hints include jumping while the player has energy");
s.stats.energy = 3;
check(hintMode(s) === "walkTired", "jump is omitted when the player is too tired");
s.player.mode = "inside";
check(hintMode(s) === "inside", "interior movement does not promise an outdoor jump");
s.interior = { id: "bar", x: 0, y: 0, z: 0, yaw: 0, seat: 0 };
check(hintMode(s) === null, "seated players do not receive movement hints");
s.interior = null;
s.player.mode = "ski";
s.stats.hasSkis = true;
s.stats.xcSkis = "classic";
check(hintMode(s) === "xc", "XC skis show the double-pole guide");
s.player.butt = true;
check(hintMode(s) === null, "butt sliding does not show ski controls");
s.player.butt = false;
s.player.mode = "lift";
check(hintMode(s) === "lift", "a lift shows the fast-forward guide");
s.player.liftDrop = {};
check(hintMode(s) === null, "dropping from a lift suppresses the guide");
s.player.liftDrop = null;
s.blackout = { t: 0, applied: false };
check(hintMode(s) === null, "blackout suppresses the guide");
s.blackout = null;
s.player.mode = "walk";
s.happenings = { sled: {} };
check(hintMode(s) === null, "the derby does not show walking controls");
delete s.happenings;
const timer = new HintTimer();
check(timer.visible("walk", 10) && !timer.visible("walk", 16), "a guide expires after six seconds");
check(timer.visible("ski", 17) && !timer.visible("ski", 23), "changing mode shows a fresh guide");
check(!timer.visible(null, 24) && timer.visible("walk", 25), "returning to a mode shows its guide again");
check(
  JSON.stringify(actionHintRows("<b>Q</b>: Drag (3 left) · <b>Hold Q</b>: stub it out", "Q")) ===
    JSON.stringify([
      { key: "Q", label: "Drag (3 left)" },
      { key: "Hold Q", label: "stub it out" },
    ]),
  "Q tap and hold actions become side-guide rows",
);
check(
  JSON.stringify(actionHintRows("<b>Hold Q</b>: throw it · <b>C</b>: Skis on · <b>Hold C</b>: stash skis in the rack", "Q").map((r) => r.key)) ===
    JSON.stringify(["Hold Q", "C", "Hold C"]),
  "each key gets a row of its own",
);
check(
  JSON.stringify(actionHintRows("<b>E</b>/<b>WASD</b>: Stand up", "E")) === JSON.stringify([{ key: "E / WASD", label: "Stand up" }]),
  "compound E bindings remain intact in the side guide",
);
{
  const w = newState(0, 0, 1);
  check(wholeRide(w, false, false) === null, "on foot there is no whole-ride guide");
  check(wholeRide(w, true, false) === "reindeer", "riding a reindeer keeps the reindeer guide");
  check(wholeRide(w, false, true) === "sled", "riding a sled keeps the sled guide");
  w.player.mode = "lift";
  check(wholeRide(w, false, false) === "chairlift", "the lift guide stays for the whole ride");
  w.player.mode = "inside";
  w.interior = { id: "bar", x: 0, y: 0, z: 0, yaw: 0, seat: 2 };
  check(wholeRide(w, false, false) === "seated", "a seat keeps the seated guide");
  w.blackout = true;
  check(wholeRide(w, true, false) === null, "a blackout shows no guide");
}
console.log(failures ? "SOME FAILED" : "ALL OK");
process.exit(failures ? 1 : 0);
