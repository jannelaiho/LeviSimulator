import { loadRoom, standRoom } from "./helpers/room.mjs";

const { Room, SnowKeep, BUILT, LIT_BIT, LANTERN_QID, LANTERN_ROOM_ID } = await loadRoom(
  `export { SnowKeep } from "./src/snowman/keep.ts"; export { BUILT, LIT_BIT } from "./src/snowlantern/rules.ts"; export { LANTERN_QID, LANTERN_ROOM_ID } from "./src/snowlantern/wire.ts";`,
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const at = (x) => [x, 21253, -7000, 0, 0, 0, 0, 0, 0, 0, 0, ""];
const conn = (id, tok) => ({ a: { id, nick: `P${id}`, tok, s: at(0) }, born: 0, strikes: 0, questTok: 5, questT: 1e6 });
const builder = conn(7, "tok7");
const friend = conn(8, "tok8");
const sockets = { builder: {}, friend: {} };
const toAll = [];
const toOne = [];
let saves = 0;
const room = standRoom(Room, {
  conns: new Map([
    [sockets.builder, builder],
    [sockets.friend, friend],
  ]),
  snow: new SnowKeep(),
  snowSweepT: 1e6,
  saveSnow: () => {
    if (!room.snow.dirty) return;
    saves++;
    room.snow.save();
  },
  strike: () => {},
  broadcast: (m) => toAll.push(m),
  send: (ws, m) => toOne.push([ws === sockets.builder ? 7 : 8, m]),
});
let now = 1e6;
const say = (who, op, data) => {
  const c = who === 7 ? builder : friend;
  c.questTok = 5;
  room.onQuest(who === 7 ? sockets.builder : sockets.friend, c, ["q", op, LANTERN_QID, data], (now += 100));
};
const lanterns = (list) => list.filter((m) => m[4] === LANTERN_QID);

const LIT = BUILT + LIT_BIT;
say(7, "mark", [5, 1000, -2000, LIT]);
ok(LANTERN_ROOM_ID === -1 && toAll.length === 1 && toAll[0][1] === 7 && saves === 1, "the room passes a builder's word on and stores a finished lantern");
say(7, "mark", [5, 1000, -2000, LIT]);
ok(toAll.length === 2 && saves === 1, "and stores nothing when told of it again");

toAll.length = 0;
room.snowSent(room.snow.leave(7, now), now);
const taken = lanterns(toAll);
ok(
  taken.length === 1 && taken[0][1] === LANTERN_ROOM_ID && taken[0][3] === "mark" && taken[0][5].slice(1).join() === `1000,-2000,${LIT}`,
  `when the builder leaves, the room tells everybody of the lantern as its own (${JSON.stringify(taken)})`,
);
const roomSid = taken[0][5][0];

toAll.length = 0;
say(8, "join", []);
ok(
  toAll.length === 1 &&
    toAll[0][3] === "join" &&
    toOne.length === 1 &&
    toOne[0][0] === 8 &&
    toOne[0][1][1] === LANTERN_ROOM_ID &&
    toOne[0][1][5][0] === roomSid,
  `one who asks is told of it, alone (${JSON.stringify(toOne)})`,
);

toAll.length = 0;
say(8, "mark", [9, 1000, -2000, 1]);
ok(toAll.length === 0 && room.snow.lanterns.list.length === 1, "another player's word for that very spot is not passed on");

say(7, "mark", [5, 1000, -2000, LIT]);
ok(
  toAll.length === 2 && toAll[0][1] === 7 && toAll[1][1] === LANTERN_ROOM_ID && toAll[1][3] === "leave" && toAll[1][5][0] === roomSid,
  `the builder back with the same page gets it back: their word first, then the room lets go of its own (${JSON.stringify(toAll)})`,
);

room.snowSent(room.snow.leave(7, now), now);
const left = now;
const sweepAt = (hours) => {
  toAll.length = 0;
  room.snowSweep(left + hours * 3_600_000);
  return lanterns(toAll);
};
ok(sweepAt(5).length === 0, "five hours later the candle still burns");
const burnt = sweepAt(7);
ok(
  burnt.length === 1 && burnt[0][3] === "mark" && burnt[0][5][3] === BUILT && saves > 2,
  "after seven a sweep tells everybody that it burnt down, and stores that",
);
ok(sweepAt(23).length === 0 && room.snow.lanterns.list.length === 1, "the lantern stands for the rest of the day");
const gone = sweepAt(25);
ok(gone.length === 1 && gone[0][3] === "leave" && room.snow.lanterns.list.length === 0, "and is gone a day after its builder left");

const HOUR = 3_600_000;
const kept = () => room.snow.lanterns.list[0];
say(7, "mark", [6, 3000, -2000, LIT]);
room.snowSent(room.snow.leave(7, now), now);
let before = saves;
say(7, "join", []);
ok(kept().by === 7 && saves === before + 1, "a builder who reloaded the page and asks what is there is known again, and that is stored");
room.snowSweep(now + 30 * HOUR);
ok(kept()?.state === LIT, "while they are in the room their lantern neither burns down nor goes");
before = saves;
room.conns.delete(sockets.builder);
room.snowSweep(now + 31 * HOUR);
ok(kept()?.at === now + 31 * HOUR && saves === before + 1, "once a sweep finds them gone its day begins, and that is stored");
room.snowSweep(now + 54 * HOUR);
ok(room.snow.lanterns.list.length === 1, "it stands that day");
room.snowSweep(now + 55 * HOUR);
ok(room.snow.lanterns.list.length === 0, "and no longer");

if (bad) process.exit(1);
