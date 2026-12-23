import { build } from "./helpers/build.mjs";
import { installStorageStub } from "./helpers/browser.mjs";
import { loadRoom, standRoom } from "./helpers/room.mjs";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

installStorageStub();
let now = 1000;
performance.now = () => now;
let socket;
globalThis.window = { setTimeout: () => 0, setInterval: () => 0, addEventListener() {} };
globalThis.document = { addEventListener() {}, visibilityState: "visible" };
globalThis.location = { search: "", protocol: "https:", host: "levi.test" };
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  sent = [];
  constructor() {
    socket = this;
  }
  send(m) {
    this.sent.push(m);
  }
  close() {
    this.readyState = 3;
  }
};

const out = await build({
  stdin: {
    contents: `export { NetClient } from "./src/net/client.ts"; export * from "./src/net/protocol.ts"; export { SendTurn } from "./src/npcshare/sendTurn.ts"; export { NpcShare } from "./src/npcshare/share.ts"; export { SEND_MS } from "./src/net/sendRule.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { NetClient, NpcShare, SEND_MS, SendTurn, FX_PAIR, NPC_MSG_MAX, NPC_RATE, NPC_ENTRIES_MAX, NPC_KIND, NPC_LOOK_LEN, NPC_RELAY_CM, SERVER_FX } = M;

const STATE = ["s", 100, 0, 200, 0, 0, 150, 0, 0, 0, 0, 0, ""];
const NPCS = ["l", [1, NPC_KIND.walker, 300, 0, 400, 0, 100, 0]];
const online = (fx) => {
  const nc = new NetClient({ welcome() {}, status() {}, notice() {} }, () => ["P", [0, 0, 0]]);
  nc.start("levi");
  const ws = socket;
  ws.onopen();
  ws.onmessage({ data: JSON.stringify(["w", { room: "levi", fx }]) });
  ws.sent.length = 0;
  return { nc, ws, said: () => ws.sent.splice(0).map((m) => (m === "ping" ? m : JSON.parse(m))) };
};
const tags = (list) => list.map((m) => (m[0] === "w" ? `w(${m[1][0]}${m[2][0]})` : m[0])).join(" ");

{
  const { nc, said } = online(SERVER_FX);
  nc.send(STATE);
  nc.send(NPCS);
  await null;
  ok(JSON.stringify(said()) === JSON.stringify([["w", STATE, NPCS]]), "a position and the villagers of one frame go in one message");
  nc.send(STATE);
  ok(nc.holdsState && said().length === 0, "a position waits for the end of the frame's work");
  await null;
  ok(!nc.holdsState && tags(said()) === "s", "and goes alone when no villagers come");
  nc.send(NPCS);
  ok(tags(said()) === "l", "villagers without a position go alone");
  nc.beforeSend = () => nc.send(STATE);
  nc.send(["q", "open", "x", []]);
  await null;
  ok(tags(said()) === "s q", "a message the room checks against my place arrives after that place");
  nc.beforeSend = null;
  nc.send(STATE);
  nc.send(STATE);
  nc.send(NPCS);
  await null;
  ok(tags(said()) === "s w(sl)", "two positions in one frame both go, in their order");
  nc.send(STATE);
  ok(nc.stateSoon, "right after a position the next one is near");
  now += 200;
  ok(!nc.stateSoon, "not when the last one is long ago");
  await null;
  said();
  nc.send(STATE);
  nc.stop();
  ok(tags(said()) === "s", "leaving sends the last position first");
}
{
  const { nc, said } = online(SERVER_FX & ~FX_PAIR);
  nc.send(STATE);
  ok(tags(said()) === "s" && !nc.holdsState && !nc.stateSoon, "an older server gets a position at once");
  nc.send(NPCS);
  ok(tags(said()) === "l", "and the villagers on their own");
}
{
  const { nc, ws, said } = online(SERVER_FX);
  ws.onmessage({ data: JSON.stringify(["w", { room: "levi", fx: SERVER_FX & ~FX_PAIR }]) });
  said();
  nc.send(STATE);
  nc.send(NPCS);
  ok(tags(said()) === "s l", "welcomed by an older server after a newer one, the page stops joining them");
}

/** a minute of frames: positions on the game's own clock, pose messages when their turn comes */
const minute = (frameMs, pairs) => {
  const turn = new SendTurn();
  let due = 0;
  const r = { sent: 0, joined: 0, gap: 0 };
  let stated = -1e9;
  let last = 0;
  for (let t = frameMs; t < 60_000; t += frameMs) {
    due += frameMs;
    const state = due >= SEND_MS;
    if (state) due = Math.min(due - SEND_MS, SEND_MS);
    if (state) stated = t;
    turn.add(frameMs / 1000);
    if (!turn.take(pairs && state, pairs && t - stated < 150)) continue;
    r.sent++;
    if (state) r.joined++;
    r.gap = Math.max(r.gap, t - last);
    last = t;
  }
  return r;
};
for (const ms of [8.3, 16.7, 33.3, 50, 66.7, 76, 83.3, 100, 125]) {
  const [old, now] = [minute(ms, false), minute(ms, true)];
  ok(now.sent <= 5.1 * 60, `${ms} ms frames: at most five pose messages a second (${(now.sent / 60).toFixed(1)}), the room takes ${NPC_RATE}`);
  ok(now.sent >= old.sent * 0.97, `${ms} ms frames: and no fewer than without the joining (${old.sent} then, ${now.sent} now)`);
  ok(now.joined >= now.sent * 0.9, `${ms} ms frames: nearly all go with a position (${now.joined} of ${now.sent})`);
}
{
  const turn = new SendTurn();
  turn.add(0.3);
  ok(turn.take(false, false), "a pose message goes when its time has come");
  turn.add(0.01);
  ok(!turn.take(true, true), "the next one waits");
  const share = Object.assign(Object.create(NpcShare.prototype), { turn, takes: [], taken: new Map(), time: 1 });
  Object.defineProperty(share, "animalsOn", { value: true });
  share.animalAdopted(513, 1, 0, 1, 0);
  ok(share.takes.length === 1 && turn.take(false, true), "an animal I take over is told in the same frame, with or without a position");
}

{
  let clock = 1_800_000_000_000;
  Date.now = () => clock;
  const { Room } = await loadRoom();
  const heard = [];
  const socketOf = (id, list) => ({
    deserializeAttachment: () => ({ id, nick: `P${id}`, s: null, rx: 0, fx: SERVER_FX }),
    serializeAttachment() {},
    send: (m) => list.push(JSON.parse(m)),
    close() {},
  });
  const room = standRoom(Room, { flushTimer: null, lastFlush: 0, reapT: clock, held: { map: new Map() } });
  const [a, b] = [socketOf(1, []), socketOf(2, heard)];
  await room.webSocketMessage(b, JSON.stringify(STATE));
  heard.length = 0;
  const strikes = () => room.conns.get(a)?.strikes ?? 0;
  const tell = async (m) => {
    clock += 1000;
    room.reapT = clock;
    await room.webSocketMessage(a, typeof m === "string" ? m : JSON.stringify(m));
    return heard.splice(0);
  };

  let got = await tell(["w", STATE, NPCS]);
  const list = got.find((m) => m[0] === "L");
  ok(
    got.some((m) => m[0] === "S" && m[2][0][0] === 1 && m[2][0][2] === 100),
    "the room passes the position on",
  );
  ok(JSON.stringify(list?.slice(3)) === JSON.stringify(NPCS.slice(1)) && list[1] === 1, "and the villagers");

  const away = [...STATE];
  away[1] = NPC_RELAY_CM * 3;
  got = await tell(["w", away, NPCS]);
  ok(!got.some((m) => m[0] === "L"), "villagers are checked against the position beside them, not the one before");

  const full = Array.from({ length: NPC_ENTRIES_MAX }, (_, i) => [
    200 + i,
    NPC_KIND.walker,
    -141400.25,
    100000,
    -183400,
    4095,
    3000,
    2147483647,
    ...Array(NPC_LOOK_LEN)
      .fill(16777215)
      .slice(0, i < 10 ? NPC_LOOK_LEN : 0),
  ]);
  const there = ["s", -141400, 100000, -183400, 4095, 0, 30000, 100, 2147483647, 100, 9, 16777215, ""];
  await room.webSocketMessage(b, JSON.stringify(there));
  heard.length = 0;
  got = await tell(["w", there, ["l", ...full]]);
  ok(
    JSON.stringify(["w", there, ["l", ...full]]).length > NPC_MSG_MAX && JSON.stringify(["l", ...full]).length <= NPC_MSG_MAX,
    "a full pair is longer than villagers alone may be",
  );
  ok(got.find((m) => m[0] === "L")?.length === 3 + NPC_ENTRIES_MAX, "and it is let through");

  ok(strikes() === 0, "none of these counts against the player");
  const wrong = [
    ["w"],
    ["w", STATE],
    ["w", NPCS, STATE],
    ["w", STATE, STATE],
    ["w", STATE, ["c", "hello"]],
    ["w", STATE, NPCS, NPCS],
    ["w", "s", "l"],
    ["w", null, null],
  ];
  for (const m of wrong) {
    room.conns.get(a).strikes = 0;
    got = await tell(m);
    ok(got.length === 0 && strikes() === 2, `${JSON.stringify(m).slice(0, 40)} is refused`);
  }
  room.conns.get(a).strikes = 0;
  got = await tell(JSON.stringify(["w", STATE, [...NPCS, "x".repeat(5000)]]));
  ok(got.length === 0 && strikes() === 5, "so is one that is too long");

  const burst = async (m) => {
    const conn = room.conns.get(a);
    Object.assign(conn, { strikes: 0, stateTok: 150, stateT: clock, npcTok: undefined, npcT: undefined });
    heard.length = 0;
    for (let i = 0; i < 200; i++) await room.webSocketMessage(a, JSON.stringify(m));
    return { villagers: heard.filter((h) => h[0] === "L").length, strikes: conn.strikes };
  };
  await room.webSocketMessage(b, JSON.stringify(STATE));
  await tell(STATE);
  got = await burst(["w", STATE, NPCS]);
  ok(got.villagers === NPC_RATE + 2, `of 200 pairs at once the villagers of ${got.villagers} are passed on`);
  ok(got.strikes === 50 + 200 - (NPC_RATE + 2), "and every position and every villager message over its own limit counts");
}
if (bad) process.exit(1);
