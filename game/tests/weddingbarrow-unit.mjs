import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/weddingCake/barrow.ts";`,
      `export { validCake } from "./src/weddingCake/proto.ts";`,
      `export { payout, sharedPayout } from "./src/weddingCake/rules.ts";`,
      `export { validQuest } from "./src/net/protocol.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  define: { __PLACE__: "undefined" },
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 0.05;
const DAY = 600;
const GOAL = { x: 0, z: -200 };

/** Players in one room. Messages pass the real relay check and arrive a little late; what is seen of a friend is late too. */
class World {
  players = [];
  queue = [];
  t = 0;
  room = "levi";
  lag = 0.1;
  day = DAY;

  join(id, x, z) {
    const p = { id, x, z, vx: 0, vz: 0, able: true, fell: false, online: true, past: [], log: [], paid: 0, sent: 0 };
    p.job = new M.BarrowJob({
      friends: {
        self: () => (p.online ? p.id : 0),
        room: () => this.room,
        motion: (n, o) => {
          const f = this.players.find((q) => q.id === n && q !== p);
          const was = f?.past[0];
          if (!p.online || !f?.online || !was?.able) return false;
          Object.assign(o, { x: was.x, z: was.z, vx: was.vx, vz: was.vz });
          return true;
        },
        send: (op, data) => {
          if (!p.online || p.refuse?.(op)) return false;
          const q = M.validQuest(op, "weddingcake", data);
          if (!q || !M.validCake(op, q.data, [p.x * 100, 0, p.z * 100, 0, 0, 0, 0, 0, 0, 0, 0, ""])) throw new Error(`refused: ${op} ${data}`);
          p.sent++;
          this.queue.push({ at: this.t + this.lag, from: p.id, op, data: q.data });
          return true;
        },
      },
      dropped: () => p.log.push("dropped"),
      lost: (why) => p.log.push(why),
      inherited: () => p.log.push("inherited"),
      returned: () => p.log.push("returned"),
      delivered: (b, mate, ruined) => {
        p.log.push("delivered");
        p.paid++;
        p.got = { cond: b.cond, secs: b.secs, mate, ruined };
      },
    });
    this.players.push(p);
    return p;
  }

  run(secs, each = () => {}) {
    for (let k = Math.round(secs / DT); k > 0; k--) {
      this.t += DT;
      each();
      const due = this.queue.filter((m) => m.at <= this.t);
      this.queue = this.queue.filter((m) => m.at > this.t);
      for (const p of this.players) {
        p.x += p.vx * DT;
        p.z += p.vz * DT;
        p.past.push({ x: p.x, z: p.z, vx: p.vx, vz: p.vz, able: p.able });
        if (p.past.length > 4) p.past.shift();
      }
      for (const p of this.players) {
        p.job.sync(this.day, GOAL.x, GOAL.z);
        if (p.online) for (const m of due) if (m.from !== p.id) p.job.hear(m.from, m.op, m.data);
        p.job.update(DT, p.x, p.z, p.vx, p.vz, p.able, p.fell);
      }
    }
  }
}

const near = (p) => p.job.offered(p.x, p.z);
const lift = (p) => {
  const b = near(p);
  if (b) p.job.take(b);
  return !!b;
};
/** a at the front end, b at the back, both holding */
const pair = (idA = 1, idB = 2) => {
  const w = new World();
  const a = w.join(idA, 0, 0);
  const b = w.join(idB, 0, M.SPAN_M);
  w.run(0.5);
  a.job.start(0, M.SPAN_M / 2, 0);
  w.run(0.5);
  lift(a);
  w.run(0.3);
  lift(b);
  w.run(0.5);
  return { w, a, b };
};
const walk = (v, ...ps) => ps.forEach((p) => (p.vz = -v));

{
  const { w, a, b } = pair();
  ok(a.job.held && b.job.held && a.job.mateOf(a.job.held) === 2 && b.job.mateOf(b.job.held) === 1, "two players each hold an end");
  walk(3, a, b);
  w.run(75);
  ok(a.paid === 1 && b.paid === 1, `walking together to the couple pays both once (${a.log} | ${b.log})`);
  ok(
    a.got.cond === 100 && Math.abs(a.got.cond - b.got.cond) < 0.1 && Math.abs(a.got.secs - b.got.secs) < 0.2,
    "a steady pace costs no cream, and both hear the same result",
  );
  ok(!a.job.current && !b.job.current && !b.job.theirs.size, "and the barrow is gone afterwards");
  ok(a.sent < 90, `the owner sends about one message a second (${a.sent})`);
}
{
  const { w, a, b } = pair();
  w.run(2);
  walk(3, a);
  w.run(0.5);
  const strained = a.job.mine.strain;
  w.run(2);
  ok(strained > 0 && a.log[0] === "dropped" && b.log[0] === "dropped", "walking off while the friend stands still drops the cake for both");
  ok(!a.job.held && !b.job.held && a.job.mine.cond < 90, "and costs cream");
  walk(0, a);
  a.x = a.job.mine.x;
  a.z = a.job.mine.z - 1.3;
  b.x = a.job.mine.x;
  b.z = a.job.mine.z + 1.3;
  w.run(0.5);
  ok(lift(b), "the friend can lift it again first");
  w.run(0.5);
  ok(lift(a), "and the owner after them");
  w.run(0.5);
  ok(a.job.mateOf(a.job.held) === 2, "so they carry on");
}
{
  const { w, a, b } = pair();
  a.able = false;
  a.fell = true;
  w.run(0.3);
  ok(a.job.mine.cond === 100 - M.FALL_HIT && !b.job.held, "a fall drops the cake");
  a.able = true;
}
{
  const { w, a, b } = pair();
  b.job.letGo();
  w.run(0.5);
  ok(a.job.held && !a.job.mateOf(a.job.held) && a.job.mine.cond > 99.9, "the friend letting go puts it down gently");
  w.run(M.ALONE_AFTER_S + 1);
  ok(a.job.waited > M.ALONE_AFTER_S && a.job.cut().cond > 99.9, "waiting alone long enough leads to a piece of it");
  w.run(1);
  ok(!b.job.theirs.size && b.log.at(-1) === "gone", "and the friend sees the barrow go");
}
{
  const { w, a, b } = pair();
  b.x = 60;
  b.job.letGo();
  w.run(1);
  ok(b.log.at(-1) === "left" && !b.job.current && b.job.theirs.size === 1, "somebody who walks away is free of it, but still sees it");
  ok(a.job.mine, "and the owner keeps it");
}
for (const yaw of [0.8, Math.PI / 2, -2]) {
  const ends = [-1, 1].map((side) => {
    const w = new World();
    const k = side * (M.SPAN_M / 2 + 0.5);
    const a = w.join(1, Math.sin(yaw) * k, Math.cos(yaw) * k);
    w.run(0.5);
    a.job.start(0, 0, yaw);
    lift(a);
    return a.job.mine.ends.join();
  });
  ok(
    ends.join(" ") === "1,0 0,1",
    `a barrow turned ${yaw.toFixed(1)}: who stands in front takes the front end, who stands behind the back (${ends.join(" ")})`,
  );
}
for (const [away, keeper] of [
  [14, 2],
  [9, 1],
]) {
  const { w, a, b } = pair();
  a.online = false;
  w.players = w.players.filter((p) => p !== a);
  w.run(away);
  ok(b.log.includes("inherited") && b.job.mine?.owner === 2, "when the owner leaves, the friend at the other end inherits the cake");
  a.online = true;
  a.job.mine.secs = 1;
  w.players.push(a);
  w.run(4);
  const [has, other] = keeper === 1 ? [a, b] : [b, a];
  ok(has.job.mine && !other.job.mine, `an owner back after ${away} s makes no second cake`);
  has.job.letGo();
  w.run(0.5);
  lift(has);
  lift(other);
  w.run(1);
  ok(has.job.held && has.job.mateOf(has.job.held) === other.id, "and the two can carry on with it");
}
{
  const { w, a, b } = pair();
  b.online = false;
  w.run(1);
  ok(a.log.at(-1) === "dropped" && !b.job.held, "a friend who loses the connection lets go");
  b.online = true;
  w.run(2);
  ok(!b.job.held && b.job.theirs.size === 1, "and finds the cake lying there on the way back");
}
{
  const wrong = [];
  let told = 0;
  for (const lag of [0.1, 0.3, 0.6])
    for (const [owner, friend] of [
      [1, 2],
      [2, 1],
    ])
      for (let late = 0; late <= 4; late += 0.1) {
        const { w, a, b } = pair(owner, friend);
        w.lag = lag;
        walk(1, a, b);
        w.run(3);
        walk(0, a, b);
        a.online = false;
        w.players = w.players.filter((p) => p !== a);
        for (let t = 0; !b.job.mine && t < 200; t++) w.run(0.05);
        w.run(late);
        a.online = true;
        w.players.push(a);
        w.run(12);
        const cakes = [a, b].filter((p) => p.job.mine);
        if (cakes.length !== 1) wrong.push(`${cakes.length} cakes: owner ${owner}, ${late.toFixed(1)} s, delay ${lag}`);
        else if (a.job.theirs.size + b.job.theirs.size !== 1) wrong.push(`a ghost: owner ${owner}, ${late.toFixed(1)} s, delay ${lag}`);
        const back = cakes[0] === a;
        if (back !== b.log.includes("returned")) wrong.push(`told wrongly: ${b.log}`);
        told += back;
      }
  ok(
    !wrong.length && told > 0,
    `an owner back just after the friend inherited leaves one cake, and the friend is told whose it is ${wrong.slice(0, 4).join("; ")}`,
  );
}
{
  const wrong = [];
  let games = 0;
  for (const lag of [0.1, 0.3, 0.6])
    for (const [owner, friend] of [
      [1, 2],
      [2, 1],
    ])
      for (let back = 0.2; back < 3.2; back += 0.3)
        for (let away = 0.5; away < 9; away += 0.25) {
          const { w, a, b } = pair(owner, friend);
          w.lag = lag;
          walk(1, a, b);
          w.run(3);
          walk(0, a, b);
          const offline = (secs) => {
            a.online = false;
            w.run(secs);
            a.online = true;
          };
          offline(11.6);
          w.run(back);
          offline(away);
          w.run(14);
          games++;
          const cakes = [a, b].filter((p) => p.job.mine).length;
          if (cakes !== 1) wrong.push(`${cakes} cakes: owner ${owner}, back ${back.toFixed(1)} s, away ${away.toFixed(2)} s, delay ${lag}`);
        }
  ok(!wrong.length, `an owner who drops off twice in a row leaves one cake (${wrong.length} of ${games} wrong) ${wrong.slice(0, 3).join("; ")}`);
}
{
  const wrong = [];
  let games = 0;
  for (const lag of [0.1, 0.3, 0.6])
    for (let gap = 0.2; gap < 3; gap += 0.2)
      for (const rest of [3, 4, 5]) {
        const { w, a, b } = pair(2, 4);
        w.lag = lag;
        w.run(5);
        b.job.letGo();
        w.run(0.5);
        a.job.letGo();
        const c = w.join(1, 20, 0);
        const d = w.join(3, 20, M.SPAN_M);
        w.run(0.5);
        c.job.start(20, M.SPAN_M / 2, 0);
        w.run(1);
        lift(c);
        w.run(1);
        lift(d);
        w.run(rest);
        c.vx = d.vx = -3;
        w.run(5.7);
        c.vx = d.vx = 0;
        w.run(0.3);
        d.job.letGo();
        w.run(gap);
        if (!c.job.mine) continue;
        lift(d);
        w.run(9.5);
        if (!c.job.mine || !a.job.mine) continue;
        games++;
        const further = a.job.mine.secs > c.job.mine.secs ? a : c;
        d.job.letGo();
        w.run(12);
        const left = w.players.filter((p) => p.job.mine);
        if (left.length !== 1 || left[0] !== further) wrong.push(`${left.length} cakes: gap ${gap.toFixed(1)} s, rest ${rest} s, delay ${lag}`);
      }
  ok(
    games > 20 && !wrong.length,
    `a cake set down twice beside another pair's leaves the one carried further (${wrong.length} of ${games} wrong) ${wrong.slice(0, 3).join("; ")}`,
  );
}
{
  const wrong = [];
  // found by random play: both give their cake up for the other's within one message delay
  for (const [lag, ...drops] of [
    [0.6, "a", 10.54, 2.16, "a", 6.91, 4.75, "b", 4.11, 16],
    [0.6, "a", 9.87, 5.07, "a", 6.51, 4.16, "b", 4.74, 5.95, "a", 6.57, 16],
    [0.6, "a", 10.4, 3.1, "a", 5.54, 1.63, "a", 1, 5.57, "b", 3.8, 16],
    [0.3, "a", 9.97, 5.19, "a", 7.7, 2.73, "b", 6.19, 16],
    [0.6, "a", 9.65, 4.82, "a", 5.76, 4.17, "b", 4.6, 16],
    [0.6, "a", 10.62, 3.29, "a", 7.66, 5.8, "b", 6.75, 16],
  ]) {
    const { w, a, b } = pair();
    w.lag = lag;
    walk(1, a, b);
    w.run(2);
    walk(0, a, b);
    for (let i = 0; i < drops.length; i += 3) {
      const p = drops[i] === "a" ? a : b;
      p.online = false;
      w.run(drops[i + 1]);
      p.online = true;
      w.run(drops[i + 2]);
    }
    const cakes = [a, b].filter((p) => p.job.mine).length;
    if (b.log.includes("gone")) wrong.push(`the friend is told it is gone: ${drops}`);
    if (cakes !== 1 || a.job.theirs.size + b.job.theirs.size !== 1) wrong.push(`${cakes} cakes: ${drops}`);
  }
  ok(!wrong.length, `two who give in to each other at once are left with one cake ${wrong.join("; ")}`);
}
{
  const wrong = [];
  let cuts = 0;
  for (const lag of [0.1, 0.3, 0.6])
    for (let away = 13; away < 24; away += 2)
      for (let after = 0.2; after < 4; after += 0.4) {
        const { w, a, b } = pair();
        w.lag = lag;
        walk(1, a, b);
        w.run(3);
        walk(0, a, b);
        a.online = false;
        w.run(away);
        a.online = true;
        w.run(after);
        if (!b.job.mine || a.job.mine) continue;
        cuts++;
        b.job.cut();
        w.run(6);
        if (a.job.mine) wrong.push(`away ${away} s, cut after ${after.toFixed(1)} s, delay ${lag}`);
      }
  ok(cuts > 50 && !wrong.length, `a piece cut from the cake just after the other gave theirs up does not bring that one back ${wrong.slice(0, 3).join("; ")}`);
}
for (const lag of [0.1, 0.3, 0.6]) {
  const { w, a, b } = pair();
  w.lag = lag;
  a.job.letGo();
  w.run(1);
  const before = a.job.mine.cond;
  const alone = b.job.held && a.job.mine.ends.includes(2);
  b.online = false;
  w.players = w.players.filter((p) => p !== b);
  w.run(2.5);
  ok(alone && !a.job.mine.ends.includes(2), `a friend who held on alone and left the game holds nothing (delay ${lag})`);
  lift(a);
  w.run(1);
  ok(a.job.held && a.job.mine.cond === before && !a.log.includes("dropped"), "and the owner lifts the cake without losing cream");
  const c = w.join(3, 0, 0);
  const free = a.job.mine.ends[0] ? 1 : -1;
  c.x = a.job.mine.x + (Math.sin(a.job.mine.yaw) * free * M.SPAN_M) / 2;
  c.z = a.job.mine.z + (Math.cos(a.job.mine.yaw) * free * M.SPAN_M) / 2;
  w.run(3);
  lift(c);
  w.run(2);
  ok(a.job.mateOf(a.job.held) === 3, "or somebody else can help");
}
{
  const { w, a } = pair();
  walk(3, a);
  w.run(0.6);
  walk(0, a);
  w.run(6);
  ok(a.job.held && a.job.mine.strain > 0 && a.job.mine.cond < 97, `standing stretched for long costs cream (${a.job.mine?.cond.toFixed(1)})`);
}
for (const [first, second] of [
  [1, 2],
  [2, 1],
]) {
  const w = new World();
  const a = w.join(first, 0, 0);
  const b = w.join(second, 0, 2);
  w.run(0.5);
  a.job.start(0, 1.3, 0);
  b.job.start(0, 0.7, 0);
  w.run(2);
  ok((a.job.mine ? 1 : 0) + (b.job.mine ? 1 : 0) === 1, `both taking a cake out at once leaves one (${first}, ${second})`);
  lift(a);
  w.run(0.5);
  lift(b);
  w.run(1);
  ok(a.job.held && b.job.held && a.job.mateOf(a.job.held) === second, "and they can lift it");
}
{
  const { w, a, b } = pair();
  const c = w.join(3, 3, 1);
  w.run(2);
  ok(c.job.theirs.size === 1 && !near(c), "a third player sees the cake and has no end to take");
  c.job.hear(1, "prog", [DAY + 1, 500, 0, 0, 0, 0, 1, 2]);
  c.job.hear(1, "done", [DAY, 3, 1000, 10, 0]);
  ok(c.paid === 0, "another day's cake is ignored, and nobody is paid for one they never carried");
  w.run(2);
  b.job.letGo();
  w.run(0.5);
  c.x = 0;
  c.z = M.SPAN_M;
  ok(lift(c), "they can take over a free end");
  w.run(0.5);
  walk(3, a, c);
  w.run(75);
  ok(a.paid === 1 && c.paid === 1 && b.paid === 0, "whoever holds it on arrival is paid");
}
{
  const { w, a, b } = pair();
  a.job.mine.cond = 5;
  a.able = false;
  w.run(0.5);
  ok(a.log.includes("ruined") && b.log.includes("ruined") && !a.job.current && !b.job.current, "a ruined cake is gone for both");
  ok(a.job.ruined === 1, "and counts against the pay");
}
{
  const { w, a, b } = pair();
  w.room = "levi-2";
  w.run(1);
  ok(b.log.at(-1) === "gone" && !b.job.current, "a friend in another room is free of it");
  ok(a.job.mine, "the owner takes the cake along to another room");
}
{
  const { w, a, b } = pair();
  const c = w.join(3, 2, M.SPAN_M);
  b.job.letGo();
  w.run(1);
  c.x = 0;
  lift(c);
  b.x = 3;
  w.run(1);
  walk(3, a, b, c);
  w.run(75);
  ok(a.paid === 1 && c.paid === 1 && b.paid === 0, "somebody who let go and walks along is not paid");
  ok(b.log.at(-1) === "gone" && !b.job.current, "and hears that the cake is gone, so they can fetch their own");
}
for (const [fell, hit] of [
  [true, M.FALL_HIT],
  [false, M.DROP_HIT],
]) {
  const { w, a, b } = pair();
  b.able = false;
  b.fell = fell;
  w.run(1);
  ok(
    a.job.mine.cond === 100 - hit && a.log.at(-1) === "dropped" && b.log.at(-1) === "dropped",
    `the friend ${fell ? "falling" : "driving off"} drops it as well`,
  );
  ok(a.log.length === 1 && b.log.length === 1, "and each is told once");
}
{
  const { w, a, b } = pair();
  const c = w.join(3, 0, -1);
  a.job.letGo();
  w.run(1);
  ok(!near(c) && near(a), "with a friend at one end the other is for the owner only");
  c.job.take(c.job.theirs.get(1));
  w.run(1);
  ok(!a.job.mine.ends.includes(3) && b.job.held, "whatever another version asks for");
}
{
  const w = new World();
  const [a, b] = [w.join(1, 0, -1.7), w.join(2, 0, M.SPAN_M + 1.7)];
  w.run(0.5);
  a.job.start(0, M.SPAN_M / 2, 0);
  w.run(0.5);
  lift(a);
  w.run(0.3);
  lift(b);
  w.run(1);
  ok(a.job.held && b.job.held && a.job.mine.cond === 100, "lifting from the far side of each end costs nothing");
  a.z += 1.7;
  b.z -= 1.7;
  w.run(3);
  ok(a.job.held && a.job.mine.cond === 100, "when they step in");
}
{
  const { w, a, b } = pair();
  w.run(2);
  a.refuse = (op) => op === "done";
  walk(3, a, b);
  while (!a.paid && w.t < 90) w.run(0.1);
  walk(0, a, b);
  a.online = false;
  w.run(1);
  a.refuse = null;
  a.online = true;
  w.run(1);
  ok(a.paid === 1 && b.paid === 1, "an arrival nobody heard of before the connection dropped is told afterwards");
}
for (const far of ["a", "b"]) {
  const p = pair();
  const { z } = p.a.job.mine;
  p[far].x += far === "a" ? 60 : 300;
  p.w.run(1);
  ok(p.a.job.mine && Math.abs(p.a.job.mine.x) < 0.1 && Math.abs(p.a.job.mine.z - z) < 0.1, `when ${far} jumps far away the cake stays where it was`);
}
{
  const { w, a, b } = pair();
  a.online = b.online = false;
  w.run(2);
  ok(!a.job.held && a.log.at(-1) === "dropped" && a.job.loose(a.x, a.z), "with the connection gone the owner can still reach the cake");
  w.run(10);
  ok(b.log.at(-1) === "gone" && !b.job.current, "and the friend is free of it after a while");
  ok(a.job.cut()?.cond > 80, "the owner can go on with a piece");
}
{
  const { w, a } = pair();
  a.online = false;
  a.x = M.ABANDON_M + 20;
  w.run(1);
  ok(a.log.at(-1) === "gone" && !a.job.mine, "or leave it behind");
}
{
  const { w, a, b } = pair();
  a.online = false;
  w.run(3);
  a.online = true;
  w.run(3);
  ok(a.job.mine && !b.job.mine && !a.job.held && !b.job.held, "a short loss of the owner's connection leaves one cake lying");
}
{
  const { w, a, b } = pair();
  a.job.mine.cond = 5;
  a.able = false;
  w.run(0.5);
  a.able = true;
  a.job.start(a.x, a.z + 1.3, 0);
  w.run(0.5);
  lift(a);
  w.run(0.5);
  lift(b);
  w.run(0.5);
  let tries = 0;
  a.refuse = (op) => op === "done" && ++tries < 3;
  walk(3, a, b);
  w.run(75);
  ok(a.got?.ruined === 1 && b.got?.ruined === 1, "a ruined cake before it is counted for both");
  ok(tries === 3 && a.paid === 1 && b.paid === 1, "news of the arrival held back by the message limit still gets out");
}
{
  const { w, a, b } = pair();
  walk(M.TROT_MPS, a, b);
  w.run(45);
  ok(a.got?.cond < 99 && a.got.cond > 60, `trotting costs a little cream (${a.got?.cond.toFixed(1)})`);
}
{
  const { w, b } = pair();
  w.run(1);
  b.job.hear(1, "done", [DAY, 2, 1000, 10, 0]);
  ok(b.paid === 0, "an arrival far from the couple pays nothing");
}
{
  const { w, a, b } = pair();
  const before = JSON.stringify([...b.job.theirs]);
  b.job.hear(1, "prog", [DAY, 1000, 0, "x", 0, 0, 1, 2]);
  b.job.hear(1, "prog", [DAY, 5000, 0, 0, 0, 0, 1, 2]);
  b.job.hear(1, "done", [DAY, 2, 1000, 10]);
  ok(before === JSON.stringify([...b.job.theirs]) && !b.paid, "malformed news is ignored, whatever an older server lets through");
  w.day = DAY + 1;
  w.run(1);
  ok(!a.job.current && !b.job.current && a.job.ruined === 0, "a new day starts without the old cake");
}
{
  const { w } = pair();
  const c = w.join(3, 1, 1.3);
  w.run(0.1);
  c.job.start(1, 1.3, 0);
  w.run(3);
  ok(c.job.mine, "a cake carried past does not swallow the one lying there");
}
{
  ok(M.polePace(M.SPAN_M, 1) === 1 && M.polePace(M.SPAN_M, -1) === 1, "at the right distance nobody is held back");
  ok(M.polePace(4.4, -1) < 0.2 && M.polePace(4.4, 1) === 1, "stretched, only the one walking away is held back");
  ok(M.polePace(1.2, 1) === 0 && M.polePace(1.2, -1) === 1, "bunched up, only the one walking in is held back");
  ok(
    M.pairWobble(0, 3) === 0 && M.pairWobble(0, M.TROT_MPS) > 0 && M.pairWobble(-1, 0) === M.pairWobble(1, 0),
    "walking in step is free, trotting and strain are not",
  );
  ok(Math.abs(M.sharedPayout(90, 60, 200, 0) - 1.25 * M.payout(90, 60, 200, 0)) <= 2.5, "two are paid a quarter more each than one alone");
}
{
  const good = [DAY, 1000, 0, 0, 0, 0, 1, 2];
  const wrong = [
    [DAY, 1000, 0, 0, 0, 0, 1],
    [DAY, 1000, 0, 0, 0, 0, 2, 2],
    [DAY, -1, 0, 0, 0, 0, 1, 2],
    [DAY, 1000, 0, 0, 0, 400, 1, 2],
    [DAY, "1000", 0, 0, 0, 0, 1, 2],
  ];
  ok(M.validCake("prog", good) && !wrong.some((d) => M.validCake("prog", d)) && !M.validCake("open", good), "malformed messages are refused");
  const inside = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, "shop"];
  ok(M.validCake("prog", good, inside, [500, 500]) && !M.validCake("prog", good, inside, [90_000, 0]), "an owner indoors is judged by where they went in");
}

