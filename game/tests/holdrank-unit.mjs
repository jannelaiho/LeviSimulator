import { readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { ActionKeys, registerAction, promptFor, PEOPLE, PRIORITY, HOLD_S } from "./src/player/actions.ts";`,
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
const { ActionKeys, registerAction, promptFor, PEOPLE, PRIORITY, HOLD_S, addHoldVariant } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) failed++;
};

const s = { player: { x: 0, z: 0, yaw: 0, mode: "walk" }, interior: null, blackout: false };
const log = [];
let t = 100;
const keys = new ActionKeys([]);

function prompt() {
  let l = "";
  for (let i = 0; i < 20; i++) {
    t += 0.05;
    l = promptFor("E", s, t);
  }
  return l.replace(/<[^>]+>/g, "");
}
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

scene([lie, door, feed], () => {
  const p = prompt();
  ok(p === "E: Enter Bistro · Hold E: Throw the log on the fire", `door + fire: the log is Hold E (${p})`);
  const r = press(HOLD_S + 0.2);
  ok(r === "tap feed", `door + fire: holding E throws the log (${r})`);
  ok(press(0.1) === "tap door", "door + fire: a tap enters");
});

const person = { priority: PRIORITY.talk, at: () => ({ x: 0.2, z: -0.9 }) };
const chat = { ...person, id: "talk", label: () => "Talk", run: tapOf("chat") };
const purse = { ...person, id: "crime:pickpocket", label: () => "Pickpocket", run: tapOf("purse") };
scene([chat, purse], () => {
  const p = prompt();
  ok(p.startsWith("E: Pickpocket"), `behind somebody: their pocket is on E, not a chat (${p})`);
});
scene(
  [
    { ...chat, at: () => ({ x: 0, z: -0.8 }) },
    { ...purse, at: () => ({ x: 1.6, z: -1 }) },
  ],
  () => {
    const p = prompt();
    ok(p.startsWith("E: Talk"), `somebody else's pocket does not take the chat (${p})`);
  },
);

scene([lie, bench, feed], () => {
  const p = prompt();
  ok(p === "E: Sit down · Hold E: Throw the log on the fire", `bench + fire: the log is Hold E (${p})`);
});

scene([lie, door], () => {
  const p = prompt();
  ok(p === "E: Enter Bistro", `door alone: the lie-down stays off the prompt, it is not a thing in front of you (${p})`);
  ok(press(HOLD_S + 0.2) === "tap lie", "door alone: holding E lies down");
});

const car = { id: "vehicle", priority: PRIORITY.vehicle, focus: "static", label: () => "Get in", run: tapOf("car"), at: () => ({ x: 0, z: -2, r: 0.9 }) };
scene([lie, car], () => {
  const p = prompt();
  ok(p === "E: Get in", `a car: the lie-down stays off the prompt (${p})`);
  ok(press(HOLD_S + 0.2) === "tap lie", "a car: holding E still lies down");
});

const shovel = {
  id: "crime:pick",
  priority: PRIORITY.pickUp - 20,
  minor: true,
  label: () => "Pick up a snow shovel",
  run: tapOf("shovel"),
  at: () => ({ x: 0.3, z: -0.4 }),
};
scene([lie, door, feed, shovel], () => {
  const p = prompt();
  ok(p === "E: Enter Bistro · Hold E: Pick up a snow shovel", `door + shovel + fire: the shovel is Hold E (${p})`);
});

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

const ride = {
  id: "lift",
  priority: PRIORITY.lift,
  beats: PEOPLE,
  focus: "static",
  label: () => "Ride Express gondoli",
  run: tapOf("ride"),
  at: () => ({ x: 0, z: -4 }),
};
scene([ride, pp], () => {
  const p = prompt();
  ok(p.startsWith("E: Ride Express gondoli"), `in a lift queue: E rides, it does not rob the skier in front (${p})`);
  ok(press(0.1) === "tap ride", "in a lift queue: a tap rides");
});
const skier = { ...talk, aim: () => 1, at: () => ({ x: 0, z: -1.2 }) };
for (const z of [-0.8, -4, -10])
  scene([{ ...ride, at: () => ({ x: 0, z }) }, skier, pp], () => {
    const p = prompt();
    ok(p.startsWith("E: Ride Express gondoli"), `in a lift queue, ${-z} m from the marker: E rides, it does not talk to the skier in front (${p})`);
  });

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

