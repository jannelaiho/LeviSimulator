import { build } from "esbuild";
import { flatSource } from "./flat-source.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld, ROOT } from "./helpers/world.mjs";

installBrowserStubs();
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
const W = await bundleWorld();
const out = await build({
  stdin: {
    contents: `
export * from "./src/reindeerbolt/sim.ts";
export { BOLT_FROM, BOLT_TO, boltSpot, CutWatch, FieldFrame, RACE_HOUR } from "./src/reindeerbolt/field.ts";
export * from "./src/reindeerbolt/proto.ts";
export * from "./src/reindeerbolt/share.ts";
export { BoltLink } from "./src/reindeerbolt/link.ts";
export { Herd, ME } from "./src/reindeerbolt/herd.ts";
export { validQuest } from "./src/net/protocol.ts";
export { BoltGlue, HANDLER, POST } from "./src/reindeerbolt/reindeerbolt.feature.ts";
export { dayPlan, seedDay } from "./src/events/schedule.ts";
export { livePos, RACE_BETS, RACE_END, Rules } from "./src/events/rules.ts";
export { doneEncounters } from "./src/events/done.ts";
export { realSecs } from "./src/huskyrun/sim.ts";
export { Vector3 } from "three";
`,
    resolveDir: ROOT,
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
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const { HOME, GROUND } = M;
const DT = 1 / 30;
const WINDOW = M.realSecs(M.BOLT_TO - M.BOLT_FROM);
const homeOf = (o) => Math.hypot(o.s - HOME.s, o.l - HOME.l);

const { world, places: P } = buildWorld(W);
const f = new M.FieldFrame(P.field);
const back = [f.s(f.x(37, 24), f.z(37, 24)), f.l(f.x(37, 24), f.z(37, 24))];
ok(Math.abs(back[0] - 37) < 1e-6 && Math.abs(back[1] - 24) < 1e-6, "field coordinates turn into world ones and back");
const step = [f.x(1, 0) - f.x(0, 0), f.z(1, 0) - f.z(0, 0)];
ok(Math.abs(-Math.sin(f.yaw(0)) - step[0]) < 1e-6 && Math.abs(-Math.cos(f.yaw(0)) - step[1]) < 1e-6, "heading 0 faces up the course");
const side = [f.x(0, 1) - f.x(0, 0), f.z(0, 1) - f.z(0, 0)];
ok(Math.abs(-Math.sin(f.yaw(Math.PI / 2)) - side[0]) < 1e-6 && Math.abs(-Math.cos(f.yaw(Math.PI / 2)) - side[1]) < 1e-6, "a quarter turn faces across it");
ok(GROUND.l0 > 15 && f.l(P.field.stand[0], P.field.stand[1]) > 0, "the deer's ground is on the betting stand's side, outside the crowd");
let blocked = 0;
for (let s = GROUND.s0; s <= GROUND.s1; s += 2)
  for (let l = GROUND.l0; l <= GROUND.l1; l += 2) {
    const x = f.x(s, l),
      z = f.z(s, l);
    if (world.collide(new M.Vector3(x, world.heightAt(x, z), z), 0.8) || world.isOnRoad(x, z) || world.pisteAt(x, z)) blocked++;
  }
ok(blocked < 12, `the ground it runs on is clear of roads, pistes and nearly all obstacles (${blocked} spots)`);

let races = 0,
  bolts = 0,
  stray = 0,
  timed = true;
for (let day = 1; day <= 200; day++) {
  const plan = M.dayPlan(day, P);
  const race = plan.find((h) => h.kind === "reindeer");
  const mine = plan.filter((h) => h.kind === "bolt");
  if (race) races++;
  bolts += mine.length;
  if (mine.length && !race) stray++;
  for (const h of mine)
    if (Math.abs(h.start - race.start - M.BOLT_FROM) > 1e-6 || Math.abs(h.end - race.start - M.BOLT_TO) > 1e-6 || h.announce >= 0) timed = false;
}
ok(stray === 0 && bolts > races * 0.35 && bolts < races * 0.65, `about half of the races have a bolt, and only races (${bolts} of ${races})`);
ok(timed && M.BOLT_FROM < M.RACE_BETS && M.BOLT_TO === M.RACE_END, "it starts unannounced while bets are open and ends with the race result");

const b = M.newBolter();
let inside = true,
  cameHome = false,
  farthest = 0;
for (let t = 0; t < WINDOW; t += DT) {
  if (M.stepBolter(b, DT, null, 0)) cameHome = true;
  farthest = Math.max(farthest, homeOf(b));
  if (b.s < GROUND.s0 || b.s > GROUND.s1 || b.l < GROUND.l0 || b.l > GROUND.l1) inside = false;
}
ok(!cameHome && farthest > 45, `left alone it runs well off and is not caught (${farthest.toFixed(0)} m)`);
ok(inside, "it stays on its ground");
const a1 = M.newBolter(),
  a2 = M.newBolter();
M.runAlone(a1, 30);
M.runAlone(a2, 30);
ok(a1.s === a2.s && a1.l === a2.l && homeOf(a1) > 20, "whoever turns up halfway finds it in the same place");

/** A person who starts at the betting stand. `aim` says where to go; `speed` how fast. */
const chase = (plan, limit = WINDOW) => {
  const d = M.newBolter();
  const me = { s: -6, l: 16, loud: false };
  let last = -1,
    closing = 0;
  for (let t = 0; t < limit; t += DT) {
    const { s, l, v } = plan(d, me, t);
    const dist = Math.hypot(s - me.s, l - me.l);
    const go = Math.min(dist, v * DT);
    if (dist > 1e-6) {
      me.s += ((s - me.s) / dist) * go;
      me.l += ((l - me.l) / dist) * go;
    }
    const near = Math.hypot(d.s - me.s, d.l - me.l);
    if (last >= 0) closing += ((last - near) / DT - closing) * Math.min(1, DT * 5);
    last = near;
    if (M.stepBolter(d, DT, me, closing)) return { t, panics: d.panics };
  }
  return null;
};
const herd = (d, me) => {
  const away = homeOf(d) || 1;
  const bs = d.s + ((d.s - HOME.s) / away) * 9,
    bl = d.l + ((d.l - HOME.l) / away) * 9;
  const between = homeOf(me) < away;
  const wide = between ? (me.l > d.l ? 16 : -16) : 0;
  const near = Math.hypot(d.s - me.s, d.l - me.l);
  return { s: bs, l: bl + wide, v: near < 7 ? 2 : near < 14 ? 3.8 : 4.6 };
};
const calm = chase(herd);
ok(!!calm, `walking round behind it and driving it home works in time${calm ? ` (${calm.t.toFixed(0)} s of ${WINDOW}, ${calm.panics} scares)` : ""}`);
const rush = chase((d) => ({ s: d.s, l: d.l, v: 4.6 }));
ok(!rush, `running straight at it does not work${rush ? ` (${rush.t.toFixed(0)} s)` : ""}`);
ok(!chase((_d, me) => ({ s: me.s, l: me.l, v: 0 })), "standing at the betting stand does not work");
ok(!chase(() => ({ ...HOME, v: 4.6 })), "waiting beside the handler does not work");

const scared = (loud, gap) => {
  const d = M.newBolter();
  d.s = 60;
  d.l = 34;
  d.age = 30;
  M.stepBolter(d, DT, { s: 60 + gap, l: 34, loud }, 0);
  return d.mood;
};
ok(scared(false, 12) === "driven" && scared(false, 4) === "panic" && scared(false, 14) === "loose", "it moves off from 13 m and panics at 5 m");
ok(scared(true, 15) === "panic", "an engine scares it from further away");

ok(M.catchPay(WINDOW, WINDOW, 0) === M.PAY_MAX && M.catchPay(0, WINDOW, 9) === M.PAY_MIN, "the pay runs from its lowest to its highest");
ok(M.catchPay(40, WINDOW, 0) > M.catchPay(10, WINDOW, 0) && M.catchPay(40, WINDOW, 0) > M.catchPay(40, WINDOW, 2), "sooner and calmer pays more");

const h = { id: "9:bolt", kind: "bolt", x: 1, z: 2, start: 1000, end: 1037 };
const g = new M.BoltGlue();
ok(
  g.pick([h], 930) === null && g.pick([h], 950) === h && g.pick([h], 1054) === h && g.pick([h], 1056) === null,
  "the pair is there from the set-up until the race packs up",
);
g.update(h, 990, DT, null);
ok(g.stage === "tied", "it stands with its handler before the bolt");
g.update(h, 1000.1, DT, null);
ok(g.stage === "loose", "then it is off");
for (let now = 1000.1; now < 1037; now += DT / 2) g.update(h, now, DT, null);
for (let now = 1037; now < 1055; now += DT / 2) if (g.update(h, now, DT, null)) bad++;
ok(g.stage === "held" && !M.doneEncounters.has(h.id), "nobody caught it: it goes home by itself, unpaid");

const late = new M.BoltGlue();
late.update(h, 1010, 0, null);
ok(late.stage === "loose" && homeOf(late.deer) > 20, "arriving in the middle finds it already out on the field");
late.deer.s = HOME.s + 5;
late.deer.l = HOME.l + 2;
let paid = 0;
for (let now = 1010; now < 1030; now += DT / 2) paid += late.update(h, now, DT, null);
ok(paid >= M.PAY_MIN && paid <= M.PAY_MAX && late.stage === "held", `it is paid once when it comes in (€${paid})`);
ok(M.doneEncounters.has(h.id), "its beacon goes once it is caught");
const again = new M.BoltGlue();
again.update(h, 1012, DT, null);
ok(again.stage === "held", "after a reload it is still caught");
const early = new M.BoltGlue();
early.update(h, 990, DT, null);
early.update(h, 1000.1, DT, null);
ok(early.stage === "held", "once caught it does not bolt again when the same day comes round");
let closest = Infinity,
  settled = true;
for (const [i, across] of [-2, -1.2, -0.4, 0.2, 1, 2].entries()) {
  const past = new M.BoltGlue();
  const q = { ...h, id: `${20 + i}:bolt` };
  past.update(q, 1010, 0, null);
  past.deer.l = HOME.l + across;
  past.deer.s = HOME.s - Math.sqrt(3.5 ** 2 - across ** 2);
  for (let now = 1010; now < 1022; now += DT / 2) {
    past.update(q, now, DT, null);
    for (const o of [M.HANDLER, M.POST]) closest = Math.min(closest, Math.hypot(past.deer.s - o.s, past.deer.l - o.l));
  }
  if (homeOf(past.deer) > 0.3) settled = false;
}
ok(closest > 0.7 && settled, `caught behind the handler, it walks round them and the post to its place (${closest.toFixed(1)} m clear)`);

M.boltSpot.start = 5;
M.boltSpot.x = 50;
M.boltSpot.z = 60;
const spot = (start) =>
  M.livePos(P, { ...h, start }, 0)
    .slice(0, 2)
    .join();
ok(spot(5) === "50,60" && spot(6) === "1,2", "the beacon follows the live deer, on its own day only");

{
  const deer = { ...M.newBolter(), s: 61.23, l: 30.5, dir: -1.2, v: 4.31, loop: 9.4, panics: 3, panicT: 1.27, jink: -1 };
  const sent = M.encodeDeer(624288, 4512, deer);
  const got = M.newBolter();
  ok(
    M.validBolt("prog", sent) && String(M.validQuest("prog", M.BOLT_QID, sent).data) === String(sent),
    "the deer's place passes an old and a new server unchanged",
  );
  M.decodeDeer(sent, got);
  const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  ok(
    Math.hypot(got.s - deer.s, got.l - deer.l) < 0.02 &&
      turn(got.dir, deer.dir) < 0.002 &&
      turn(got.loop, deer.loop) < 0.002 &&
      Math.abs(got.v - deer.v) < 0.02 &&
      Math.abs(got.panicT - deer.panicT) < 0.02 &&
      got.panics === 3 &&
      got.jink === -1 &&
      Math.abs(got.age - 45.12) < 0.01,
    "and says where it is, how it runs and how scared it is",
  );
  ok(M.validBolt("done", [624288, 4512, 7, 2]) && M.validBolt("done", [0, 0, 0, 0]), "a catch is relayed");
  ok(
    ![
      ["open", sent],
      ["done", sent],
      ["toString", sent],
      ["prog", sent.slice(0, 7)],
      ["prog", sent.with(2, 1e7)],
      ["prog", sent.with(3, 0.5)],
      ["prog", sent.with(5, -1)],
      ["prog", sent.with(1, "9")],
      ["done", [1e7, 1, 1, 0]],
      ["done", [1, 360_001, 1, 0]],
      ["done", [1, 1, -1, 0]],
      ["done", [1, 1, 1, 100]],
      ["done", [1, 1, 1]],
    ].some(([op, d]) => M.validBolt(op, d)),
    "other messages, wrong lengths and numbers out of range are refused",
  );
  ok(/\w+\.qid===BOLT_QID&&!validBolt\(\w+\.op,\w+\.data\)\)return/.test(flatSource(new URL("../worker/room.ts", import.meta.url))), "the room checks them");
}

{
  const k = new M.Keeper();
  let first = -1;
  for (let t = 0; t < 4; t += 0.1) if (k.tick(t, 7, true) && first < 0) first = t;
  ok(k.id === 7 && first >= M.LISTEN_SECS - 0.01, "a player by the field first listens, then becomes the keeper");
  ok(!k.hear(4, 7, 9) && k.id === 7 && k.tick(4.01, 7, true), "a keeper answers a higher id at once and stays keeper");
  ok(k.hear(4.1, 7, 3) && k.id === 3 && !k.tick(4.2, 7, true), "and gives way to a lower one");
  ok(!k.hear(4.3, 7, 5) && k.id === 3, "with two speaking, the lower id counts");
  for (let t = 4.3; t < 7; t += 0.1) k.tick(t, 7, true);
  ok(k.id === 3, "a keeper who misses a word or two is still the keeper");
  for (let t = 7; t < 7.4; t += 0.1) k.tick(t, 7, true);
  ok(k.id === 7, "one who falls silent is replaced");
  k.tick(7.5, 7, false);
  ok(k.id === 0 && !k.tick(7.6, 7, true), "opening the map or leaving gives it up, and coming back listens again");
  for (let t = 7.6; t < 11; t += 0.1) k.tick(t, 7, true);
  ok(k.id === 7 && !k.tick(30, 7, true) && k.id === 0, "so does a tab that was asleep");
}

{
  const herdOf = (people, b) => {
    const herd = new M.Herd();
    for (const [id, s, l, loud] of people) herd.put(id, s, l, !!loud);
    return [herd, herd.pick(b, DT)];
  };
  const b = { ...M.newBolter(), s: 60, l: 32 };
  const [, one] = herdOf([[4, 68, 35]], b);
  ok(Math.hypot(one.s - 68, one.l - 35) < 1e-6, "one person counts as they stand");
  const [, two] = herdOf(
    [
      [4, 66, 38],
      [5, 66, 26],
    ],
    b,
  );
  ok(two.s > 67 && Math.abs(two.l - 32) < 1e-6, "two abreast push it straight ahead between them");
  const [, split] = herdOf(
    [
      [4, 66, 32],
      [5, 53, 32],
    ],
    b,
  );
  ok(Math.hypot(split.s - 66, split.l - 32) < 1e-6, "between two people it minds the nearer");
  const [, far] = herdOf([[4, 160, 32]], b);
  ok(far.s === 160, "somebody far off does not disturb it");
  const moodOf = (people, closer = 0) => {
    const herd = new M.Herd();
    const d = { ...b, age: 30 };
    let c;
    for (let i = 0; i < 20; i++) {
      for (const [id, s, l, loud] of people) herd.put(id, s - closer * i * DT, l, !!loud);
      c = herd.pick(d, DT);
    }
    M.stepBolter(d, DT, c, herd.closing);
    return d.mood;
  };
  const friend = [4, 71, 32];
  ok(moodOf([friend]) === "driven" && moodOf([friend, [5, 60, 48, true]]) === "panic", "a friend's engine scares it from further off than a friend on foot");
  ok(moodOf([[4, 70, 32]], 1.5) === "driven" && moodOf([[4, 70, 32]], 5) === "panic", "and so does somebody who runs at it");
}

{
  const START = 624288 * 1440;
  const day = (id) => ({ id, kind: "bolt", x: 1, z: 2, start: 2000, end: 2037, wofs: START });
  const TICK = 1 / 30;
  const game = (ids, delay = 0.15) => {
    const post = [];
    const c = { now: 2000, clients: [] };
    const real = () => (c.now - 2000) * 2;
    const join = (id) => {
      const k = { id, room: "levi", me: null, pay: 0, on: true, asleep: false, late: [], jump: 0, saw: null, h: "w:bolt" };
      const io = {
        self: () => (k.on ? id : 0),
        present: (o) => c.clients.some((q) => q.id === o && q !== k && q.on && q.room === k.room),
        alone: () => !c.clients.some((q) => q !== k && q.on && q.room === k.room),
        name: () => k.room,
        now: real,
        byField: () => true,
        watch: (witness, now) => {
          const others = c.clients.filter((q) => q !== k && q.on && q.room === k.room && q.late[0]);
          const { s, l } = k.glue.deer;
          witness.watch(new Map(others.map((q) => [q.id, { cur: { x: q.late[0].s, z: q.late[0].l } }])), now, s, l);
        },
        send: (op, data) => k.on && !!post.push({ at: real() + delay, from: k, room: k.room, op, data }),
        paid: (eur) => (k.pay += eur),
      };
      k.glue = new M.BoltGlue(undefined, io);
      k.link = new M.BoltLink(k.glue, io);
      k.io = io;
      c.clients.push(k);
      return k;
    };
    ids.forEach(join);
    c.join = join;
    c.run = (secs, move) => {
      for (let i = 0; i < secs / TICK; i++) {
        c.now += TICK / 2;
        const t = real();
        move?.(t);
        post.sort((p, q) => p.at - q.at);
        while (post.length && post[0].at <= t) {
          const { from, room, op, data } = post.shift();
          for (const k of c.clients) if (k !== from && k.on && k.room === room) k.link.hear(from.id, op, data);
        }
        for (const k of c.clients) {
          if (k.asleep) continue;
          for (const o of c.clients) if (o !== k && o.on && k.on && o.room === k.room && o.late[0]) k.glue.herd.put(o.id, o.late[0].s, o.late[0].l, false);
          k.pay += k.glue.update(k.h && day(k.h), c.now, TICK, k.me ? { ...k.me, loud: false } : null);
          k.link.frame(TICK, c.now, !!k.me);
          const at = { s: k.glue.deer.s + k.glue.shift.s, l: k.glue.deer.l + k.glue.shift.l };
          if (k.saw) k.jump = Math.max(k.jump, Math.hypot(at.s - k.saw.s, at.l - k.saw.l));
          k.saw = at;
        }
        for (const k of c.clients)
          if (k.me) {
            k.late.push({ ...k.me });
            if (k.late.length > delay / TICK) k.late.shift();
          }
      }
    };
    return c;
  };
  const walkTo = (k, aim) => {
    const dist = Math.hypot(aim.s - k.me.s, aim.l - k.me.l);
    const go = Math.min(dist, aim.v * TICK);
    if (dist < 1e-6) return;
    k.me.s += ((aim.s - k.me.s) / dist) * go;
    k.me.l += ((aim.l - k.me.l) / dist) * go;
  };
  const apart = (a, b) => Math.hypot(a.saw.s - b.saw.s, a.saw.l - b.saw.l);
  const forget = () => {
    kept.clear();
    M.doneEncounters.clear();
  };

  forget();
  const g2 = game([3, 8, 9]);
  const [a, b, c] = g2.clients;
  a.me = { s: 34, l: 40 };
  b.me = { s: -6, l: 16 };
  let gap = 0;
  g2.run(WINDOW - 1, (t) => {
    walkTo(b, herd(b.glue.deer, b.me));
    if (t > 6 && a.glue.stage === "loose") gap = Math.max(gap, apart(a, b), apart(a, c));
  });
  ok(
    [a, b, c].every((k) => k.glue.stage === "held"),
    "a friend who is not the keeper drives it home, and it is caught for everybody",
  );
  ok(gap < 2.5, `all of them see it in the same place on the way (${gap.toFixed(1)} m apart at most)`);
  ok(Math.max(a.jump, b.jump) < 0.6, `without a visible jump (${Math.max(a.jump, b.jump).toFixed(2)} m in a frame)`);
  ok(b.pay >= M.PAY_MIN && a.pay === 0 && c.pay === 0, `the one who drove it is paid (€${b.pay}), those who stood by are not`);
  const again2 = new M.BoltGlue(undefined, a.io);
  again2.update(day("w:bolt"), 2036, TICK, null);
  ok(again2.stage === "held", "after a reload it stays caught");
  kept.set("levi.reindeerbolt.news", kept.get("levi.reindeerbolt.news").replace("|levi|", "|other|"));
  const moved = new M.BoltGlue(undefined, a.io);
  moved.update(day("w:bolt"), 2036, TICK, null);
  ok(moved.news.outgoing(1, 2036.1) === null, "unless it has moved to another room");
  ok(String(again2.news.outgoing(1, 2036.1)).endsWith(",8,0"), "and who saw the catch keeps telling the room");

  forget();
  const pair = game([3, 8]);
  const [p, q] = pair.clients;
  p.me = { s: -6, l: 19 };
  q.me = { s: -6, l: 13 };
  const flank = (k, side) => {
    const d = k.glue.deer;
    const aim = herd(d, k.me);
    return { ...aim, l: aim.l + side * 4 };
  };
  pair.run(WINDOW - 1, () => {
    walkTo(p, flank(p, 1));
    walkTo(q, flank(q, -1));
  });
  const [hi, lo] = [Math.max(p.pay, q.pay), Math.min(p.pay, q.pay)];
  ok(
    p.glue.stage === "held" && hi >= M.PAY_MIN && lo > 0 && lo < hi,
    `two who drive it together are both paid, the one who did most the more (€${hi} and €${lo})`,
  );

  forget();
  const lost = game([3, 8]);
  const [x, y] = lost.clients;
  x.me = { s: 34, l: 40 };
  y.me = { s: -6, l: 16 };
  lost.run(WINDOW - 1, (t) => {
    if (t > 12) x.on = false;
    walkTo(y, herd(y.glue.deer, y.me));
  });
  ok(y.glue.stage === "held" && y.pay >= M.PAY_MIN && y.jump < 0.6, "the keeper dropping out in the middle does not stop the chase");

  forget();
  const joins = game([8]);
  const [old] = joins.clients;
  old.me = { s: -6, l: 16 };
  const drive = (k) => () => k.glue.stage === "loose" && walkTo(k, herd(k.glue.deer, k.me));
  joins.run(28, drive(old));
  const fresh = joins.join(3);
  fresh.me = { s: 40, l: 44 };
  joins.run(TICK, drive(old));
  const first = apart(old, fresh);
  const kept28 = { ...old.saw };
  joins.run(1.5, drive(old));
  ok(
    first > 10 && apart(old, fresh) < 1 && Math.hypot(old.saw.s - kept28.s, old.saw.l - kept28.l) < 9,
    `one who joins in the middle takes over the deer as it is, not the other way round (${first.toFixed(0)} m apart at first)`,
  );
  while (old.glue.stage === "loose" && joins.now < 2036) joins.run(TICK, drive(old));
  old.on = false;
  joins.run(0.3);
  ok(old.pay >= M.PAY_MIN && fresh.glue.stage === "held" && fresh.pay === 0, "and hears of the catch");
  kept.clear();
  fresh.pay = 0;
  const after = joins.join(8);
  after.me = { s: 30, l: 30 };
  joins.run(M.realSecs(2037 - joins.now) - 1);
  ok(after.glue.stage === "held" && after.pay === 0, "one who joins after the catcher left, even with the driver's old id, finds it caught and is not paid");

  const watched = [
    [34, 60],
    [30, 18],
    [34, 30],
    [36, 32],
    [44, 30],
  ].map(([s, l]) => {
    forget();
    const quit = game([3, 8]);
    const [watcher, driver] = quit.clients;
    watcher.me = { s, l };
    driver.me = { s: -6, l: 16 };
    while (homeOf(driver.glue.deer) > 8 || quit.now < 2010) quit.run(TICK, drive(driver));
    driver.on = false;
    driver.me = null;
    quit.run(M.realSecs(2036 - quit.now));
    return `${watcher.glue.stage} ${watcher.pay}`;
  });
  ok(
    watched.every((w) => w === "held 0"),
    `somebody who only watched, wherever they stood, is not paid when the driver drops out just before the end (${watched})`,
  );
  {
    const finish = (stand, left, id) => {
      forget();
      const g = game([3, 8]);
      const [watcher, driver] = g.clients;
      watcher.me = { ...stand };
      driver.me = { s: -6, l: 16 };
      while (homeOf(driver.glue.deer) > left || g.now < 2010) g.run(TICK, drive(driver));
      driver.on = false;
      const last = g.join(id);
      last.me = { ...driver.me };
      driver.me = null;
      g.run(M.realSecs(2036 - g.now), drive(last));
      return { pay: last.pay, led: watcher.glue.herd.gained(id), watcher: watcher.pay, held: last.glue.stage === "held" };
    };
    const stands = [
      { s: 34, l: 60 },
      { s: 30, l: 18 },
      { s: 36, l: 32 },
    ];
    const reloads = stands.flatMap((at) => [9.5, 11, 13, 15].map((left) => finish(at, left, 9)));
    const said = reloads.map((r) => `${r.pay}/${r.watcher}/${r.led.toFixed(1)}`).join(" ");
    ok(
      reloads.every((r) => r.held && r.pay > 0 && r.watcher === 0) && reloads.some((r) => r.led < M.HELP_MIN_M),
      `a driver who reloads near the end and walks her the last bit is paid, who stands by is not (${said})`,
    );

    forget();
    const g = game([3, 4, 8]);
    const [keeper, friend, driver] = g.clients;
    keeper.me = { s: 34, l: 60 };
    friend.me = { s: 34, l: 70 };
    driver.me = { s: -6, l: 16 };
    while (homeOf(driver.glue.deer) > 9 || g.now < 2010) g.run(TICK, drive(driver));
    driver.on = false;
    friend.me = { ...driver.me };
    driver.me = null;
    g.run(M.realSecs(2036 - g.now), drive(friend));
    const did = friend.glue.herd.gained(M.ME);
    ok(
      did < M.HELP_MIN_M && friend.pay > 0 && friend.pay < M.PAY_MAX / 2 + 5 && keeper.pay === 0,
      `a friend who takes over for the last ${did.toFixed(1)} m when the driver has left gets a share (€${friend.pay})`,
    );
  }

  {
    const lie = (lead, { late = false, near = false, drop = false } = {}) => {
      forget();
      const g = game([3, 8]);
      const [me, liar] = g.clients;
      me.me = { s: 34, l: 30 };
      liar.me = near ? { s: 60, l: 50 } : { s: 34, l: 300 };
      g.run(15);
      if (drop) {
        me.on = false;
        g.run(1);
        me.on = true;
        g.run(8);
      }
      let seer = me;
      if (late) {
        seer = g.join(5);
        seer.me = { s: 34, l: 30 };
        g.run(8);
      }
      seer.link.hear(8, "done", [M.seedDay(day("w:bolt")), 1200, lead, 0]);
      return seer.glue.stage;
    };
    ok(lie(8) === "loose", "a catch by somebody seen far away since the deer got loose is ignored");
    ok(lie(8, { near: true }) === "held", "a catch by somebody who has been near is believed");
    ok(lie(77) === "held" && lie(3) === "held", "and so is one told from far away, when its driver has left or was near");
    ok(lie(8, { drop: true }) === "held", "after a dropped connection nobody is doubted");
    ok(lie(8, { late: true }) === "held", "who came in the middle doubts nobody");
  }
  {
    const push = (herd, id, from, secs) => {
      for (let i = 0; i < secs / DT; i++) {
        herd.put(id, from, 32, false);
        herd.pick({ ...M.newBolter(), s: 60, l: 32 }, DT);
      }
    };
    const all = () => true;
    const scare = new M.Herd();
    push(scare, 8, 66, 5);
    push(scare, 3, 66, 1);
    ok(scare.best(all) === 8 && scare.best((id) => id === 3) === null, "when nobody drove it far, it is the catch of the one it ran from longest");
    const jumpy = new M.Herd();
    const at = { ...M.newBolter(), s: 60, l: 32 };
    push(jumpy, 8, 68, 1);
    at.s = 61;
    jumpy.moved();
    jumpy.put(8, 68, 32, false);
    jumpy.pick(at, DT);
    ok(jumpy.closing < 0.1, "the room putting the deer elsewhere is not somebody charging at it");
  }

  forget();
  const nap = game([3, 8]);
  const [keeps, naps] = nap.clients;
  keeps.me = { s: 34, l: 40 };
  naps.me = { s: -6, l: 16 };
  while (homeOf(naps.glue.deer) > 7 || nap.now < 2010) nap.run(TICK, drive(naps));
  naps.asleep = true;
  nap.run(M.realSecs(2037 - nap.now) + 2);
  ok(keeps.glue.stage === "held" && naps.pay === 0, "a hidden tab does not hear of it yet");
  naps.asleep = false;
  nap.run(1);
  ok(naps.pay >= M.PAY_MIN, "but its player is paid on coming back");

  forget();
  const drops = game([3, 8]);
  const [stays, back] = drops.clients;
  stays.me = { s: 34, l: 60 };
  back.me = { s: -6, l: 16 };
  while (homeOf(back.glue.deer) > 10 || drops.now < 2010) drops.run(TICK, drive(back));
  const had = back.glue.herd.gained(M.ME);
  back.on = false;
  back.h = null;
  drops.run(0.5);
  back.on = true;
  back.h = "w:bolt";
  drops.run(TICK);
  ok(had > M.HELP_MIN_M && back.glue.herd.gained(M.ME) >= had - 1, "a short disconnect does not lose what was driven");
  back.h = "2:bolt";
  drops.run(TICK);
  ok(back.glue.herd.gained(M.ME) < 1, "but another day's deer starts from nothing");

  forget();
  const roam = game([3, 8, 4]);
  const [goes, , there] = roam.clients;
  there.room = "other";
  goes.me = { s: -6, l: 16 };
  while (goes.glue.stage !== "held" && roam.now < 2036) roam.run(TICK, drive(goes));
  goes.room = "other";
  const credit = goes.glue.herd.gained(M.ME);
  roam.run(9);
  ok(credit > M.HELP_MIN_M && goes.glue.herd.gained(M.ME) === 0, "what was driven in one room does not count in the next");
  ok(goes.pay >= M.PAY_MIN && there.glue.stage === "loose", "moving to another room does not end the chase there");

  ok(M.helperPay(M.HELP_MIN_M - 1, 80) === 0 && M.helperPay(M.HELP_MIN_M, 80) === 40, "a helper has to have driven it some way");
  ok(
    [25, 30, 55, 80].every((full) => M.helperPay(99, full) < full && M.helperPay(99, full) > 0),
    "and always gets less than the one who did most",
  );

  forget();
  const w = new M.BoltGlue(undefined, { self: () => 5, present: () => true, alone: () => false, name: () => "levi" });
  w.update(day("w:bolt"), 2010, 0, null);
  ok(
    !w.concerns([624289 + 5, 100, 0, 0, 0, 0, 0, 0]) && w.heardCaught([1, 100, 5, 0], 9) === 0 && w.stage === "loose",
    "news of another day's deer is ignored",
  );
  const today = M.seedDay(day("w:bolt"));
  ok(w.heardCaught([today, 7000, 5, 0], 9) === 0 && w.stage === "loose", "and so is a catch from the future");
  w.update(day("w:bolt"), 2010.1, TICK, { s: w.deer.s + 8, l: w.deer.l, loud: false });
  ok(w.heardCaught([today, 1500, 5, 0], 9) >= M.PAY_MIN && w.heardCaught([today, 1500, 5, 0], 9) === 0, "the one named as the driver is paid, once");
  ok(w.news.outgoing(8, 2010.2) === null && w.news.outgoing(1.1, 2010.3) !== null, "who heard of it tells it on when nobody else has for a while");

  const sent = [];
  const paid = [];
  let far = false,
    clock = 0;
  forget();
  const io = {
    self: () => 5,
    present: () => true,
    alone: () => false,
    name: () => "levi",
    now: () => clock,
    byField: () => !far,
    watch: () => {},
    send: (...m) => !!sent.push(m),
    paid: (...m) => paid.push(m),
  };
  const lone = new M.BoltGlue(undefined, io);
  const link = new M.BoltLink(lone, io);
  lone.update(day("w:bolt"), 2010, TICK, { s: 0, l: 0, loud: false });
  link.frame(TICK, 2010, true);
  const word = lone.word().with(2, 5000).with(3, 3000);
  far = true;
  link.hear(3, "prog", word);
  link.hear(5, "prog", word);
  link.hear(3, "prog", word.slice(1));
  ok(link.keeper.id === 0 && lone.deer.s !== 50, "the place of the deer is not taken from far away, from my own echo or from a broken message");
  far = false;
  link.hear(3, "prog", word);
  lone.update(day("w:bolt"), 2010 + TICK / 2, TICK, null);
  link.frame(TICK, 2010, true);
  ok(link.keeper.id === 3 && lone.follows && Math.abs(lone.deer.s - 50) < 2, "but from a player by the field, who then decides when it is caught");
  const beside = { s: lone.deer.s + 9, l: lone.deer.l, loud: false };
  lone.update(day("w:bolt"), 2010.05, TICK, beside);
  link.hear(3, "prog", lone.word().with(2, Math.round(lone.deer.s * 100) + 90));
  lone.update(day("w:bolt"), 2010.05, TICK, beside);
  ok(lone.herd.closing < 1, "the keeper moving the deer nearer to somebody is not a charge");
  lone.deer.s = HOME.s + 1;
  lone.deer.l = HOME.l;
  lone.update(day("w:bolt"), 2010.1, TICK, null);
  ok(lone.stage === "loose", "so it is not caught here before the keeper says so");
}

{
  const cuts = new M.CutWatch();
  ok(cuts.cut(0, 0, 500, false), "the first frame is a cut");
  ok(!cuts.cut(0.2, 0, 500.02, false), "a common frame is not");
  ok(cuts.cut(0.2, 0, 845, false), "the room's clock arriving is one, so the handler is there at once");
  ok(!cuts.cut(0.2, 0, 845.02, false) && cuts.cut(60, 0, 845.04, false), "so is a jump of the camera");
  cuts.cut(60, 0, 845.06, true);
  ok(cuts.cut(60, 0, 845.08, false) && !cuts.cut(60, 0, 845.1, false), "and stepping out of a door");
}

process.exit(bad ? 1 : 0);
