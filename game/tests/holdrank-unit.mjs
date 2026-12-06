// Node unit checks for who gets Hold E when an ambient action (lie down under the northern lights) is on offer
// (src/player/actions.ts available / holdAlt), driven through the real prompt and key state machine: the target's
// own hold, a pick-up and the competing target beside it (a log for the fire by a door or a bench) all come before
// it; it is Hold E where nothing else wants it; where it takes E itself, Hold E stays with the hold it outranked
// (pack a big snowball, roll a snowman), and that hold runs and is released like its own. The same for the fireworks
// sparkler and a rocket in the pocket, and the game's own registrations of all three carry the ambient flag.
//   node tests/holdrank-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The modules import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { ActionKeys, registerAction, promptFor, PRIORITY, HOLD_S } from "./src/player/actions.ts";`,
      `export { addHoldVariant } from "./src/crime/holdVariant.ts";`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { ActionKeys, registerAction, promptFor, PRIORITY, HOLD_S, addHoldVariant } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) failed++;
};

// the player at the origin facing -z (forward for yaw 0 is (-sin yaw, -cos yaw))
const s = { player: { x: 0, z: 0, yaw: 0, mode: "walk" }, interior: null, blackout: false };
const log = [];
let t = 100;
const keys = new ActionKeys([]);

/** the prompt line once it has settled (a new prompt appears after a moment, a switch after a little longer) */
function prompt() {
  let l = "";
  for (let i = 0; i < 20; i++) {
    t += 0.05;
    l = promptFor("E", s, t);
  }
  return l.replace(/<[^>]+>/g, "");
}
/** press E and keep it down for `held` s, then let go */
function press(held) {
  log.length = 0;
  keys.press("E", s, t);
  const end = t + held;
  while (t < end) {
    t += 0.05;
    keys.tick(s, t);
  }
  keys.release("E", s);
  return log.join();
}
/** one case: register its actions, check, unregister (and let the prompt forget them) */
function scene(actions, fn) {
  const offs = actions.map((a) => registerAction(a));
  try {
    fn();
  } finally {
    for (const off of offs) off();
    prompt();
  }
}

const tapOf = (id) => () => void log.push(`tap ${id}`);
const holdOf = (id) => () => void log.push(`hold ${id}`);
const lie = { id: "join:aurora-lie", priority: PRIORITY.event - 30, minor: true, ambient: true, label: () => "Lie down", run: tapOf("lie") };
const door = { id: "door", priority: PRIORITY.door, focus: "static", label: () => "Enter Bistro", run: tapOf("door"), at: () => ({ x: 0, z: -1.5 }) };
const feed = {
  id: "things:feed",
  priority: PRIORITY.door - 10,
  focus: "static",
  label: () => "Throw the log on the fire",
  run: tapOf("feed"),
  at: () => ({ x: 2.2, z: -0.8, r: 0.4 }),
};
const bench = { id: "sit:sit", priority: 640, focus: "static", label: () => "Sit down", run: tapOf("sit"), at: () => ({ x: 0, z: -0.9 }) };

// 1. facing a door with a log, a fire basket beside it: E enters, Hold E throws the log, not the lie-down
scene([lie, door, feed], () => {
  const p = prompt();
  ok(p === "E: Enter Bistro · Hold E: Throw the log on the fire", `door + fire: the log is Hold E (${p})`);
  const r = press(HOLD_S + 0.2);
  ok(r === "tap feed", `door + fire: holding E throws the log (${r})`);
  ok(press(0.1) === "tap door", "door + fire: a tap enters");
});

// 2. facing a bench by the fire with a log: E sits, Hold E throws the log
scene([lie, bench, feed], () => {
  const p = prompt();
  ok(p === "E: Sit down · Hold E: Throw the log on the fire", `bench + fire: the log is Hold E (${p})`);
});

// 3. the door alone: the lie-down is Hold E (still reachable), and holding E lies down
scene([lie, door], () => {
  const p = prompt();
  ok(p === "E: Enter Bistro · Hold E: Lie down", `door alone: the lie-down is Hold E (${p})`);
  ok(press(HOLD_S + 0.2) === "tap lie", "door alone: holding E lies down");
});

