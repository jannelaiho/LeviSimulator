import { mock } from "node:test";
import { friendState } from "./helpers/friend.mjs";
import { loadRoom, openRoom } from "./helpers/room.mjs";

const { Room, HeldSlots, PROTO, SERVER_FX, FX_LOOT, FX_ROBBERY, FX_NPCS, F, HELLO_WATCH, NPC_KIND } = await loadRoom(
  `export { HeldSlots } from "./src/net/resume.ts";
   export { PROTO, SERVER_FX, FX_LOOT, FX_ROBBERY, FX_NPCS, F, HELLO_WATCH, NPC_KIND } from "./src/net/protocol.ts";`,
);
mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_800_000_000_000 });
const pass = (ms) => mock.timers.tick(ms);

let bad = 0;
const is = (got, want, message) => {
  const [g, w] = [got, want].map((v) => JSON.stringify(v));
  console.log(`${g === w ? "PASS" : "FAIL"} ${message}${g === w ? "" : `: ${g}, not ${w}`}`);
  if (g !== w) bad++;
};

const NICKS = ["Aino", "Bertta", "Cilla", "Daavid", "Eila"];
/** Players 1, 2, 3… of a fresh room, each `{ fx, watch, …friendState }`. `heard(tag)` gives what each heard since the last call. */
async function scene(...people) {
  const { room, enter } = openRoom(Room, new HeldSlots(), PROTO);
  const sockets = [];
  const say = (id, ...m) => room.webSocketMessage(sockets[id - 1], JSON.stringify(m));
  for (const [i, { fx = SERVER_FX, watch, ...state }] of people.entries()) {
    sockets.push(await enter(`page000${i}`, NICKS[i], fx, ...(watch ? [HELLO_WATCH] : [])));
    if (!watch) await say(i + 1, "s", ...friendState({ mode: "walk", ...state }));
  }
  const heard = (tag) => sockets.map((ws) => ws.sent.splice(0).filter((m) => m[0] === tag));
  heard();
  room.reapT = Number.POSITIVE_INFINITY;
  const heardAll = () => sockets.map((ws) => ws.sent.splice(0));
  const drop = (id) => room.webSocketClose(sockets[id - 1], 1006, "", false);
  const leave = (id) => room.webSocketClose(sockets[id - 1], 1000, "", true);
  const back = async (id) => (sockets[id - 1] = await enter(`page000${id - 1}`, NICKS[id - 1], SERVER_FX));
  return { say, heard, heardAll, closed: (id) => sockets[id - 1].closed, awake: () => !!room.awakeTimer, enter, drop, leave, back };
}
/** What the last of `people` hears when the first says `m`. */
const last = async (people, tag, ...m) => {
  const s = await scene(...people);
  await s.say(1, ...m);
  return s.heard(tag).at(-1);
};

const lift = { mode: "lift" };
const bar = (x) => ({ mode: "inside", interior: "bar", x });
const down = (x) => ({ x, flags: F.down });

{
  const s = await scene({}, down(4), {});
  await s.say(1, "r", 2);
  is(s.heard("R"), [[], [["R", 1, "Aino"]], []], "only the victim hears of a robbery");
  await s.say(3, "r", 2);
  is(s.heard("R")[1], [], "a second robber has to wait");
  await s.say(2, "g", 3, 10);
  is(s.heard("G").flat(), [], "and gets no money");
  await s.say(2, "g", 1, "15");
  is(s.heard("G").flat(), [], "nor does a robber when the amount is no number");
  await s.say(2, "g", 1, 999);
  is(s.heard("G"), [[["G", 2, "Bertta", 15]], [], []], "the robber gets the money, 15 euros at most");
  await s.say(2, "g", 1, 5);
  is(s.heard("G").flat(), [], "and only once");
  pass(2999);
  await s.say(1, "r", 2);
  is(s.heard("R")[1], [], "a robber waits three seconds");
  pass(1);
  await s.say(1, "r", 2);
  is(s.heard("R")[1].length, 1, "before the next robbery");
  pass(10_001);
  await s.say(2, "g", 1, 5);
  is(s.heard("G").flat(), [], "an answer after ten seconds pays nothing");
}
is(await last([down(0)], "R", "r", 1), [], "nobody robs themselves");
is((await last([{}, { mode: "crashed" }], "R", "r", 2)).length, 1, "a skier who crashed can be robbed");
for (const [why, ...people] of [
  ["who stands", {}, {}],
  ["over 4 m away", {}, down(4.01)],
  ["from a lift", lift, down(1)],
  ["indoors", bar(0), { ...bar(1), flags: F.down }],
  ["whose old game would pay too much", {}, { ...down(1), fx: SERVER_FX & ~FX_ROBBERY }],
])
  is(await last(people, "R", "r", 2), [], `nobody robs a player ${why}`);

