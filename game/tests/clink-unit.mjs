import assert from "node:assert/strict";
import { buildArt } from "./helpers/art.mjs";
import { readFileSync } from "node:fs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { DRAWN_FIGURE, drawFigure } from "./helpers/drawnFigure.mjs";
import { questNet } from "./helpers/questNet.mjs";

let clock = 100_000;
performance.now = () => clock;

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export { makeLayout } from "./src/interiors/layout.ts";
export { sitOn } from "./src/interiors/life.ts";
export { benchPose } from "./src/player/sit.ts";
export { onBench, onRoomSeat, whereSeated } from "./src/clink/seated.ts";
export { InteriorSystem } from "./src/interiors/index.ts";
export { ActionKeys, debugAction, promptFor, registerAction, setViewYaw, PRIORITY } from "./src/player/actions.ts";
export { PlayerGive } from "./src/social/players.ts";
export { Clinks } from "./src/clink/clinks.ts";
export { Raises } from "./src/clink/raises.ts";
export { validClink, clinkPeer, CLINK_RANGE_M } from "./src/clink/proto.ts";
export { GLASS_R, glassAt, reachFor, shoulderHeight } from "./src/clink/reach.ts";
export { ActQueue, newAct, CLINK_AT, CLINK_S, RAISE_MAX_S } from "./src/hands/timing.ts";
export { handPose } from "./src/hands/pose.ts";
export { LocalHands } from "./src/hands/local.ts";
export { RemoteHands } from "./src/hands/remote.ts";
export { VESSEL } from "./src/hands/proto.ts";
export { F } from "./src/net/protocol.ts";
export { drunkOverlay, idlePose } from "./src/npc/anim.ts";
export { newPose } from "./src/npc/rig.ts";
${DRAWN_FIGURE}`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { ActionKeys, debugAction, promptFor, registerAction, PRIORITY, PlayerGive, Clinks, Raises, validClink, clinkPeer, CLINK_RANGE_M } = M;
const { GLASS_R, glassAt, reachFor, shoulderHeight, ActQueue, newAct, CLINK_AT, CLINK_S, RAISE_MAX_S, handPose, LocalHands, RemoteHands, VESSEL, F } = M;
const { newPose, idlePose, drunkOverlay, Vector3 } = M;
const { makeLayout, sitOn, benchPose, onBench, onRoomSeat, setViewYaw, whereSeated, InteriorSystem } = M;

const WALKING = [0, 0, 0, 0, 0];
const INSIDE = [0, 0, 0, 0, 3];
assert.ok(validClink("open", [8], 7, WALKING) && validClink("open", [8], 7, INSIDE), "a glass is raised to one other player, on foot or in a room");
for (const [op, d, s, why] of [
  ["open", [7], WALKING, "to oneself"],
  ["open", [0], WALKING, "to nobody"],
  ["open", [8, 1], WALKING, "with more"],
  ["open", ["8"], WALKING, "to a text"],
  ["done", [8], WALKING, "under another word"],
  ["open", [8], [0, 0, 0, 0, 5], "at the wheel"],
  ["open", [8], null, "by a player nobody has seen"],
])
  assert.ok(!validClink(op, d, 7, s), `not ${why}`);
assert.deepEqual([clinkPeer("open", [8], 7), clinkPeer("open", [7], 7), clinkPeer("open", ["x"], 7), clinkPeer("pass", [8], 7)], [8, 0, 0, 0]);

{
  const r = new Raises();
  assert.equal(r.heard(1, 2, 10), false, "the first glass only goes up");
  assert.deepEqual([r.raisedTo(1, 11), r.raisedTo(2, 11)], [2, 0]);
  assert.equal(r.heard(3, 1, 11), false, "a third player's glass to the first is no answer from the second");
  assert.equal(r.heard(2, 1, 12), true, "the glass raised back is the clink");
  assert.deepEqual([r.raisedTo(1, 12), r.raisedTo(2, 12)], [0, 0], "and both glasses come down");
  assert.equal(r.heard(1, 2, 20), false);
  assert.equal(r.raisedTo(1, 20 + RAISE_MAX_S), 0, "a glass nobody answers comes down");
  assert.equal(r.heard(2, 1, 20 + RAISE_MAX_S + 1), true, "an answer sent just before that still counts");
  assert.equal(r.heard(1, 2, 40), false);
  assert.equal(r.heard(2, 1, 40 + RAISE_MAX_S + 3), false, "a later one is a new raise");
  r.prune(200, () => true);
  assert.equal(r.raisedTo(2, 200), 0);
  r.heard(5, 6, 300);
  r.prune(301, (id) => id !== 5);
  assert.equal(r.raisedTo(5, 301), 0, "a player who left holds nothing up");
}

/** The middle of the glass in the right hand of a figure as the game draws it. */
const heldGlass = (p, look, at) => drawFigure(M, p, look, { time: clock / 1000, ...at }).hand(false, 0.06, 0.04);
const arm = () => ({ sh: 0, el: 0, out: 0, tw: 0, lean: 0 });
const same = (got, want, m) => assert.ok(got.length === want.length && got.every((x, i) => Math.abs(x - want[i]) < 1e-6), `${m} (${got} for ${want})`);
const v = new Vector3();
const BUILDS = [
  { scale: 1, bulk: 1 },
  { scale: 0.9, bulk: 0.92 },
  { scale: 1.1, bulk: 1.12 },
];
{
  let worst = 0;
  let worstAt = "";
  let leaned = 0;
  for (const A of BUILDS)
    for (const B of BUILDS)
      for (const dist of [0.5, 0.7, 0.9, 1.1, 1.2, CLINK_RANGE_M])
        for (const step of [0, 0.15, -0.3]) {
          const meet = (shoulderHeight(A) + step + shoulderHeight(B)) / 2 - 0.13;
          const a = arm(),
            b = arm();
          reachFor(a, A, dist / 2 - GLASS_R, 0, meet);
          reachFor(b, B, dist / 2 - GLASS_R, 0, meet - step);
          const ga = glassAt(new Vector3(), a, A);
          const gb = glassAt(new Vector3(), b, B);
          // B stands `dist` ahead, `step` higher, and looks back
          const gap = Math.hypot(ga.x + gb.x, ga.y - (gb.y + step), ga.z - (-dist - gb.z));
          const off = Math.abs(gap - 2 * GLASS_R);
          if (off > worst) {
            worst = off;
            worstAt = `${A.scale} and ${B.scale}, ${dist} m apart, step ${step}`;
          }
          leaned = Math.max(leaned, a.lean, b.lean);
          if (dist <= 0.9 && step === 0)
            assert.ok(a.lean <= 0.08 && b.lean <= 0.08, `close friends do not bow to each other (${dist} m: ${a.lean}, ${b.lean})`);
        }
  assert.ok(worst < 0.03, `the glasses touch whoever holds them, at most 3 cm off (${(worst * 100).toFixed(1)} cm for ${worstAt})`);
  assert.ok(leaned > 0.1 && leaned <= 0.4, `friends far apart lean in (${leaned})`);
}

{
  const B = BUILDS[0];
  const hold = arm(),
    to = arm();
  reachFor(hold, B, 0.34, 0.09, shoulderHeight(B) - 0.1);
  reachFor(to, B, 0.55, 0, shoulderHeight(B) - 0.13);
  const frame = { yaw: 0, turn: true };
  const posed = (a) => {
    const p = newPose();
    handPose(p, a, frame);
    return p;
  };
  const drawn = (p) => heldGlass(p, B);
  const act = (kind, t, was, face = 0.6) => {
    const a = newAct(kind, VESSEL.glass, face, false, "k");
    a.hold = hold;
    a.to = to;
    a.out = !!was;
    a.t = t;
    return a;
  };
  const REST = newPose();
  const up = posed(act("raise", 1));
  assert.ok(Math.abs(up.shR - hold.sh) < 0.03 && up.elbowR === hold.el && up.twistR === hold.tw, "a raised glass waits where it was asked to");
  assert.equal(up.held, VESSEL.glass, "with the glass in the hand");
  assert.ok(Math.abs(up.rootYaw - 0.6) < 1e-6, "turned to the friend");
  const down = posed(act("raise", RAISE_MAX_S));
  same([down.shR, down.elbowR, down.rootYaw], [REST.shR, REST.elbowR, 0], "and is down again when nobody answers");

  const met = posed(act("clink", CLINK_AT));
  same([met.shR, met.elbowR, met.twistR, met.torsoPitch], [to.sh, to.el, to.tw, to.lean], "the glasses meet where the arm was sent");
  assert.ok(drawn(posed(act("clink", CLINK_AT, false, NaN))).distanceTo(glassAt(v, to, B)) < 0.005, "and the drawn figure holds its glass there");
  assert.ok(met.heldTilt < -0.1, "tipped towards the friend");
  const from = posed(act("clink", 0, true));
  same([from.shR, from.elbowR, from.rootYaw], [hold.sh, hold.el, 0.6], "the one who raised first starts from the raised glass, still turned");
  const fresh = posed(act("clink", 0));
  same([fresh.shR, fresh.elbowR, fresh.rootYaw], [REST.shR, REST.elbowR, 0], "the one who answers starts from rest");
  const done = posed(act("clink", CLINK_S));
  same([done.shR, done.elbowR, done.torsoPitch, done.rootYaw], [REST.shR, REST.elbowR, REST.torsoPitch, 0], "both end at rest");
  let far = 0;
  let last = drawn(posed(act("clink", 0, true, NaN)));
  for (let t = 0.02; t <= CLINK_S; t += 0.02) {
    const g = drawn(posed(act("clink", t, true, NaN)));
    far = Math.max(far, g.distanceTo(last));
    last = g;
  }
  assert.ok(far < 0.09, `the glass never jumps (${far.toFixed(3)} m in a fiftieth of a second)`);

  const q = new ActQueue();
  q.push(newAct("drink", VESSEL.glass));
  q.push(newAct("raise", VESSEL.glass));
  assert.equal(q.cur.kind, "raise", "a raise cuts a sip short");
  q.push(newAct("clink", VESSEL.glass));
  assert.deepEqual([q.cur.kind, q.wait.length], ["clink", 0]);

  const sent = [];
  const state = { player: { x: 0, y: 0, z: 0, yaw: 0, mode: "walk", speed: 0, grounded: true }, interior: null, carry: null };
  const local = new LocalHands({
    getState: () => state,
    bodies: () => [],
    rightHand: (o) => Object.assign(o, { cup: true, weapon: false }),
    fight: (o) => Object.assign(o, { swing: false, down: false, hot: false }),
    roomAnim: () => "",
    send: (d) => !!sent.push(d),
    sendsBends: () => true,
  });
  local.relay("raise", VESSEL.glass, 0, "k", false, hold, null);
  assert.deepEqual([local.q.cur.kind, local.q.cur.side, local.q.cur.hold], ["raise", 1, hold], "the glass goes up in the hand that holds it");
  local.relay("clink", VESSEL.glass, 0, "k", false, hold, to);
  assert.deepEqual([local.q.cur.kind, local.q.cur.out, local.q.cur.to], ["clink", true, to]);
  local.update(CLINK_S + 0.1, false);
  assert.deepEqual([local.q.cur, sent], [null, []], "and it ends without a hand move of its own being sent");

  const remote = new RemoteHands();
  remote.relay(4, "clink", VESSEL.glass, 0, "k", false, hold, to);
  const gate = { mode: "walk", speed: 0, grounded: true, fighting: false, down: false, busy: false, yaw: 0, turn: true, armed: false, cup: true };
  assert.equal(remote.current(4), `clink:${VESSEL.glass}`);
  assert.ok(remote.pose(4, newPose(), gate) !== null, "a friend's clink is drawn");

  const tilt = (p) => [p.rootRoll, p.torsoRoll, p.torsoPitch];
  const satDrunk = (draw) => {
    const p = Object.assign(newPose(), { torsoPitch: 0.2 });
    draw(p, drunkOverlay(p, 0.8, 103, 0.7));
    return tilt(p);
  };
  const seatedClink = [0, 0, 0.2 + to.lean];
  assert.ok(Math.max(...satDrunk(() => {}).map((x, i) => Math.abs(x - [0, 0, 0.2][i]))) > 0.02, "drink sways somebody on a seat");
  local.relay("clink", VESSEL.glass, 0, "k", false, hold, to);
  local.update(CLINK_AT, false);
  same(
    satDrunk((p, sway) => local.roomPose(p, 0, false, sway)),
    seatedClink,
    "on a seat I keep the seat's lean and lose the sway as the glasses meet",
  );
  clock += CLINK_AT * 1000;
  same(
    satDrunk((p, sway) => remote.pose(4, p, { ...gate, mode: "inside", turn: false, sway })),
    seatedClink,
    "and so does a friend",
  );
}

const person = (room) => ({
  player: { x: 0, y: 0, z: 0, yaw: 0, mode: room ? "inside" : "walk", speed: 0 },
  interior: room ? { id: room, x: 0, y: 0, z: 0, yaw: 0, seat: -1 } : null,
  blackout: false,
  time: 0,
  stats: { money: 50, fun: 0 },
  carry: { hand: { item: "beer", sips: 3, total: 5 }, smoke: null, cigs: 0, ground: [] },
});
const BEER = () => ({ item: "beer", sips: 3, total: 5 });
const me = person(null);
const friend = person(null);
const post = [];
const moves = { me: [], friend: [] };
const sounds = [];
let online = true;
let cupIndoors = false;
let handsFree = true;
let seatIdle = true;
const sitting = new Map();
const arms = [];
const seen = (s, flags = F.cup) => ({
  x: (s.interior ?? s.player).x,
  y: s.player.y,
  z: (s.interior ?? s.player).z,
  interior: s.interior?.id ?? "",
  mode: s.player.mode,
  flags,
});
const LOOK = { scale: 1, bulk: 1 };
const looks = new Map();
const side = (self, state, others, net, log) =>
  new Clinks({
    selfId: () => self,
    friends: () => others,
    seat: (id, o) => !!sitting.get(id)?.(o),
    seatIdle: () => seatIdle,
    send: (peer) => online && !!post.push([self, [peer]]),
    listen: (heard) => net.listenQuest("clink", heard),
    getState: () => state,
    build: () => looks.get(self) ?? LOOK,
    cupIndoors: () => cupIndoors,
    handsFree: () => handsFree,
    move: (id, kind, face, _key, hold, to) => {
      log.push([id, kind, Number.isFinite(face), !!hold, !!to]);
      if (self === 2) arms.push({ id, kind, face, hold, to });
    },
    sound: (...at) => sounds.push(at),
  });
const myNet = { ...questNet(), selfId: 2, client: { isOnline: true }, remotes: { map: new Map() }, sendQuest: () => false };
const theirNet = questNet();
const myFriends = myNet.remotes.map;
const theirFriends = new Map();
const theirs = side(1, friend, theirFriends, theirNet, moves.friend);
const mine = side(2, me, myFriends, myNet, moves.me);
const wheel = [];
new PlayerGive({ net: myNet, getState: () => me, toast: () => {}, commands: [], choice: { open: (m) => wheel.push(m.title) } });
const deliver = () => {
  for (let m = post.shift(); m; m = post.shift()) {
    myNet.hearQuest(m[0], m[0] === 1 ? "Friend" : "Me", "open", "clink", m[1]);
    theirNet.hearQuest(m[0], m[0] === 1 ? "Friend" : "Me", "open", "clink", m[1]);
  }
};
const place = (room, apart = 1, friendFlags = F.cup) => {
  for (const s of [me, friend]) Object.assign(s, person(room));
  (friend.interior ?? friend.player).z = -apart;
  friend.player.yaw = Math.PI;
  if (friend.interior) friend.interior.yaw = Math.PI;
  myFriends.clear();
  theirFriends.clear();
  myFriends.set(1, { id: 1, nick: "Friend", cur: seen(friend, friendFlags), samples: [], look: LOOK });
  theirFriends.set(2, { id: 2, nick: "Me", cur: seen(me), samples: [], look: LOOK });
  post.length = moves.me.length = moves.friend.length = sounds.length = wheel.length = arms.length = 0;
  online = handsFree = seatIdle = true;
  sitting.clear();
  looks.clear();
  mine.clinks = theirs.clinks = 0;
  cupIndoors = false;
  clock += 20_000;
  mine.update(6);
  theirs.update(6);
  frames(40);
};
const keys = new ActionKeys([]);
const frame = () => {
  clock += 50;
  mine.update(0.05);
  theirs.update(0.05);
  keys.tick(me);
  return promptFor("E", me);
};
const frames = (n) => Array.from({ length: n }, frame).at(-1);
const pressE = () => {
  const before = debugAction(me).runs;
  keys.press("E", me);
  keys.release("E", me);
  deliver();
  const { ran, runs } = debugAction(me);
  return runs > before ? ran : null;
};
const CLINK = "Clink glasses with Friend";

{
  place(null);
  assert.equal(frames(5), `<b>E</b>: ${CLINK} · <b>Hold E</b>: Give something to Friend`, "two friends with drinks: a tap clinks, a hold still gives");
  assert.equal(pressE(), "clink:raise");
  assert.deepEqual(moves.me, [[2, "raise", true, true, false]], "my glass goes up, turned to the friend");
  assert.deepEqual(moves.friend, [[2, "raise", true, true, false]], "and the friend sees it");
  assert.doesNotMatch(frames(6), /Clink/, "while my glass is up I am not asked again");
  assert.equal(theirs.label(friend, true), "Clink glasses with Me", "the friend is asked to answer");
  assert.equal(theirs.label(friend, false), null);
  assert.ok(theirs.run(friend));
  deliver();
  const BOTH = [
    [2, "raise", true, true, false],
    [1, "clink", true, true, true],
    [2, "clink", true, true, true],
  ];
  assert.deepEqual([moves.me, moves.friend], [BOTH, BOTH], "the answer makes both clink, on both screens");
  assert.deepEqual([mine.clinks, theirs.clinks, sounds.length], [1, 1, 0]);
  frames(Math.ceil(CLINK_AT / 0.05) + 1);
  assert.equal(sounds.length, 2, "each of them hears one clink, as the glasses meet");
  assert.ok(Math.abs(sounds[0][2] + 0.5) < 1e-9 && sounds[0][3] === false, "between the two, outdoors");
  assert.match(frames(20), /Clink glasses with Friend/, "and they can do it again");
}

{
  place(null);
  assert.ok(theirs.run(friend));
  deliver();
  assert.equal(frames(12), `<b>E</b>: ${CLINK} · <b>Hold E</b>: Give something to Friend`, "a friend's raised glass asks for mine");
  const door = registerAction({
    id: "door",
    priority: PRIORITY.door,
    where: "both",
    label: () => "Enter the hotel",
    run: () => {},
    at: () => ({ x: 0, z: -0.5, r: 1 }),
  });
  assert.match(frames(6), /^<b>E<\/b>: Clink glasses with Friend/, "also at a door");
  assert.equal(pressE(), "clink:answer");
  assert.equal(mine.clinks, 1);
  door();
}

{
  place(null);
  me.player.yaw = Math.PI;
  assert.ok(theirs.run(friend));
  deliver();
  assert.match(frames(6), /^<b>E<\/b>: Clink glasses with Friend/, "the answer needs no turning round first");
}

for (const wait of [0, 1, 2, 3, 5]) {
  place(null);
  assert.ok(theirs.run(friend));
  deliver();
  frames(wait);
  assert.match(pressE() ?? "nothing", /^clink:/, `a tap ${wait * 50} ms after the friend's glass went up still clinks`);
  assert.equal(mine.clinks, 1);
}