// Random play: whatever is pressed, whoever drops out, a cake never has a ghost at an end for long, and nobody stays stuck.
{
  let seed = 7;
  const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const faults = new Set();
  for (let game = 0; game < 300; game++) {
    const w = new World();
    const n = 2 + Math.floor(rnd() * 2);
    w.lag = 0.05 + rnd() * 0.6;
    const ps = Array.from({ length: n }, (_, i) => w.join(i + 1, i, i));
    w.run(1);
    for (let step = 0; step < 40; step++) {
      const p = ps[Math.floor(rnd() * n)];
      const r = rnd();
      if (r < 0.2 && !p.job.current) p.job.start(p.x, p.z, rnd() * 6);
      else if (r < 0.5) {
        const b = p.job.mine ?? [...p.job.theirs.values()][0];
        if (b) {
          const k = b.ends[0] ? 1.3 : -1.3;
          p.x = b.x + Math.sin(b.yaw) * k;
          p.z = b.z + Math.cos(b.yaw) * k;
          lift(p);
        }
      } else if (r < 0.6) p.job.letGo();
      else if (r < 0.7) p.online = !p.online;
      else if (r < 0.8) p.able = !p.able;
      else for (const q of ps) walk(rnd() < 0.8 ? 3 : 0, q);
      w.run(rnd() * 3);
    }
    for (const p of ps) {
      p.online = p.able = true;
      p.fell = false;
      walk(0, p);
    }
    w.run(12);
    for (const p of ps) {
      const h = p.job.held;
      if (h && h !== p.job.mine && !ps.some((q) => q.job.mine && q.id === h.owner && q.job.mine.ends.includes(p.id)))
        faults.add("holds an end the owner knows nothing of");
      if (p.job.mine) for (const e of p.job.mine.ends) if (e && e !== p.id && !ps.find((q) => q.id === e)?.job.held) faults.add("an end held by nobody");
      for (const q of ps) if (q !== p && q.job.theirs.has(p.id) !== !!p.job.mine) faults.add("a barrow only some can see");
      for (const q of ps) {
        const [m, o] = [p.job.mine, q.job.mine];
        if (p.id < q.id && m && o && Math.hypot(m.x - o.x, m.z - o.z) < 3.5 && !(m.ends[0] && m.ends[1]) && !(o.ends[0] && o.ends[1]))
          faults.add("two cakes in one spot");
      }
      if (p.job.helping && !p.job.theirs.has(p.job.helping)) faults.add("busy with a cake that is not there");
      if (p.job.current && Math.hypot(p.job.current.x - p.x, p.job.current.z - p.z) > M.ABANDON_M + 5) faults.add("tied to a cake far away");
      if (![p.x, p.z, p.job.mine?.x ?? 0, p.job.mine?.cond ?? 0].every(Number.isFinite)) faults.add("not a number");
    }
  }
  ok(!faults.size, `300 random games with dropouts end tidy${faults.size ? `: ${[...faults].join("; ")}` : ""}`);
}

process.exit(bad ? 1 : 0);
