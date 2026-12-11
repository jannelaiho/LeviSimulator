// Node unit checks for the Q resolver (src/player/useItem.ts): which use Q picks for what is in the hands, tap and
// hold timing per item, a ride's own verb winning, and the empty-slot rule, with EQUIP_ENABLED on and off.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { ActionKeys, available, promptFor, registerAction, PRIORITY, HOLD_S } from "./src/player/actions.ts";`,
      `export { useItemActions, PUNCH_AFTER_EMPTY_S } from "./src/player/useItem.ts";`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { ActionKeys, available, promptFor, registerAction, PRIORITY, HOLD_S, useItemActions, PUNCH_AFTER_EMPTY_S } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

let clock = 100;
const log = [];
let winding = false;
let fightOk = true;
const ports = {
  now: () => clock,
  drinkName: (item) => item,
  weaponName: (id) => id,
  canThrow: () => true,
  throwStart: () => {
    if (winding) return false;
    winding = true;
    log.push("wind");
    return true;
  },
  throwEnd: () => {
    if (!winding) return;
    winding = false;
    log.push("throw");
  },
  winding: () => winding,
  swing: (kind) => void log.push(kind),
  fire: () => void log.push("fire"),
  fightOk: () => fightOk,
};

const fresh = () => ({
  player: { x: 0, z: 0, yaw: 0, mode: "walk" },
  interior: null,
  blackout: false,
  carry: null,
  crime: { weapon: null },
});
const commands = [];
const keys = new ActionKeys(commands);
const reset = () => {
  log.length = 0;
  commands.length = 0;
  winding = false;
  keys.cancel();
};
/** a tap: press and let go at once */
const tap = (s) => {
  keys.press("Q", s, clock);
  keys.release("Q", s);
};
/** a hold: press, keep it down past HOLD_S, let go */
const hold = (s) => {
  keys.press("Q", s, clock);
  keys.tick(s, clock + HOLD_S + 0.05);
  keys.release("Q", s);
};
const top = (s) => available("Q", s)[0]?.a.id ?? null;

// flag off: the resolver registers nothing, the old Q actions stay in charge
{
  const off = useItemActions(ports, false);
  ok(off.actions.length === 0, "with EQUIP_ENABLED off no Q use actions are made");
  off.observe(fresh());
  ok(available("Q", fresh()).length === 0, "with EQUIP_ENABLED off an empty-handed Q has nothing to run");
}

