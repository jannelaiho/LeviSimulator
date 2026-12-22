import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const element = () => ({ style: {}, classList: { add() {}, remove() {} }, querySelector: element, append() {} });
document.createElement = element;
document.getElementById = element;
document.addEventListener ??= () => {};
const heard = {};
globalThis.addEventListener = (type, fn) => (heard[type] ??= []).push(fn);
const fire = (type, code) => {
  for (const fn of heard[type] ?? []) fn({ code, preventDefault() {}, stopImmediatePropagation() {} });
};
globalThis.innerWidth ??= 1280;
globalThis.innerHeight ??= 720;
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
      `export { armBetsLeft, tickParty } from "./src/sim/party.ts";`,
      `export { CrimeGlue } from "./src/player/crime.ts";`,
      `export { audio } from "./src/audio/index.ts";`,
      `export { BarGamesCore } from "./src/interiors/barGamesCore.ts";`,
      `export { PerspectiveCamera, Scene } from "three";`,
    ].join("\n"),
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  nodePaths: [`${ROOT}node_modules`],
  define: { "import.meta.env": '{"DEV":false}' },
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

m.audio.start = m.audio.play = () => {};

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const venues = [{ id: "bar", name: "Bar", kind: "bar", x: 4, z: 0, door: [10, 0] }];
const room = (id) => ({ id, name: id, greeting: "", door: { x: 0, z: 0, yaw: 1 }, spawn: { x: 0, z: 0, yaw: 0 }, seats: [], floorAt: () => 0 });
const world = { features: { venues }, interior: room, heightAt: () => 0, collide: () => false };
const inBar = (money, seed = 7) => {
  const s = m.newState(10, 0, seed);
  s.time = 12 * 60;
  s.player.mode = "walk";
  m.applyCommand(s, { type: "enter", venueId: "bar" }, world);
  s.stats.money = money;
  s.stats.intox = 0;
  s.events = [];
  return s;
};
const act = (s, action) => m.applyCommand(s, { type: "act", action }, world);

for (const game of ["darts", "arm"])
  for (const [outcome, sign] of [
    ["win", 1],
    ["lose", -1],
    ["quit", -1],
  ])
    for (const [bet, money] of [
      [20, 100],
      [5, 5],
      [0, 3],
    ]) {
      const s = inBar(money);
      m.applyCommand(s, { type: "bargame", game, outcome, bet, n: 10, vs: "Tarja", badly: outcome === "lose" }, world);
      check(s.stats.money === money + sign * bet, `${game}: ${outcome} moves a stake of ${bet} once (${money} to ${s.stats.money})`);
      check(s.events.length === 1 && !/energy/.test(s.events[0].text), `${game}: ${outcome} says so once and promises no energy change`);
    }

const contest = (tolerance, intox) => {
  const s = inBar(20);
  act(s, "contest");
  check(s.stats.money === 0 && !!s.party.contest, "the contest takes its stake when it starts");
  act(s, "contest");
  s.party.contest.oppTol = tolerance;
  s.party.djT = 1e9;
  s.stats.intox = intox;
  for (let i = 0; i < 3000 && s.party.contest; i++) m.tickParty(s, world, 0.1);
  for (let i = 0; i < 200; i++) m.tickParty(s, world, 0.1);
  return s;
};
check(contest(1, 0).stats.money === 40, "a won contest pays the pot once");
check(contest(1e9, 0).stats.money === 0, "a lost contest costs the stake once");
{
  const s = inBar(20);
  act(s, "contest");
  s.player.mode = "walk";
  m.tickParty(s, world, 0.1);
  m.tickParty(s, world, 0.1);
  check(s.stats.money === 0 && !s.party.contest && s.events.length === 2, "walking out forfeits the stake once");
}

for (const [action, price] of [
  ["contest", 20],
  ["roulette", 12],
  ["kippis", 40],
  ["request", 20],
  ["slots", 1],
]) {
  const broke = inBar(price - 0.5);
  act(broke, action);
  check(broke.stats.money === price - 0.5 && !broke.party?.contest, `${action}: refused below €${price}`);
  if (action === "slots") continue;
  const exact = inBar(price);
  act(exact, action);
  check(exact.stats.money === 0, `${action}: the last €${price} is enough`);
}
{
  const s = inBar(100);
  const bout = (bet, friend) => m.applyCommand(s, { type: "bargame", game: "arm", outcome: "win", bet, n: 9, vs: "Raimo", friend }, world);
  bout(0);
  bout(20, true);
  check(m.armBetsLeft(s) === 3, "arm wrestling for honour or against a friend uses up no bets");
  for (let i = 0; i < 3; i++) bout(20);
  check(m.armBetsLeft(s) === 0 && s.stats.money === 180, "the locals bet until they have lost three times in a day");

  const menus = [];
  const prop = { t: "armTable", x: 0, z: 0 };
  const layout = {
    props: [prop],
    seats: [
      { x: 0.6, z: 0 },
      { x: -0.6, z: 0 },
    ],
    spots: [{ role: "arm wrestler", seat: 1 }],
  };
  const life = { playerBatch: { group: {} }, playerSeats: new Set(), lookForRole: () => null };
  const duel = { offer: null, bout: null };
  const core = new m.BarGamesCore({ push() {}, scene: new m.Scene(), layout: () => layout, life, duel }, { append() {} });
  core.ui.pick = (_title, line, opts) => menus.push({ line, stakes: opts.map((o) => o.v).join() });
  core.arm.open(s);
  s.time += 1440;
  core.arm.open(s);
  check(menus[0].stakes === "0" && /enough money/.test(menus[0].line), "after that the arm wrestler plays for honour only, and says why");
  s.time -= 1440;
  bout(20);
  bout(20);
  bout(20);
  check(m.armBetsLeft(s) === 0, "his bets are used up again");
  duel.link = { company: () => true, nick: () => "" };
  core.ui.pick = (_title, line, opts, done) => {
    menus.push({ line, stakes: opts.map((o) => o.v).join() });
    if (menus.length === 3) done(opts.at(-1).v);
  };
  core.arm.open(s);
  check(menus[3]?.stakes === "0,5,10,20", `a friend can still be challenged for money (${menus[3]?.stakes})`);
  s.time += 1440;
  check(menus[1].stakes === "0,5,10,20" && m.armBetsLeft(s) === 3, "the next day he bets again");
}

