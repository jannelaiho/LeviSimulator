import { loadRoom, questRoom } from "./helpers/room.mjs";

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
const room = Object.assign(Object.create(Room.prototype), { st: { f: () => {} }, scheduleFlush: () => {} });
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
if (bad) process.exit(1);
