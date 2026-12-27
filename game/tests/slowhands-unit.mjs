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
      export { bindInput } from "./src/boot/input.ts";
      export { BrawlGlue } from "./src/player/brawl.ts";
      export { Brawl } from "./src/npc/fight.ts";
      export { deserialize, serialize } from "./src/sim/state.ts";
      export { applyBrawlCommand, stepBrawl } from "./src/sim/brawl.ts";
      export { iceOf, stepIce } from "./src/sim/ice.ts";
      export { EventJoin } from "./src/events/join.ts";
      export { ActionKeys, promptFor, registerAction } from "./src/player/actions.ts";
      export { CongaGlue } from "./src/player/conga.ts";
      export { congaClock, CONGA_BPS } from "./src/player/emotes.ts";
      export { FrozenCar } from "./src/frozencar/frozencar.late.feature.ts";
      export { bandNow } from "../places/levi/content/interiors/band.ts";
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

const jig = (late) => {
  Object.assign(fish, { phase: "jig", nibbleT: 0, beat0: 0, attraction: 50 });
  clock = 9 + late;
  fish.key("Space", true);
  return fish.attraction > 50;
};
check(jig(0.1) && !jig(0.2), "the rod is moved within 0.14 s of the beat");
relaxed(true);
check(jig(0.2) && !jig(0.35), "or within 0.28 s");

const kick = (late) => {
  const line = Object.create(m.CongaGlue.prototype);
  const sent = [];
  Object.assign(line, {
    mode: 1,
    o: { getState: () => ({}), commands: sent },
    onFoot: () => true,
    pos: () => ({ x: 0, y: 0, z: 0 }),
    flash() {},
    pressedIdx: -1,
  });
  m.congaClock.now = () => ((2 * 10 + 1) / m.CONGA_BPS + late) * 1000;
  line.onKey("Space");
  return sent.length === 1;
};
check(kick(0.2) && !kick(0.35), "a late kick counts in the conga");
relaxed(false);
check(kick(0.1) && !kick(0.2), "which without the setting it does not");

const wall = Date.now;
const clap = (late) => {
  const join = Object.create(m.EventJoin.prototype);
  Object.assign(join, { stats: { claps: 0, onBeat: 0 }, clap: { streak: 0, best: 0 }, o: { toast() {} } });
  let from = 0;
  Date.now = () => from;
  while (!m.bandNow().playing || m.bandNow().t % 0.5 > 0.01) from += 5;
  from += late * 500;
  join.doClap({ stats: { fun: 0 } });
  Date.now = wall;
  return join.stats.onBeat === 1;
};
check(clap(0.1) && !clap(0.25), "a clap has to be near the beat");
{
  const s = { player: { x: 0, z: 0, yaw: 0, mode: "inside" }, interior: { id: "arena", x: 0, z: 0, yaw: 0, seat: -1 }, time: 22 * 60, stats: { fun: 0 } };
  const join = new m.EventJoin({ rules: { P: { arena: { id: "arena" } } }, toast() {}, wheels: { equipExtras: [] } }, {});
  let gave = 0;
  const off = m.registerAction({
    id: "social:give",
    priority: 648,
    where: "both",
    yields: true,
    label: () => "Give something to Friend",
    run: () => void gave++,
  });
  let wallMs = 0;
  Date.now = () => wallMs;
  while (!m.bandNow().playing || m.bandNow().t % 0.5 > 0.01) wallMs += 5;
  const keys = new m.ActionKeys([]);
  let now = 1000;
  for (let i = 0; i < 10; i++) m.promptFor("E", s, (now += 0.05));
  const shown = m.promptFor("E", s, now);
  check(/Clap along.*Hold E<\/b>: Give something/.test(shown), `beside a friend at a gig a tap claps and a hold gives (${shown})`);
  keys.press("E", s, now);
  wallMs += 120;
  keys.release("E", s);
  check(join.stats.onBeat === 1 && gave === 0, "a clap counts from when E went down, not from when it was let go");
  keys.press("E", s, (now += 1));
  keys.tick(s, now + 0.5);
  keys.release("E", s);
  check(gave === 1 && join.stats.claps === 1, "and holding E gives without a clap");
  Date.now = wall;
  off();
}
relaxed(true);
check(clap(0.25) && !clap(0.4), "and twice as near will do");
const gauge = (t) => {
  const car = Object.create(m.FrozenCar.prototype);
  Object.assign(car, { car: { x: 0, z: 0 }, clock: t, sparks: 0, sound() {}, at() {}, o: { say() {}, pay() {}, height: () => 0 } });
  return car.clampLast({ stats: { fun: 0 } }, car.car);
};
const onBolt = () => {
  let n = 0;
  for (let t = 0; t < 20; t += 0.01) if (gauge(t)) n++;
  let runs = 0;
  for (let t = 0.01; t < 20; t += 0.01) if (gauge(t) && !gauge(t - 0.01)) runs++;
  return n / runs;
};
const slowBolt = onBolt();
relaxed(false);
check(Math.abs(slowBolt / onBolt() - 2) < 0.2, "the frozen car's needle stays on the bolt twice as long");