{
  place(null);
  assert.ok(mine.run(me) && theirs.run(friend), "both raise at once");
  deliver();
  assert.deepEqual([mine.clinks, theirs.clinks], [1, 1], "the second raise to arrive is the answer");
}

{
  place(null);
  assert.ok(mine.run(me));
  deliver();
  frames((RAISE_MAX_S + 0.2) / 0.05);
  assert.match(frames(6), /Clink glasses with Friend/, "a glass nobody answered can be raised again");
  assert.equal(theirs.label(friend, true), null, "and no longer asks");
  assert.equal(mine.clinks, 0);
}

for (const [why, change] of [
  ["without a drink", () => (me.carry.hand = null)],
  ["with a friend who holds nothing", () => (myFriends.get(1).cur.flags = 0)],
  ["with a friend on a seat nobody clinks from", () => (myFriends.get(1).cur.flags = F.cup | F.seated)],
  ["with a friend on a lift", () => (myFriends.get(1).cur.mode = "lift")],
  ["with a muted player", () => (myFriends.get(1).muted = true)],
  ["too far apart", () => (myFriends.get(1).cur.z = -CLINK_RANGE_M - 0.1)],
  ["with a friend behind my back", () => (me.player.yaw = Math.PI)],
  ["with a friend a storey up", () => (myFriends.get(1).cur.y = 1)],
  ["with a friend in a room", () => (myFriends.get(1).cur.interior = "v1")],
  ["in a hot tub", () => (me.player.bench = { id: 1 })],
  ["on skis", () => (me.player.mode = "ski")],
  ["at a run", () => (me.player.speed = 3)],
  ["with busy hands", () => (handsFree = false)],
]) {
  place(null);
  assert.match(frames(6), /Clink/);
  change();
  assert.doesNotMatch(frames(6) ?? "", /Clink/, `no clink ${why}`);
}

