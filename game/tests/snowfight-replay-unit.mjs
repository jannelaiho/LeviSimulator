import { build } from "./helpers/build.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents:
      'export * from "./src/snowball/fight.ts"; export { Forts } from "./src/snowball/forts.ts"; export { FightSync } from "./src/snowball/history.ts";',
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
installBrowserStubs();
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0, collide: () => false, pisteAt: () => null, isOnRoad: () => false, features: { lifts: [] } };
const places = { square: [0, 0], sculptures: [], santa: [500, 500], hotels: [], torch: { base: [300, 300] } };
const START = 1_700_000_000_000;
let now = START;
const newFight = (watched) => {
  const thrown = [];
  const fight = new M.Fight({
    world,
    places,
    forts: {},
    npcs: { say: noop },
    now: () => now,
    selfId: () => 1,
    online: () => true,
    nick: String,
    send: () => true,
    npcThrow: (_m, slot, ...a) => thrown.push([slot, a[6]]),
    me: () => null,
    near: () => true,
    other: () => null,
    say: noop,
    watched,
  });
  fight.thrown = thrown;
  return fight;
};
const KEY = START + 10_000;
const matchOf = (f, seed) => f.ensure(0, KEY, seed, M.ROUNDS, M.ROUND_S, true);
const state = (m, t) =>
  JSON.stringify({ score: m.score, hits: [...m.hits].sort(), flag: m.flag, out: [...m.out].filter(([, u]) => u > t).sort(), from: [...m.outFrom].sort() });

let same = 0;
let compared = 0;
let scored = 0;
for (let seed = 1; seed <= 12; seed++) {
  now = START;
  let dice = seed;
  const roll = (n) => (dice = (dice * 1103515245 + 12345) % 2147483648) % n;
  const live = newFight();
  const m = matchOf(live, seed);
  const notes = [];
  const tell = (kind, what) => {
    notes.push([kind, what]);
    live[kind](m, { ...what });
  };
  for (let step = 0; step < 2700; step++) {
    now += 50;
    if (step === 100) tell("enter", { id: 1, team: 0, t: now });
    if (step === 160) tell("enter", { id: 2, team: 1, t: now });
    if (step === 1500) tell("enter", { id: 2, team: -1, t: now });
    if (step > 220 && roll(60) === 0) {
      const late = now - roll(900);
      const id = 1 + roll(2);
      const kind = roll(9);
      if (kind < 3) tell("note", { t: late, k: "hitP", victim: id, by: 0, slot: roll(12), head: false });
      else if (kind < 5) tell("note", { t: late, k: ["grab", "cap", "drop"][roll(3)], who: id, team: 2 - id });
      else tell("note", { t: late, k: "hitN", slot: roll(12), by: id, head: false });
    }
    live.update(0.05);
    if (step % 90) continue;
    live.replay(m, now);
    const fresh = newFight();
    const again = matchOf(fresh, seed);
    for (const [kind, what] of notes) fresh[kind](again, { ...what });
    fresh.replay(again, now);
    compared++;
    if (state(m, now) === state(again, now)) same++;
    scored = Math.max(scored, m.score[0] + m.score[1]);
  }
}
ok(same === compared && scored > 20, `a match that goes on stands as one worked out from its start (${same} of ${compared}, up to ${scored} points)`);

{
  now = START;
  const f = newFight();
  const m = matchOf(f, 5);
  now = KEY + 40_000;
  f.replay(m, now);
  const later = state(m, now);
  now = KEY + 20_000;
  f.replay(m, now);
  const g = newFight();
  const n = matchOf(g, 5);
  g.replay(n, now);
  ok(state(m, now) === state(n, now) && state(m, now) !== later, "a clock set back takes the score back with it");
}

const goOn = (told, until, seed = 5) => {
  now = START;
  const f = newFight();
  const m = matchOf(f, seed);
  const seen = [];
  while (now < until) {
    now += 50;
    for (const [kind, what] of told) if (what.t > now - 50 && what.t <= now) f[kind](m, { ...what });
    f.update(0.05);
    seen.push([...m.flag]);
  }
  f.replay(m, now);
  const g = newFight();
  const n = matchOf(g, seed);
  for (const [kind, what] of told) g[kind](n, { ...what });
  g.replay(n, now);
  return { m, seen, same: state(m, now) === state(n, now) };
};

