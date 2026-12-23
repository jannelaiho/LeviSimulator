import { loadRoom, questRoom } from "./helpers/room.mjs";

let bad = 0;
const ok = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) bad++;
};
const { Room, RoofKeep, readRoster, validQuest } = await loadRoom(
  `export { RoofKeep, readRoster } from "./src/roofload/keep.ts"; export { validQuest } from "./src/net/protocol.ts";`,
);
const NOON = Date.parse("2026-12-22T10:00:00Z");
const MIDNIGHT = Date.parse("2026-12-22T22:00:00Z");
const told = (keep, now = NOON) => keep.joinMarks(now).map(readRoster);

{
  const keep = new RoofKeep();
  ok(!told(keep).length, "a room where nobody shovelled tells nothing");
  ok(keep.hear("mark", [2, 5, 80, 0, 0], NOON) && keep.hear("mark", [2, 23, 250, 0, 0], NOON), "a cleared part is news");
  ok(!keep.hear("mark", [2, 5, 30, 0, 0], NOON), "the same part again is not");
  ok(keep.hear("done", [2, 0, 0], NOON) && !keep.hear("done", [2, 0, 0], NOON), "nor is a door freed twice");
  keep.hear("done", [31, 0, 0], NOON);
  const [a, b] = told(keep);
  ok(a.roof === 2 && a.door && a.fell[5] === 80 && a.fell[23] === 250 && a.fell.filter(Boolean).length === 2, "one who joins hears each part and its depth");
  ok(b.roof === 31 && b.door && !b.fell.some(Boolean), "and of a roof with only its door free");
  ok(
    keep.joinMarks(NOON).every((d) => validQuest("roster", "roofload", d)),
    "the message fits the limits of a quest message",
  );
  const busy = new RoofKeep();
  busy.hear("mark", [2, 5, 80, 0, 0], NOON);
  ok(
    busy.hear("mark", [2, 5, 30, 0, 0], MIDNIGHT + 1000) && told(busy, MIDNIGHT + 1000)[0].fell[5] === 30,
    "the same part cleared again after midnight is news, also when nobody joined in between",
  );
  const woken = new RoofKeep();
  woken.load(JSON.parse(JSON.stringify(keep.save())));
  ok(JSON.stringify(told(woken)) === JSON.stringify([a, b]), "the room remembers them asleep");
  ok(!told(woken, MIDNIGHT + 1000).length && told(keep, MIDNIGHT - 1000).length === 2, "until midnight in the village");
  for (const broken of [undefined, null, "x", { day: 1 }, { day: "1", roofs: [] }]) woken.load(broken);
  woken.load({ day: keep.save().day, roofs: [null, { roof: 1, door: true, fell: [1] }, { roof: 99, door: true, fell: Array(24).fill(0) }] });
  ok(!told(woken).length, "a broken save is dropped");
}
{
  const at = [0, 20000, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  const q = questRoom(Room, { a: { id: 7, nick: "Aino", tok: "one", s: at } });
  let saves = 0;
  Object.assign(q.room, { roofs: new RoofKeep(), saveRoofs: () => saves++ });
  const mark = [2, 5, 80, 0, 0];
  q.say("mark", "roofload", mark, NOON);
  ok(q.sent.length === 1 && saves === 1 && told(q.room.roofs)[0].fell[5] === 80, "the room passes a cleared part on and saves it");
  q.say("mark", "roofload", mark, NOON);
  ok(q.sent.length === 2 && saves === 1, "told again it is passed on, as before, and not saved");
  q.say("mark", "roofload", [2, 6, 80, 9e5, 0], NOON);
  ok(q.sent.length === 2 && saves === 1, "one sent from far away is neither");
}
if (bad) process.exit(1);
