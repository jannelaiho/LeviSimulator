import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
globalThis.innerWidth ??= 1280;
globalThis.innerHeight ??= 720;
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
      `export { tickParty } from "./src/sim/party.ts";`,
      `export { DartsGame } from "./src/interiors/darts.ts";`,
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
  const ret = { style: {} };
  const ui = { ret, pick: (_t, _l, _o, cb) => cb(0), show() {}, hide() {}, linger() {} };
  const darts = new m.DartsGame({ push() {}, scene: new m.Scene(), layout: () => ({ props }), life: { playerBatch: { group: {} } } }, ui);
  const camera = new m.PerspectiveCamera();
  const run = (secs) => {
    for (let i = 0; i < secs * 60; i++) darts.frame(1 / 60, s, camera, { yaw: 0, pitch: 0 });
  };
  darts.open(s);
  darts.key("KeyD");
  run(0.05);
  const tap = darts.au;
  darts.release("KeyD");
  run(0.5);
  check(tap > 0 && tap < 0.008 && darts.au === tap, `a tap of an aim key moves less than a ring's width and stops (${(tap * 1000).toFixed(1)} mm)`);
  darts.key("KeyA");
  run(1);
  check(darts.au < -0.17, `a held aim key crosses the board (${(darts.au * 1000).toFixed(0)} mm)`);
  darts.release();
  const stopped = darts.au;
  run(0.5);
  check(darts.au === stopped, "aiming stops when the window loses the keyboard");
}

if (failures) process.exit(1);
