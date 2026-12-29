import { installNetPage, stopTimers } from "./helpers/netPage.mjs";
import { loadRoom, standRoom } from "./helpers/room.mjs";

installNetPage({});
const M = await loadRoom(`
  export { ladlePose, tinOutPose } from "./src/newyeartin/pose.ts";
export { Net } from "./src/net/index.ts";
  export { sampleFrom } from "./src/net/remotes.ts";
  export { buskPose, congaClock, congaPose, cuffPose, EMOTES, emoteDef, emoteFromBits, emoteToBits, isEmoting, peePose, POSES, remoteEmote, toolInHand } from "./src/player/emotes.ts";
  export { tourEmotePose } from "../places/levi/content/tours/pose.ts";
  export { drillPose, DRILL_DEEP, DRILL_S, DRILL_TURN, fishPose, molkkyAimPose } from "./src/minigames/poses.ts";
  export { netPose, PULL_RATE } from "./src/fishnet/pose.ts";
  export { chopPose } from "./src/hut/pose.ts";
  export { CUT_TOP, GRIP_UP, sawPose, sawSlide } from "./src/fallentree/pose.ts";
  export { thermometerPose } from "./src/coldspot/pose.ts";
  export { pushPose } from "./src/frozencar/pose.ts";
  export { knockPose } from "./src/snowcannon/pose.ts";
  export { shovelPose, STROKE_S } from "./src/player/shovelPose.ts";
  export { angelPose } from "./src/snowangel/pose.ts";
  export { pinPose } from "./src/promises/pose.ts";
  export { LOAD_EMOTE } from "./src/player/loadPose.ts";
  export { isListening, LISTEN_BITS } from "./src/cutscene/listen.ts";
  export { newState } from "./src/sim/state.ts";
  export { newPose } from "./src/npc/rig.ts";
  export { F, FX_POSES, helloFx, MODES, POSE_FIRST, POSE_LAST, poseOf, SERVER_FX, STATE_LEN, validState } from "./src/net/protocol.ts";`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const NEW = M.POSE_FIRST + 100;
const PREVIOUS_SERVER = 65535;
const wire = (serverFx, bits) => M.Net.prototype.localWire.call({ serverFx, emoteBits: () => bits }, M.newState(12.5, -40));
const plain = wire(M.SERVER_FX, 0);

for (let id = 1; id <= M.POSE_LAST; id++) {
  const flags = M.emoteToBits(id) + (M.F.grounded | M.F.cup);
  if (M.emoteFromBits(flags) !== id || (flags & 0xfff) !== M.F.grounded || !(flags & M.F.cup)) ok(false, `id ${id} and the other flags survive together`);
}
ok(M.emoteFromBits(M.emoteToBits(31)) === 31 && M.poseOf(M.emoteToBits(31)) === 0, "id 31 still fits in the flags");
ok(plain.length === M.STATE_LEN, "a player who does nothing sends the state every server knows");
ok(same(wire(PREVIOUS_SERVER, M.emoteToBits(NEW)), plain), "the previous server gets a plain player, not a state it refuses");
{
  const sent = wire(M.SERVER_FX, M.emoteToBits(NEW));
  ok(same(sent, [...plain, NEW]), "a server that takes pose ids gets the id last, and flags without an emote");
  ok(same(M.validState(["s", ...sent], 1), sent), "it keeps the id");
}
ok(wire(M.SERVER_FX, M.emoteToBits(31)).length === M.STATE_LEN, "an id that fits in the flags adds nothing");
ok((M.FX_POSES & PREVIOUS_SERVER) === 0, "with a bit that the previous server does not announce");
ok((M.SERVER_FX & M.helloFx(M.FX_POSES)) === M.FX_POSES, "the server announces that it takes pose ids");

ok(same(M.validState(plain), plain), "a state of the previous client is taken as it is");
for (const odd of [0, M.POSE_FIRST - 1, M.POSE_LAST + 1, 40.5, -1, "40", null, [40]])
  ok(same(M.validState([...plain, odd]), plain), `${JSON.stringify(odd)} for a pose id is left out and the player stays`);
ok(M.validState([...plain, NEW, 1]) === null && M.validState(plain.slice(1)) === null, "a state of another length is refused");

const relay = async (state) => {
  const said = [];
  const ws = { serializeAttachment: (a) => (ws.att = structuredClone(a)) };
  const c = { a: { id: 7, nick: "Aino", s: null, rx: 0, fx: 0 }, strikes: 0, stateTok: 5, stateT: Date.now() };
  const room = standRoom(M.Room, { conns: new Map([[ws, c]]), reapT: Infinity, statsTick: () => {}, scheduleFlush: () => {}, broadcast: (m) => said.push(m) });
  await room.webSocketMessage(ws, JSON.stringify(["s", ...state]));
  room.flush();
  return { entry: JSON.parse(JSON.stringify(said[0][2][0])), strikes: c.strikes, kept: ws.att.s };
};
{
  const sent = wire(M.SERVER_FX, M.emoteToBits(NEW));
  const { entry, strikes, kept } = await relay(sent);
  const state = entry.slice(2);
  ok(strikes === 0 && same(state, sent) && same(kept, sent), "the room passes the id on and keeps it for whoever joins");
  const seen = M.sampleFrom(0, state);
  ok(M.emoteFromBits(seen.flags) === NEW && (seen.flags & M.F.grounded) === (plain[7] & M.F.grounded), "a friend reads the id and the other flags");
  ok(same(state.slice(0, M.STATE_LEN), plain), "the previous client, which reads twelve elements, sees a plain player");
  ok(M.emoteFromBits(M.sampleFrom(0, plain).flags) === 0, "a state without the id shows none");
}

{
  const flags = M.sampleFrom(0, [...plain, NEW]).flags;
  const p = M.newPose();
  const still = JSON.stringify(p);
  ok(M.remoteEmote(1, flags, p, 3, false, 0) === 3 && JSON.stringify(p) === still, "an id from a later version leaves the friend standing or walking");
  ok(
    !M.isEmoting(flags) && M.isEmoting(M.emoteToBits(M.LOAD_EMOTE.pizzas)) && M.isEmoting(M.emoteToBits(1)),
    "and does not count as being busy, as a load or a wave does",
  );
  M.POSES[NEW] = { pose: (q, at) => ((q.shR = 1 + at), 9), tool: 105 };
  M.remoteEmote(1, flags, p, 3, false, 1);
  ok(M.remoteEmote(1, flags, p, 3, false, 1.5) === 9 && p.shR === 1.5 && M.toolInHand(1) === 105, "one line in the table gives a new id its pose and its tool");
  ok(M.isEmoting(flags), "and then the friend is busy");
  M.remoteEmote(1, plain[7], M.newPose(), 3, false, 2);
  ok(M.toolInHand(1) === 0, "until they stop");
  delete M.POSES[NEW];
}
{
  const others = [...M.EMOTES.map((e) => e.id), ...Object.values(M.LOAD_EMOTE)];
  ok(new Set(others).size === others.length && others.every((id) => !(id in M.POSES)), "no activity shares an id with a gesture or a load");
  ok(
    Object.keys(M.POSES).every((id) => +id > 0 && +id <= M.POSE_LAST && M.isEmoting(M.emoteToBits(+id))),
    "every activity's id can be sent",
  );
}
{
  const at = 0.4;
  const real = performance.now;
  performance.now = () => 1_300_400;
  M.congaClock.now = () => 1_300_400;
  const saw = (p, side) => M.sawPose(p, at, M.sawSlide(1300.4), side, M.CUT_TOP + M.GRIP_UP - 0.08, 1, 1);
  const AVERAGE = { scale: 1, bulk: 1 };
  const activities = {
    9: ["peeing", (p) => M.peePose(p, at)],
    10: ["being cuffed", (p) => M.cuffPose(p, at)],
    11: ["a place in the conga line", (p) => M.congaPose(p, false)],
    12: ["leading the conga", (p) => M.congaPose(p, true)],
    13: ["driving a dog sled", (p) => M.tourEmotePose(p, 13, at, AVERAGE)],
    14: ["riding in a sleigh", (p) => M.tourEmotePose(p, 14, at, AVERAGE)],
    15: ["ice fishing", (p) => M.fishPose(p, at, 0, 0, "rest", 1, 1)],
    17: ["pulling a net", (p) => M.netPose(p, at, M.PULL_RATE, 1, 1)],
    18: ["chopping wood", (p) => M.chopPose(p, at, 1, 1)],
    19: ["busking", (p) => (M.buskPose(p, at), 3)],
    20: ["the near end of the saw", (p) => saw(p, 1)],
    21: ["the far end of the saw", (p) => saw(p, -1)],
    22: ["reading a thermometer", (p) => M.thermometerPose(p)],
    23: ["pushing a car", (p) => M.pushPose(p, at, at, 1, 1)],
    27: ["drilling", (p) => M.drillPose(p, at, M.DRILL_DEEP * Math.min(1, at / M.DRILL_S), at * M.DRILL_TURN, 1, 1)],
    28: ["aiming at the skittles", (p) => M.molkkyAimPose(p, at, 2, 0.5)],
    29: ["knocking a snow cannon", (p) => M.knockPose(p, at, at)],
    30: ["shovelling", (p) => M.shovelPose(p, at / M.STROKE_S, 1, 1)],
    31: ["holding a ladle over a fire", (p) => M.ladlePose(p, at)],
    32: ["tipping tin into a bucket", (p) => M.tinOutPose(p, at)],
    33: ["falling back for a snow angel", (p) => M.angelPose(p, at)],
    34: ["pinning a note to a board", (p) => M.pinPose(p, at)],
  };
  ok(same(Object.keys(M.POSES), Object.keys(activities)), "every activity is checked here");
  const still = JSON.stringify(M.newPose());
  const seen = new Set([still]);
  for (const [id, [name, pose]] of Object.entries(activities)) {
    const own = M.newPose();
    const friend = M.newPose();
    const flags = M.emoteToBits(+id);
    M.remoteEmote(3, flags, M.newPose(), 3, false, 0);
    const rate = M.remoteEmote(3, flags, friend, 3, false, at);
    ok(rate === pose(own) && same(friend, own) && !seen.has(JSON.stringify(friend)), `${name} looks like itself on a friend, and like nothing else`);
    seen.add(JSON.stringify(friend));
  }
  performance.now = real;
}
ok(M.isListening(M.LISTEN_BITS, "walk") && !M.isListening(M.emoteToBits(31) | M.F.dance, "walk"), "id 31 is not taken for watching a story scene");

stopTimers();
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