{
  const end = KEY + M.ROUND_S * 1000;
  const told = [
    ["enter", { id: 1, team: 0, t: KEY - 2000 }],
    ["note", { t: end - 1500, k: "grab", who: 1, team: 1 }],
  ];
  const { m, seen, same: alike } = goOn(told, end + 3000);
  ok(seen.some((f) => f.includes(1)) && !m.flag.includes(1) && alike, "a flag still carried when the round ends goes back, with nothing noted after it");
}

for (const [how, team] of [
  ["left the fight", -1],
  ["left the room", M.GONE],
]) {
  const told = [
    ["enter", { id: 1, team: 0, t: KEY - 2000 }],
    ["enter", { id: 1, team, t: KEY + 5000 }],
    ["enter", { id: 1, team: 0, t: KEY + 8000 }],
    ["note", { t: KEY + 12_000, k: "grab", who: 1, team: 1 }],
  ];
  const { m, same: alike } = goOn(told, KEY + 15_000);
  ok(m.flag.includes(1) && alike, `whoever ${how} and came back keeps the flag they took since`);
}

{
  now = KEY + 20_000;
  const f = newFight();
  const m = matchOf(f, 5);
  f.enter(m, { id: 7, team: 0, t: KEY - 2000 });
  f.note(m, { t: KEY + 3000, k: "hitN", slot: 8, by: 7, head: false });
  f.replay(m, now);
  const had = state(m, now);
  const sync = Object.assign(Object.create(M.FightSync.prototype), {
    o: { fight: f, selfId: () => 1, now: () => now },
    streams: new Map(),
    saw: new Set(),
    whole: new Set(),
    asks: 0,
    resumed: false,
    since: Number.POSITIVE_INFINITY,
  });
  sync.finish(m, { count: 0, whole: true, roster: [], log: [] }, 0);
  f.replay(m, now);
  const g = newFight();
  const n = matchOf(g, 5);
  g.replay(n, now);
  ok(state(m, now) === state(n, now) && had !== state(m, now), "a history with nothing in it takes back what only I had");
}

{
  now = START;
  let near = false;
  const far = newFight(() => near);
  const close = newFight(() => true);
  const a = matchOf(far, 9);
  const b = matchOf(close, 9);
  const go = (seconds) => {
    for (let i = 0; i < seconds * 20; i++) {
      now += 50;
      far.update(0.05);
      close.update(0.05);
    }
  };
  go(30);
  ok(far.thrown.length === 0 && close.thrown.length > 10, `nobody near: no snowballs in the air (${close.thrown.length} for somebody near)`);
  ok(state(a, now) === state(b, now) && a.score[0] + a.score[1] > 0, "and the score is the same");
  near = true;
  const before = close.thrown.length;
  go(20);
  const late = far.thrown.filter(([, t]) => close.thrown.slice(before).some(([, u]) => u === t)).length;
  ok(late === close.thrown.length - before && late > 5, "whoever walks up sees every throw from then on");
}

{
  const added = [];
  const forts = new M.Forts({ add: (...o) => added.push(...o) }, world);
  const [blocks, chunks] = added.map((o) => o);
  const uploads = () => blocks.instanceMatrix.version + chunks.instanceMatrix.version;
  const frames = (n, x = 0) => {
    const was = uploads();
    for (let i = 0; i < n; i++) forts.update(1 / 60, x, 0);
    return uploads() - was;
  };
  forts.build({ x: 0, z: 0, ax: 1, az: 0 });
  ok(frames(1) === 1 && blocks.count === forts.blocks.length, "a new fort is sent once");
  ok(frames(100) === 0, "a fort that stands still is not sent again");
  const whole = blocks.count;
  forts.damage(0, 5, 1, 0);
  ok(frames(10) === 20 && blocks.count < whole && chunks.count > 0, "falling blocks are sent in every frame");
  frames(60 * 25);
  ok(frames(100) === 0 && chunks.count > 0, "until they lie still");
  frames(1, 1000);
  ok(!blocks.visible && !chunks.visible, "it is not drawn from far away");
  frames(1);
  ok(blocks.visible && chunks.visible, "and is there again on the way back");
  forts.rebuild();
  frames(1);
  ok(blocks.count === whole && !chunks.visible, "a new round stands it up whole");
  forts.sinkAway();
  ok(frames(30) === 30, "it sinks away in every frame");
  frames(60 * 4);
  ok(!blocks.visible && forts.active === null, "until it is gone");
}

process.exit(bad ? 1 : 0);