for (const [what, me, other, hit, want] of [
  ["a punch at 7 m", {}, { x: 7 }, [0], [0, 0, 0]],
  ["a found weapon", {}, { x: 1 }, [0, 1, 15], [0, 0, 0, 1, 15]],
  ["a weapon with another one's look", {}, { x: 1 }, [0, 1, 16], [0, 0, 0, 1]],
  ["a car at 9 m, 200 km/h at most", { mode: "drive", vehicle: "car" }, { x: 9 }, [3, 900], [3, 0, 0, 200]],
  ["a skier's speed", { mode: "ski" }, { x: 1 }, [4, 30], [4, 0, 0, 30]],
  ["a throw at 35 m", {}, { x: 35 }, [5, 1], [5, 0, 0, 1]],
  ["a shot at 160 m", {}, { x: 160 }, [6, 11], [6, 0, 0, 11]],
  ["a shot with the last gun", {}, { x: 1 }, [6, 14], [6, 0, 0, 14]],
  ["a weapon number no game knows, as a punch", {}, { x: 1 }, [0, 15], [0, 0, 0]],
  ["a punch in a bar at 4 m", bar(0), bar(4), [0], [0, 0, 0]],
  ["a throw in a bar at 18 m", bar(0), bar(18), [5, 1], [5, 0, 0, 1]],
  ["the last weapon before the guns in a bar", bar(0), bar(1), [0, 10], [0, 0, 0, 10]],
]) {
  const s = await scene(me, other, {});
  await s.say(1, "x", 2, ...hit);
  is(s.heard("X"), Array(3).fill([["X", 1, 2, ...want]]), `everybody hears of ${what}`);
}
for (const [what, me, other, ...hit] of [
  ["a punch further off", {}, { x: 7.01 }, 0],
  ["a car further off", { mode: "drive", vehicle: "car" }, { x: 9.01 }, 3, 50],
  ["a car without a driver", {}, { x: 1 }, 3, 50],
  ["a throw further off", {}, { x: 35.01 }, 5, 1],
  ["a throw of nothing", {}, { x: 1 }, 5, 0],
  ["a shot further off", {}, { x: 160.01 }, 6, 11],
  ["a shot without a gun", {}, { x: 1 }, 6, 10],
  ["a shot with a gun after the last", {}, { x: 1 }, 6, 15],
  ["an unknown kind of hit", {}, { x: 1 }, 9],
  ["a punch at somebody on a lift", {}, lift, 0],
  ["a punch from a lift", lift, {}, 0],
  ["a punch through a wall", {}, bar(1), 0],
  ["a punch into another bar", bar(0), { ...bar(1), interior: "cafe" }, 0],
  ["a punch across a bar", bar(0), bar(4.01), 0],
  ["a throw through a long bar", bar(0), bar(18.01), 5, 1],
  ["a gun in a bar", bar(0), bar(1), 0, 11],
])
  is(await last([me, other, {}], "X", "x", 2, ...hit), [], `nobody hears of ${what}`);
{
  const s = await scene({}, { x: 1 });
  for (let i = 0; i < 5; i++) await s.say(1, "x", 2, 0);
  is(s.heard("X")[1].length, 3, "three hits of five at once count");
  pass(1000);
  await s.say(1, "x", 2, 0);
  is(s.heard("X")[1].length, 1, "and one a second later");
}

{
  const s = await scene({ x: 2 }, { x: 900 });
  await s.say(1, "b", 11, 9999, -9999);
  is(s.heard("B"), [[], [["B", 1, 11, 200, 0, 7000, -1600]]], "the others see a shot from where the shooter is");
  pass(249);
  await s.say(1, "b", 11, 0, 0);
  is(s.heard("B")[1], [], "a gun fires four times a second at most");
  pass(1);
  await s.say(1, "b", 11, 0, 0);
  is(s.heard("B")[1].length, 1, "and then again");
}
is(await last([{}, {}], "B", "b", 14, 0, 0), [["B", 1, 14, 0, 0, 0, 0]], "the others see a shot from the last gun");
for (const [why, me, ...shot] of [
  ["without a gun", {}, 10, 0, 0],
  ["with a gun after the last", {}, 15, 0, 0],
  ["without a direction", {}, 11, 0],
  ["on a lift", lift, 11, 0, 0],
  ["in a bar", bar(0), 11, 0, 0],
])
  is(await last([me, {}], "B", "b", ...shot), [], `no shot ${why}`);