{
  const coins = [];
  let turn = 0;
  const someone = (x) => ({ role: "tourist", kind: "adult", x, y: 0, z: 0, h: 1.8 });
  const glue = Object.assign(Object.create(m.CrimeGlue.prototype), {
    buskT: 0,
    buskGave: new Map(),
    buskCrowdT: 0,
    rng: { next: () => 0, pick: (list) => list[turn++ % list.length], chance: () => false },
    o: { npcs: { bodies: [someone(1), someone(2)], say() {} } },
    target: () => ({ k: "busk" }),
    cmd: (c) => {
      if (c.a === "coin") coins.push(c);
      else s.crime.busk = c.on ? { t: 0, coins: 0, x: 0, z: 0 } : null;
    },
  });
  const s = m.newState();
  s.crime = { busk: null };
  s.player.x = s.player.z = s.player.speed = 0;
  const sing = (secs) => {
    for (let i = 0; i < secs; i++) glue.tickBusk(s, 1);
    return coins.length;
  };
  glue.interact(s);
  check(sing(40) === 4, `two listeners give two coins each (${coins.length})`);
  glue.o.npcs.bodies.push(someone(3));
  check(sing(20) === 6, `someone new who stops to listen gives as well (${coins.length})`);
  glue.interact(s);
  sing(3);
  glue.interact(s);
  check(!!s.crime.busk && sing(20) === 6, `stopping and starting again at once pays nothing more (${coins.length})`);
  check(sing(40) === 12, `after a minute and a half the same people pay again (${coins.length})`);
}

{
  const seen = new Set();
  const s = inBar(1000);
  for (let i = 0; i < 400; i++) {
    const before = s.stats.money;
    act(s, "slots");
    seen.add(s.stats.money - before);
  }
  check([...seen].sort((a, b) => a - b).join() === "-1,0,9", `a pull of the slot machine nets -1, 0 or 9 (${[...seen]})`);
}

{
  const s = inBar(100);
  const props = [
    { t: "dartboard", x: 0, z: -3, y: 1.73, yaw: Math.PI },
    { t: "oche", x: 0, z: -0.6 },
  ];
  const life = { playerBatch: { group: {} } };
  const core = new m.BarGamesCore({ push() {}, scene: new m.Scene(), layout: () => ({ props }), life, duel: { offer: null, bout: null } }, { append() {} });
  const { darts, ui } = core;
  const shown = [];
  ui.show = (title, msg, help) => shown.push(help);
  core.arm.frame = () => {};
  const camera = new m.PerspectiveCamera();
  const run = (secs) => {
    for (let i = 0; i < secs * 60; i++) core.frame(1 / 60, s, camera, { yaw: 0, pitch: 0 });
  };
  ui.pick("Arm wrestling", "", [{ label: "Just for honour", v: 0 }], () => {});
  check(!shown.at(-1).includes("–"), "a menu with one choice names one key");
  fire("keydown", "Escape");
  darts.open(s);
  fire("keydown", "Digit1");
  fire("keydown", "KeyD");
  run(0.05);
  const tap = darts.au;
  fire("keyup", "KeyD");
  run(0.5);
  check(tap > 0 && tap < 0.008 && darts.au === tap, `a tap of an aim key moves less than a ring's width and stops (${(tap * 1000).toFixed(1)} mm)`);
  fire("keydown", "KeyD");
  fire("keyup", "KeyD");
  run(0.5);
  check(darts.au > tap && darts.au < tap + 0.003, "a tap between two frames still nudges the aim");
  fire("keydown", "KeyA");
  run(1);
  check(darts.au < -0.17, `a held aim key crosses the board (${(darts.au * 1000).toFixed(0)} mm)`);
  fire("blur");
  const stopped = darts.au;
  run(0.5);
  check(darts.au === stopped, "aiming stops when the window loses the keyboard");
  darts.phase = "end";
  darts.wait = 1;
  run(0.1);
  check(shown.at(-1) === "", "a finished game lists no keys");
}

if (failures) process.exit(1);