{
  place(null);
  online = false;
  assert.equal(pressE(), null, "offline the tap does nothing");
  assert.deepEqual(moves.me, []);
}

{
  place("v1");
  assert.match(frames(6), /Clink glasses with Friend/, "indoors too, with a drink carried in");
  me.carry.hand = null;
  assert.equal(mine.label(me, false), null);
  cupIndoors = true;
  assert.equal(mine.label(me, false), CLINK, "or with one just bought at the counter");
  me.interior.seat = 2;
  assert.equal(mine.label(me, false), null, "not from a seat while the friend stands out of reach of it");
  me.interior.seat = -1;
  me.carry.hand = BEER();
  frames(6);
  assert.equal(pressE(), "clink:raise");
  assert.ok(theirs.run(friend));
  deliver();
  frames(Math.ceil(CLINK_AT / 0.05) + 1);
  assert.deepEqual([mine.clinks, sounds.length, sounds[0]?.[3]], [1, 2, true], "the clink is heard in the room");
}

{
  place(null);
  myFriends.set(3, { id: 3, nick: "Third", cur: { ...seen(friend), x: 30 }, samples: [], look: LOOK });
  myNet.hearQuest(3, "Third", "open", "clink", [1]);
  assert.deepEqual(moves.me, [], "a raise to somebody seen far from the sender is not believed");
  myNet.hearQuest(3, "Third", "open", "clink", [9]);
  assert.deepEqual(moves.me, [[3, "raise", false, true, false]], "one to somebody out of sight is: the glass goes up");
  myNet.hearQuest(9, "Unseen", "open", "clink", [3]);
  assert.deepEqual([moves.me.length, mine.clinks, sounds.length], [1, 0, 0], "and an answer from out of sight makes no clink that cannot be drawn");
  moves.me.length = 0;
  clock += 11_000;
  for (let i = 0; i < 16; i++) myNet.hearQuest(3, "Third", "open", "clink", [9]);
  assert.equal(moves.me.length, 12, "a player who raises over and over is heard twelve times in ten seconds");
  myNet.hearQuest(1, "Friend", "open", "clink", [1]);
  myNet.hearQuest(1, "Friend", "done", "clink", [2]);
  myNet.hearQuest(1, "Friend", "open", "clink", ["2"]);
  assert.equal(moves.me.length, 12, "and a message that is not a raise is dropped");
}

