import { loadRoom } from "./helpers/room.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const H = 3_600_000;
const START = 1_800_000_000_000;
let now = START;
Date.now = () => now;
globalThis.setTimeout = () => 1;
globalThis.clearTimeout = () => {};
globalThis.WebSocketRequestResponsePair = class {};
const { Room } = await loadRoom();

/** One room's storage and alarm; `wake` is the object starting anew over them. */
function world(chat) {
  const disk = new Map(chat ? [["chat", chat]] : []);
  const w = { disk, alarm: null, sets: 0, writes: 0, sockets: [] };
  const storage = {
    get: async (k) => structuredClone(disk.get(k)),
    put: async (k, v) => void (disk.set(k, structuredClone(v)), w.writes++),
    delete: async (k) => disk.delete(k),
    getAlarm: async () => w.alarm,
    setAlarm: async (at) => {
      if (!Number.isFinite(at)) throw new TypeError("setAlarm: not a time");
      w.alarm = at;
      w.sets++;
    },
  };
  w.wake = async () => {
    let ready;
    const ctx = {
      storage,
      setWebSocketAutoResponse() {},
      getWebSockets: () => [],
      getWebSocketAutoResponseTimestamp: () => null,
      blockConcurrencyWhile: (f) => (ready = f()),
    };
    w.room = new Room(ctx, {});
    w.room.ctx ??= ctx;
    await ready;
  };
  w.say = (text) => {
    const heard = [];
    const conn = { a: { id: 1, nick: "Aino" }, chatTok: 3, chatT: now };
    w.room.conns.set({ send: (m) => heard.push(m) }, conn);
    w.room.chat({}, conn, text, now, "Aino");
    return heard;
  };
  /** time passes; the room sleeps, and an alarm that comes due wakes it */
  w.pass = async (ms) => {
    const end = now + ms;
    for (let rings = 0; w.alarm !== null && w.alarm <= end; rings++) {
      if (rings > 20) throw new Error("the alarm rings for ever");
      now = Math.max(now, w.alarm);
      w.alarm = null;
      await w.wake();
      await w.room.alarm();
    }
    now = end;
  };
  w.lines = () => (disk.get("chat") ?? []).map((l) => l[1]);
  return w;
}

{
  const w = world();
  await w.wake();
  ok(w.alarm === null, "a room without chat sets no alarm");
  ok(w.say("hello").length > 0, "a line reaches the players");
  for (let i = 0; i < 20; i++) (now += 1000), w.say(`line ${i}`);
  ok(w.sets === 1, "a chat of many lines sets one alarm");
  await w.pass(1.9 * H);
  ok(w.lines().length === 21, "lines younger than two hours stay");
  await w.pass(2.2 * H);
  ok(!w.disk.has("chat") && w.alarm === null, "then all is gone, although nobody came back, and the room is left to sleep");
}
{
  const w = world();
  await w.wake();
  w.say("early");
  await w.pass(1.5 * H);
  w.say("late");
  await w.pass(0.6 * H);
  ok(w.lines().join() === "late", "an old line goes while a younger one stays");
  await w.pass(1.5 * H);
  ok(!w.disk.has("chat"), "which goes in its turn");
}
{
  now = START;
  const w = world([
    ["Aino", "from an older version", START - 1000],
    ["Boris", "without a time", undefined],
  ]);
  await w.wake();
  ok(w.alarm === START - 1000 + 2 * H, "chat stored by an older version gets its alarm when the room next wakes");
  await w.wake();
  ok(w.sets === 1, "waking again sets no second one");
  await w.pass(3 * H);
  ok(!w.disk.has("chat"), "and is cleared");
}
{
  const w = world([["Boris", "without a time", undefined]]);
  await w.wake();
  await w.pass(1);
  ok(!w.disk.has("chat"), "a line without a time is cleared at once");
}
{
  const w = world();
  await w.wake();
  w.say("early");
  now += 1.5 * H;
  w.say("late");
  const ring = async () => {
    now = w.alarm;
    w.alarm = null;
    await w.room.alarm();
  };
  await ring();
  ok(w.lines().join() === "late" && w.alarm === now + 1.5 * H, "a room that never slept sets the next alarm for the younger line");
  const { storage } = w.room.ctx;
  const { delete: remove } = storage;
  storage.delete = async () => {
    throw new Error("the disk is busy");
  };
  now = w.alarm;
  w.alarm = null;
  const failed = await w.room.alarm().then(
    () => false,
    () => true,
  );
  ok(failed && w.lines().join() === "late", "a clean-up that fails says so, and Cloudflare rings again");
  storage.delete = remove;
  await w.room.alarm();
  ok(!w.disk.has("chat") && w.alarm === null, "the second ring clears the chat");
}
if (bad) process.exit(1);