// flag on
const use = useItemActions(ports, true);
const offs = use.actions.map((a) => registerAction(a));
try {
  const s = fresh();
  use.observe(s);

  reset();
  tap(s);
  ok(log.join() === "punch", "empty hands: a tap punches");
  reset();
  hold(s);
  ok(log.join() === "haymaker", "empty hands: a hold throws a haymaker");

  fightOk = false;
  s.interior = { id: "bar", seat: -1 };
  s.player.mode = "inside";
  reset();
  tap(s);
  hold(s);
  ok(log.length === 0, "empty hands indoors where fighting is not allowed: Q does nothing");
  fightOk = true;
  s.interior = null;
  s.player.mode = "walk";

  s.carry = { hand: { item: "beer", sips: 3, total: 4 }, smoke: null };
  use.observe(s);
  ok(top(s) === "use:item" && available("Q", s)[0].label === "Sip your beer (3/4)", "a drink: Q offers a sip");
  reset();
  tap(s);
  ok(commands.length === 1 && commands[0].cmd.a === "use" && log.length === 0, "a drink: a tap sips");
  reset();
  hold(s);
  ok(log.join() === "wind,throw" && commands.length === 0, "a drink: a hold winds up and throws it");
  // the hold-toggle setting keeps the wind-up on after the key is let go; the next press throws
  keys.latchHolds = true;
  reset();
  keys.press("Q", s, clock);
  keys.tick(s, clock + HOLD_S + 0.05);
  keys.release("Q", s);
  ok(log.join() === "wind", `hold toggle: the wind-up stays on after Q is let go (${log.join()})`);
  keys.press("Q", s, clock + 1);
  keys.release("Q", s);
  ok(log.join() === "wind,throw" && commands.length === 0, `hold toggle: the next Q throws, and does not sip (${log.join()})`);
  keys.latchHolds = false;

  s.carry.hand.sips = 0;
  reset();
  tap(s);
  ok(commands.length === 1 && commands[0].cmd.a === "drop", "an empty glass: a tap puts it down");

  // the empty-slot rule: the glass is gone, the next quick Q does not punch
  s.carry = null;
  clock += 0.2;
  use.observe(s);
  reset();
  tap(s);
  ok(log.length === 0, "right after the hands empty, Q does not punch");
  clock += PUNCH_AFTER_EMPTY_S;
  reset();
  tap(s);
  ok(log.join() === "punch", "a fresh Q a second after the hands emptied punches");

  s.crime.weapon = { id: "snowball", dur: 1 };
  use.observe(s);
  reset();
  tap(s);
  ok(log.join() === "wind,throw", "a snowball: a tap throws it");
  reset();
  keys.press("Q", s, clock);
  ok(log.join() === "wind", "a snowball: the wind-up starts on the press");
  keys.tick(s, clock + HOLD_S + 0.3);
  keys.release("Q", s);
  ok(log.join() === "wind,throw", "a snowball: holding winds up longer, letting go throws");

  s.crime.weapon = { id: "bat", dur: 1 };
  reset();
  tap(s);
  ok(log.join() === "punch", "a weapon: a tap swings it");
  reset();
  hold(s);
  ok(log.join() === "wind,throw", "a weapon: a hold throws it");

  s.player.mode = "lift";
  ok(top(s) !== "use:item", "a weapon on the lift: Q offers no swing");
  s.player.mode = "walk";

  s.crime.weapon = { id: "pistol", dur: 1 };
  ok(top(s) === "use:gun", "a gun takes Q");
  reset();
  keys.press("Q", s, clock);
  ok(log.join() === "fire", "a gun fires on the press, with no hold");
  keys.release("Q", s);
  s.crime.weapon = null;

  s.carry = { hand: null, smoke: { drags: 5 } };
  reset();
  tap(s);
  ok(commands.length === 1 && commands[0].cmd.smoke === true, "a cigarette: a tap takes a drag");
  reset();
  hold(s);
  ok(commands.length === 1 && commands[0].cmd.a === "drop", "a cigarette: a hold stubs it out");

  // a ride's own verb wins over the hands; a ride without one leaves Q to them
  s.carry = { hand: { item: "beer", sips: 3, total: 4 }, smoke: null };
  const pat = registerAction({ id: "ride:pat", key: "Q", priority: PRIORITY.drive, label: () => "Pat the reindeer", run: () => void log.push("pat") });
  reset();
  tap(s);
  ok(log.join() === "pat" && commands.length === 0, "riding a reindeer with a drink: Q pats it");
  pat();
  s.player.mode = "lift";
  reset();
  tap(s);
  ok(commands.length === 1 && commands[0].cmd.a === "use", "on the lift with a drink: Q sips");
  s.carry = null;
  ok(!available("Q", s).some((e) => e.a.id === "use:fists"), "on the lift with empty hands: no punching");
  s.player.mode = "drive";
  s.carry = { hand: { item: "beer", sips: 3, total: 4 }, smoke: null };
  ok(!available("Q", s).some((e) => e.a.id.startsWith("use:")), "at the wheel: Q is the car's (horn), never the hands'");
  s.player.mode = "walk";

  // a labelled Q action that is not about the hands (skis on) still beats the fists until it moves to its own key
  s.carry = null;
  clock += 5;
  use.observe(s);
  const skis = registerAction({ id: "skis", key: "Q", priority: PRIORITY.skis, label: () => "Skis on", run: () => void log.push("skis") });
  reset();
  tap(s);
  ok(log.join() === "skis", "empty hands next to a labelled Q action: that action runs, not a punch");
  skis();

  // with the equipped controls the skis live on C: Q punches next to them, C toggles them
  const skisC = registerAction({ id: "skis", key: "C", priority: PRIORITY.skis, label: () => "Skis on", run: () => void log.push("skis") });
  clock += PUNCH_AFTER_EMPTY_S;
  reset();
  tap(s);
  ok(log.join() === "punch", "skis on C: an empty-handed Q punches");
  reset();
  keys.press("C", s, clock);
  keys.release("C", s);
  ok(log.join() === "skis", "skis on C: C toggles them");
  const door = registerAction({ id: "door", priority: PRIORITY.door, label: () => "Enter the bar", run: () => {} });
  ok(promptFor("C", s) === "<b>C</b>: Skis on", "the C prompt names the skis, not the E target in front");
  door();
  skisC();
} finally {
  for (const off of offs) off();
}

console.log(failed ? `SOME FAILED (${failed})` : "ALL OK");
if (failed) process.exit(1);