const dropped = { id: "drops:pick", priority: PRIORITY.pickUp - 25, minor: true, label: () => "Pick up a snow shovel", run: tapOf("drop") };
const rollScoop = { ...roll, ground: true, label: () => "Scoop a snowball" };
scene([dropped, rollScoop, scoop, pack], () => {
  const p = prompt();
  ok(p === "E: Pick up a snow shovel · Hold E: Roll a snowball (snowman)", `open snow, a dropped shovel: picking it up is E, rolling is Hold E (${p})`);
  ok(press(0.1) === "tap drop", "open snow: a tap picks the shovel up");
  const r = press(HOLD_S + 0.2);
  ok(r === "hold roll,release roll", `open snow beside a dropped shovel: holding E rolls, letting go stops (${r})`);
});
scene([dropped, rollScoop, door], () => {
  const p = prompt();
  ok(p.startsWith("E: Enter Bistro"), `open snow by a door with a dropped shovel: the door is E (${p})`);
});

scene([lie], () => {
  const p = prompt();
  ok(p === "E: Lie down", `nothing else: E lies down (${p})`);
  ok(press(0.1) === "tap lie", "nothing else: a tap lies down");
});

const bet = { id: "event:bet", priority: PRIORITY.event, label: () => "Place a bet", run: tapOf("bet") };
scene([lie, bet], () => {
  const p = prompt();
  ok(p === "E: Place a bet", `a happening: the lie-down stays off the prompt (${p})`);
  ok(press(HOLD_S + 0.2) === "tap lie", "a happening: holding E lies down");
});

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
    ok(p === "E: Enter Bistro", `${amb.id}, door alone: it stays off the prompt (${p})`);
    ok(press(HOLD_S + 0.2) === `tap ${amb.id === "join:sparkler" ? "sparkler" : "rocket"}`, `${amb.id}, door alone: holding E still does it`);
  });
  scene([amb], () => {
    const p = prompt();
    ok(p === `E: ${name}`, `${amb.id} alone: it is E (${p})`);
  });
}
scene([lie, sparkler, rocket, door, feed], () => {
  const p = prompt();
  ok(p === "E: Enter Bistro · Hold E: Throw the log on the fire", `lie-down + sparkler + rocket, door + fire: the log is Hold E (${p})`);
});

// the flag is read from the object literal, not a constructor, which needs three.js and the DOM
function topLevelOf(file, id) {
  const src = readFileSync(file, "utf8");
  const at = src.indexOf(`id: "${id}"`);
  if (at < 0) return null;
  let open = at;
  for (let depth = 0; open >= 0; open--) {
    if (src[open] === "}") depth++;
    else if (src[open] === "{" && depth-- === 0) break;
  }
  let end = open;
  for (let depth = 0; end < src.length; end++) {
    if (src[end] === "{") depth++;
    else if (src[end] === "}" && --depth === 0) break;
  }
  let body = src.slice(open + 1, end);
  for (let prev = ""; prev !== body; ) {
    prev = body;
    body = body.replace(/\{[^{}]*\}/g, "");
  }
  return body;
}
function okInSource(file, id, has, text, msg) {
  const body = topLevelOf(file, id);
  if (body !== null && has(body)) return ok(true, msg);
  if (body === null)
    return ok(false, `${msg}: looked for the text id: "${id}" in ${file} and it is not there (the id must be written as that literal, not through a constant)`);
  ok(false, `${msg}: looked for "${text}" at the top level of the object that holds id: "${id}" in ${file}`);
}
for (const [file, id, flag] of [
  ["src/events/join.ts", "join:aurora-lie", "ambient"],
  ["src/events/join.ts", "join:sparkler", "ambient"],
  ["src/season/mount.ts", "season:rocket-light", "ambient"],
  ["src/snowman/snowmen.ts", "snowman:roll", "ground"],
]) {
  okInSource(file, id, (body) => new RegExp(`\\b${flag}:\\s*true\\b`).test(body), `${flag}: true`, `${id} (${file}) is flagged ${flag}`);
}

for (const [file, id, beats] of [
  ["src/player/builtinActions.ts", "lift", "PEOPLE"],
  ["src/bus/line.ts", "join:bus-board", "PEOPLE"],
  ["src/player/conga.ts", "conga:join", "PEOPLE"],
  ["src/encounters/glue.ts", "encounter", "PEOPLE"],
  ["src/quests/index.ts", "quest", '[...PEOPLE, "crime:busk"]'],
  ["src/player/bum.ts", "bum", '["talk"]'],
])
  okInSource(file, id, (body) => body.includes(`beats: ${beats},`), `beats: ${beats},`, `${id} (${file}) goes before ${beats}`);
ok(
  /id: "talk",(?:(?!registerAction)[\s\S])*waitsFor: \{\s*ids: \["ride:mount"\],[\s\S]{0,200}role === "reindeer" \|\| role === "herder"/.test(
    readFileSync("src/player/builtinActions.ts", "utf8"),
  ),
  "talking to a reindeer or its herder waits while the reindeer can be ridden",
);

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
