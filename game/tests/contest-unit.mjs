import { build } from "esbuild";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { Rules, DERBY_HEAT, DERBY_LINEUP, derbyHeat, DERBY_LAPS, DERBY_CPS } from "./src/events/rules.ts";`,
      `export { slalomField, bigairField } from "./src/events/schedule.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { Contests } from "./src/events/contest.ts";`,
      `export { validContest } from "./src/events/contestWire.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
installBrowserStubs();
installStorageStub();
const g = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const LAG = 0.3;
const HEAT = 1000;
const START = HEAT * g.DERBY_HEAT + g.DERBY_LINEUP;
const loop = {
  total: 600,
  pts: [
    [0, 0],
    [0, 100],
  ],
  at: (_s, o = [0, 0, 0, 0]) => Object.assign(o, [500, 500, 0, 1]),
};
const places = {
  derby: { start: [0, 0], dir: [0, 1], loop, tent: [0, 0] },
  slalom: { gates: [{ x: 0, z: 50 }], start: [0, 0], finish: [0, 100], path: { total: 105 } },
};

class World {
  clock = START;
  wire = [];
  players = [];
  constructor(kind, n) {
    const h = { id: `3:${kind}:0`, kind, title: kind, place: "", blurb: "", x: 0, z: 0, start: 0, end: 1e9, announce: -1 };
    this.h = h;
    for (let i = 1; i <= n; i++) this.enter(i);
  }
  enter(id, nick = `P${id}`) {
    const rules = new g.Rules(places);
    rules.around = () => [this.h];
    rules.plan = () => [this.h];
    rules.clock = () => this.clock;
    const p = { id, nick, rules, s: g.newState(), on: true, old: false, sent: [] };
    p.link = {
      send: (op, data) => {
        p.sent.push([op, ...data]);
        for (const q of this.players) if (q !== p) this.wire.push({ at: this.clock + LAG, to: q, from: p.id, nick: p.nick, op, data });
        return true;
      },
      selfId: () => p.id,
      online: () => p.on,
      here: (o) => this.players.some((q) => q.on && q.id === o),
      known: (c) => rules.knownContest(p.s.time, c),
    };
    p.c = new g.Contests(p.link, () => 0.5);
    rules.friends = p.c;
    this.players.push(p);
    p.c.welcome(false);
    return p;
  }
  run(seconds, each) {
    for (let t = 0; t < seconds; t += 0.05) {
      this.clock += 0.05;
      each?.();
      const due = this.wire.filter((m) => m.at <= this.clock);
      this.wire = this.wire.filter((m) => m.at > this.clock);
      for (const m of due) if (m.to.on && !m.to.old) m.to.c.receive(m.from, m.nick, m.op, m.data, this.clock * 1000);
      for (const p of this.players) {
        if (!p.on) continue;
        if (p.rules.state(p.s).heat) p.rules.settleHeat(p.s, p.rules.state(p.s).heat);
        p.rules.tickSlalom(p.s, 0.05, []);
        p.rules.shareRace(p.s);
        p.c.tick(0.05);
      }
    }
  }
  back(p, id) {
    p.id = id;
    p.c.welcome(false);
  }
  lineUp(p, next = 0) {
    p.rules.state(p.s).sled = { id: this.h.id, heat: HEAT, next, missed: 0, t: 0, done: false, doneT: 0, place: 0 };
  }
  finish(p, time) {
    const hs = p.rules.state(p.s);
    Object.assign(hs.sled, { done: true, t: time });
    p.c.finish(`derby:${HEAT}`, Math.round(time * 100));
    hs.heat = { h: this.h, heat: HEAT, time, missed: 0 };
  }
  slalom(p, time) {
    p.rules.state(p.s).run = { id: this.h.id, t: time, next: 1, missed: 0, still: 0 };
    Object.assign(p.s.player, { x: 0, z: 95, mode: "ski" });
  }
}
const texts = (p) => p.s.events.map((e) => e.text).join(" ");
const place = (p) => p.rules.state(p.s).sled.place;
const best = Math.min(...g.derbyHeat(HEAT, loop.total).map((n) => n.T));

{
  const w = new World("derby", 3);
  const [a, b, c] = w.players;
  const before = w.players.map((p) => p.s.stats.money);
  for (const p of w.players) w.lineUp(p);
  w.run(2);
  ok(a.rules.friendsIn(HEAT) === 2, "derby: friends in the heat are counted");
  b.rules.state(b.s).sled.next = 3;
  w.run(1);
  ok(a.rules.friendsAhead(HEAT) === 1 && b.rules.friendsAhead(HEAT) === 0, "derby: a friend past more markers is ahead");
  w.clock = START + best - 2;
  w.finish(b, best - 2);
  w.run(0.1);
  w.finish(a, best - 1.9);
  w.run(0.1);
  ok(place(a) === 0 && place(b) === 0, "derby: nobody is told a place before the news can have come");
  w.run(3);
  ok(place(b) === 1 && place(a) === 2, "derby: two friends within a tenth of a second get different places");
  ok(b.s.stats.money - before[1] === 80 && a.s.stats.money === before[0], "derby: only the winner is paid, once");
  ok(texts(a).includes("Winner: P2") && texts(a).includes("place 2/6"), "derby: the loser reads the friend's name as the winner");
  w.finish(c, best + 30);
  w.run(3);
  ok(place(c) >= 3, "derby: a later friend comes after both");
}

{
  const w = new World("derby", 2);
  const [a, b] = w.players;
  for (const p of w.players) w.lineUp(p);
  w.run(4);
  b.on = false;
  w.clock = START + best - 1;
  w.finish(a, best - 1);
  w.run(0.2);
  ok(place(a) === 1 && texts(a).includes("place 1/4"), "derby: a friend who left mid-heat does not count and nobody waits for them");
}

{
  const w = new World("derby", 2);
  const [a, b] = w.players;
  for (const p of w.players) w.lineUp(p);
  w.run(2);
  b.rules.state(b.s).sled = null;
  w.run(1);
  ok(a.rules.friendsIn(HEAT) === 0, "derby: a friend who let go of the reins does not count");
}

{
  const w = new World("derby", 2);
  const [a, b] = w.players;
  for (const p of w.players) w.lineUp(p);
  w.run(2);
  w.clock = START + best - 1;
  w.finish(a, best - 1);
  w.finish(b, best - 1);
  w.run(3);
  ok(place(a) === 1 && place(b) === 2, "derby: equal times go by player id on both screens");
}

{
  const w = new World("slalom", 2);
  const [a, b] = w.players;
  const t = g.slalomField(w.h, 105)[0].t;
  const before = w.players.map((p) => p.s.stats.money);
  for (const p of w.players) p.rules.state(p.s).run = { id: w.h.id, t: 0, next: 0, missed: 0, still: 0 };
  for (const p of w.players) Object.assign(p.s.player, { x: 0, z: 0, mode: "ski" });
  w.run(1);
  w.slalom(a, t - 1);
  w.slalom(b, t - 0.9);
  w.run(3);
  ok(texts(a).includes("place 1/") && texts(b).includes("place 2/"), "slalom: two friends who finish together get different places");
  ok(a.s.stats.money - before[0] === 150 && b.s.stats.money - before[1] === 80, "slalom: only one of them is paid as the winner");
  a.s.events.length = b.s.events.length = 0;
  a.rules.slalomResults(a.s, w.h);
  b.rules.slalomResults(b.s, w.h);
  ok(/1\. YOU .* 2\. P2/.test(texts(a)) && /1\. P1 .* 2\. YOU/.test(texts(b)), "slalom: both read the same final standings");

  const c = w.enter(3);
  w.run(6);
  ok(c.c.results(w.h.id).length === 2, "a newcomer hears the results so far");
  a.on = false;
  w.run(1);
  a.id = 9;
  a.on = true;
  a.c.welcome(false);
  w.run(6);
  ok(c.c.results(w.h.id).length === 2 && a.c.results(w.h.id).length === 1, "a player back under a new id counts once");
}

{
  const w = new World("bigair", 2);
  const [a, b] = w.players;
  a.c.finish(w.h.id, 290);
  b.c.finish(w.h.id, 280);
  w.run(3);
  ok(a.c.better(w.h.id, 290, true) === 0 && b.c.better(w.h.id, 280, true) === 1, "Big Air: the higher score wins");
  ok(
    b.rules.bigairScores(w.h).some((f) => f.name === "P1" && f.score === 29),
    "Big Air: a friend's score is on the board",
  );
}

{
  const w = new World("derby", 2);
  const [a, b] = w.players;
  b.old = true;
  b.c.tick = () => {};
  for (const p of w.players) w.lineUp(p);
  w.run(4);
  w.finish(a, best - 1);
  w.run(0.1);
  ok(place(a) === 1, "a friend on the previous version changes nothing");
  w.run(20);
  ok(a.sent.length < 6, "nothing is repeated while nothing happens");
}

{
  const w = new World("derby", 3);
  const [a, b, c] = w.players;
  for (const p of w.players) w.lineUp(p);
  w.run(2);
  w.clock = START + best - 6;
  w.finish(c, best - 6);
  a.on = false;
  w.run(3);
  a.on = true;
  w.back(a, 1);
  w.clock = START + best - 2.5;
  w.finish(a, best - 2.5);
  w.run(4);
  ok(place(c) === 1 && place(a) === 2, "derby: a player back from a lost connection hears who has won before being told a place");
  ok(a.rules.friendsIn(HEAT) === 2, "derby: and who is still racing");

  b.on = false;
  b.rules.state(b.s).sled = null;
  w.run(1);
  b.on = true;
  b.c.welcome(true);
  w.run(4);
  ok(a.rules.friendsIn(HEAT) === 1, "derby: giving up during a lost connection is told afterwards");
}

{
  const w = new World("derby", 1);
  const [a] = w.players;
  w.run(5);
  const cp = [40, 60];
  a.rules.derbyCp = () => cp;
  a.rules.sledIn = { f: 0, r: 0 };
  a.rules.offCourse = () => 0;
  a.rules.wy = () => 0;
  w.lineUp(a, g.DERBY_LAPS * g.DERBY_CPS - 1);
  Object.assign(a.rules.state(a.s).sled, { x: 40, z: 60, yaw: 0, vx: 0, vz: 0, stam: 100, stop: 0 });
  const before = a.s.stats.money;
  w.clock = START + best - 1;
  a.rules.stepSled(a.s, 0.05);
  ok(place(a) === 1 && a.s.stats.money - before === 80 && texts(a).includes("place 1/4"), "derby: alone, the sled's finish is judged and paid at once");
}

{
  const w = new World("slalom", 2);
  const [a, b] = w.players;
  const t = g.slalomField(w.h, 105)[0].t;
  const skis = (p) => {
    p.rules.state(p.s).run = { id: w.h.id, t: 0, next: 0, missed: 0, still: 0 };
    Object.assign(p.s.player, { x: 0, z: 0, mode: "ski" });
  };
  w.run(4);
  skis(a);
  skis(b);
  w.run(1);
  const before = a.s.stats.money;
  w.slalom(a, t - 1);
  w.run(0.1);
  a.on = false;
  a.rules.around = () => [];
  a.rules.plan = () => [];
  for (let i = 0; i < 300; i++) a.rules.tickSlalom(a.s, 0.05, []), a.c.tick(0.05);
  ok(a.s.stats.money - before === 150, "slalom: a prize is still paid when the connection drops at the finish");

  w.slalom(b, t - 2);
  w.run(3);
  skis(b);
  w.run(1);
  w.enter(3);
  w.run(4);
  const c = w.players[2];
  ok(c.c.waiting(w.h.id) && c.c.results(w.h.id).length === 1, "a newcomer hears a result and that its skier is on the way again");
  b.nick = "Renamed";
  skis(b);
  b.c.race("", 0, 0);
  w.run(3);
  ok(c.c.results(w.h.id).length === 1 && c.c.results(w.h.id)[0].name === "Renamed", "a rename keeps the result");

  const d = w.enter(4);
  d.rules.state(d.s).best = { id: w.h.id, t: t - 3, paid: true };
  d.rules.recallBest(d.s);
  d.c.welcome(false);
  w.run(4);
  ok(c.c.results(w.h.id).length === 2, "a result from the save is told after a reload");
}

{
  const w = new World("derby", 2);
  const [a, b] = w.players;
  for (const p of w.players) w.lineUp(p);
  w.run(4);
  w.clock = START + best - 2;
  a.on = false;
  w.finish(a, best - 1.5);
  a.rules.settleHeat(a.s, a.rules.state(a.s).heat);
  ok(place(a) === 0, "derby: no place is given in the moment the connection drops");
  a.rules.state(a.s).sled = null;
  const c = w.enter(5, "P1b");
  c.s = a.s;
  c.rules.recallBest(c.s);
  c.c.welcome(false);
  w.run(4);
  ok(b.rules.friends.better(`derby:${HEAT}`, Math.round((best - 1) * 100)) === 1, "derby: a time that waits for its place is told after a reload");
}

ok(
  !["derby:x", "derby:01000", "3:storm:0", "<b>", "derby:1:2"].some((c) => g.validContest("leave", [c])) && g.validContest("leave", ["derby:1000"]),
  "only contests are accepted",
);
ok(!g.validContest("done", ["derby:1000", 1]) && !g.validContest("done", ["3:bigair:0", 301]), "impossible results are not accepted");
process.exit(bad ? 1 : 0);