{
  place(null);
  me.carry.hand = { item: "pulla", sips: 1, total: 2 };
  assert.match(frames(6), /Clink glasses with Friend/, "a bun clinks too: the friend is told only that the hand is full, and is offered it as well");
}

{
  place(null);
  assert.ok(theirs.run(friend));
  deliver();
  frames(12);
  for (let i = 0; i < 2; i++) {
    keys.press("E", me);
    keys.release("E", me);
    frame();
  }
  assert.deepEqual(post, [[2, [1]]], "a second tap before the server answers sends no second raise");
  deliver();
  assert.equal(mine.clinks, 1);
}

{
  place(null);
  for (let i = 0; i < 10; i++) {
    assert.ok(mine.run(me));
    deliver();
    assert.ok(theirs.run(friend));
    deliver();
    clock += 1050;
  }
  assert.deepEqual([mine.clinks, theirs.clinks], [10, 10], "friends who clink as fast as the game lets them are all heard");
}

{
  place(null);
  for (let i = 0; i < 3; i++) {
    myNet.hearQuest(2, "Me", "open", "clink", [1]);
    myNet.hearQuest(1, "Friend", "open", "clink", [2]);
  }
  clock += 300_000;
  mine.update(0.05);
  assert.equal(sounds.length, 0, "clinks that came while the page drew nothing are not played late");
  clock += 11_000;
  for (let k = 0; k < 6; k++) {
    myNet.hearQuest(2, "Me", "open", "clink", [1]);
    myNet.hearQuest(1, "Friend", "open", "clink", [2]);
  }
  clock += 600;
  mine.update(0.05);
  assert.equal(sounds.length, 4, "and at most four wait to be played");
}

{
  place(null);
  myFriends.get(1).muted = true;
  myNet.hearQuest(1, "Friend", "open", "clink", [2]);
  assert.deepEqual(moves.me, [], "a muted player's raised glass is not shown");
  myFriends.get(1).muted = false;
  myFriends.set(3, { id: 3, nick: "Third", cur: seen(friend), samples: [], look: LOOK });
  myNet.hearQuest(1, "Friend", "open", "clink", [3]);
  myFriends.get(1).muted = true;
  myNet.hearQuest(3, "Third", "open", "clink", [1]);
  frames(12);
  assert.deepEqual([mine.clinks, sounds.length], [1, 0], "and a clink with one muted meanwhile is not heard");
}

{
  place(null);
  myFriends.set(3, { id: 3, nick: "Third", cur: { ...seen(friend), interior: "v1" }, samples: [], look: LOOK });
  myNet.hearQuest(3, "Third", "open", "clink", [1]);
  assert.deepEqual(moves.me, [], "a raise to somebody seen in another room is not believed");
  myNet.hearQuest(9, "Unseen", "open", "clink", [3]);
  myNet.hearQuest(3, "Third", "open", "clink", [9]);
  assert.deepEqual([moves.me, mine.clinks], [[[3, "raise", false, true, false]], 0], "an answer to somebody out of sight only raises the glass that is seen");
}

{
  place(null);
  me.interior = { id: "v1", x: 0, y: 0, z: 0, yaw: 0, seat: -1 };
  myFriends.set(3, { id: 3, nick: "Third", cur: seen(friend), samples: [], look: LOOK });
  myNet.hearQuest(3, "Third", "open", "clink", [1]);
  myNet.hearQuest(1, "Friend", "open", "clink", [3]);
  frames(12);
  assert.deepEqual([mine.clinks, sounds.length], [1, 0], "a clink outside is not heard in a room");
}

