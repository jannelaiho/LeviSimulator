import { loadRoom } from "./helpers/room.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
let now = 1_800_000_000_000;
Date.now = () => now;

const { Room, MAX_MSG_BYTES, CHAT_MAX, INVITE_LABEL_MAX, STATE_LEN, cleanChat, validState, validInvite } = await loadRoom(
  `export { MAX_MSG_BYTES, CHAT_MAX, INVITE_LABEL_MAX, STATE_LEN, cleanChat, validState, validInvite } from "./src/net/protocol.ts";`,
);

const player = () => {
  const told = [];
  const said = [];
  const ws = {
    closed: 0,
    att: { id: 7, nick: "Aino", s: null, rx: 0 },
    deserializeAttachment: () => ws.att,
    serializeAttachment: (a) => (ws.att = a),
    send: (m) => told.push(JSON.parse(m)),
    close: () => ws.closed++,
  };
  const room = Object.assign(Object.create(Room.prototype), {
    conns: new Map(),
    history: [],
    ctx: { storage: { put: async () => {}, setAlarm: async () => {} } },
    st: { f: () => {}, tick: () => {} },
    reapT: Number.POSITIVE_INFINITY,
    uniqueNick: (n) => n,
    saveRoster: () => {},
    statsTick: () => {},
    broadcast: (m) => said.push(m),
  });
  const say = (m) => room.webSocketMessage(ws, typeof m === "string" ? m : JSON.stringify(m));
  return { ws, told, said, say, c: room.conn(ws) };
};

{
  const p = player();
  for (let i = 0; i < 10; i++) await p.say(["c", `hei ${i}`]);
  ok(p.said.length === 3, `of ten chat lines at once the others hear three (${p.said.length})`);
  ok(p.told.filter((m) => m[0] === "e" && m[1] === "rate").length === 7, "and the writer is told to slow down");
  now += 10_000;
  await p.say(["c", "terve"]);
  ok(p.said.length === 4 && p.said.at(-1)[3] === "terve", "a moment later the next one goes through");
}
{
  const p = player();
  await p.say(["n", "Bertta"]);
  await p.say(["n", "Cilla"]);
  ok(p.said.length === 1 && p.said[0][2] === "Bertta" && p.ws.att.nick === "Bertta", "a second new name within ten seconds is refused");
  now += 10_001;
  await p.say(["n", "Cilla"]);
  ok(p.ws.att.nick === "Cilla", "after that it is taken");
}
{
  const p = player();
  const line = (length) => `["c","${"a".repeat(length - 8)}"]`;
  await p.say(line(MAX_MSG_BYTES + 1));
  ok(p.said.length === 0 && p.c.strikes > 0 && !p.ws.closed, "a message over the size limit is dropped and counted");
  await p.say(line(MAX_MSG_BYTES));
  ok(p.said.length === 1, "one at the limit is read");
  await p.say(line(MAX_MSG_BYTES * 8 + 1));
  ok(p.ws.closed === 1, "a huge one ends the connection");
}

ok(cleanChat("ä".repeat(CHAT_MAX + 50)).length === CHAT_MAX, `a chat line is cut at ${CHAT_MAX} characters`);
ok(cleanChat("a\u202Eb\u200Bc\u0007\n\n d") === "abc d", "hidden, turning and control characters are taken out of chat");
ok(cleanChat("\u200B \u202E") === "", "a line of nothing else is empty");

{
  const state = (room) => [...Array(STATE_LEN - 1).fill(0), room];
  ok(validState(state("bar:kota_1.a-b"))?.[11] === "bar:kota_1.a-b", "a place in a room is taken");
  const odd = ["<img src=x>", "a b", "x".repeat(41), 7, null];
  ok(
    odd.every((r) => validState(state(r)) === null),
    "a room name that the game never makes is refused",
  );
  ok(validState(["1", ...state("").slice(1)]) === null && validState(state("").slice(1)) === null, "so is a place with text for a number or a part missing");
}
{
  const label = validInvite(["i", 3, "darts", 0, 0, "", "y".repeat(INVITE_LABEL_MAX + 20), 2])?.label;
  ok(label === "y".repeat(INVITE_LABEL_MAX), `an invitation's text is cut at ${INVITE_LABEL_MAX} characters`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
