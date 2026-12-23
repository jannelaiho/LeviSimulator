import { loadRoom } from "./helpers/room.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const LOOK = [1, 2, 3, 4, 5, 0, 0];
let now = 1_800_000_000_000;
Date.now = () => now;
let timers = [];
let nextTimer = 1;
globalThis.setTimeout = (f, ms = 0) => {
  timers.push({ id: nextTimer, at: now + ms, f });
  return nextTimer++;
};
globalThis.clearTimeout = (id) => {
  timers = timers.filter((t) => t.id !== id);
};
const wait = (ms) => {
  const end = now + ms;
  for (;;) {
    const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!due) break;
    timers = timers.filter((t) => t !== due);
    now = Math.max(now, due.at);
    due.f();
  }
  now = end;
};
globalThis.WebSocketRequestResponsePair = class {};

const { Room, PROTO, PK, PARKED_LEN, DROP_TAG, OP_DROP, OP_GRAB, CODE_DRINK, place } = await loadRoom(
  `export { PROTO, PK, PARKED_LEN } from "./src/net/protocol.ts"; export { DROP_TAG, OP_DROP, OP_GRAB, CODE_DRINK } from "./src/drops/proto.ts"; export { place } from "./src/place/index.ts";`,
);

class Socket {
  sent = [];
  att = null;
  serializeAttachment(a) {
    this.att = structuredClone(a);
  }
  deserializeAttachment() {
    return structuredClone(this.att);
  }
  send(s) {
    this.sent.push(JSON.parse(s));
  }
  close() {}
}

/** The room of one server; `start` throws the object away and keeps what was stored, and the given connections (hibernation). */
class Server {
  disk = new Map();
  constructor() {
    this.sockets = [];
  }
  async start(sockets = []) {
    this.sockets = sockets;
    timers = [];
    let ready;
    const ctx = {
      storage: {
        get: async (k) => structuredClone(this.disk.get(k)),
        put: async (k, v) => void this.disk.set(k, structuredClone(v)),
      },
      setWebSocketAutoResponse() {},
      getWebSockets: () => this.sockets,
      getWebSocketAutoResponseTimestamp: () => null,
      blockConcurrencyWhile: (f) => (ready = f()),
    };
    this.room = new Room(ctx, {});
    this.room.ctx ??= ctx;
    await ready;
  }
  join(nick, tok) {
    const ws = new Socket();
    ws.serializeAttachment({ room: "levi", id: 0, nick: "", look: null, s: null, rx: 0 });
    this.sockets.push(ws);
    this.say(ws, ["h", PROTO, nick, LOOK, tok, [0, 0, 0, "dev"], 0xffff]);
    return { ws, w: ws.sent.find((m) => m[0] === "w")[1] };
  }
  say(ws, m) {
    return this.room.webSocketMessage(ws, JSON.stringify(m));
  }
}
const TOK = { a: "aaaaaaaaaa", b: "bbbbbbbbbb", c: "cccccccccc" };
const names = (w) =>
  w.players
    .map((p) => `${p.id}:${p.nick}`)
    .sort()
    .join();

const srv = new Server();
await srv.start();
const a = srv.join("Aino", TOK.a);
const b = srv.join("Boris", TOK.b);
const c = srv.join("Cilla", TOK.c);
ok([a, b, c].map((p) => p.w.id).join() === "1,2,3" && !a.w.re, "three newcomers get the ids 1, 2 and 3");
for (const p of [a, b, c]) srv.room.conns.get(p.ws).a.s = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
const car = [17, 0, 0, 0, 0, 0, 0, 0, PK.taken];
await srv.say(b.ws, ["k", ...car, ...Array(PARKED_LEN - car.length).fill(0)]);
await srv.say(a.ws, [DROP_TAG, OP_DROP, 1, CODE_DRINK, 0, 0, 0, 0, 0, 0]);
wait(3000);

await srv.start();
const c2 = srv.join("Cilla", TOK.c);
ok(c2.w.id === 3 && c2.w.re === 1, "after a restart the first one back keeps their id, whatever the order");
ok(names(c2.w) === "1:Aino,2:Boris", "and is told of the others, who are only on their way back");
ok(c2.w.parked?.[0]?.[8] & PK.taken, "the car Boris drives is still his, not parked for anyone to take");
ok(c2.w.drops?.length === 1, "what Aino put on the ground is still there");
const d = srv.join("Doris", "dddddddddd");
ok(d.w.id === 4 && !d.w.re, "somebody new gets none of the ids that are waited for");
const b2 = srv.join("Boris", TOK.b);
ok(b2.w.id === 2 && b2.w.nick === "Boris" && b2.w.re === 1, "a later one keeps id and name too");
ok(!c2.ws.sent.some((m) => m[0] === "l"), "nobody is said to have left");
wait(31_000);
ok(c2.ws.sent.filter((m) => m[0] === "l").join() === "l,1", "who does not come back in time is announced as gone, once");
wait(1000);

