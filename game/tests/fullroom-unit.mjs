import { loadRoom } from "./helpers/room.mjs";

const { Room, HeldSlots, ROOM_CAP, PROTO } = await loadRoom(
  `export { HeldSlots } from "./src/net/resume.ts"; export { ROOM_CAP, PROTO } from "./src/net/protocol.ts";`,
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

class Socket {
  sent = [];
  closed = null;
  send(s) {
    this.sent.push(JSON.parse(s));
  }
  close(code) {
    this.closed ??= code;
  }
  serializeAttachment() {}
  first(tag) {
    return this.sent.find((m) => m[0] === tag);
  }
}
globalThis.WebSocketPair = class {
  0 = new Socket();
  1 = new Socket();
};
globalThis.Response = class {
  constructor(_body, init) {
    Object.assign(this, init);
  }
};

const LOOK = [1, 2, 3, 4, 5, 0, 0];
const token = (i) => `page${String(i).padStart(4, "0")}`;
function fullRoom() {
  const sockets = [];
  const nothing = () => {};
  const room = Object.assign(Object.create(Room.prototype), {
    ctx: { acceptWebSocket: (ws) => sockets.push(ws), getWebSockets: () => sockets, getWebSocketAutoResponseTimestamp: () => null, storage: { put: nothing } },
    conns: new Map(),
    held: new HeldSlots(),
    parked: new Map(),
    history: [],
    st: { f: nothing, tick: nothing, join: nothing, leave: nothing },
    snow: { joinMessages: () => [], sweep: () => [], leave: () => [] },
    heaps: { joinMarks: () => [] },
    roofs: { joinMarks: () => [] },
    drops: { empty: true, items: [], sweep: () => [], list: () => [], vouch: () => null },
  });
  room.armHeld = nothing;
  const enter = async (tok) => {
    await room.fetch({ method: "GET", url: "https://levi.test/api/ws?room=levi-1", headers: { get: () => "websocket" } });
    const ws = sockets.at(-1);
    await room.webSocketMessage(ws, JSON.stringify(["h", PROTO, "Aino", LOOK, tok, [0, 0, 0, "t", 1], 0]));
    return ws;
  };
  return { room, enter };
}

const { room, enter } = fullRoom();
const players = [];
for (let i = 1; i <= ROOM_CAP; i++) players.push(await enter(token(i)));
ok(
  players.every((ws, i) => ws.first("w")?.[1].id === i + 1),
  "forty players get in",
);

const late = await enter(token(99));
ok(late.first("f")?.[1] === "levi-2" && late.closed === 4001 && !late.first("w"), "the next one is sent to the next room");

const again = await enter(token(7));
ok(again.first("w")?.[1].id === 7 && again.first("w")[1].re === 1, "a player comes back to their own place while their old connection is still open");
ok(players[6].closed === 4003, "and the old connection is closed");

await room.webSocketClose(players[2], 1006, "");
const newcomer = await enter(token(98));
ok(!!newcomer.first("f"), "a newcomer does not take the place of someone who just dropped");
const back = await enter(token(3));
ok(back.first("w")?.[1].id === 3 && back.first("w")[1].players.length === ROOM_CAP - 1, "who comes back to it, in a room of forty");

await room.webSocketClose(players[4], 1000, "");
ok(!!(await enter(token(97))).first("w"), "a player who leaves makes room for a new one");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