let booth = null;
let tableForFour = null;
const SMALL = { scale: 0.9, bulk: 0.95 };
const LARGE = { scale: 1.1, bulk: 1.18 };
const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const still = () => {
  mine.label(me, false);
  theirs.label(friend, false);
  return frames(12);
};
const inRoom = (seat, look) => ({ look, yaw: seat.yaw, sit: (o) => onRoomSeat(o, seat, look), pose: (p, id) => sitOn(p, 3, id, seat, true, look) });
const onFeet = (at, look = LOOK) => ({ look, yaw: at.yaw, x: at.x, y: 0, z: at.z });
const onABench = (b, look = LOOK) => ({
  look,
  yaw: b.yaw,
  sit: (o) => onBench(o, b.x, 0, b.z, b.yaw, b.h, look.scale),
  pose: (p, id) => benchPose(p, 3, id, b.h, look.scale),
});
/** Puts the two where they sit or stand, in a room or outdoors. */
const setBoth = (room, mine2, theirs2) => {
  place(room);
  for (const [state, who, id, others, other] of [
    [me, mine2, 2, theirFriends, 2],
    [friend, theirs2, 1, myFriends, 1],
  ]) {
    looks.set(id, who.look);
    const o = {};
    if (who.sit) {
      who.sit(o);
      sitting.set(id, who.sit);
    }
    const at = who.sit ? o : who;
    Object.assign(state.interior ?? state.player, { x: at.x, z: at.z, yaw: who.yaw });
    if (state.interior) state.interior.seat = who.sit ? 1 : -1;
    else state.player.bench = who.sit ? { x: at.x, z: at.z, yaw: who.yaw, h: 0.45, key: "bench:0" } : null;
    others.get(other).look = who.look;
    others.get(other).cur = seen(state, F.cup | (who.sit ? F.seated : 0));
  }
};
/** Where the glass is drawn as the glasses meet, with the game's own seated pose and hand move. */
const drawnGlass = (move, who) => {
  const p = newPose();
  who.pose?.(p, move.id);
  const sway = who.drunk ? drunkOverlay(p, ...who.drunk) : null;
  const a = newAct("clink", VESSEL.glass, move.face, false, "k");
  a.hold = move.hold;
  a.to = move.to;
  a.t = CLINK_AT;
  handPose(p, a, { yaw: who.yaw, turn: !who.sit, sway });
  const at = who.sit ? {} : who;
  who.sit?.(at);
  return heldGlass(p, who.look, { time: clock / 1000, ...at, yaw: who.yaw });
};
const gap = (a, b) => {
  const [m2, m1] = clinkBoth();
  return Math.abs(drawnGlass(m2, a).distanceTo(drawnGlass(m1, b)) - 2 * GLASS_R);
};
const clinkBoth = () => {
  assert.ok(mine.run(me) && theirs.run(friend));
  deliver();
  return [arms.find((m) => m.kind === "clink" && m.id === 2), arms.find((m) => m.kind === "clink" && m.id === 1)];
};

{
  const { venues } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
  const kinds = new Map();
  for (const { id, kind, name } of venues) {
    const seats = makeLayout({ id, kind, name, area: 200 }).seats;
    for (let i = 0; i < seats.length; i++)
      for (let j = 0; j < seats.length; j++) {
        const A = seats[i],
          B = seats[j];
        const d = Math.hypot(A.x - B.x, A.z - B.z);
        if (i === j || d > 1.8 || A.type === "bed" || B.type === "bed") continue;
        const to = (P, Q) => wrap(Math.atan2(-(Q.x - P.x), -(Q.z - P.z)) - P.yaw).toFixed(1);
        const key = `${A.type} and ${B.type} ${d.toFixed(2)} m apart, turned ${to(A, B)} and ${to(B, A)}, ${A.y - (A.feet ?? 0)} and ${B.y - (B.feet ?? 0)} high`;
        if (!kinds.has(key)) kinds.set(key, [A, B]);
        if (A.type === "chair" && B.type === "chair" && Math.abs(d - 1.76) < 0.01 && to(A, B) === "0.0")
          tableForFour ??= [A, B, seats.find((C) => C.type === "chair" && Math.abs(Math.hypot(C.x - A.x, C.z - A.z) - 1.24) < 0.01)];
        if (A.type === "bench" && B.type === "bench" && Math.abs(d - 1.24) < 0.01 && to(A, B) === "0.0") booth ??= [A, B];
      }
  }
  const offered = new Set();
  const everySize = new Map();
  let worst = 0;
  let worstAt = "";
  let lowest = Infinity;
  for (const [key, [A, B]] of kinds)
    for (const [mine2, theirs2] of [
      [LOOK, LOOK],
      [SMALL, SMALL],
      [LARGE, LARGE],
      [SMALL, LARGE],
    ]) {
      setBoth("v1", inRoom(A, mine2), inRoom(B, theirs2));
      still();
      if (mine.label(me, false) !== CLINK) continue;
      offered.add(key);
      everySize.set(key, (everySize.get(key) ?? 0) + 1);
      const [m2, m1] = clinkBoth();
      const g2 = drawnGlass(m2, inRoom(A, mine2));
      const g1 = drawnGlass(m1, inRoom(B, theirs2));
      const off = Math.abs(g2.distanceTo(g1) - 2 * GLASS_R);
      if (off > worst) {
        worst = off;
        worstAt = `${key}, sizes ${mine2.scale} and ${theirs2.scale}`;
      }
      lowest = Math.min(lowest, g2.y - A.y, g1.y - B.y);
    }
  assert.ok(worst < 0.03, `seated glasses touch wherever a clink is offered, at most 3 cm off (${(worst * 100).toFixed(1)} cm for ${worstAt})`);
  assert.ok(lowest > 0.36, `and meet well over the table (${lowest.toFixed(2)} m over the seat)`);
  const some = (re, what, combos = 4) =>
    assert.ok(
      [...everySize].some(([k, sizes]) => re.test(k) && sizes === combos),
      `${what} can clink${combos === 4 ? ", whatever their sizes" : ""}`,
    );
  some(/^bench and bench 1\.24 m apart, turned -?0\.0 and -?0\.0/, "two on facing benches of a booth");
  some(/^chair and chair 1\.24 m apart, turned -?0\.8 and -?0\.8/, "two round the corner of a table");
  some(/^chair and chair 1\.51 m apart, turned -?0\.0 and -?0\.0/, "two across a table for two");
  some(/^chair and chair 1\.76 m apart, turned -?0\.0 and -?0\.0/, "two across a table for four");
  some(/^stool and stool 0\.93 m apart, turned -1\.6 and 1\.6/, "two on bar stools side by side");
  some(/^stool and stool 0\.93 m apart, turned 1\.6 and -1\.6/, "whichever of them asks");
  some(/^stool and stool 0\.97 m apart, turned -1\.6 and 1\.6/, "two on bar stools a little further apart");
  some(/^stool and stool 0\.97 m apart, turned 1\.6 and -1\.6/, "whichever of them asks there");
  some(/^sofa and sofa/, "two on one sofa");
  {
    let worst = 0;
    let worstAt = "";
    for (const [key, [A, B]] of kinds)
      for (const [mine2, theirs2] of [
        [LOOK, LOOK],
        [SMALL, LARGE],
      ]) {
        if (!offered.has(key)) continue;
        setBoth("v1", inRoom(A, mine2), inRoom(B, theirs2));
        still();
        if (mine.label(me, false) !== CLINK) continue;
        const [m2, m1] = clinkBoth();
        for (const drunk of [0.24, 0.6, 0.96])
          for (let t = 100; t < 112; t += 2.9) {
            const off = Math.abs(
              drawnGlass(m2, { ...inRoom(A, mine2), drunk: [drunk, t, 0.7] }).distanceTo(drawnGlass(m1, { ...inRoom(B, theirs2), drunk: [drunk, t, 1] })) -
                2 * GLASS_R,
            );
            if (off > worst) {
              worst = off;
              worstAt = `${key}, sizes ${mine2.scale} and ${theirs2.scale}, ${drunk} drunk`;
            }
          }
      }
    assert.ok(worst < 0.03, `drink does not part the glasses of two on seats, at most 3 cm off (${(worst * 100).toFixed(1)} cm for ${worstAt})`);
  }
  const nearer = (mine2, theirs2) => {
    const [A, B] = tableForFour;
    setBoth("v1", inRoom(A, mine2), inRoom(B, theirs2));
    assert.equal((still(), mine.label(me, false)), CLINK);
    const [m2, m1] = clinkBoth();
    const g2 = drawnGlass(m2, inRoom(A, mine2));
    const g1 = drawnGlass(m1, inRoom(B, theirs2));
    const off = Math.abs(g2.distanceTo(g1) - 2 * GLASS_R);
    assert.ok(off < 0.01, `sizes ${mine2.scale} and ${theirs2.scale} touch glasses across a table for four (${(off * 100).toFixed(1)} cm off)`);
    const mid = g2.add(g1).multiplyScalar(0.5);
    return Math.hypot(mid.x - B.x, mid.z - B.z) - Math.hypot(mid.x - A.x, mid.z - A.z);
  };
  assert.ok(Math.abs(nearer(LOOK, LOOK)) < 0.02 && Math.abs(nearer(SMALL, SMALL)) < 0.02, "two of one size meet over the middle of the table");
  assert.ok(
    nearer(SMALL, LARGE) > 0.1 && nearer(LARGE, SMALL) < -0.1,
    "the longer arm reaches further over the table, so the smallest can clink with the largest",
  );
  const never = [...offered].filter((k) => /turned -?(2\.\d|3\.\d)/.test(k));
  assert.deepEqual(never, [], "nobody clinks with somebody behind their back");
  assert.ok(offered.size >= 20 && offered.size < kinds.size, `only where the arms reach (${offered.size} of ${kinds.size} ways of sitting)`);
}

