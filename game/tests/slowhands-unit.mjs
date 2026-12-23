import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const page = new EventTarget();
globalThis.window = page;
globalThis.HTMLElement = class {};
globalThis.HTMLInputElement = class {};
const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
      export { setPrefs } from "./src/ui/prefs.ts";
      export { Controls } from "./src/player/controls.ts";
      export { ArmWrestle } from "./src/interiors/armwrestle.ts";
      export { KaraokeGame } from "./src/events/karaoke.ts";
      export { default as keepGoing } from "./src/comfort/keepGoing.feature.ts";
      export * as saw from "./src/fallentree/job.ts";
      export { ThawJob } from "./src/snowcannon/rules.ts";
      export { startDare, breathe } from "./src/avanto/dare.ts";
      export { applyShotSkiCommand, fairOff, outcomeOf, GO_T } from "./src/sim/shotski.ts";
      export { audio } from "./src/audio/index.ts";
      export { IceFishing } from "../places/levi/content/minigames/iceFishing.ts";
      export { applyMinigameCommand } from "./src/sim/minigames.ts";
      export { reportScore } from "./src/scores/report.ts";
      export { Scores } from "./src/scores/index.ts";
    `,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env": '{"DEV":false}' },
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

m.audio.start = () => {};

let bad = 0;
const check = (ok, msg) => {
  if (!ok) bad++;
  console.log(ok ? "PASS" : "FAIL", msg);
};

const controls = new m.Controls(new EventTarget());
controls.onPress = (code) => code === "Space" && controls.armJump();
const key = (type, code) => page.dispatchEvent(Object.assign(new Event(type), { code, key: code }));
const tap = (...codes) => {
  for (const c of codes) key("keydown", c);
  for (const c of codes) key("keyup", c);
};
const now = () => controls.sample(0, {});
const ticks = [];
m.keepGoing.mount({ controls, onTick: (_, f) => ticks.push(f) });
const state = { player: { mode: "walk", grounded: true }, stats: {}, blackout: null };
const tick = (n = 1) => {
  for (let i = 0; i < n; i++) for (const f of ticks) f({ state });
};
tick();

tap("ShiftLeft");
check(!now().run, "a tap on Shift does not run on by default");
m.setPrefs({ holdToggle: true });
tap("ShiftLeft");
check(now().run, "with key holds on Toggle it does");
tick(100);
check(now().run, "for as long as the player likes");
tap("ShiftRight");
check(!now().run, "and the next tap ends it");
tap("ShiftLeft", "KeyC");
check(!now().run, "Shift with another key does not start a run");
tap("ShiftLeft");
state.player.mode = "lift";
tick();
check(!now().run, "a run ends with the walk");
tap("ShiftLeft");
controls.enabled = false;
controls.enabled = true;
check(!now().run, "and when a menu opens");

state.player.mode = "ski";
tick();
tap("Space");
check(now().jump, "a tap on Space on skis starts a jump");
state.player.jumpCharge = { t: 0, mode: "ski" };
tick(60);
let i = now();
check(i.jumpHeld && i.jumpCharge && !i.jumpRelease, "which charges by itself");
key("keydown", "Space");
i = now();
check(i.jumpRelease && !i.jump, "until the next press lets it go");
key("keyup", "Space");
check(!now().jumpHeld && !now().jumpRelease, "once");
state.player.jumpCharge = undefined;
tap("Space");
now();
tick(20);
check(!now().jumpHeld, "a press that started no jump is forgotten");
state.player.grounded = false;
tap("Space");
now();
tick(60);
check(now().jumpHeld, "in the air a press holds on to the skis");
tap("Space");
now();
check(!now().jumpHeld, "and the next one lets go before the landing");
state.player.grounded = true;
state.player.mode = "walk";
tick();
tap("Space");
i = now();
check(i.jump && i.jumpRelease && !now().jumpHeld, "on foot a tap still jumps at once");

const { latches } = controls;
latches.flying = true;
tap("KeyW");
tap("Space");
check(now().forward === 1 && controls.goingOn("Space"), "a helicopter flies on and climbs without a held key");
tap("ShiftLeft");
check(!controls.goingOn("Space") && !controls.goingOn("ShiftLeft"), "the opposite key ends the climb");
tap("ShiftLeft");
check(controls.goingOn("ShiftLeft") && now().forward === 1, "and the next press sinks");
latches.flying = false;
check(!controls.goingOn("ShiftLeft") && now().forward === 0, "nothing goes on after the flight");
m.setPrefs({ holdToggle: false });

const relaxed = (on) => m.setPrefs({ relaxed: on });
let clock = 0;
performance.now = () => clock * 1000;
const bout = (late, every) => {
  const s = { interior: { id: "v1", x: 1, z: 0, seat: -1, yaw: 0 }, stats: { intox: 0, energy: 100, money: 100 } };
  const game = new m.ArmWrestle({ life: { playerSeats: new Set() }, duel: {}, push: () => {} }, {});
  clock = 0;
  game.go(0);
  let pushed = 0;
  for (let t = every; t <= 4.01; t += every) {
    clock = t + late;
    const was = game.pos;
    game.press();
    pushed += game.pos - was;
    game.pos = 0;
  }
  return s && pushed;
};
relaxed(false);
const quick = bout(0, 0.5);
check(bout(0.2, 0.5) < quick / 3, "an arm wrestler 0.2 s late gets nowhere");
relaxed(true);
check(bout(0.2, 1) > quick / 2, "with relaxed timing that push counts");
check(Math.abs(bout(0, 1) - quick) < 1e-9, "and a perfect bout is no stronger than before");

const song = { title: "t", by: "b", bpm: 100, lyrics: ["one two three"] };
const sing = (late) => {
  const g = Object.create(m.KaraokeGame.prototype);
  const el = { classList: { add() {}, remove() {} } };
  Object.assign(g, { stopAudio() {}, backing() {}, sing() {}, squeak() {}, titleEl: {}, byEl: {}, helpEl: {}, boardEl: {}, scoreEl: {}, el, flash: [] });
  clock = 0;
  let res;
  g.start(song, 1, (r) => (res = r));
  for (const n of g.notes) {
    clock = g.t0 + n.t + late;
    g.press(n.lane);
  }
  g.finish(false);
  return res;
};
relaxed(false);
check(sing(0.3).acc === 0 && !sing(0.3).relaxed, "a singer 0.3 s late misses every note");
relaxed(true);
check(sing(0.3).acc === 1 && sing(0.3).relaxed, "with relaxed timing hits them, and the result says so");
relaxed(false);

const late = 0.25;
check(new m.saw.TreeJob(1).press(6 + late) === "jam" && new m.saw.TreeJob(1).press(6 + late, 2) === "hit", "sawing");
const thaw = () => Object.assign(new m.ThawJob(0, []), { found: true });
check(thaw().knock(3.6, 1) === "slip" && thaw().knock(3.6, 1, 2) === "hit", "knocking on the snow cannon");
const dare = (ease) => {
  const d = m.startDare(1, 0, 0, 0, ease);
  d.t = d.beat + 0.6;
  return m.breathe(d);
};
check(dare(1) === "panic" && dare(2) === "good", "and breathing in the ice hole forgive twice as much");
const drink = (ease) => {
  const run = { phase: "count", t: m.GO_T + 0.4, me: 0, who: [-2, 0], res: [0, 0], off: null };
  const s = { shotski: { run }, player: {}, stats: { intox: 0, fun: 0 }, record: { drinks: 0 }, events: [] };
  m.applyShotSkiCommand(s, { a: "press", ease }, { features: { venues: [] } });
  return [run.res[0], m.outcomeOf(m.fairOff(run))].join();
};
check(drink() === "3,3" && drink(2) === "1,1", "so does the shot ski, and friends are told the same result");

const pb = {};
const scores = new m.Scores({
  net: { client: { isOnline: false }, remotes: { serverDate: () => 0 }, id: {} },
  toast: () => {},
  char: () => ({ id: "a", name: "A" }),
});
scores.store.of = () => ({ pb });
m.reportScore("town.karaoke", 900, "t", true);
check(!pb["town.karaoke"], "a relaxed result stays out of the records");
m.reportScore("town.karaoke", 500, "t");
check(pb["town.karaoke"]?.v === 500, "any other is kept");

const fish = Object.create(m.IceFishing.prototype);
Object.assign(fish, {
  c: { getState: () => ({ stats: {}, record: { distanceSkied: 0 }, player: { mode: "walk" } }) },
  updateWorld() {},
  place3D() {},
  draw() {},
  startJig() {
    this.phase = "jig";
  },
  attraction: 100,
  depth: 6,
  giantOdds: 0,
});
/** how long the rod dips, then how long the line holds when it is only reeled in */
const bite = () => {
  const s = { player: { mode: "walk" } };
  Object.assign(fish, { phase: "jig", nibbleT: 0, eventT: 0, forceBiteNext: true });
  let dip = 0;
  for (; dip === 0 || fish.phase === "bite"; dip += 0.02) fish.update(0.02, s);
  Object.assign(fish, { phase: "bite" });
  fish.strike();
  Object.assign(fish.hooked, { kg: 8, junk: null });
  Object.assign(fish.fight, { surgeCd: 1e9 });
  fish.reeling = true;
  let held = 0;
  for (; fish.phase === "reel" && held < 60; held += 0.02) fish.update(0.02, s);
  return [dip, held];
};
relaxed(false);
const [dip, held] = bite();
relaxed(true);
const [dip2, held2] = bite();
check(Math.abs(dip2 / dip - 2) < 0.1, `a fish waits ${dip2.toFixed(2)} s for the strike, not ${dip.toFixed(2)}`);
check(Math.abs(held2 / held - 2) < 0.1, "and pulls half as hard on the line");
relaxed(false);
const land = (relaxed) => {
  const s = { minigames: { pilkki: true, auger: true, cooler: [], caught: 0, best: {} }, stats: { fun: 0 }, events: [] };
  m.applyMinigameCommand(s, { a: "catch", sp: "ahven", kg: 1, relaxed });
  return !!pb["fish.big"];
};
check(!land(true) && land(false), "a fish landed that way is no record");

process.exit(bad ? 1 : 0);
