import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { Rules, DERBY_HEAT, DERBY_LINEUP } from "./src/events/rules.ts";`,
      `export { slalomField, bigairField, raceOrder, REINDEER_ODDS } from "./src/events/schedule.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
    ].join("\n"),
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
installStorageStub();
const g = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const happening = (kind, start, end, id = `3:${kind}:0`) => ({ id, kind, title: kind, place: "", blurb: "", x: 0, z: 0, start, end, announce: -1 });
const rulesWith = (places, h) => {
  const rules = new g.Rules(places);
  rules.around = () => [h];
  return rules;
};
const texts = (s) => s.events.map((e) => e.text).join(" ");
const DAY3 = 2 * 1440;

{
  const gates = [{ x: 0, z: 50 }];
  const h = happening("slalom", 0, 1e9);
  const rules = rulesWith({ slalom: { gates, start: [0, 0], finish: [0, 100], path: { total: 105 } } }, h);
  const s = g.newState();
  const field = g.slalomField(h, 105);
  const race = (seconds) => {
    rules.state(s).run = { id: h.id, t: seconds, next: 1, missed: 0, still: 0 };
    Object.assign(s.player, { x: 0, z: 95, mode: "ski" });
    const before = s.stats.money;
    rules.tickSlalom(s, 0, []);
    return s.stats.money - before;
  };
  ok(race(field[1].t + 0.01) === 40, "slalom: third place pays its prize");
  ok(race(field[1].t + 0.01) === 0, "slalom: the same place again pays nothing");
  ok(race(field[0].t - 0.01) === 110, "slalom: a win after a third place pays up to the winner's prize");
  ok(race(field[0].t + 0.01) === 0 && race(1) === 0, "slalom: nothing is paid after the first prize");
}

{
  const h = happening("bigair", 0, 1e9);
  const rules = rulesWith({}, h);
  const s = g.newState();
  s.player.mode = "ski";
  const air = { id: h.id, phase: "air", tries: 1, t: 0, airT: 0, flip: 0, spin: 0, prevD: 0, best: 0, paid: false, last: null };
  const field = g.bigairField(h);
  const jump = (best) => {
    air.best = best;
    const before = s.stats.money;
    rules.scoreJump(s, h, air);
    return s.stats.money - before;
  };
  ok(jump(field[1].score - 0.25) === 50, "Big Air: third place pays its prize");
  ok(jump(field[0].score + 0.5) === 150, "Big Air: a win after a third place pays up to the winner's prize");
  ok(jump(field[0].score + 1) === 0, "Big Air: the winner is paid once");
}

{
  const h = happening("reindeer", DAY3 + 840, DAY3 + 900);
  const winner = g.raceOrder(h)[0];
  const later = (deer, now) => {
    const rules = rulesWith({ field: { stand: [0, 0] } }, h);
    const s = g.newState();
    s.time = now;
    rules.state(s).bet = { id: h.id, deer, amount: 20 };
    const before = s.stats.money;
    rules.settleMissedBet(s, now);
    const paid = s.stats.money - before;
    rules.settleMissedBet(s, now);
    return { paid, twice: s.stats.money - before !== paid, bet: rules.state(s).bet, text: texts(s) };
  };
  const won = later(winner, h.end + 60);
  ok(won.paid === 20 * g.REINDEER_ODDS[winner] && !won.twice && !won.bet, "a winning bet is paid once when the clock skips the race");
  const lost = later((winner + 1) % 6, h.end + 60);
  ok(lost.paid === 0 && !lost.bet && /reindeer feed/.test(lost.text), "a losing bet is settled when the clock skips the race");
  ok(later(winner, h.start + 5).bet !== null, "a bet waits while its race is still on");
}

{
  const loop = {
    total: 100,
    pts: [
      [0, 0],
      [0, 100],
    ],
    at: (_s, o = [0, 0, 0, 0]) => Object.assign(o, [500, 500, 0, 1]),
  };
  const h = happening("derby", DAY3, DAY3 + 90);
  const rules = rulesWith({ derby: { start: [0, 0], dir: [0, 1], loop, tent: [0, 0] } }, h);
  let clock = 10 * g.DERBY_HEAT + 50;
  rules.clock = () => clock;
  const s = g.newState();
  s.time = h.end - 1;
  s.player.mode = "walk";
  rules.actDerby(s, h, rules.state(s), []);
  const [gx, gz] = rules.derbyGrid(0);
  Object.assign(s.player, { x: gx, z: gz });
  s.time = h.end + 20;
  clock = 11 * g.DERBY_HEAT + g.DERBY_LINEUP + 1;
  rules.stepSled(s, 0.1);
  ok(!!rules.state(s).sled && rules.inHeat(s, h), "a heat signed up for in time is still run after the derby closes");
  clock = 12 * g.DERBY_HEAT;
  rules.stepSled(s, 0.1);
  ok(!rules.state(s).sled && /DNF/.test(texts(s)), "that heat still ends");
  const grids = [0, 1, 2].map((slot) => {
    rules.startSlot = slot;
    return rules.derbyGrid(0).join();
  });
  ok(new Set(grids).size === 3, "players in one heat start side by side");
}

if (bad) process.exit(1);
