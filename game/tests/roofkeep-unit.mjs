import { loadRoom, questRoom } from "./helpers/room.mjs";

let bad = 0;
const ok = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) bad++;
};
const { Room, place, RoofKeep, readRoster, rosterOf, validQuest } = await loadRoom(
  `export { RoofKeep, readRoster, rosterOf } from "./src/roofload/keep.ts"; export { validQuest } from "./src/net/protocol.ts"; export { place } from "./src/place/index.ts";`,
);
const NOON = Date.parse("2026-12-22T10:00:00Z");
const DAY_MS = 86_400_000;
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
  ok(JSON.stringify(told(woken, MIDNIGHT + 1000)) === JSON.stringify([a, b]), "after midnight it still tells the day they were cleared");
  ok(told(woken, NOON + 6 * DAY_MS).length === 2 && !told(woken, NOON + 7 * DAY_MS).length, "and for a week");
  const { day } = a;
  const old = new RoofKeep();
  old.load({ day, roofs: [{ roof: 2, door: true, fell: a.fell }] });
  ok(JSON.stringify(told(old)) === JSON.stringify([a]), "what the previous version saved is read");
  const mixed = new RoofKeep();
  const yesterday = readRoster(rosterOf({ roof: 2, day: day - 1, door: true, fell: [70, 60, ...Array(22).fill(0)] }));
  mixed.hear("mark", [2, 0, 80, 0, 0], NOON);
  ok(
    mixed.hear("prog", [...rosterOf(yesterday), 0, 0], NOON) && !mixed.hear("prog", [...rosterOf(yesterday), 0, 0], NOON),
    "what a player cleared elsewhere is news once",
  );
  mixed.hear("done", [2, 0, 0], NOON);
  mixed.hear("prog", [...rosterOf({ ...yesterday, day: day - 2 }), 0, 0], NOON);
  ok(told(mixed).at(-1).door && !told(mixed)[0].door, "an older day does not bury a door again");
  const days = told(mixed);
  ok(
    days.length === 2 && days[0].day === day - 1 && !days[0].fell[0] && days[0].fell[1] === 60 && days[1].day === day && days[1].fell[0] === 80 && days[1].door,
    "each day is told by itself, and an older one hides nothing newer",
  );
  ok(
    ![day + 1, day - 7].some((d) => mixed.hear("prog", [...rosterOf({ ...yesterday, roof: 4, day: d }), 0, 0], NOON)),
    "nothing from tomorrow or from more than a week ago",
  );
  for (const broken of [undefined, null, "x", { day: 1 }, { day: "1", roofs: [] }]) woken.load(broken);
  const none = Array(24).fill(0);
  woken.load({ day, roofs: [null, { roof: 1, door: true, fell: [1] }, { roof: 99, door: true, fell: none }] });
  ok(!told(woken).length, "a broken save of the previous version is dropped");
  woken.load({
    roofs: [
      null,
      { roof: 1, door: day, days: [day], fell: none },
      { roof: 99, door: day, days: none, fell: none },
      { roof: 1, door: true, days: none, fell: none },
    ],
  });
  ok(!told(woken).length, "a broken save is dropped");
}
{
  const [[x, z], [x3, z3]] = place.roofs.slice(2).map((r) => r.map((n) => n * 100));
  const at = [x, 20000, z, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  const q = questRoom(Room, { a: { id: 7, nick: "Aino", tok: "one", s: at } });
  let saves = 0;
  Object.assign(q.room, { roofs: new RoofKeep(), saveRoofs: () => saves++ });
  const mark = [2, 5, 80, x, z];
  q.say("mark", "roofload", mark, NOON);
  ok(q.sent.length === 1 && saves === 1 && told(q.room.roofs)[0].fell[5] === 80, "the room passes a cleared part on and saves it");
  q.say("mark", "roofload", mark, NOON);
  ok(q.sent.length === 2 && saves === 1, "told again it is passed on, as before, and not saved");
  const kept = [...rosterOf({ ...told(q.room.roofs)[0], roof: 3 }), x3, z3];
  q.say("prog", "roofload", kept, NOON);
  ok(q.sent.length === 3 && saves === 2 && told(q.room.roofs).length === 2, "it passes on and saves what somebody cleared elsewhere");
  q.sent.length = saves = 0;
  q.say("prog", "roofload", [...kept.slice(0, 5), x, z], NOON);
  q.say("mark", "roofload", [2, 6, 80, x3, z3], NOON);
  q.say("mark", "roofload", [5, 6, 80, ...place.roofs[5].slice(0, 2).map((n) => n * 100)], NOON);
  ok(!q.sent.length && !saves, "one for a place where that roof is not, or from far away, is neither");
}
if (bad) process.exit(1);
