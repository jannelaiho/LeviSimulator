import { installNetPage, stopTimers } from "./helpers/netPage.mjs";
import { loadRoom, standRoom } from "./helpers/room.mjs";

installNetPage({});
const M = await loadRoom(`
  export { Net } from "./src/net/index.ts";
  export { sampleFrom } from "./src/net/remotes.ts";
  export { EMOTES, POSES, emoteDef, emoteFromBits, emoteToBits, isEmoting, remoteEmote, toolInHand } from "./src/player/emotes.ts";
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

const NEW = M.POSE_FIRST + 1;
const PREVIOUS_SERVER = M.SERVER_FX & ~M.FX_POSES;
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
  const p = M.newPose();
  ok(
    Object.keys(M.POSES).every((id) => Number.isFinite(M.remoteEmote(2, M.emoteToBits(+id), p, 3, false, +id))) &&
      Object.values(p).every((v) => typeof v !== "number" || Number.isFinite(v)),
    "and every one of them has a pose",
  );
}
ok(M.isListening(M.LISTEN_BITS, "walk") && !M.isListening(M.emoteToBits(31) | M.F.dance, "walk"), "id 31 is not taken for watching a story scene");

stopTimers();
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