const fake = (id, priority, where) => registerAction({ id, priority, where, standing: true, label: () => "Stand up", run: () => {} });

{
  const [A, B] = booth;
  const getUp = fake("interior", PRIORITY.interior, "indoors");
  setBoth("v1", inRoom(A, LOOK), inRoom(B, LOOK));
  assert.doesNotMatch(frames(2), /Clink/, "nothing is offered before the two have kept still a moment");
  assert.match(still(), /^<b>E<\/b>: Clink glasses with Friend/, "at a table E clinks, and getting up is left to the walking keys");
  assert.equal(pressE(), "clink:seated:in");
  assert.deepEqual(post.length + moves.me.length, 1, "one raised glass");
  assert.deepEqual(moves.me[0].slice(0, 2), [2, "raise"]);
  assert.match(frames(8), /^<b>E<\/b>: Clink glasses with Friend/, "while my glass is up the prompt stays, so that a second tap does not get me up");
  assert.equal(pressE(), "clink:seated:in", "and the second tap does nothing");
  assert.deepEqual([me.interior.seat, post.length + moves.me.length], [1, 1]);
  assert.equal(validClink("open", [1], 2, INSIDE), true, "sent as the same message a standing player sends, which every server passes on");
  assert.equal(theirs.label(friend, true), "Clink glasses with Me", "the friend across the table is asked to answer");
  assert.ok(theirs.run(friend));
  deliver();
  assert.equal(mine.clinks, 1);

  setBoth("v1", inRoom(A, LOOK), inRoom(B, LOOK));
  clock += 30_000;
  seatIdle = false;
  assert.match(still(), /^<b>E<\/b>: Clink glasses with Friend/, "on a bar stool the first tap clinks, though E could order too");
  assert.equal(pressE(), "clink:seated:in");
  assert.ok(theirs.run(friend));
  deliver();
  frames(Math.ceil(CLINK_S / 0.05) + 12);
  assert.match(frames(2), /^<b>E<\/b>: Stand up/, "after the clink E is the seat's own again, so the next round can be ordered");
  seatIdle = true;
  assert.match(frames(12), /^<b>E<\/b>: Clink glasses with Friend/, "where the seat offers only getting up, E goes on clinking");
  seatIdle = false;
  frames(12);
  assert.ok(theirs.run(friend));
  deliver();
  assert.match(frames(6), /^<b>E<\/b>: Clink glasses with Friend/, "but a glass held out to me is answered from any seat");
  assert.equal(pressE(), "clink:answer:in");

  setBoth("v1", inRoom(A, LOOK), inRoom(B, LOOK));
  sitting.delete(1);
  assert.doesNotMatch(still(), /Clink/, "not with a friend still on the way down to the seat");
  setBoth("v1", inRoom(A, LOOK), inRoom(B, LOOK));
  sitting.delete(2);
  assert.doesNotMatch(still(), /Clink/, "nor while I am");

  const ahead = (m) => ({ x: A.x - Math.sin(A.yaw) * m, z: A.z - Math.cos(A.yaw) * m, yaw: A.yaw + Math.PI });
  for (const [mine2, theirs2] of [
    [LOOK, LOOK],
    [SMALL, LARGE],
    [LARGE, SMALL],
  ]) {
    setBoth("v1", inRoom(A, mine2), onFeet(ahead(0.95), theirs2));
    assert.match(still(), /^<b>E<\/b>: Clink glasses with Friend/, "a friend who stands in front of my seat can be reached");
    assert.equal(theirs.label(friend, false), "Clink glasses with Me", "and reaches me");
    const off = gap(inRoom(A, mine2), onFeet(ahead(0.95), theirs2));
    assert.ok(off < 0.03, `their glasses touch too (${(off * 100).toFixed(1)} cm off, sizes ${mine2.scale} and ${theirs2.scale})`);
  }
  setBoth("v1", inRoom(A, LOOK), onFeet(ahead(-0.9)));
  friend.interior.yaw = A.yaw;
  assert.doesNotMatch(still(), /Clink/, "one who stands behind my seat is not offered");
  assert.equal(theirs.label(friend, false), null, "from either side");

  setBoth("v1", inRoom(A, LOOK), onFeet(ahead(0.95)));
  still();
  assert.equal(theirs.label(friend, false), "Clink glasses with Me");
  friend.interior.x += 0.05;
  assert.equal(theirs.label(friend, false), null, "somebody walking past a seat is not worked out at every step");
  theirFriends.get(2).cur = seen(me, F.cup | F.seated);
  still();
  assert.equal(theirs.label(friend, false), "Clink glasses with Me", "only once they stand still");
  getUp();
}

const tapE = () => {
  const before = debugAction(me).runs;
  keys.press("E", me);
  keys.release("E", me);
  const { ran, runs } = debugAction(me);
  return runs > before ? ran : null;
};