{
  const s = await scene({}, {}, { fx: SERVER_FX & ~FX_LOOT });
  const fly = [600, 100, 0, 500, 0, -500];
  await s.say(1, "t", 15, ...fly);
  is(s.heard("T"), [[], [["T", 1, 15, ...fly]], [["T", 1, 1, ...fly]]], "the others see a thing fly, an old game one it knows");
  await s.say(1, "t", 30, ...fly);
  is(s.heard("T")[2], [], "one throw in a quarter of a second");
  pass(250);
  await s.say(1, "t", 30, ...fly);
  is(s.heard("T")[2], [["T", 1, 30, ...fly]], "a glass flies in an old game too");
}
is((await last([bar(0), {}], "T", "t", 1, 0, 0, 0, 0, 0, 0)).length, 1, "things fly in a bar");
for (const [why, me, ...thrown] of [
  ["from over 6 m away", {}, 1, 601, 0, 0, 0, 0, 0],
  ["too fast", {}, 1, 0, 0, 0, 3001, 0, 0],
  ["from a lift", lift, 1, 0, 0, 0, 0, 0, 0],
])
  is(await last([me, {}], "T", "t", ...thrown), [], `nothing is thrown ${why}`);

{
  const s = await scene({}, {});
  await s.say(1, "p", 30_000, 0, "y".repeat(50));
  const ping = ["P", 1, "Aino", 30_000, 0, "y".repeat(40), Date.now()];
  is(s.heard("P"), [[ping], [ping]], "a meet-up ping reaches everybody, its text cut");
  pass(19_999);
  await s.say(1, "p", 0, 0, "");
  is(s.heard("e")[0][0]?.[1], "rate", "the next one within 20 seconds is refused aloud");
  pass(1);
  await s.say(1, "s", ...friendState(bar(5000)));
  await s.say(1, "p", 30_001, 0, "");
  is(s.heard("P")[1], [], "from inside, a ping too far from the door is refused");
  await s.say(1, "p", 100, 0, "");
  is(s.heard("P")[1][0]?.[5], "here", "one near the door is not");
}
is(await last([{}, {}], "P", "p", 30_001, 0, ""), [], "a ping over 300 m away is refused");
is(await last([{}, {}], "P", "p", "0", 0, ""), [], "so is one without a place");

{
  const [red, blue] = [9, 8].map((c) => [c, 2, 3, 4, 5, 0, 0]);
  const s = await scene({}, {});
  await s.say(1, "o", red.slice(1));
  is(s.heard("O")[1], [], "clothes that make no sense are refused");
  await s.say(1, "o", red);
  is(s.heard("O"), [[], [["O", 1, red]]], "the others see new clothes");
  pass(1499);
  await s.say(1, "o", blue);
  is(s.heard("O")[1], [], "not twice in a second and a half");
  is((await s.enter("page0009")).first("w")[1].players[0].look, red, "who comes later sees them too");
}

{
  const s = await scene({}, {}, {}, {});
  const invite = (to, act = "darts") => s.say(1, "v", to, act, 0, 0, "", "Come", 1);
  await s.say(2, "y", 1, 1);
  is(s.heard("Y").flat(), [], "nobody answers an invitation they did not get");
  await invite(2);
  await s.say(2, "y", 1, 2);
  is(s.heard("Y").flat(), [], "an answer is yes or no");
  await s.say(2, "y", 1, 1);
  is(s.heard("Y"), [[["Y", 2, "Bertta", 1]], [], [], []], "only the inviter hears the answer");
  await s.say(2, "y", 1, 0);
  is(s.heard("Y").flat(), [], "and only one");
  pass(30_000);
  await invite(2);
  pass(90_001);
  await s.say(2, "y", 1, 1);
  is(s.heard("Y").flat(), [], "an answer after a minute and a half is too late");

  await s.say(1, "u", "darts");
  s.heard();
  await invite(2);
  await s.say(1, "u", "DARTS");
  is(s.heard("U").flat(), [], "taking back something that is no activity does nothing");
  await s.say(1, "u", "darts");
  is(s.heard("U"), [[], [["U", 1, "darts"]], [], []], "who was invited hears that the invitation is taken back");
  await s.say(2, "y", 1, 1);
  is(s.heard("Y").flat(), [], "and can no longer answer it");

  pass(30_000);
  await invite(2, "race");
  pass(30_000);
  await invite(2);
  await s.say(1, "u", "race");
  is(s.heard("U").flat(), [], "taking back an older invitation leaves the newer one");
  await s.say(2, "y", 1, 1);
  is(s.heard("Y")[0], [["Y", 2, "Bertta", 1]], "which can still be answered");
  pass(30_000);
  await invite(0, "race");
  pass(30_000);
  await invite(2);
  await s.say(1, "u", "race");
  is(s.heard("U"), [[], [], [["U", 1, "race"]], [["U", 1, "race"]]], "a race for everyone is taken back only from who got nothing newer");
  await s.say(1, "u", "darts");
  is(s.heard("U")[1], [["U", 1, "darts"]], "or taken back itself, in the same second");
}

