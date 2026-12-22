import { build } from "esbuild";
import { installStorageStub } from "./helpers/browser.mjs";
import { loadRoom } from "./helpers/room.mjs";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

installStorageStub();
let now = 1000;
performance.now = () => now;
const sockets = [];
const ticks = [];
globalThis.window = { setTimeout: () => 0, setInterval: (f) => ticks.push(f), addEventListener() {} };
globalThis.document = { addEventListener() {}, visibilityState: "visible" };
globalThis.location = { search: "", protocol: "https:", host: "levi.test" };
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  sent = [];
  constructor() {
    sockets.push(this);
  }
  send(m) {
    this.sent.push(m);
  }
  close() {}
};

const out = await build({
  stdin: {
    contents: `export { NetClient } from "./src/net/client.ts"; export { SendClock, sendGap, stateDue, watchersIn } from "./src/net/sendRule.ts"; export { heliToWire, paxToWire } from "./src/heli/wire.ts"; export { FX_AUDIENCE, FX_TALK, VEHICLES, SERVER_FX, helloFx } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { NetClient, SendClock, sendGap, stateDue, watchersIn, FX_AUDIENCE, FX_TALK, SERVER_FX, VEHICLES, helloFx, heliToWire, paxToWire } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

ok((SERVER_FX & FX_AUDIENCE) !== 0 && helloFx(FX_AUDIENCE) === FX_AUDIENCE, "the server announces and keeps the audience bit");
const me = (x, z, { speed = 0, interior = "", veh = 0, vcol = 0 } = {}) => [x * 100, 0, z * 100, 0, 0, speed * 100, 0, 0, 0, veh, vcol, interior];
const other = (x, z, speed = 0, interior = "", vcol = 0) => {
  const pose = { x, z, speed, interior, mode: "walk", veh: 0, vcol };
  return { samples: [{ ...pose, x: 9e9, interior: "" }, pose] };
};
const gapTo = (mine, ...others) => sendGap(FX_AUDIENCE, 0, mine, others);
const APART = gapTo(me(0, 0), other(5000, 0));
ok(gapTo(me(0, 0)) === 3000, "nobody else in the room: a position every three seconds");
ok(sendGap(FX_AUDIENCE, 1, me(0, 0), []) === 0 && sendGap(FX_AUDIENCE, 1, me(0, 0), [other(5000, 0)]) === 0, "a webcam watcher brings the full rate");
ok(
  sendGap(FX_TALK, 0, me(0, 0), []) === 0 && sendGap(FX_TALK, 0, me(0, 0), [other(5000, 0)]) === 0,
  "an older server that says nothing about watchers always gets the full rate",
);
ok(APART > 400 && APART <= 500, "a friend kilometres away: about twice a second");
ok(gapTo(me(0, 0), other(449, 0)) === 0 && gapTo(me(0, 0), other(0, 451)) === APART, "the full rate starts at 450 m");
ok(gapTo(me(0, 0), other(5000, 0), other(20, 0)) === 0, "one near player among far ones is enough");
ok(gapTo(me(0, 0), { samples: [] }) === 0, "a player not heard yet counts as near");
ok(gapTo(me(0, 0, { speed: 40 }), other(680, 0, 40)) === 0, "two fast cars get the full rate seconds before they are within 450 m");
ok(gapTo(me(0, 0, { speed: 1.5 }), other(600, 0, 1.5)) === APART, "two walkers do not");
ok(
  gapTo(me(0, 0, { vcol: heliToWire(0, 0, 1) }), other(760, 0, 0, "", paxToWire(3, 1))) === 0,
  "nor do helicopters, whose state says speed 0, meet at the slow rate",
);
ok(gapTo(me(0, 0, { veh: VEHICLES.indexOf("taxi") + 1 }), other(530, 0)) === 0, "a taxi passenger counts as moving");
ok(gapTo(me(3, 3, { interior: "v12" }), other(4, 4, 0, "v12")) === 0, "two in the same room are near");
ok(
  gapTo(me(3, 3, { interior: "v12" }), other(4, 4)) === APART && gapTo(me(3, 3), other(4, 4, 0, "v12")) === APART,
  "indoor and outdoor coordinates are not compared",
);
const doorOf = (id) => (id === "v12" ? { x: 1000, z: 500 } : null);
const gapAt = (mine, ...others) => sendGap(FX_AUDIENCE, 0, mine, others, doorOf);
const inBar = (x) => me(x, 3, { interior: "v12" });
ok(
  gapAt(inBar(3), other(1100, 500)) === 0 && gapAt(me(1100, 500), other(3, 3, 0, "v12")) === 0,
  "one in a building and one outside its door get the full rate, both ways",
);
ok(
  [
    [1160, 500],
    [1000, 660],
    [1000, -500],
  ].every(([x, z]) => gapAt(inBar(3), other(x, z)) === APART && gapAt(me(x, z), other(3, 3, 0, "v12")) === APART),
  "not when the one outside is over 150 m from the door",
);
ok(
  gapAt(inBar(3), other(1200, 500, 20)) === 0 && gapAt(me(1200, 500, { speed: 20 }), other(3, 3, 0, "v12")) === 0,
  "a car that comes towards the door gets it seconds earlier",
);
ok(
  gapAt(inBar(3), other(1300, 500, 0, "", heliToWire(0, 0, 1))) === 0 && gapAt(me(1300, 500, { vcol: heliToWire(0, 0, 1) }), other(3, 3, 0, "v12")) === 0,
  "and so does a helicopter, whose state says speed 0",
);
ok(
  gapAt(me(3, 3, { interior: "v7" }), other(4, 4, 0, "v12")) === APART && gapAt(me(3, 3, { interior: "v7" }), other(4, 4)) === APART,
  "two in different buildings are apart, and so is one whose door is not known",
);
ok(
  gapAt(me(0, 0), other(3, 3, 0, "v12"), other(20, 0)) === 0 && gapAt(inBar(3), other(4, 4, 0, "v7"), other(1100, 500)) === 0,
  "somebody far away in a building does not hide a near player after them",
);
ok(stateDue(true, 100, 0) && !stateDue(false, 100, 0), "near others every change goes out, and nothing without one");
ok(!stateDue(true, 400, APART) && stateDue(true, 500, APART) && !stateDue(false, 500, APART), "apart a change waits for its turn");
ok(!stateDue(true, 2900, 3000) && stateDue(true, 3000, 3000), "alone a change waits three seconds");
ok(stateDue(false, 20_001, 3000) && stateDue(false, 20_001, 0), "the keepalive goes out either way");

const clock = new SendClock();
const sentIn = (from, to, gap, pose = (t) => me(t / 100, 0)) => {
  let n = 0;
  for (let t = from; t < to; t += 100) if (clock.take(pose(t), t, gap, false)) n++;
  return n;
};
ok(sentIn(0, 60_000, 0) === 600 && sentIn(60_000, 120_000, APART) === 120, "a moving player sends 600 positions a minute near others and 120 apart");
ok(!clock.take(me(9999, 0), 120_000, 0, true), "near others no extra position goes before another message");
ok(
  clock.take(me(9999, 0), 120_010, APART, true) && !clock.take(me(9999, 0), 120_020, APART, true),
  "apart a changed position goes before it, an unchanged one does not",
);
ok(!clock.take(me(9998, 0), 120_030, APART, false) && clock.take(me(3, 3, { interior: "v12" }), 120_040, APART, false), "going through a door is told at once");
clock.reset();
ok(clock.take(me(3, 3, { interior: "v12" }), 120_050, 3000, false), "after a reconnect the room gets a position at once");

ok(watchersIn({ wt: 2 }) === 2 && watchersIn({}) === 0 && watchersIn({ wt: "2" }) === 0, "a welcome without a watcher count means none");

const seen = [];
const statuses = [];
const nc = new NetClient({ welcome() {}, states() {}, watchers: (n) => seen.push(n), status: (s, why) => statuses.push(`${s} ${why}`.trim()) }, () => [
  "P",
  [0, 0, 0],
]);
const hear = (m) => sockets.at(-1).onmessage({ data: typeof m === "string" ? m : JSON.stringify(m) });
const later = (ms, answer) => {
  for (let t = 0; t < ms; t += 4000) {
    now += 4000;
    if (nc.status !== "offline") ticks.at(-1)();
    if (nc.status !== "offline") hear("pong");
    if (answer && nc.status !== "offline") hear(answer);
  }
};
nc.start();
sockets.at(-1).onopen();
later(20_000);
ok(nc.status === "offline" && statuses.at(-1) === "offline no answer", "a socket that opens but never gets a welcome counts as offline, pongs or not");

nc.start();
sockets.at(-1).onopen();
hear(["w", { room: "levi" }]);
ok(nc.status === "online", "a welcome puts it online");
hear(["E", 2]);
hear(["E", "x"]);
ok(seen.length === 1 && seen[0] === 2, "the watcher count is heard, and nonsense is not");
later(60_000);
ok(nc.status === "online", "a player who sends nothing is owed nothing");
nc.beforeSend = () => nc.send(["s", 1]);
nc.send(["c", "hi"]);
ok(
  sockets
    .at(-1)
    .sent.slice(-2)
    .map((m) => JSON.parse(m)[0])
    .join() === "s,c",
  "another message is preceded by the state it is checked against",
);
const before = sockets.at(-1).sent.length;
nc.send(["l"]);
ok(sockets.at(-1).sent.length === before + 1, "a villager message is not");
nc.beforeSend = null;
hear(["S", 1, []]);
nc.send(["s", 1]);
later(12_000, ["S", 1, []]);
ok(nc.status === "online", "an answered state keeps it online");
for (let i = 0; i < 5; i++) {
  nc.send(["s", i]);
  later(4000);
}
ok(nc.status === "offline" && statuses.at(-1) === "offline no answer", "a room that stops answering counts as offline although pongs still come");
nc.stop();

nc.start();
sockets.at(-1).onopen();
hear(["w", { room: "levi" }]);
nc.send(["s", 1]);
now += 300_000;
ticks.at(-1)();
ok(nc.status === "online", "a page that slept reads the answers that came meanwhile before it gives up");
later(20_000);
ok(nc.status === "offline", "and gives up when there were none");
nc.stop();

const { Room } = await loadRoom();
const heard = [];
const room = Object.assign(Object.create(Room.prototype), {
  conns: new Map(),
  send: (ws, m) => heard.push([ws.name, ...m]),
  st: { f() {}, join() {}, leave() {} },
  held: { map: new Map(), take: () => null },
  drops: { sweep: () => [], items: [], vouch: () => null, empty: true },
  snow: { joinMessages: () => [], leave: () => [] },
  heaps: { joinMarks: () => [[100, 200, 5, 900, 2000]] },
  roofs: { joinMarks: () => [[2, 20_000, 1, "00", "00"]] },
  parked: new Map(),
  history: [],
  dpHolder: null,
});
for (const quiet of ["expireHeld", "snowSweep", "snowSent", "statsTick", "reap", "releaseCars", "viewersSoon", "broadcast", "saveRoster"])
  room[quiet] = () => {};
const enter = (name, fx, watch) => {
  const ws = { name, serializeAttachment() {} };
  const conn = { a: { room: "levi", id: 0, nick: "", look: null, s: null, rx: 0 } };
  room.conns.set(ws, conn);
  heard.length = 0;
  room.hello(ws, conn, ["h", 1, name, [0, 0, 0, 0, 0, 0, 0], null, [0, 0, 0, "dev"], fx, ...(watch ? [1] : [])]);
  return ws;
};
const told = () => heard.filter((m) => m[1] === "E").map((m) => `${m[0]}${m[2]}`);
const welcomed = () => heard.find((m) => m[1] === "w")?.[2];
enter("Aino", SERVER_FX);
ok(welcomed() && welcomed().wt === undefined && told().length === 0, "a player joining an unwatched room hears of no watchers");
enter("Olli", FX_TALK);
const heaps = () => heard.filter((m) => m[1] === "Q" && m[5] === "cannon").map((m) => m[6].join());
ok(heaps().join("|") === "100,200,5,900,2000", "a player who joins later hears of the snow cannons' heaps");
const roofs = () => heard.filter((m) => m[1] === "Q" && m[5] === "roofload").map((m) => `${m[2]} ${m[4]} ${m[6].join()}`);
ok(roofs().join("|") === "-1 roster 2,20000,1,00,00", "and of the roofs cleared today");
const cam = enter("Cam", SERVER_FX, true);
ok(told().join() === "Aino1", `a webcam watcher coming is told to players who know the message, and to nobody else (${told()})`);
enter("Eeva", SERVER_FX);
ok(welcomed().wt === 1, "a player joining a watched room is told in the welcome");
enter("Old", FX_TALK);
ok(welcomed().wt === undefined, "an older client's welcome is unchanged");
heard.length = 0;
room.leave(cam);
ok(told().join() === "Aino0,Eeva0", `a watcher leaving is told too (${told()})`);

if (bad) process.exit(1);
