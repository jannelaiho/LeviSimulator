import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { TouchConfirm } from "./src/ui/touchConfirm.ts"; export { sendKey } from "./src/ui/touchKeys.ts"; export { SecondTap } from "./src/ui/secondTap.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { SecondTap, TouchConfirm, sendKey } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (good, what) => {
  console.log(`${good ? "PASS" : "FAIL"} ${what}`);
  if (!good) failed++;
};

let keys = [];
let timers = new Map();
let nextTimer = 0;
let frame = null;
let now = 0;
globalThis.document = { dispatchEvent: (e) => keys.push(`${e.type} ${e.code}`) };
globalThis.KeyboardEvent = class {
  constructor(type, init) {
    this.type = type;
    this.code = init.code;
  }
};
globalThis.window = { setTimeout: (run) => (timers.set(++nextTimer, run), nextTimer) };
globalThis.clearTimeout = (id) => timers.delete(id);
globalThis.requestAnimationFrame = (run) => (frame = run);
Object.defineProperty(globalThis, "performance", { value: { now: () => now } });

function button({ hold = "", danger = true, driving = false, long = false, holdOnly = (send) => (send(), true) } = {}) {
  keys = [];
  timers = new Map();
  frame = null;
  const classes = new Set();
  const player = { walking: false };
  const guard = new TouchConfirm(
    { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    { holdOnly, goesOn: () => long, walking: () => player.walking },
  );
  guard.hold = hold;
  guard.guard(danger, driving);
  return { guard, classes, player };
}
const wait = () => {
  for (const run of [...timers.values()]) run();
  timers.clear();
};
const frames = (n) => {
  for (let i = 0; i < n && frame; i++) {
    const run = frame;
    frame = null;
    now += 50;
    run();
  }
};
const pressed = () => keys.join(", ");

{
  const { guard } = button({ danger: false });
  ok(!guard.begin() && timers.size === 0, "a harmless action needs no longer press");
  sendKey("KeyE", true);
  ok(!guard.end(true), "and lifting the finger leaves it to the button to let E go");
  sendKey("KeyE", false);
}
{
  const { guard, classes } = button();
  ok(guard.begin() && classes.has("conf") && !keys.length, "a risky action waits and shows that it does");
  wait();
  ok(pressed() === "keydown KeyE, keyup KeyE" && !classes.has("conf"), "and happens once the press has lasted");
  ok(guard.end(true) && pressed() === "keydown KeyE, keyup KeyE", "lifting the finger afterwards adds nothing");
}
{
  const { guard, classes } = button();
  guard.begin();
  ok(guard.end(true) && !classes.has("conf"), "a tap on a risky action without another option");
  wait();
  frames(10);
  ok(!keys.length, "does nothing, then or later");
}
{
  const { guard } = button({ hold: "Talk" });
  guard.begin();
  guard.end(true);
  ok(pressed() === "keydown KeyE", "a tap gives the option beside the risky one");
  frames(10);
  ok(pressed() === "keydown KeyE, keyup KeyE", "and lets the key go by itself");
}
{
  const { guard } = button({ hold: "Talk" });
  guard.begin();
  guard.end(false);
  ok(!keys.length, "a touch the phone cancelled does nothing");
}
{
  const { guard } = button({ hold: "Talk", driving: true });
  guard.begin();
  guard.end(true);
  ok(!keys.length, "in a car a tap does not give the other option");
}
{
  const { guard } = button({ hold: "Brush off the snow", long: true });
  guard.begin();
  guard.end(true);
  frames(20);
  ok(pressed() === "keydown KeyE", "clearing snow goes on");
  ok(guard.stopHold(), "until the button is touched again");
  frames(1);
  ok(pressed() === "keydown KeyE, keyup KeyE" && !guard.stopHold(), "which lets the key go");
}
{
  const { guard, player } = button({ hold: "Brush off the snow", long: true });
  guard.begin();
  guard.end(true);
  frames(20);
  player.walking = true;
  frames(1);
  ok(pressed() === "keydown KeyE, keyup KeyE", "clearing snow stops when the player walks off");
}
{
  const { guard } = button();
  guard.begin();
  guard.guard(false, false);
  wait();
  ok(!keys.length, "a risky action that goes away while the finger waits does not happen");
}

{
  const at = (clientX, clientY) => ({ clientX, clientY });
  const tap = new SecondTap();
  ok(!tap.eats(at(34, 30), 1000), "a tap with nothing just closed goes through");
  tap.closed(at(34, 30), 1000);
  ok(tap.eats(at(40, 34), 1150), "the second tap of a double tap on × does nothing");
  ok(!tap.eats(at(700, 300), 1150), "another finger elsewhere is not stopped");
  ok(!tap.eats(at(34, 30), 1500), "nor a tap on the same place a moment later");
}

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