const nothing = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : nothing), apply: () => false });
const keyboard = {};
const lift = { mode: "lift", fastForward: false };
const orders = [];
m.bindInput({
  run: { playing: true, state: { player: lift, brawl: null, interior: null, events: [] } },
  controls: Object.assign(keyboard, { down: () => false, armJump() {} }),
  choice: { isOpen: false },
  map: { isOpen: false },
  help: { isOpen: false },
  net: nothing,
  keys: nothing,
  promptFade: nothing,
  drive: nothing,
  commands: orders,
  host: { get: (id) => (id === "wheels" || id === "phone" ? { isOpen: false, onPress: () => false, onRelease() {} } : nothing), maybe: () => null },
});
const speedUp = () => {
  const seen = [];
  for (const type of ["onPress", "onRelease", "onPress", "onRelease"]) {
    keyboard[type]("Space", { shiftKey: false });
    for (const c of orders.splice(0)) if (c.type === "fastForward") lift.fastForward = c.on;
    seen.push(lift.fastForward);
  }
  lift.fastForward = false;
  return seen.join();
};
check(speedUp() === "true,false,true,false", "the lift hurries while Space is held");
m.setPrefs({ holdToggle: true });
check(speedUp() === "true,true,false,false", "or from one press to the next");
m.setPrefs({ holdToggle: false });

const ground = { features: { venues: [], lakes: [] }, heightAt: () => 0, collide: () => false };
const fighter = () => {
  const s = {
    time: 0,
    rng: 1,
    interior: null,
    events: [],
    stats: { energy: 100, intox: 0, fun: 0, warmth: 50, money: 0 },
    record: { crashes: 0 },
    player: { mode: "walk", x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, stumbleX: 0, stumbleZ: 0 },
  };
  const sent = [];
  const g = new m.BrawlGlue({ brawl: {}, bodies: [] }, ground, sent, () => s);
  const pass = (t) => {
    for (; t > 1e-9; t -= 0.02) {
      g.update(0.02);
      for (const c of sent.splice(0)) m.applyBrawlCommand(s, c.cmd, ground);
      m.stepBrawl(s, ground, 0.02);
    }
  };
  const hit = () => {
    const { slips = 0, blocks = 0 } = s.brawl ?? {};
    m.applyBrawlCommand(s, { a: "getHit", strength: 1, dx: 0, dz: 1, by: "person", text: "" }, ground);
    return s.brawl.slips > slips ? "slipped" : s.brawl.blocks > blocks ? "blocked" : "hurt";
  };
  return { g, s, pass, hit };
};
const guard = (held) => {
  const f = fighter();
  f.g.press("guard");
  f.pass(held);
  f.g.release("guard");
  f.pass(1);
  return f;
};
check(guard(0.5).hit() === "hurt", "arms go down with the key");
m.setPrefs({ holdToggle: true });
let up = guard(0.5);
check(up.g.guardKept && up.hit() === "blocked", "with key holds on Toggle they stay up");
up.g.press("guard");
up.g.release("guard");
up.pass(0.5);
check(!up.g.guarding && !up.s.brawl.swing && up.hit() === "hurt", "until the next press, which shoves nobody");
check(guard(0.1).s.brawl.sinceSwing < 9, "a tap still shoves");
up = guard(0.5);
up.s.player.mode = "drive";
up.pass(0.02);
check(!up.g.guarding, "nobody guards at the wheel");
up = guard(0.5);
const saved = m.deserialize(m.serialize({ ...up.s, version: 1 }));
for (let t = 0; t < 1; t += 0.02) m.stepBrawl(saved, ground, 0.02);
check(up.s.brawl.guard === 1 && saved.brawl.guard === 0, "a saved game starts with the arms down");
m.setPrefs({ holdToggle: false });
const dodge = (wait) => {
  const f = fighter();
  f.g.press("dodge");
  f.pass(wait);
  return f.hit();
};
const again = (wait) => {
  const f = fighter();
  f.g.press("dodge");
  f.pass(wait);
  f.g.press("dodge");
  f.pass(0.1);
  return !!f.s.brawl.dodge;
};
check(dodge(0.2) === "slipped" && dodge(0.5) === "hurt", "a dodge slips a blow for 0.3 s");
check(again(1) && !again(0.7), "and is ready again after 0.85 s");
relaxed(true);
check(dodge(0.5) === "slipped" && dodge(0.75) === "hurt", "with relaxed timing for 0.6 s");
check(again(1.9) && !again(1.5), "and the wait grows as much, so it covers no more of a fight");
const caught = () => {
  let open = 0;
  for (let t = 0.02; t < 1.2; t += 0.02) {
    const f = guard(0.5);
    f.g.press("dodge");
    f.pass(t);
    if (f.hit() === "hurt") open += 0.02;
  }
  return open;
};
m.setPrefs({ holdToggle: true });
const openLong = caught();
relaxed(false);
check(openLong <= caught() + 0.03, `behind a kept guard a longer dodge leaves the player open no longer (${openLong.toFixed(2)} s)`);
m.setPrefs({ holdToggle: false });

