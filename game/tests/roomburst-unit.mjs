import { loadRoom, questRoom, standRoom } from "./helpers/room.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
let now = 1_800_000_000_000;
Date.now = () => now;

const { Room, SNOW_QID } = await loadRoom(`export { SNOW_QID } from "./src/snowball/proto.ts";`);

const player = () => {
  const r = Object.assign(Object.create(Room.prototype), { conns: new Map() });
  return r.conn({ deserializeAttachment: () => ({ id: 7, nick: "Aino", s: null, rx: 0 }) });
};
const ws = { closed: 0, close: () => ws.closed++ };
const room = Object.assign(Object.create(Room.prototype), { conns: new Map(), st: { f: () => {} }, scheduleFlush: () => {} });
const at = (x) => ["s", x, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, ""];

{
  const c = player();
  for (let stall = 0; stall < 40; stall++) {
    now += 24_000;
    for (let i = 0; i < 120; i++) room.onState(ws, c, at(stall * 1000 + i), now);
    if (c.a.s?.[0] !== stall * 1000 + 119) break;
  }
  ok(c.a.s?.[0] === 39_119, `after a stall the place that arrived last is the one the others see (${c.a.s?.[0]})`);
  ok(c.strikes === 0 && !ws.closed, "a player whose connection keeps stalling is not thrown out");
}
{
  const c = player();
  for (let i = 0; i < 1000 && !ws.closed; i++) {
    now += 10;
    room.onState(ws, c, at(i), now);
  }
  ok(ws.closed, "one who sends a hundred places a second still is");
}
{
  ws.closed = 0;
  const c = player();
  for (let i = 0; i < 1000; i++) {
    now += 2000;
    room.strike(ws, c, 1);
  }
  ok(!ws.closed, "a refused message now and then is forgotten again");
}
{
  const q = questRoom(Room, { questTok: undefined, questT: undefined, a: { id: 7, nick: "Aino", tok: 1, s: at(0).slice(1) } });
  for (let i = 0; i < 23; i++) q.say("prog", SNOW_QID, [1, 0, 0, 0, 0, 0, 0, i]);
  ok(q.sent.length === 23, `shared messages held up for six seconds all reach the others (${q.sent.length} of 23)`);
}
{
  const timers = new Map();
  const [realSet, realClear] = [globalThis.setTimeout, globalThis.clearTimeout];
  let last = 0;
  globalThis.setTimeout = (f, ms) => (timers.set(++last, { f, at: now + ms }), last);
  globalThis.clearTimeout = (id) => timers.delete(id);
  const pass = (ms) => {
    now += ms;
    for (const [id, t] of [...timers]) if (t.at <= now && timers.delete(id)) t.f();
  };
  const fill = (n) => {
    timers.clear();
    now += 60_000;
    const r = standRoom(Room, { flushTimer: null, lastFlush: 0 });
    return Array.from({ length: n }, (_, i) => {
      const heard = [];
      const sock = {
        deserializeAttachment: () => ({ id: i + 1, nick: `P${i}`, s: null, rx: 0 }),
        serializeAttachment() {},
        send: (m) => heard.push(JSON.parse(m)),
      };
      const c = r.conn(sock);
      return { heard, go: (x) => r.onState(sock, c, at(x), now) };
    });
  };
  const placesOf = (heard, id) => heard.flatMap((m) => m[2].filter((e) => e[0] === id).map((e) => e[2]));

  let [a, b] = fill(2);
  for (let i = 0; i < 20; i++) a.go(i), pass(40), b.go(i), pass(60);
  ok(timers.size === 0, "with two players moving no timer keeps the room awake");
  ok(placesOf(b.heard, 1).length === 20 && placesOf(a.heard, 2).length === 20, "and each place still reaches the other");
  ok(
    b.heard.every((m) => m[2].every((e) => e[1] === 0)),
    "with no wait in the room",
  );

  [a, b] = fill(2);
  for (let i = 0; i < 5; i++) a.go(i), b.go(i), pass(100);
  pass(600);
  b.go(5);
  a.go(5);
  b.go(6);
  for (let i = 6; i <= 30; i++) pass(1), a.go(i);
  pass(30);
  ok(placesOf(b.heard, 1).join() === "0,1,2,3,4,30", `after a stall only the newest place is passed on, not the old ones held up (${placesOf(b.heard, 1)})`);
  pass(100);
  a.go(31);
  ok(timers.size === 0 && placesOf(b.heard, 1).at(-1) === 31, "and the next one goes at once again");

  [a, b] = fill(2);
  for (let i = 0; i < 5; i++) a.go(i), b.go(i), pass(100);
  for (let i = 5; i < 9; i++) b.go(i), pass(100);
  a.go(50);
  pass(10);
  b.go(9);
  ok(placesOf(b.heard, 1).at(-1) === 4 && placesOf(a.heard, 2).at(-1) === 9, "a friend's place does not carry along one that still waits after a stall");
  pass(20);
  ok(placesOf(b.heard, 1).at(-1) === 50 && !timers.size, "which follows on its own when nothing more comes");

  for (const [gap, held] of [
    [180, 0],
    [240, 1],
  ]) {
    [a, b] = fill(2);
    for (let i = 0; i < 5; i++) a.go(i), pass(100);
    pass(gap - 100);
    a.go(5);
    ok(timers.size === held, `after ${gap} ms of silence ${held ? "the room waits for what else was held up" : "a place goes at once"}`);
  }

  [a, b] = fill(2);
  let awake = 0;
  let longest = 0;
  for (let t = 0; t < 24_000; t++) {
    const walks = t % 6000 < 3000;
    if (walks && t % 100 === 0) a.go(t);
    if (t % 100 === 95) b.go(t);
    if (timers.size) awake++;
    longest = Math.max(longest, ...[...timers.values()].map((w) => w.at - now));
    pass(1);
  }
  ok(awake < 500 && longest <= 50, `one who walks and stops beside a friend who moves costs no lasting timer (${awake} ms of 24 s, ${longest} ms at most)`);

  const five = fill(5);
  let waits = 0;
  for (let i = 0; i < 20; i++) for (const p of five) p.go(i), (waits += timers.size), pass(20);
  ok(waits === 0 && placesOf(five[0].heard, 5).length === 20, "five friends who all move need no timer");

  const party = fill(12);
  for (const p of party) p.go(0), pass(20);
  pass(2000);
  waits = 0;
  for (let i = 1; i < 20; i++) for (const p of party.slice(0, 2)) p.go(i), (waits += timers.size), pass(50);
  ok(waits === 0 && placesOf(party[11].heard, 2).at(-1) === 19, "nor do two who move among ten who stand");

  [a, b] = fill(2);
  a.go(1);
  pass(20);
  a.go(2);
  ok(placesOf(b.heard, 1).join() === "1", "a place close behind another waits");
  pass(30);
  ok(placesOf(b.heard, 1).join() === "1,2" && !timers.size, "a moment, and then goes by itself");

  [a, b] = fill(2);
  a.go(1);
  pass(20);
  a.go(2);
  pass(10);
  b.go(5);
  ok(timers.size === 0 && placesOf(b.heard, 1).at(-1) === 2, "a place that waits goes along with the next one, and its timer ends");

  const crowd = fill(10);
  for (let i = 0; i < 20; i++) for (const p of crowd) p.go(i), pass(10);
  pass(100);
  ok(crowd[0].heard.length <= 23, `ten players moving are still sent together, ten times a second (${crowd[0].heard.length} messages in 2 s)`);
  ok(placesOf(crowd[0].heard, 10).at(-1) === 19, "and the last place of each arrives");
  [globalThis.setTimeout, globalThis.clearTimeout] = [realSet, realClear];
}
if (bad) process.exit(1);
