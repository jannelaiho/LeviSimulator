import fs from "node:fs";
import { loadRoom, questRoom } from "./helpers/room.mjs";

const { Room, checkQuest, checkedQuests, MODES, place } = await loadRoom(
  `export { checkQuest, checkedQuests } from "./worker/questChecks/registry.ts"; export { MODES } from "./src/net/protocol.ts"; export { place } from "./src/place/index.ts";`,
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const ME = 7;
const at = (x = 0, mode = 0, interior = "", veh = 0) => [x, 0, 0, 0, mode, 0, 0, 0, 0, veh, 0, interior];
const outdoors = { a: { id: ME, nick: "Aino", tok: 1, s: at() } };
const inBar = { a: { id: ME, nick: "Aino", tok: 1, s: at(0, 3, "v1") } };
const far = { a: { id: ME, nick: "Aino", tok: 1, s: at(9e6) } };
const unseen = { a: { id: ME, nick: "Aino", tok: 1 } };
const driving = { a: { id: ME, nick: "Aino", tok: 1, s: at(0, 5, "", 1) } };
const onLift = { a: { id: ME, nick: "Aino", tok: 1, s: at(0, MODES.indexOf("lift")) } };
const ROOF = place.roofs[2].slice(0, 2).map((n) => n * 100);
const ROSTER = [2, 20_000, 1, "0".repeat(24), "0".repeat(24)];
const roofAt = (interior) => ({ a: { ...outdoors.a, s: Object.assign(at(ROOF[0], 0, interior), { 2: ROOF[1] }) } });
const [byRoof, inRoofBar] = [roofAt(""), roofAt("v1")];
const LONG_AGO = { born: 1e6 - 6e5 };

// [quest id, op, data, the sender it is allowed for, senders or data it is refused for]
const CASES = [
  ["shotski", "open", [ME, 1, 0, 0, 0, 4, ""], outdoors, far, unseen, [8, 1, 0, 0, 0, 4, ""]],
  ["horn", "mark", [], driving, outdoors, { a: { ...driving.a, s: at(0, 5) } }, { a: { ...driving.a, s: at(0, 5, "v1", 1) } }, unseen, [1]],
  ["peasoup", "mark", [], { a: { ...outdoors.a, s: at(0, 1) } }, outdoors, inBar, { a: { ...outdoors.a, s: at(0, 1, "v1") } }, unseen, [1]],
  ["hunt", "mark", [0, 0, 0], outdoors, inBar, far, unseen, [0, 0, 99]],
  ["huntparty", "join", [8, 1], outdoors, inBar, unseen, [ME, 1], [8], [8, 2], [0, 1]],
  ["huntparty", "roster", [8, 1], inBar, unseen, [8], [8, 2]],
  ["huntparty", "leave", [8], inBar, unseen, [0], [8, 1]],
  ["huntparty", "prog", [0, 0, 0], outdoors, inBar, far, unseen, [2, 0, 0], [0, 0]],
  ["huntparty", "pass", [8, 3, 0, 600, 100, 0, 8], outdoors, inBar, unseen, [ME, 3, 0, 600, 100, 0, 8], [8, 256, 0, 600, 100, 0, 8], [8, 3, 2, 600, 100, 0, 8]],
  ["huntparty", "pass", [8, 3, 0, 600, 100, 0, 0], outdoors, [8, 3, 0, 5001, 100, 0, 0], [8, 3, 0, 600, 101, 0, 0], [8, 3, 0, 600, 100, 0]],
  ["huntparty", "done", [8, 0, 0, 0, 0, 4500, 0], outdoors, far, unseen, [0, 0, 0, 0, 0, 4500, 0], [8, 0, 0, 0, 0, 4500, 8], [8, 0, 0, 0, 0, 4500]],
  ["huntparty", "done", [8, 7, 1, 0, 0, 1800, 4], inBar, [8, 7, 2, 0, 0, 1800, 4]],
  ["pee", "mark", [0, 0, "AAA"], { ...outdoors, peeOn: true }, outdoors, { ...far, peeOn: true }, { ...outdoors, peeT: 1 }],
  ["pee", "mark", [0, 0, "AAA"], { ...outdoors, peeT: 1e6 - 10 }, { ...inBar, peeT: 1e6 - 10 }],
  ["contest", "prog", ["derby:1000", 3, 900], unseen, ["derby:1000", 3], ["derby:x", 3, 900], ["derby:1000", 201, 900]],
  ["contest", "done", ["3:slalom:0", 3245], unseen, ["3:slalom:0", 0], ["3:storm:0", 3245]],
  ["congaline", "roster", [ME, 1, 8], outdoors, unseen, [8, 1, ME], [ME, 1, ME]],
  ["bolt", "done", [600, 5, 0, 0], unseen, [600, 5, 0], [600, 5, 0, -1]],
  ["nuutti", "open", [3], outdoors, inBar, unseen, [-1], ["a"], [3, 1]],
  ["tin", "open", [1234], outdoors, inBar, unseen, [], [-1], [10_000_000], ["a"], [1, 2]],
  ["tin", "done", [0], outdoors, inBar, unseen, [], ["1"]],
  ["tin", "leave", [], outdoors, inBar, unseen, [1]],
  [
    "promise",
    "mark",
    [0, 1, 240, 2],
    unseen,
    [],
    [6, 1, 240, 2],
    [0, 3, 240, 2],
    [0, 1, -1, 2],
    [0, 1, 240, 0],
    [0, 1, 240, 100],
    [0, 1, 240],
    ["0", 1, 240, 2],
  ],
  ["promise", "join", [], unseen, [1]],
  ["spentrockets", "mark", [600, 5], outdoors, [600], [600, 0], [600, 4096], [-1, 5], [600, 5, 1]],
  ["spentrockets", "roster", [600, 4095], inBar, [600, "1"]],
  ["spentrockets", "pass", [600], unseen, [], [600, 1], [-1]],
  ["race", "open", [ME, 1, "p1", 0, 0], outdoors, inBar, far, [8, 1, "p1", 0, 0]],
  ["bargame", "mark", [0, 1, 1], inBar, outdoors, unseen, [0, 1, 401]],
  ["armduel", "open", [ME, 1, 5, 0], inBar, outdoors, [8, 1, 5, 0], [ME, 1, 5, ME]],
  ["loyly", "mark", [], inBar, outdoors, unseen, [1]],
  ["avanto", "open", [ME, 1, 5], inBar, outdoors, [8, 1, 5]],
  ["molkky", "open", [ME, 1, 0, 0, "A", 0, 0], outdoors, [8, 1, 0, 0, "A", 0, 0]],
  ["molkky", "mark", [ME, 1, 0, 0, 0, 0, 0], outdoors, inBar, far, unseen, [ME, 1, 0, 0, 0, 0]],
  ["icefish", "mark", [0, 0], outdoors, inBar, far, [0]],
  ["fishnet", "mark", [0, 0, 3], outdoors, inBar, far, unseen, [0, 0], [0, 0, 64], [0, 0, 3, 1], [1001, 0, 3]],
  ["fishnet", "done", [0, 0, 2, 900], outdoors, inBar, far, unseen, [0, 0, 2], [0, 0, 16, 900], [0, 0, 2, 0], [0, 0, 2, 50_001]],
  ["hut", "mark", [], { a: { ...inBar.a, s: at(0, 3, "hut") } }, outdoors, inBar, unseen, [1]],
  ["cannon", "mark", [0, 0, 10, 950, 2500], unseen, [0, 0], [0, 0, 10, 950, 9999], [0, 0, 10, 950, 2500, 1]],
  [
    "tokkatutka",
    "mark",
    [9000, 0, 0, 1],
    driving,
    outdoors,
    unseen,
    { a: { ...driving.a, s: at(0, 5) } },
    { a: { ...driving.a, s: at(0, 5, "v1", 1) } },
    { a: { ...driving.a, s: at(60_000, 5, "", 1) } },
    [15_001, 0, 0, 1],
    [0, 0, 5, 1],
    [0, 0, 0, 4],
    [0, 0, 0],
  ],
  ["tokkatutka", "prog", [500_000, 0, 1200, 3], outdoors, unseen, [0, 0, 3601, 1], [2e6, 0, 5, 1]],
  ["tokkatutka", "join", [], unseen, [1]],
  ["tokkatutka", "done", [8, 1], outdoors, [], [8], [0, 1], [8, 2]],
  ["tours", "prog", [40, 1], outdoors, inBar, unseen, [40, 2]],
  ["snowball", "pass", [4, 0, 0, 1], outdoors, inBar, far, [4, 0, 0, 41]],
  ["lumisota", "join", [1, 0, 1], outdoors, inBar, unseen, [1, 2, 1]],
  ["lumisota", "leave", [1, 2], inBar, [1], [1, -1]],
  ["lumisota", "prog", [0], unseen, [1], [0, 0]],
  ["lumisota", "roster", [1, 0, 5, 2, 60, 1], inBar, [1, 8, 5, 2, 60, 1], [1, 0, 5, 2, 60], [1, 0, 5, 2, 60, 4]],
  ["lumisota", "pass", [1, 3, "AAAAAAAA"], inBar, [1, 3], [1, 3, "AAAA"], [1, 3, 5], [1, 0, "AAAAAAAA"]],
  ["lumisota", "pass", [1, 0, 4], unseen, [1, 0], [1, 0, -1]],
  ["treefall", "prog", [600, 9], LONG_AGO, { born: 1e6 }, [600]],
  ["husky", "done", [600, 5], unseen, [600], [-1, 5]],
  ["liftstop", "open", ["lift1", 450], onLift, outdoors, inBar, unseen, ["lift1"], ["", 450], [1, 450], ["lift1", 0], ["lift1", 451]],
  ["liftstop", "done", ["lift1"], onLift, outdoors, inBar, unseen, [], ["lift1", 1]],
  ["rescue", "prog", [600, 1, 30, 0, 0], outdoors, inBar, far, unseen, [600, 0, 30, 0, 0]],
  ["rescue", "done", [600, 1, 0], unseen, [600, 1], [1e7, 1, 0]],
  ["roadmoose", "done", [600, 0], unseen, [600], [600, 1e7]],
  ["snowlantern", "mark", [5, 1200, -3400, 14], inBar, unseen, [5, 1200, -3400, 11], [0, 1200, -3400, 3], [5, 1200, -3400]],
  ["snowlantern", "leave", [5], outdoors, unseen, [], [5, 1]],
  ["snowlantern", "join", [], unseen, [1]],
  ["heli", "mark", [0, 0, 0], outdoors, far, unseen, [0, 0, 4096]],
  ["heli", "mark", [0, 0, 0], { a: { ...inBar.a, out: [0, 0] } }, { a: { ...inBar.a, out: [9e6, 0] } }],
  ["hands", "pass", [1, 1, -1, 0], outdoors, unseen, [0, 1, -1, 0]],
  ["clink", "open", [8], outdoors, unseen, driving, onLift, [ME], [0], [8, 1], [], ["8"]],
  ["clink", "open", [8], inBar, [ME]],
  ["weddingcake", "prog", [600, 1000, 30, 0, 0, 0, ME, 0], outdoors, far, unseen, [600, 1000, 30, 0, 0, 0, ME, ME], [600, 1001, 30, 0, 0, 0, ME, 0]],
  ["weddingcake", "done", [600, 8, 900, 400, 0], outdoors, [600, 0, 900, 400, 0], [600, 8, 0, 400, 0]],
  ["weddingcake", "leave", [600, 8, 2], outdoors, [600, 8], [600, 8, 3]],
  ["weddingcake", "join", [600, 8], outdoors, [600], [600, 0]],
  ["roofload", "mark", [2, 5, 80, ...ROOF], byRoof, outdoors, unseen, inRoofBar, [2, 5, 0, ...ROOF], [3, 5, 80, ...ROOF]],
  ["roofload", "done", [2, ...ROOF], byRoof, outdoors, unseen, inRoofBar, [32, ...ROOF], [3, ...ROOF]],
  ["roofload", "prog", [...ROSTER, ...ROOF], byRoof, outdoors, unseen, inRoofBar, ROSTER, [32, ...ROSTER.slice(1), ...ROOF], [3, ...ROSTER.slice(1), ...ROOF]],
  [
    "icehole",
    "prog",
    [2, 8, 0, 0, 800, 0, 1600, 0],
    outdoors,
    [2, 9, 0, 0, 800, 0, 1600, 0],
    [181, 8, 0, 0, 800, 0, 1600, 0],
    [2, 8, 0, 0, 2600, 0, 2600, 0],
    [2, 8, 0, 0, 800, 0],
  ],
  ["icehole", "open", [600, 600, 320, 12, 1], outdoors, [600, 600, 320, 12], [600, 600, 700, 12, 1], [600, 600, 320, 601, 1]],
  ["icehole", "mark", [600, 600, 100, 12, "car:334455"], outdoors, [600, 600, 100, 12, "tank:334455"], [600, 600, 100, 12, "car:red"]],
  ["prizedeer", "prog", [1, 5, "TmFsbGU"], unseen, [1, 5], [9, 5, "TmFsbGU"], [1, 5, "PGI-"]],
];

for (const [qid, op, data, sender, ...refused] of CASES) {
  const good = questRoom(Room, sender);
  good.say(op, qid, data);
  ok(
    JSON.stringify(good.sent) === JSON.stringify([["Q", ME, "Aino", op, qid, data]]) && good.c.questTok === 4 && !good.struck.length,
    `${qid} ${op}: a proper message is passed on and counts against the limit`,
  );
  const through = refused.filter((r) => {
    const q = Array.isArray(r) ? questRoom(Room, sender) : questRoom(Room, r);
    q.say(op, qid, Array.isArray(r) ? r : data);
    return q.sent.length || q.struck.length || q.counted.length || q.c.questTok !== 5;
  });
  ok(
    refused.length > 0 && !through.length,
    `${qid} ${op}: ${refused.length} wrong ones are dropped without a strike${through.length ? `: ${JSON.stringify(through)}` : ""}`,
  );
}

{
  const tested = new Set(CASES.map(([qid]) => qid));
  const missing = checkedQuests().filter((qid) => !tested.has(qid));
  ok(
    checkedQuests().length >= tested.size && !missing.length,
    `every quest id with a check is tried here${missing.length ? `, not ${missing.join(", ")}` : ""}`,
  );
  const dir = new URL("../worker/questChecks/", import.meta.url);
  const index = fs.readFileSync(new URL("index.ts", dir), "utf8");
  const left = fs.readdirSync(dir).filter((f) => f !== "index.ts" && f !== "registry.ts" && !index.includes(`"./${f.slice(0, -3)}"`));
  ok(!left.length, `questChecks/index.ts imports every check${left.length ? `, not ${left.join(", ")}` : ""}`);
  let threw = false;
  try {
    checkQuest("husky", () => true);
  } catch {
    threw = true;
  }
  ok(threw, "a second check for the same quest id is an error, not a silent replacement");
}

{
  const q = questRoom(Room, unseen);
  q.say("done", "someday", [1]);
  ok(q.sent.length === 1, "a quest id the server does not know is relayed, as newer clients expect");
  q.say("done", "Bad Id", [1]);
  ok(q.sent.length === 1 && q.struck.join() === "2", "a malformed message is two strikes");
  const forger = questRoom(Room, outdoors);
  forger.say("roster", "roofload", [2, 20_000, 1, "0".repeat(24), "0".repeat(24)]);
  ok(!forger.sent.length, "only the room itself tells which roofs are clear");
  const empty = questRoom(Room, { ...unseen, questTok: 0.5 });
  empty.say("done", "husky", [600]);
  ok(!empty.sent.length && empty.struck.join() === "1", "the message limit comes before the check");
}

{
  const sled = [ME + 1, 100, 0];
  const q = questRoom(Room, outdoors);
  q.say("mark", "sled", sled);
  ok(!q.sent.length && q.c.sledT === undefined, "a sled bump from nobody on a sled is dropped");
  const k = questRoom(Room, outdoors);
  k.room.snow = { message: (...m) => (k.asked = m) && { relay: false, out: [] } };
  k.say("mark", "knock", [1, 2]);
  ok(k.asked[0] === ME && !k.sent.length && k.c.questTok === 5, "a snowman message the room's store refuses is dropped");
}

process.exit(bad ? 1 : 0);