const windUp = () => {
  const c = {
    ...{ bodies: [], time: 0, dt: 0.02, hour: 20, px: 0, py: 0, pz: 0, pyaw: 0, pmode: "walk", say() {} },
    world: { collide: () => false, heightAt: () => 0, normalAt: (_x, _z, o) => o.set(0, 1, 0) },
  };
  const body = { x: 0, y: 0, z: 1, yaw: Math.PI, r: 0.3, h: 1.75, role: "local", kind: "person", drunk: 0 };
  const fight = { mode: "angry", t: 60, hp: 9, swing: 0, vx: 0, vz: 0, age: 0, after: null, engaged: true };
  body.fight = fight;
  c.bodies.push(body);
  const brawl = new m.Brawl();
  brawl.rng.next = () => 0.99;
  brawl.rng.chance = () => false;
  brawl["list"].push(body);
  const longest = [];
  for (let i = 0; i < 400; i++) {
    const was = fight.swing;
    brawl.update(c);
    if (was <= 0 && fight.swing > 0) longest.push(fight.swing);
  }
  return longest[0];
};
const quickBlow = windUp();
relaxed(true);
check(Math.abs(windUp() / quickBlow - 2) < 1e-6, `a villager winds up for ${(2 * quickBlow).toFixed(2)} s, not ${quickBlow.toFixed(2)}`);
relaxed(false);

const swim = (every, ease, seed) => {
  const f = fighter();
  const s = f.s;
  s.rng = seed;
  m.iceOf(s).swim = { x: 0, z: 0, level: 0, t: 0, grip: 0, lastSide: 0, attempts: 0, yaw: 0, holeId: 1, msgCd: 99 };
  let t = 0;
  for (; s.ice.swim; t += 0.02) m.stepIce(s, { forward: 0, right: Math.floor(t / every) % 2 ? 1 : -1, ease }, ground, 0.02);
  return { out: !s.ice.rescue, t };
};
const seeds = [1, 22, 333, 4444, 55555, 666666, 7777777];
check(!seeds.some((q) => swim(1, 1, q).out), "a swimmer who presses once a second is never out of the ice");
const climbs = seeds.map((q) => swim(1, 2, q));
check(
  climbs.every((c) => c.out),
  `with relaxed timing always, in ${Math.min(...climbs.map((c) => c.t)).toFixed(0)} to ${Math.max(...climbs.map((c) => c.t)).toFixed(0)} s`,
);
const fast = swim(0.3, 1, 1);
check(fast.out && fast.t < 28, "fast hands get out as before");
const none = { forward: 0, right: 0 };
const rescuedAfter = (ease) => {
  const { s } = fighter();
  m.iceOf(s).swim = { x: 0, z: 0, level: 0, t: 0, grip: 0, lastSide: 0, attempts: 0, yaw: 0, holeId: 1, msgCd: 99 };
  let t = 0;
  for (; s.ice.swim; t += 0.02) m.stepIce(s, { ...none, ease }, ground, 0.02);
  return Math.round(t);
};
check(rescuedAfter(1) === 28 && rescuedAfter(2) === 56, "and the fisherman comes later");
relaxed(true);
check(now().ease === 2, "the setting reaches the simulation with the keys");
relaxed(false);
check(now().ease === 1, "and is off otherwise");

process.exit(bad ? 1 : 0);