// 4. a car (ranks above the lie-down) with nothing beside it: the lie-down is still Hold E
const car = { id: "vehicle", priority: PRIORITY.vehicle, focus: "static", label: () => "Get in", run: tapOf("car"), at: () => ({ x: 0, z: -2, r: 0.9 }) };
scene([lie, car], () => {
  const p = prompt();
  ok(p === "E: Get in · Hold E: Lie down", `a car: the lie-down is Hold E (${p})`);
});

// 5. a pick-up lying at the door still comes first (fix3), then the rival, then the lie-down
const shovel = { id: "crime:pick", priority: PRIORITY.pickUp - 20, minor: true, label: () => "Pick up a snow shovel", run: tapOf("shovel") };
scene([lie, door, feed, shovel], () => {
  const p = prompt();
  ok(p === "E: Enter Bistro · Hold E: Pick up a snow shovel", `door + shovel + fire: the shovel is Hold E (${p})`);
});

// 6. a person with their own Hold E menu: it stays
const talk = {
  id: "talk",
  priority: PRIORITY.talk,
  focus: "static",
  label: () => "Talk to the tourist",
  run: tapOf("talk"),
  holdLabel: () => "invite · give · ask the way",
  hold: holdOf("talk"),
  at: () => ({ x: 0, z: -1.2 }),
};
scene([lie, talk], () => {
  const p = prompt();
  ok(p === "E: Talk to the tourist · Hold E: invite · give · ask the way", `a person: their menu is Hold E (${p})`);
  ok(press(HOLD_S + 0.2) === "hold talk", "a person: holding E opens their menu");
});

// 7. behind someone carrying skis: the snatch (a hold variant over the pickpocket) stays Hold E
const pp = {
  id: "crime:pickpocket",
  priority: PRIORITY.talk + 20,
  focus: "static",
  label: () => "Pickpocket the local",
  run: tapOf("pick"),
  at: () => ({ x: 0, z: -1.1 }),
};
const victim = { skis: true };
addHoldVariant(
  pp,
  {
    target: () => (victim.skis ? victim : null),
    stillThere: () => victim.skis,
    label: () => "Snatch the skis",
    act: () => void log.push("snatch"),
    missed: () => void log.push("missed"),
  },
  () => s,
);
scene([lie, pp], () => {
  const p = prompt();
  ok(p === "E: Pickpocket the local · Hold E: Snatch the skis", `behind a carrier: the snatch is Hold E (${p})`);
  ok(press(HOLD_S + 0.2) === "snatch", "behind a carrier: holding E snatches the skis");
});

// 8. on a piste on foot: the lie-down takes E, the scoop's own hold (a big one) keeps Hold E
const scoop = {
  id: "crime:snowball",
  priority: 120,
  minor: true,
  label: () => "Scoop a snowball",
  run: tapOf("scoop"),
  holdLabel: () => "Pack a big one",
  hold: holdOf("scoop"),
  release: () => void log.push("release scoop"),
};
const pack = { id: "snowball:pack", priority: 110, minor: true, label: () => "", run: tapOf("pack") };
scene([lie, scoop, pack], () => {
  const p = prompt();
  ok(p === "E: Lie down · Hold E: Pack a big one", `piste: the big snowball is Hold E (${p})`);
  const r = press(HOLD_S + 0.2);
  ok(r === "hold scoop,release scoop", `piste: holding E packs a big one and lets go of it on release (${r})`);
  ok(press(0.1) === "tap lie", "piste: a tap lies down");
});

// 9. open snow on touch (the snowman's tap is silent there): the lie-down takes E, rolling a snowman keeps Hold E
const roll = {
  id: "snowman:roll",
  priority: 125,
  label: () => "",
  run: tapOf("roll"),
  holdLabel: () => "Roll a snowball (snowman)",
  hold: holdOf("roll"),
  release: () => void log.push("release roll"),
};
scene([lie, roll, scoop, pack], () => {
  const p = prompt();
  ok(p === "E: Lie down · Hold E: Roll a snowball (snowman)", `open snow, silent snowman: rolling is Hold E (${p})`);
  ok(press(HOLD_S + 0.2) === "hold roll,release roll", "open snow: holding E rolls, letting go stops");
});

