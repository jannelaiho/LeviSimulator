import { loadRoom, standRoom } from "./helpers/room.mjs";

const { Room, HeldSlots, ROOM_CAP, PROTO, SERVER_FX, FX_INVITE_EXCEPT } = await loadRoom(
  `export { HeldSlots } from "./src/net/resume.ts"; export { ROOM_CAP, PROTO, SERVER_FX, FX_INVITE_EXCEPT } from "./src/net/protocol.ts";`,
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
  const room = standRoom(Room, {
    ctx: { acceptWebSocket: (ws) => sockets.push(ws), getWebSockets: () => sockets, getWebSocketAutoResponseTimestamp: () => null, storage: { put: nothing } },
    held: new HeldSlots(),
  });
  room.armHeld = nothing;
  const enter = async (tok, nick = "Aino") => {
    await room.fetch({ method: "GET", url: "https://levi.test/api/ws?room=levi-1", headers: { get: () => "websocket" } });
    const ws = sockets.at(-1);
    await room.webSocketMessage(ws, JSON.stringify(["h", PROTO, nick, LOOK, tok, [0, 0, 0, "t", 1], 0]));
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

{
  const { room, enter } = fullRoom();
  const [host, muted, friend] = [await enter(token(1)), await enter(token(2)), await enter(token(3))];
  const conn = room.conns.get(host);
  conn.a.s = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  const invite = async (...more) => {
    conn.invT = conn.invAllT = 0;
    conn.invPair = undefined;
    for (const ws of [muted, friend]) ws.sent.length = 0;
    await room.webSocketMessage(host, JSON.stringify(["v", 0, "meet", 0, 0, "", "Meet", 0, ...more]));
    return [muted, friend].map((ws) => ws.sent.filter((m) => m[0] === "V").length).join();
  };
  ok((await invite()) === "1,1", "an invitation to everyone from an older game reaches everyone");
  ok((await invite([2])) === "0,1", "a new one leaves out the players it is not for");
  ok(friend.sent.find((m) => m[0] === "V").length === 9, "and does not tell the others who that is");
  ok((await invite(["2"])) === "0,0" && (await invite([2], 1)) === "0,0", "a list that makes no sense is refused");
  ok((await invite(Array.from({ length: ROOM_CAP }, (_, i) => i + 1))) === "0,0", "so is one longer than a room");
  conn.invT = conn.invAllT = 0;
  await room.webSocketMessage(host, JSON.stringify(["v", 3, "meet", 0, 0, "", "Meet", 0, [2]]));
  ok(!friend.sent.some((m) => m[0] === "V"), "and one on an invitation to a single player");
  ok((SERVER_FX & FX_INVITE_EXCEPT) !== 0, "the server tells the game that it knows such lists");
}

{
  const { room, enter } = fullRoom();
  const say = (ws, ...m) => room.webSocketMessage(ws, JSON.stringify(m));
  const inCall = async (i) => {
    const pair = [await enter(token(i), `Bert${i}`), await enter(token(i + 1), `Cilla${i}`)];
    const [a, b] = pair.map((ws) => ws.first("w")[1].id);
    for (const ws of pair) await say(ws, "a", 1, 0, 0);
    await say(pair[0], "z", "ring", b);
    await say(pair[1], "z", "accept", a);
    return { pair, a, b };
  };
  const heard = (ws) => ws.sent.filter((m) => m[0] === "Z" && m[1] === "hangup").join(" ");

  const broken = await inCall(1);
  await room.webSocketClose(broken.pair[0], 1006, "");
  ok(heard(broken.pair[1]) === `Z,hangup,${broken.a},lost`, `a friend in a call hears that the connection was lost (${heard(broken.pair[1])})`);

  const left = await inCall(3);
  await room.webSocketClose(left.pair[0], 1000, "");
  ok(heard(left.pair[1]) === `Z,hangup,${left.a}`, `and an ordinary hang-up when the player leaves (${heard(left.pair[1])})`);

  const replaced = await inCall(5);
  const back = await enter(token(5), "Bert5");
  ok(heard(replaced.pair[1]) === `Z,hangup,${replaced.a},lost`, "a player back before the old connection was missed is taken out of the call too");
  await say(back, "a", 1, 0, 0);
  await say(back, "z", "ring", replaced.b);
  ok(
    back.sent.some((m) => m[1] === "ringing"),
    "so the friend is not busy",
  );
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