{
  const [A, B] = booth;
  const getUp = fake("interior", PRIORITY.interior, "indoors");
  const seats = () => (setBoth("v1", inRoom(A, LOOK), inRoom(B, LOOK)), still());
  const stools = () => {
    setBoth("v1", inRoom(A, LOOK), inRoom(B, LOOK));
    clock += 30_000;
    seatIdle = false;
    return still();
  };
  const seconds = (n) => frames(Math.round(n / 0.05));

  seats();
  assert.equal(tapE(), "clink:seated:in");
  frame();
  assert.equal(tapE(), "clink:seated:in", "a quick second tap, before the server has answered, does not get me up either");
  assert.deepEqual([me.interior.seat, post.length], [1, 1]);
  deliver();

  stools();
  assert.equal(pressE(), "clink:seated:in");
  assert.match(seconds(1), /^<b>E<\/b>: Clink glasses with Friend/, "on a bar stool too the prompt stays while my glass is up");
  assert.equal(pressE(), "clink:seated:in");
  assert.match(seconds(9), /^<b>E<\/b>: Stand up/, "a friend who never answers does not keep E from the bar");
  assert.equal(pressE(), "interior");
  assert.ok(theirs.run(friend));
  deliver();
  frames(6);
  assert.equal(tapE(), "clink:answer:in");
  frame();
  assert.match(tapE() ?? "nothing", /^clink:/, "answering with a double tap orders nothing by mistake");
  deliver();
  assert.equal(mine.clinks, 1);

  stools();
  assert.equal(pressE(), "clink:seated:in");
  assert.ok(theirs.run(friend));
  deliver();
  assert.match(seconds(25), /^<b>E<\/b>: Stand up/, "25 seconds after a clink E is still the bar stool's own");
  assert.match(seconds(7), /^<b>E<\/b>: Clink glasses with Friend/, "and after half a minute it clinks again");

  stools();
  myFriends.set(3, { id: 3, nick: "Other", cur: seen(friend), samples: [], look: LOOK });
  myNet.hearQuest(3, "Other", "open", "clink", [1]);
  myNet.hearQuest(1, "Friend", "open", "clink", [3]);
  assert.equal(mine.clinks, 1);
  assert.match(seconds(10), /^<b>E<\/b>: Clink glasses with/, "two others clinking beside my bar stool do not take my own clink away");
  myFriends.delete(3);

  seats();
  online = false;
  assert.equal(pressE(), "clink:seated:in", "a tap that cannot be sent does not get me up");
  assert.deepEqual([me.interior.seat, post.length], [1, 0]);
  assert.match(frames(24), /^<b>E<\/b>: Stand up/, "and for a moment E is the seat's own, so that nobody is stuck on a prompt that does nothing");
  online = true;

  seats();
  myFriends.get(1).cur = seen(friend, F.seated);
  frame();
  assert.equal(tapE(), "clink:seated:in", "a tap just as the friend empties the glass does not get me up");
  assert.equal(post.length, 0);

  for (const idle of [true, false])
    for (const [why, gone] of [
      ["cannot be sent", () => (online = false)],
      ["comes as the friend empties the glass", () => (myFriends.get(1).cur = seen(friend, F.seated))],
      ["comes as the friend leaves", () => myFriends.delete(1)],
    ]) {
      stools();
      seatIdle = idle;
      assert.ok(theirs.run(friend));
      deliver();
      assert.match(frames(12), /^<b>E<\/b>: Clink glasses with Friend/);
      gone();
      frame();
      assert.match(tapE() ?? "nothing", /^clink:/, `an answer that ${why} does not get me up or order`);
      assert.equal(me.interior.seat, 1);
      online = true;
    }

  seats();
  assert.equal(pressE(), "clink:seated:in");
  friend.interior.x += 3;
  myFriends.get(1).cur = seen(friend, F.cup);
  assert.match(frames(24), /^<b>E<\/b>: Stand up/, "once the friend has walked off the prompt stops offering them");

  seats();
  assert.equal(pressE(), "clink:seated:in");
  myFriends.get(1).cur = { ...seen(friend, F.cup), interior: "v2" };
  assert.match(frames(24), /^<b>E<\/b>: Stand up/, "once the friend has left the room the prompt stops offering them");
  getUp();
}

{
  const far = arm();
  reachFor(far, { scale: 1, bulk: 1, crouch: 0, pitch: 0 }, 1, 0, shoulderHeight({ scale: 1, bulk: 1 }) - 0.13);
  assert.ok(far.lean <= 0.4 + 1e-6 && !far.roll, `on their feet nobody leans as far as from a seat (${far.lean}, ${far.roll})`);
  const sat = arm();
  reachFor(sat, { scale: 1, bulk: 1, crouch: 0, pitch: 0, sits: true }, 1, 0, shoulderHeight({ scale: 1, bulk: 1 }) - 0.13);
  assert.ok(sat.lean > 0.4, "from a seat the body leans further");
}

{
  const o = {};
  const chair = booth[0];
  const walking = { interior: null, player: { x: 1, y: 2, z: 3, bench: null } };
  const benched = (key) => ({ interior: null, player: { x: 1, y: 2, z: 3, bench: { x: 1, z: 3, yaw: 0.5, h: 0.45, key } } });
  const inside = { interior: { id: "v1", seat: 1 }, player: {} };
  let settling = false;
  let friendOf = { cur: { x: 4, y: 0, z: 5, yaw: 1, interior: "" }, look: LOOK, benchSat: 0.48 };
  let roomSeat = chair;
  const asked = [];
  const from = { selfId: () => 2, look: () => LOOK, settling: () => settling, roomSeat: (_s, id) => (asked.push(id), roomSeat), friend: () => friendOf };
  assert.equal(whereSeated(o, 2, benched("bench:0"), from), true, "I clink from a bench I have sat down on");
  assert.deepEqual([o.x, o.y, o.z, o.yaw], [1, 2, 3, 0.5]);
  assert.equal(whereSeated(o, 2, benched("y:hotTubs:0:1"), from), false, "not from a hot tub");
  assert.equal(whereSeated(o, 2, walking, from), false, "nor on my feet");
  settling = true;
  assert.equal(whereSeated(o, 2, benched("bench:0"), from), false, "nor while I am still sitting down on the bench");
  settling = false;
  assert.equal(whereSeated(o, 1, walking, from), true, "a friend settled on a bench is seated");
  assert.deepEqual([o.x, o.z, o.yaw], [4, 5, 1]);
  friendOf = { ...friendOf, benchSat: 0 };
  assert.equal(whereSeated(o, 1, walking, from), false, "one still on the way down, or in a hot tub, is not");
  friendOf = { ...friendOf, cur: { ...friendOf.cur, interior: "v1" } };
  assert.equal(whereSeated(o, 1, inside, from) && asked.at(-1), 1, "indoors the friend's own seat is asked for");
  assert.equal(whereSeated(o, 2, inside, from) && asked.at(-1) === undefined, true, "and mine for me");
  roomSeat = null;
  assert.equal(whereSeated(o, 2, inside, from), false, "no seat while I am still sitting down indoors");
  roomSeat = { ...chair, type: "bed" };
  assert.equal(whereSeated(o, 2, inside, from), false, "and nobody clinks from a bed");
  friendOf = undefined;
  assert.equal(whereSeated(o, 1, walking, from), false);

  const sys = InteriorSystem.prototype;
  const room = (over) => ({
    busy: false,
    life: { pSettle: null },
    entry: () => ({ lay: { seats: [null, chair] } }),
    remotePoses: new Map(),
    target: () => null,
    ...over,
  });
  assert.equal(sys.settledSeat.call(room(), inside), chair, "the room names the seat I sit on");
  assert.equal(sys.settledSeat.call(room({ life: { pSettle: {} } }), inside), null, "but not while I am on my way down to it");
  assert.equal(sys.settledSeat.call(room(), { interior: { id: "v1", seat: -1 } }), null);
  assert.equal(sys.settledSeat.call(room(), inside, 7), null, "nor for a friend it has not seated");
  assert.equal(sys.seatIdle.call(room(), inside), true, "a seat with nothing in reach has only getting up on E");
  assert.equal(sys.seatIdle.call(room({ target: () => ({ kind: "stand" }) }), inside), true);
  assert.equal(sys.seatIdle.call(room({ target: () => ({ kind: "bar" }) }), inside), false, "a bar stool has the bar on E");
  assert.equal(sys.seatIdle.call(room({ busy: true }), inside), false);
}