// 9b. a thing dropped on open snow: it takes E over scooping or rolling the snow it lies on, and rolling a snowman
// stays Hold E
const dropped = { id: "drops:pick", priority: PRIORITY.pickUp - 25, minor: true, label: () => "Pick up a snow shovel", run: tapOf("drop") };
const rollScoop = { ...roll, ground: true, label: () => "Scoop a snowball" };
scene([dropped, rollScoop, scoop, pack], () => {
  const p = prompt();
  ok(p === "E: Pick up a snow shovel · Hold E: Roll a snowball (snowman)", `open snow, a dropped shovel: picking it up is E, rolling is Hold E (${p})`);
  ok(press(0.1) === "tap drop", "open snow: a tap picks the shovel up");
  const r = press(HOLD_S + 0.2);
  ok(r === "hold roll,release roll", `open snow beside a dropped shovel: holding E rolls, letting go stops (${r})`);
});
// ...but a real target in front still keeps E over the pick-up beside it
scene([dropped, rollScoop, door], () => {
  const p = prompt();
  ok(p.startsWith("E: Enter Bistro"), `open snow by a door with a dropped shovel: the door is E (${p})`);
});

// 10. nothing else here: E lies down, no Hold E
scene([lie], () => {
  const p = prompt();
  ok(p === "E: Lie down", `nothing else: E lies down (${p})`);
  ok(press(0.1) === "tap lie", "nothing else: a tap lies down");
});

// 11. a happening on offer (a bet, a vote) with nothing beside it: the lie-down is still Hold E
const bet = { id: "event:bet", priority: PRIORITY.event, label: () => "Place a bet", run: tapOf("bet") };
scene([lie, bet], () => {
  const p = prompt();
  ok(p === "E: Place a bet · Hold E: Lie down", `a happening: the lie-down is Hold E (${p})`);
  ok(press(HOLD_S + 0.2) === "tap lie", "a happening: holding E lies down");
});

// 12. the fireworks sparkler and a rocket in your pocket are about nothing in front of you either: by a fire with a log
// they leave Hold E to the log, at the door alone they are Hold E, and with nothing else they are E
const sparkler = { id: "join:sparkler", priority: PRIORITY.event - 20, minor: true, ambient: true, label: () => "Light a sparkler", run: tapOf("sparkler") };
const rocket = {
  id: "season:rocket-light",
  priority: PRIORITY.event - 15,
  minor: true,
  ambient: true,
  label: () => "Light a rocket (3 left)",
  run: tapOf("rocket"),
};
for (const [amb, name] of [
  [sparkler, "Light a sparkler"],
  [rocket, "Light a rocket (3 left)"],
]) {
  scene([amb, door, feed], () => {
    const p = prompt();
    ok(p === "E: Enter Bistro · Hold E: Throw the log on the fire", `${amb.id}, door + fire: the log is Hold E (${p})`);
    ok(press(HOLD_S + 0.2) === "tap feed", `${amb.id}, door + fire: holding E throws the log`);
  });
  scene([amb, bench, feed], () => {
    const p = prompt();
    ok(p === "E: Sit down · Hold E: Throw the log on the fire", `${amb.id}, bench + fire: the log is Hold E (${p})`);
  });
  scene([amb, door], () => {
    const p = prompt();
    ok(p === `E: Enter Bistro · Hold E: ${name}`, `${amb.id}, door alone: it is Hold E (${p})`);
  });
  scene([amb], () => {
    const p = prompt();
    ok(p === `E: ${name}`, `${amb.id} alone: it is E (${p})`);
  });
}
// all three ambient at once (fireworks under the aurora, rockets in the pocket): the log still wins Hold E
scene([lie, sparkler, rocket, door, feed], () => {
  const p = prompt();
  ok(p === "E: Enter Bistro · Hold E: Throw the log on the fire", `lie-down + sparkler + rocket, door + fire: the log is Hold E (${p})`);
});

// 13. the game's own registrations carry the flag the cases above stand in for
for (const [file, id] of [
  ["src/events/join.ts", "join:aurora-lie"],
  ["src/events/join.ts", "join:sparkler"],
  ["src/season/mount.ts", "season:rocket-light"],
]) {
  const src = readFileSync(file, "utf8");
  const at = src.indexOf(`id: "${id}"`);
  const block = at < 0 ? "" : src.slice(at, src.indexOf("label:", at));
  ok(/\bambient: true\b/.test(block), `${id} (${file}) is flagged ambient`);
}
{
  const src = readFileSync("src/snowman/snowmen.ts", "utf8");
  const at = src.indexOf('id: "snowman:roll"');
  const block = at < 0 ? "" : src.slice(at, src.indexOf("label:", at));
  ok(/\bground: true\b/.test(block), "snowman:roll (src/snowman/snowmen.ts) is flagged ground");
}

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