{
  const s = await scene({}, {});
  for (let i = 0; i < 12; i++) {
    await s.say(1, "s", ...friendState({ mode: "walk", x: i % 2 }));
    await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
    if (i % 2) await s.drop(2);
    for (let n = 0; n < 25; n++) await s.say(1, "u", "race");
    if (i % 2) await s.back(2);
    pass(30_000);
  }
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  await s.drop(2);
  for (let n = 0; n < 301; n++) await s.say(1, "u", "race");
  is(s.closed(1), null, "taking back what nobody has is forgiven for a while, and costs nothing when somebody has it");
  await s.say(1, "u", "race");
  is(s.closed(1), 1008, "a flood of it ends the connection");
}

for (const [why, meanwhile] of [
  ["one that has left the screen", () => pass(10_000)],
  ["one from a player who left", (s) => s.leave(1)],
  ["one whose sender started the game again", async (s) => (await s.leave(1), s.enter("page0009", "Aino"))],
]) {
  const s = await scene({}, {});
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  pass(20_000);
  await s.drop(2);
  await meanwhile(s);
  s.heard();
  await s.back(2);
  is(s.heard("V")[1], [], `who lost the connection is not shown ${why}`);
}

{
  const s = await scene({}, {});
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  await s.leave(1);
  await s.drop(2);
  s.heard();
  await s.back(2);
  is(s.heard("V")[1], [], "nor one whose sender had left before that");
}

{
  const s = await scene({}, {}, {});
  const invited = [["V", 1, "Aino", "race", 0, 0, "", "Come", 1]];
  const race = () => s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  await race();
  await s.drop(2);
  pass(5000);
  s.heard();
  await s.back(2);
  const tags = s.heardAll()[1].map((m) => m[0]);
  is(
    tags.filter((t) => "wV".includes(t)),
    ["w", "V"],
    "who lost the connection is shown the invitation again, once they know who is there",
  );
  await s.back(2);
  is(s.heard("V"), [[], invited, []], "also when the old connection never closed");
  await s.say(2, "y", 1, 1);
  is(s.heard("Y")[0], [["Y", 2, "Bertta", 1]], "and their answer arrives");
  await s.back(2);
  is(s.heard("V").flat(), [], "an answered invitation does not come again");

  pass(30_000);
  await race();
  await s.drop(2);
  await s.say(1, "u", "race");
  await s.back(2);
  is(s.heard("V")[1], [], "nor one taken back meanwhile");
  await s.say(2, "y", 1, 1);
  is(s.heard("Y").flat(), [], "which can no longer be answered");

  pass(30_000);
  await s.drop(2);
  await race();
  is(s.heard("e")[0], [], "a friend who is away for a moment can be invited");
  await s.back(2);
  is(s.heard("V")[1], invited, "and sees it when they are back");
  await s.drop(1);
  await s.say(2, "y", 1, 1);
  s.heard();
  await s.back(1);
  is(s.heard("Y")[0], [["Y", 2, "Bertta", 1]], "an answer waits for who is away for a moment");
}

{
  const s = await scene({}, {});
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  pass(15_000);
  await s.drop(1);
  await s.say(2, "y", 1, 1);
  pass(20_000);
  s.heard();
  await s.back(1);
  is(s.heard("Y")[0], [["Y", 2, "Bertta", 1]], "for as long as their place is kept");
}

{
  const s = await scene({}, {});
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  pass(2000);
  await s.back(1);
  s.heard();
  await s.say(2, "y", 1, 1);
  is(s.heard("Y")[0], [["Y", 2, "Bertta", 1]], "an answer reaches the inviter's new connection");
  await s.back(1);
  is(s.heard("Y")[0], [], "but does not come again to a third: a new invitation may have been lost with the second");
}