{
  const getUp = fake("sit:stand", PRIORITY.seat, "outdoors");
  const bench = (x, z, yaw) => ({ x, z, yaw, h: 0.45 });
  for (const [a, b, what] of [
    [bench(0, 0, 0), bench(0, -1.3, Math.PI), "across a picnic table"],
    [bench(0, 0, 0), bench(0.6, 0, 0), "side by side on a bench"],
    [bench(0, 0, 0), bench(-0.6, 0, 0), "whichever side the friend is on"],
  ])
    for (const [mine2, theirs2] of [
      [LOOK, LOOK],
      [SMALL, LARGE],
    ]) {
      setBoth(null, onABench(a, mine2), onABench(b, theirs2));
      assert.match(still(), /^<b>E<\/b>: Clink glasses with Friend/, `outdoors ${what}: E clinks before it gets up`);
      const off = gap(onABench(a, mine2), onABench(b, theirs2));
      assert.ok(off < 0.03, `the glasses touch ${what} (${(off * 100).toFixed(1)} cm off, sizes ${mine2.scale} and ${theirs2.scale})`);
    }
  setBoth(null, onABench(bench(0, 0, 0)), onABench(bench(0.6, 0, 0)));
  still();
  assert.equal(pressE(), "clink:seated");
  getUp();
}

{
  const [A, B, C] = tableForFour;
  setBoth("v1", inRoom(A, LOOK), inRoom(B, LOOK));
  const corner = { ...me.interior, x: C.x, z: C.z, yaw: C.yaw };
  myFriends.set(3, { id: 3, nick: "Other", cur: seen({ interior: corner, player: me.player }, F.cup | F.seated), samples: [], look: LOOK });
  sitting.set(3, (o) => onRoomSeat(o, C, LOOK));
  mine.label(me, false);
  setViewYaw(Math.atan2(-(C.x - A.x), -(C.z - A.z)));
  clock += 200;
  assert.equal(mine.label(me, false), CLINK, "two friends who sit down together are not both worked out in one frame");
  clock += 16;
  assert.equal(mine.label(me, false), "Clink glasses with Other", "the second one follows a frame later");
  setViewYaw(null);
  assert.equal((frames(12), mine.label(me, false)), CLINK, "with three at a table, the one I face goes before the nearer one beside me");
  setViewYaw(Math.atan2(-(C.x - A.x), -(C.z - A.z)));
  assert.equal(mine.label(me, false), "Clink glasses with Other", "and looking at the one beside me picks them");
  setViewYaw(null);
  myNet.hearQuest(3, "Other", "open", "clink", [2]);
  assert.equal(mine.label(me, true), "Clink glasses with Other", "a glass held out to me by the one beside me is answered first, whoever I face");
  myFriends.delete(3);
}

{
  place(null);
  me.deeds = undefined;
  friend.deeds = undefined;
  assert.equal(pressE(), "clink:raise");
  assert.deepEqual([me.deeds?.clink, friend.deeds?.clink], [undefined, undefined], "a glass nobody has answered yet is no clink");
  assert.ok(theirs.run(friend));
  deliver();
  assert.deepEqual([me.deeds?.clink, friend.deeds?.clink], [1, 1], "a clink counts as a deed for both who took part");
  myFriends.set(3, { id: 3, nick: "Other", cur: seen(friend), samples: [], look: LOOK });
  myNet.hearQuest(3, "Other", "open", "clink", [1]);
  myNet.hearQuest(1, "Friend", "open", "clink", [3]);
  assert.deepEqual([mine.clinks, me.deeds.clink], [2, 1], "two others clinking beside me is seen but is not my deed");
  myFriends.delete(3);

  place(null);
  theirs.run(friend);
  deliver();
  assert.match(frames(12), /Clink glasses with Friend/);
  online = false;
  assert.equal(pressE(), null, "on my feet an answer that cannot be sent is not swallowed: E goes on to whatever is next");
  online = true;
  myFriends.get(1).cur = seen(friend, 0);
  assert.doesNotMatch(frames(6), /Clink/, "and the prompt is kept a moment only for somebody seated");
}

{
  const SEEDS = [0.05, 0.37, 0.81];
  const DRUNK = 0.4;
  let worst = 0;
  let worstAt = "";
  for (const mine2 of [LOOK, SMALL, LARGE])
    for (const theirs2 of [LOOK, SMALL, LARGE])
      for (const apart of [0.5, 0.7, 0.9, 1.1, CLINK_RANGE_M - 0.01]) {
        const a = onFeet({ x: 0, z: 0, yaw: 0 }, mine2);
        const b = onFeet({ x: 0, z: -apart, yaw: Math.PI }, theirs2);
        setBoth(null, a, b);
        assert.match(frames(5), /Clink glasses with Friend/);
        const [m2, m1] = clinkBoth();
        for (const [i, seed] of SEEDS.entries())
          for (const drunk of [0, DRUNK])
            for (let t = 100; t < 145; t += 2.9) {
              const idles = (who, own) => ({
                ...who,
                look: { ...who.look, seed: own },
                time: clock / 1000 + t,
                pose: (p) => drunkOverlay(idlePose(p, t, 5, own), drunk, t, own),
              });
              const off = Math.abs(drawnGlass(m2, idles(a, seed)).distanceTo(drawnGlass(m1, idles(b, SEEDS[(i + 1) % 3]))) - 2 * GLASS_R);
              if (off <= worst) continue;
              worst = off;
              worstAt = `${mine2.scale} and ${theirs2.scale}, ${apart} m apart, ${drunk ? "drunk" : "sober"}`;
            }
      }
  assert.ok(worst < 0.03, `standing friends' glasses touch however they shift their weight, at most 3 cm off (${(worst * 100).toFixed(1)} cm for ${worstAt})`);
}

{
  const sway = (kind, t) => {
    const p = idlePose(newPose(), 110, 5, 0.37);
    const a = newAct(kind, VESSEL.glass, NaN, false, "k");
    a.hold = a.to = { sh: 0.4, el: 1.2, out: 0.1, tw: 0.3, lean: 0 };
    a.t = t;
    handPose(p, a, { yaw: 0, turn: true });
    return drawFigure(M, p, { ...LOOK, seed: 0.37 }, { time: 100_110 }).motion.hipX;
  };
  assert.ok(Math.abs(sway("raise", 1)) > 0.03, "somebody who waits with a raised glass still shifts their weight");
  assert.ok(Math.abs(sway("clink", CLINK_AT)) < 1e-9, "they stand still as the glasses meet");
  let jump = 0;
  for (let t = 0.02; t <= CLINK_S; t += 0.02) jump = Math.max(jump, Math.abs(sway("clink", t) - sway("clink", t - 0.02)));
  assert.ok(jump < 0.008, `and neither stop nor start again with a jerk (${(jump * 100).toFixed(1)} cm in a fiftieth of a second)`);
}

console.log("clink-unit: all passed");
