// Node unit checks for the avanto dare (src/avanto): the rivals' limits are fixed per RNG state and in range, the
// last rival is the one to beat, the prompt counts who is still in, breathing on the cue keeps the cold back, and the "avantoWin" act pays out once inside.
// Taking the dare together (src/avanto/together.ts): joining a friend's dare, who counts as in, who wins, and the room's
// check of the messages (validAvanto in src/net/protocol.ts).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/avanto/dare.ts";`,
      `export * from "./src/avanto/together.ts";`,
      `export * from "./src/avanto/record.ts";`,
      `export { boardOf, BOARDS } from "./src/scores/boards.ts";`,
      `export { validScore } from "./src/scores/proto.ts";`,
      `export { AVANTO_DONE_MAX, validAvanto, validQuest } from "./src/net/protocol.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
    ].join("\n"),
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

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const a = M.startDare(12345, 0, 0);
const b = M.startDare(12345, 0, 0);
ok(JSON.stringify(a.limits) === JSON.stringify(b.limits), "one seed gives one dare");
ok(a.limits.length === M.RIVALS.length && a.limits.every((l) => l >= 10 && l <= 60), "every rival lasts 10 to 60 s");
ok(M.startDare(1, 0, 0).limits[0] !== M.startDare(2, 0, 0).limits[0], "another seed gives another dare");
ok(M.rivalsIn(a) === 3, "all three are in at the start");
const last = M.lastRival(a);
ok(
  a.limits.every((l) => l <= last.at),
  "the last rival is the longest stayer",
);
ok(!M.wins(a, last.at) && M.wins(a, last.at + 0.1), "you win only by outlasting the last rival");
a.t = last.at + 1;
ok(M.rivalsIn(a) === 0 && /last one in/.test(M.darePrompt(a, 0)), "the prompt says you are the last one in");
a.t = 0;
ok(/3 Finns still in/.test(M.darePrompt(a, 0)) && /Climb out/.test(M.darePrompt(a, 0)), "the prompt counts the Finns and offers E");
ok(/Breathe out/.test(M.darePrompt(a, M.CUE_STEPS)) && /Breathe in/.test(M.darePrompt(a, 2)), "the prompt shows the breath cue");
ok(!/<b>E<\/b>|Space/.test(M.darePrompt(a, M.CUE_STEPS, true)), "on touch the prompt leaves the keys to the pad buttons");

// a player who breathes out on every cue, one who never breathes, and one who mashes Space
const DT = 1 / 60;
function play(style) {
  const d = M.startDare(777, 0, 0);
  let lastTap = -9;
  for (let i = 0; i < 60 * 200; i++) {
    if (style === "calm" && M.inWindow(d) && d.t >= d.beat - 0.1) M.breathe(d);
    if (style === "mash" && d.t - lastTap > 0.5) {
      lastTap = d.t;
      M.breathe(d);
    }
    if (M.stepDare(d, DT)) return d;
  }
  return d;
}
const calm = play("calm"),
  idle = play("idle"),
  mash = play("mash");
ok(calm.cold >= 1 && idle.cold >= 1 && mash.cold >= 1, "the cold forces everyone out in the end");
ok(calm.t > 60 && calm.t <= M.COLD_CALM + 1, `a calm breather lasts over a minute (${calm.t.toFixed(1)} s)`);
ok(calm.t > M.RIVAL_MIN + M.RIVAL_SPAN, "a calm breather outlasts the longest possible rival");
ok(idle.t < 30, `not breathing panics you out quickly (${idle.t.toFixed(1)} s)`);
ok(mash.t < 32 && mash.t < calm.t - 25, `mashing Space is no better than panic (${mash.t.toFixed(1)} s)`);
ok(idle.misses > 3 && calm.misses === 0, "missed breaths are counted, good ones are not");

const g = M.startDare(5, 0, 0);
ok(M.breathe(g) === "panic" && g.calm < M.CALM_START, "breathing out before the cue is a panicked gasp");
const g2 = M.startDare(5, 0, 0);
while (!M.inWindow(g2)) M.stepDare(g2, DT);
ok(M.cueStep(g2) === M.CUE_STEPS, "the cue says breathe out in the window");
ok(M.breathe(g2) === "good" && g2.calm > M.CALM_START, "breathing out on the cue calms you");
ok(M.breathe(g2) === "panic", "a second breath on the same cue is a gasp");
ok(M.breathPeriod(1) < M.breathPeriod(0), "breaths come quicker as the cold rises");
ok(M.coldRate(0) > M.coldRate(1) * 3, "panic makes the cold rise over three times faster");
ok(M.shiver(M.startDare(1, 0, 0)) === 0 && M.shiver({ ...calm, cold: 1, calm: 0 }) === 1, "no shiver when warm, full shiver frozen and panicking");
const r1 = play("calm"),
  r2 = play("calm");
ok(r1.t === r2.t, "one seed and one rhythm give one result");

const st = M.newState(0, 0, 7);
st.stats.money = 10;
M.applyCommand(st, { type: "act", action: "avantoWin" }, null);
ok(st.stats.money === 10, "the win pays nothing outside the sauna");
st.player.mode = "inside";
M.applyCommand(st, { type: "act", action: "avantoWin" }, null);
ok(st.stats.money === 30, "the win pays €20");

// taking the dare together
ok(M.stillIn(2, 0) === "2 Finns still in" && M.stillIn(1, 0) === "One Finn still in", "the prompt counts the Finns");
ok(M.stillIn(0, 1) === "One friend still in" && M.stillIn(2, 3) === "2 Finns and 3 friends still in", "the prompt counts friends with the Finns");
ok(M.stillIn(0, 0) === "You are the last one in", "nobody else in: you are the last one");
ok(/1 friend|one friend/i.test(M.darePrompt(M.startDare(3, 0, 0), 0, false, 1)), "the dare's prompt line carries the friends");
const seed = M.wireSeed(4294967295);
ok(seed >= 0 && seed < M.SEED_MOD && Number.isInteger(seed) && M.validQuest("open", "avanto", [1, 2, seed]).data[2] === seed, "a seed travels exactly");
const host = M.startDare(seed, 0, 0);
const late = M.startDare(seed, 0, 0, 6);
ok(JSON.stringify(host.limits) === JSON.stringify(late.limits), "joining a friend's dare meets the same sauna-goers");
ok(late.t === 6 && late.cold > 0 && late.beat > 6, "a late joiner runs on the friend's clock, already a little cold");
for (let i = 0; i < 6 / DT; i++) M.stepDare(host, DT);
ok(Math.abs(late.cold - host.cold) < 0.03, `going in late is no head start (${late.cold.toFixed(3)} vs ${host.cold.toFixed(3)})`);

const P = M.newParty(7, 3, seed, "v44", 100);
ok(!M.joinable(P, "v44", 105), "a dare with nobody in the water cannot be joined");
P.friends.set(7, -1);
ok(
  M.joinable(P, "v44", 105) && !M.joinable(P, "v44", 100 + M.JOIN_S + 0.1) && !M.joinable(P, "v12", 105) && !M.joinable(P, undefined, 105),
  "a friend's dare is joinable only in the same room, for a few seconds",
);
ok(M.matches(P, [7, 3, 0]) && !M.matches(P, [7, 4]) && !M.matches(P, [8, 3]) && !M.matches(null, [7, 3]), "messages match their dare by host and run");
M.hear(P, 1, 9, "join", [7, 3]);
M.hear(P, 1, 1, "join", [7, 3]);
ok(M.friendsIn(P) === 2 && !P.friends.has(1), "the host and a joiner count as in, never yourself");
ok(M.outlasted(P, 40) === null, "out with friends still in: the result waits");
M.hear(P, 1, 9, "done", [7, 3, 255]);
ok(M.friendsIn(P) === 1 && P.friends.get(9) === 25.5, "a climb-out takes the friend out at their time");
M.hear(P, 1, 9, "join", [7, 3]);
ok(P.friends.get(9) === 25.5, "a repeated join does not put an out friend back in");
M.gone(P, 7, 50);
ok(M.friendsIn(P) === 0 && M.outlasted(P, 40) === false && M.outlasted(P, 50.1) === true, "a friend who left counts as out then; the last one in wins");
ok(M.outlasted(P, 25.5) === false && M.outlasted(P, 25.54) === false, "a tie in the tenths that travel is no win");
ok(!M.joinable(P, "v44", 105), "once everyone is out the dare cannot be joined");
const Q = M.newParty(7, 4, seed, "v44", 0);
Q.friends.set(7, -1);
M.hear(Q, 1, 8, "done", [7, 4, 100]);
M.hear(Q, 1, 7, "done", [7, 4, -5]);
M.hear(Q, 1, 7, "done", [7, 4, M.AVANTO_DONE_MAX + 1]);
ok(!Q.friends.has(8) && Q.friends.get(7) === -1, "a climb-out from someone not in the dare, or out of range, is ignored");
ok(M.outlasted(null, 1) === true && M.outlasted(M.newParty(1, 1, 1, "v44", 0), 1) === true, "alone, only the sauna-goers count");
ok(M.tenths(25.54) === 255 && M.tenths(-1) === 0 && M.tenths(1e6) === M.AVANTO_DONE_MAX, "a stay travels in whole tenths, held in range");

const V = M.validAvanto;
const at = (interior) => [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, interior];
const sauna = at("v44");
ok(V("open", [5, 1, seed], 5, sauna) && !V("open", [5, 1, seed], 6, sauna), "only the host opens a dare");
ok(
  V("open", [5, 1, seed, 40], 5, sauna) && !V("open", [5, 1, seed, -1], 5, sauna) && !V("open", [5, 1, seed, 1, 1], 5, sauna),
  "a resent open carries its age in range",
);
ok(V("join", [5, 1], 6, sauna) && !V("join", [5, 1], 5, sauna) && !V("join", [5, 1, 0], 6, sauna), "others join, with no extra values");
ok(V("done", [5, 1, 600], 5, sauna) && V("done", [5, 1, 0], 6, sauna), "anyone in the dare climbs out");
ok(
  !V("done", [5, 1, M.AVANTO_DONE_MAX + 1], 6, sauna) && !V("done", [5, 1, 1.5], 6, sauna) && !V("done", [5, 1], 6, sauna),
  "a stay out of range, not whole or missing is refused",
);
ok(!V("open", [5, 1, seed], 5, at("")) && !V("join", [5, 1], 6, null), "outdoors or no known state is refused");
ok(!V("open", [0, 1, seed], 0, sauna) && !V("join", [5, -1], 6, sauna) && !V("open", [5, 1, -1], 5, sauna), "a bad host, run or seed is refused");
ok(!V("mark", [5, 1, 0], 5, sauna) && !V("leave", [5, 1], 5, sauna) && !V("prog", [5, 1], 5, sauna), "ops the dare does not use are refused");

// The record board and the climb-out (src/avanto/record.ts): the board accepts a real stay, the ice hole's label and the
// climb-out line say how it stands, and the steam-cloud snap only counts soon after climbing out.
ok(M.boardOf(M.AVANTO_BOARD)?.best === "max", "the avanto stay is a board where longer is better");
ok(
  M.validScore(M.AVANTO_BOARD, 47.34)?.value === 47.3 && !M.validScore(M.AVANTO_BOARD, 2) && !M.validScore(M.AVANTO_BOARD, 500),
  "stays of 8 to 180 s are accepted, rounded to a tenth",
);
ok(M.stay(47.3) === "47.3 s" && M.stay(72.46) === "1:12.5" && M.stay(61) === "1:01.0", "a stay is shown in seconds, then as m:ss");
ok(
  M.leader([[1, "Aino", 51.2, "", 0, 0]])?.nick === "Aino" && M.leader([]) === null && M.leader([[1, 5, "x"]]) === null,
  "the leader is the first row, bad rows are none",
);
ok(M.holeLabel(null) === "Take the dare: stay in the ice hole" && M.holeLabel({ today: null, all: null }) === M.holeLabel(null), "no record, the plain label");
const rec = { today: { nick: "Aino", value: 51.2 }, all: { nick: "Pekka", value: 72.4 } };
ok(/today Aino 51\.2 s, record Pekka 1:12\.4/.test(M.holeLabel(rec)), "today's and the all-time record show");
ok(/record today Aino 51\.2 s/.test(M.holeLabel({ today: rec.today, all: rec.today })), "one holder shows once");
ok(/A new record/.test(M.climbLine(80, rec, 0)) && /Best today, beating Aino/.test(M.climbLine(60, rec, 0)), "beating the record is said");
ok(/^Out after 20\.0 s\. \S/.test(M.climbLine(20, rec, 1)) && !/record/i.test(M.climbLine(20, null, 2)), "otherwise a joke about the legs");
ok(
  M.steamy(100, 101) && M.steamy(100, 100 + M.PHOTO_S) && !M.steamy(100, 100 + M.PHOTO_S + 1) && !M.steamy(0, 5) && !M.steamy(100, 99),
  "a snap counts as steamy only soon after the climb-out",
);
ok(
  M.wobbleRoll(0, 1) === 0 && Math.abs(M.wobbleRoll(M.WOBBLE_S, 0.3)) > 0 && Math.abs(M.wobbleRoll(0.1, 0.3)) < Math.abs(M.wobbleRoll(M.WOBBLE_S, 0.3)),
  "the wobble fades out",
);
ok(M.ownStay(14.04, 0) === 14 && M.ownStay(14.04, 9) === 5 && M.ownStay(3, 9) === 0, "a joiner's board stay leaves out the host's head start");

console.log(bad ? `${bad} avanto checks failed` : "avanto checks passed");
process.exit(bad ? 1 : 0);