for (const [how, cut] of [
  ["never closed", () => {}],
  ["closes only after the answer", (s) => s.drop(1)],
]) {
  const s = await scene({}, {});
  const yes = [["Y", 2, "Bertta", 1]];
  const invite = () => s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  await invite();
  await s.say(2, "y", 1, 1);
  s.heard();
  await cut(s);
  await s.back(1);
  is(s.heard("Y")[0], yes, `an answer comes again when the inviter's old connection ${how}`);
  await cut(s);
  await s.back(1);
  is(s.heard("Y")[0], [], "but only once: from then on they may invite the same friend again");
}

for (const [when, ms, times] of [
  ["until 30 seconds after the invitation", 29_999, 1],
  ["no later: a new invitation may have been lost with the connection, and this would count as its answer", 30_000, 0],
]) {
  const s = await scene({}, {});
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  await s.say(2, "y", 1, 1);
  is(s.heard("Y")[0].length, 1, "an answer arrives");
  pass(ms);
  await s.back(1);
  is(s.heard("Y")[0].length, times, `and comes again to a new connection ${when}`);
}

for (const [how, cut] of [
  ["left", () => {}],
  ["left while the inviter was away", (s) => s.drop(1)],
]) {
  const s = await scene({}, {});
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  await s.say(2, "y", 1, 1);
  await cut(s);
  await s.leave(2);
  s.heard();
  await s.back(1);
  is(s.heard("Y")[0], [], `nor does an answer from a friend who ${how}`);
}

{
  const s = await scene({}, {});
  pass(60_000);
  is(s.awake(), false, "a room where nothing happens has no timer, so it can sleep");
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  pass(29_999);
  is(s.awake(), true, "an invitation keeps it awake while it is on the screen");
  await s.say(2, "y", 1, 1);
  pass(29_999);
  is(s.awake(), true, "and its answer as long again");
  pass(1);
  is(s.awake(), false, "then it can sleep");
  await s.say(1, "v", 2, "race", 0, 0, "", "Come", 1);
  pass(29_000);
  await s.back(2);
  pass(29_999);
  is(s.awake(), true, "an invitation shown again keeps it awake anew");
}

{
  const villager = (x, kind = NPC_KIND.person) => [1, kind, x * 100, 0, 0, 0, 0, 0];
  const s = await scene({}, { x: 500 }, { x: 500.01 }, { x: 1, fx: FX_NPCS }, { fx: SERVER_FX & ~FX_NPCS });
  const [near, skier] = [villager(150), villager(400, NPC_KIND.skier)];
  await s.say(1, "l", near, villager(150.01), skier, villager(400.01, NPC_KIND.skier));
  const told = ["L", 1, Date.now()];
  is(s.heard("L"), [[], [[...told, near, skier]], [], [[...told, near]], []], "players within 500 m see the villagers near the sender that their game knows");
  await s.say(1, "l", villager(150.01));
  is(s.heard("L").flat(), [], "nobody hears of only villagers too far off");
  await s.say(1, "l", near.slice(1));
  is(s.heard("L").flat(), [], "half a villager is refused");
  pass(2000);
  for (let i = 0; i < 12; i++) await s.say(1, "l", near);
  is(s.heard("L")[1].length, 8, "eight villager messages of twelve at once count");
}

{
  const s = await scene({}, { watch: true }, { watch: true });
  await s.say(2, "v", "square");
  await s.say(3, "v", "no camera");
  pass(1000);
  is(s.heard("W"), [[], [["W", { square: 1 }]], [["W", { square: 1 }]]], "webcam watchers hear how many watch each camera");
  await s.say(2, "v", "no camera");
  await s.say(2, "n", "fell");
  await s.say(3, "v", "fell");
  pass(1000);
  is(s.heard("W")[1], [["W", { square: 1, fell: 1 }]], "only a camera that exists takes a watcher off the last one");
  await s.say(2, "c", "moi");
  is(s.heard("c")[0][0]?.slice(2, 4), ["Bertta 📷", "moi"], "a watcher's chat is marked");
  await s.say(2, "p", 0, 0, "");
  await s.say(2, "s", ...friendState({ mode: "walk" }));
  await s.say(2, "p", 0, 0, "");
  is(s.heard("P")[0], [], "a watcher cannot do what a player does");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