await srv.start();
const e = srv.join("Emma", "eeeeeeeeee");
ok(e.w.id === 1 && names(e.w) === "2:Boris,3:Cilla,4:Doris", "the next restart no longer waits for them");

await srv.room.webSocketClose(e.ws, 1000, "");
srv.sockets = [];
wait(31_000);
await srv.start();
ok(!srv.join("Aino", TOK.a).w.players.length, "a room everybody left holds nobody after a restart");

const room = async (...who) => {
  const s = new Server();
  await s.start();
  const ps = who.map((n) => s.join(n, n.toLowerCase().repeat(3)));
  wait(3000);
  return [s, ...ps];
};
const left = (p) => p.ws.sent.filter((m) => m[0] === "l").join();
const TWO = ["Aino", "Boris"];
const tok = (n) => n.toLowerCase().repeat(3);
{
  const [s, p] = await room(...TWO);
  await s.start(s.sockets);
  wait(40_000);
  ok(!left(p) && !s.room.held.map.size, "a room that only slept, with everyone still connected, waits for nobody and says nobody left");
}
{
  const [s, p] = await room(...TWO);
  await s.room.webSocketClose(p.ws, 1000, "");
  wait(1000);
  await s.start();
  ok(names(s.join("Doris", "dddddddddd").w) === "2:Boris", "who said goodbye just before a restart is not waited for");
}
{
  const [s] = await room(...TWO);
  await s.start();
  s.join("Boris", tok("Boris"));
  wait(3000);
  await s.start();
  ok(s.join("Aino", tok("Aino")).w.re === 1, "who was still on the way back at a second restart keeps the place");
}
{
  const [s] = await room(...TWO);
  await s.start();
  wait(32_000);
  ok(!s.disk.get("roster").players.length, "a restarted room nobody comes back to forgets them by itself");
}
{
  const [s, p] = await room(...TWO);
  s.room.conns.get(p.ws).a.s = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  await s.say(p.ws, [DROP_TAG, OP_DROP, 1, CODE_DRINK, 0, 0, 0, 0, 0, 0]);
  wait(3000);
  await s.say(p.ws, [DROP_TAG, OP_GRAB, s.room.drops.items[0][0] ?? s.room.drops.items[0].id]);
  ok(!s.room.drops.items.length, "the thing on the ground is picked up");
  await s.start();
  ok(!s.join("Aino", tok("Aino")).w.drops, "a restart right after does not lay it out again");
}
{
  const [s] = await room(...TWO);
  const { at } = s.disk.get("roster");
  for (let i = 0; i < 20; i++) {
    now += 20_000;
    await s.start(s.sockets);
    await s.say(s.sockets[0], ["s"]);
    wait(1000);
  }
  ok(s.disk.get("roster").at === at, "a room that wakes for every message of a lone player does not save the list each time");
  now += 86_400_000;
  await s.start();
  const w = s.join("Aino", "newtabnewtab").w;
  ok(w.nick === "Aino" && !w.players.length, "the next day nobody is waited for and the name is free");
}
{
  const [s, p] = await room(...TWO);
  s.room.conns.get(p.ws).a.s = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  for (let i = 0; i < 200; i++) {
    await s.say(p.ws, ["s", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""]);
    now += 11_000;
    for (const c of s.room.conns.values()) c.a.rx = now;
    wait(1000);
  }
  await s.start();
  ok(s.join("Aino", tok("Aino")).w.re === 1, "after a long quiet evening a restart still finds everyone");
}

{
  const roofs = new Server();
  await roofs.start();
  const { ws } = roofs.join("Aino", TOK.a);
  const [x, z] = place.roofs[1].map((n) => n * 100);
  roofs.room.conns.get(ws).a.s = [x, 0, z, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  for (const part of [3, 4]) {
    await roofs.say(ws, ["q", "mark", "roofload", [1, part, 80, x, z]]);
    wait(3000);
  }
  await roofs.start();
  const heard = roofs.join("Boris", TOK.b).ws.sent.filter((m) => m[0] === "Q" && m[4] === "roofload");
  ok(
    heard.length === 1 && heard[0][3] === "roster" && heard[0][5][3] === `${"0".repeat(6)}2828${"0".repeat(14)}`,
    `after a restart one who joins hears of both roof parts cleared before it (${JSON.stringify(heard)})`,
  );
}

process.exit(bad ? 1 : 0);
