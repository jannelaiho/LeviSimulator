// A page that stood still hears a friend's messages before it draws them where they came to. Each shared thing must count them all the same.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { anything, loadFeature, mountFeature } from "./helpers/featureCtx.mjs";
import { questNet } from "./helpers/questNet.mjs";
import { WORLD_DIR } from "./helpers/world.mjs";

const FAR = { x: 900, y: 0, z: 900, interior: "" };
const FRIEND = 2;
const SELF = 1;

const { M } = await loadFeature(
  `
export { default as barShare } from "./src/interiors/barShare.late.feature.ts";
export { default as loyly } from "./src/interiors/loyly.feature.ts";
export { default as avanto } from "./src/avanto/avanto.feature.ts";
export { default as cabins } from "./src/cabins/cabins.feature.ts";
export { default as roadMoose } from "./src/roadmoose/roadMoose.late.feature.ts";
export { default as fishnet } from "./src/fishnet/fishnet.feature.ts";
export { default as race } from "./src/race/race.feature.ts";
export { STANDUP_QID, Standup } from "./src/interiors/meetroom.ts";
export { InteriorSystem } from "./src/interiors/index.ts";
export { ArmDuel } from "./src/interiors/armDuel.ts";
export { ShotSkiGlue } from "./src/player/shotski.ts";
export { CongaGlue } from "./src/player/conga.ts";
export { CABINS } from "./src/cabins/catalogue.ts";
export { ARM_QID, AVANTO_QID, CONGA_QID, SHOTSKI_QID, RACE_QID } from "./src/net/protocol.ts";
export { ROADMOOSE_QID } from "./src/roadmoose/proto.ts";
export { BARGAME_QID } from "./src/interiors/barWire.ts";
export { LOYLY_QID } from "./src/interiors/loylyWire.ts";
export { CABIN_QID } from "./src/cabins/guests.ts";
export { liftMessage } from "./src/fishnet/wire.ts";
export { iceField } from "./src/sim/iceField.ts";
export { ThrowGlue } from "./src/player/throwables.ts";
export { throwCode } from "./src/player/throwProps.ts";
export { Vector3 } from "three";
`,
  { platform: "node" },
);

/** A friend whose newest place is `heard`, but who is still drawn far off. */
const newNet = (heard) => ({
  ...questNet(),
  selfId: SELF,
  id: { nick: "Me" },
  client: { isOnline: true, room: "sirkka" },
  sendQuest: () => true,
  remotes: { map: new Map([[FRIEND, { id: FRIEND, nick: "Friend", cur: FAR, samples: [FAR, heard] }]]), list: [], serverNow: () => 0 },
});
const place = (x, z, interior = "") => ({ x, y: 0, z, interior });
const say = (net, qid, op, data) => net.hearQuest(FRIEND, "Friend", op, qid, data);
const bare = (Glue, fields) => Object.assign(Object.create(Glue.prototype), fields);

function check(name, here, elsewhere, play) {
  const came = play(newNet(here));
  const away = play(newNet(elsewhere));
  assert.deepEqual([came, away], [true, false], `${name}: a friend who came while the page stood still counts, one who is elsewhere does not`);
  console.log(`PASS ${name}`);
}

const inBar = place(3, 3, "v12");
const inPub = place(3, 3, "v21");
const barState = () => ({ time: 600, interior: { id: "v12", x: 3, z: 3, yaw: 0 }, player: { x: 0, z: 0, mode: "inside" }, stats: {} });

function mount(feature, net, state, own = {}, handles = {}) {
  return mountFeature(feature, state, { own, handles: { net, ...handles } });
}

/** Rooms that show real speech bubbles. `bubbles` draws the friend where they were last heard and returns what they have said by then. */
const roomWith = (net, own = {}) => {
  const said = [];
  const friend = net.remotes.map.get(FRIEND);
  const rooms = bare(M.InteriorSystem, {
    cur: "v12",
    roomGeneration: 1,
    remotes: () => net.remotes.map.values(),
    remoteById: (id) => net.remotes.map.get(id),
    remotePoses: new Map(),
    pendingRemoteChat: [],
    bubbles: { say: (text) => said.push(text) },
  });
  const interiors = anything({ ...own, chatBubble: (...m) => rooms.chatBubble(...m) });
  const bubbles = () => {
    rooms.flushRemoteChat();
    assert.equal(said.length, 0, "nobody speaks before they are drawn");
    friend.cur = friend.samples.at(-1);
    if (friend.cur.interior === "v12") rooms.remotePoses.set(FRIEND, { tag: { position: { clone: () => ({}) } } });
    rooms.flushRemoteChat();
    return said;
  };
  return { interiors, bubbles };
};
const bar = (net) => {
  const duel = new M.ArmDuel();
  const { interiors, bubbles } = roomWith(net, { bar: { duel } });
  mount(M.barShare, net, barState(), {}, { interiors });
  return { bubbles, duel };
};
check("a bar game's result", inBar, inPub, (net) => {
  const { bubbles } = bar(net);
  say(net, M.BARGAME_QID, "done", [0, 1, 6]);
  return bubbles().length === 1;
});
check("an arm wrestling challenge", inBar, inPub, (net) => {
  const { bubbles, duel } = bar(net);
  for (let i = 0; i < 2; i++) say(net, M.ARM_QID, "open", [FRIEND, 5, 0, 0]);
  return bubbles().length === 1 && duel.bout?.host === FRIEND;
});
check("steam in the sauna", inBar, inPub, (net) => {
  let steam = 0;
  mount(M.loyly, net, barState(), {}, { interiors: { loyly: () => steam++ } });
  say(net, M.LOYLY_QID, "mark", []);
  return steam === 1;
});
check("the ice hole", inBar, inPub, (net) => {
  const { interiors, bubbles } = roomWith(net);
  mount(M.avanto, net, barState(), {}, { interiors });
  for (let i = 0; i < 2; i++) say(net, M.AVANTO_QID, "open", [FRIEND, 3, 777, 0]);
  return bubbles().length === 1;
});
{
  const room = `${M.CABINS[0].id}:abc123`;
  check("a cabin's decorations", place(1, 1, room), inPub, (net) => {
    const drawn = [];
    mount(M.cabins, net, { ...barState(), interior: { id: room, x: 1, z: 1, yaw: 0 } }, {}, { interiors: anything({ refreshRoom: (id) => drawn.push(id) }) });
    say(net, M.CABIN_QID, "prog", [room, 3, 0]);
    return drawn.includes(room);
  });
  check("a cabin whose key goes back", place(1, 1, room), inPub, (net) => {
    let out = false;
    const { run } = mount(
      M.cabins,
      net,
      { ...barState(), interior: { id: room, x: 1, z: 1, yaw: 0 } },
      {},
      { interiors: anything({ exit: () => (out = true) }) },
    );
    say(net, M.CABIN_QID, "leave", [room]);
    run(0.2);
    return out;
  });
}
check("the moose on the road", place(50, 0), place(500, 0), (net) => {
  const events = anything({ rules: { active: () => ({ x: 0, z: 0, start: 0, end: 1e9 }) } });
  const { run, debug } = mount(M.roadMoose, net, { ...barState(), interior: null }, {}, { events });
  run(0.1);
  let near;
  debug.roadMoose.heard = (_id, _day, _lead, n) => (near = n);
  say(net, M.ROADMOOSE_QID, "done", [1, FRIEND]);
  return near;
});
check("joining a race", place(5, 0), place(500, 0), (net) => {
  const { debug } = mount(M.race, net, { ...barState(), interior: null });
  const race = debug.race.book.host("x", 0, 0, 5, 0);
  say(net, M.RACE_QID, "join", [SELF, 5]);
  return race.racers.length === 2;
});
check("a meeting's clock", place(1, 1, "meetroom"), inPub, (net) => {
  const state = { ...barState(), interior: { id: "meetroom" } };
  const meeting = new M.Standup({ net, getState: () => state, toast() {}, choice: {} });
  say(net, M.STANDUP_QID, "open", [FRIEND, 5, 0]);
  return meeting.debug?.run === 5;
});
for (const [name, inside, elsewhere] of [
  ["joining a shot ski in a bar", "v12", inPub],
  ["joining a shot ski outdoors", "", place(3, 3, "v12")],
])
  check(name, place(3, 3, inside), elsewhere, (net) => {
    const commands = [];
    const run = { host: 0, id: 5, phase: "gather", who: [-2, -1, -1], slots: 3, x: 2, z: 3, inside };
    const glue = bare(M.ShotSkiGlue, { o: { net, commands, getState: () => ({ shotski: { run } }) }, remote: new Map() });
    glue.receive(FRIEND, "join", [SELF, 5, 1]);
    return commands.length === 1 && commands[0].cmd.who === FRIEND;
  });

const conga = (net, roster, own = {}) =>
  bare(M.CongaGlue, {
    o: { net, getState: () => ({}), toast() {} },
    joinToasts: { ok: () => false },
    mode: 1,
    run: 7,
    roster,
    heads: new Map(),
    pos: () => ({ x: 0, z: 0 }),
    ...own,
  });
check("joining a conga line", place(3, 0), place(500, 0), (net) => {
  const line = conga(net, []);
  line.receive(FRIEND, "Friend", "join", [SELF, 7]);
  return line.roster.includes(FRIEND);
});
check("joining the far end of a conga line", place(43, 0), place(500, 0), (net) => {
  net.remotes.map.set(3, { cur: place(-900, 0), samples: [place(40, 0)] });
  const line = conga(net, [3]);
  line.receive(FRIEND, "Friend", "join", [SELF, 7]);
  return line.roster.includes(FRIEND);
});
check("staying in a conga line in a bar", inBar, inPub, (net) => {
  const state = { ...barState(), player: { mode: "inside", vx: 1, vz: 0 } };
  const line = conga(net, [], {
    o: { net, getState: () => state, toast() {}, npcs: { pedestrians: { congaFollowers: 0 } }, interiors: { collider: () => null } },
    joinToasts: { ok: () => true },
    pos: () => ({ x: 3, y: 0, z: 3 }),
    room: "v12",
    rosterT: 1,
    stillT: 0,
    inF: new Map(),
    inCand: [],
    inCandPos: [],
    tmp: [0, 0, 0, 0],
    mine: { a: new Float32Array(384), n: 0, c: 0, hx: 0, hy: 0, hz: 0, room: "" },
    drumIdx: 0,
    cue: { classList: { toggle() {} } },
    tuneLines() {},
    showCue() {},
    setCue() {},
    recruitIndoors() {},
  });
  line.receive(FRIEND, "Friend", "join", [SELF, 7]);
  const joined = line.roster.includes(FRIEND);
  line.update(0.016, state);
  assert.equal(line.roster.includes(FRIEND), joined, "whoever was let in is still in the line a frame later");
  const friend = net.remotes.map.get(FRIEND);
  Object.assign(friend, { cur: inPub, samples: [inPub] });
  line.update(0.016, state);
  assert.ok(!line.roster.includes(FRIEND), "and out of it once they have gone to another room");
  return joined;
});

const lifted = { find: "boot" };
const features = JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8"));
const camp = M.iceField(features).lakes.find((l) => l.camp).camp;
function netCamp(net) {
  const said = [];
  const ice = anything({ hut: { x: camp.x + 9, z: camp.z }, seats: [], keepClear: [], active: false });
  const state = { ...barState(), interior: null, player: { x: camp.x, y: 0, z: camp.z, mode: "walk" } };
  const own = {
    world: anything({ features }),
    camera: { position: { x: camp.x, y: 2, z: camp.z } },
    scene: { add() {}, remove() {} },
    npcs: { bubbles: { say: (text) => said.push(text) } },
  };
  let loaded;
  const { run, debug } = mount(M.fishnet, net, state, own, { minigames: { whenLoaded: (then) => (loaded = then) } });
  loaded(null, ice);
  const { place: at, friendsFound } = debug.fishnet.net();
  const friend = Object.assign(net.remotes.map.get(FRIEND), { visible: false, head: new M.Vector3() });
  const { op, qid, data } = M.liftMessage(lifted, at.near);
  say(net, qid, op, data);
  return { said, run, friend, at, shown: () => friendsFound.show(99, "sock") === 1 };
}
const heardOnly = (net, room) => {
  const friend = net.remotes.map.get(FRIEND);
  friend.cur = inPub;
  friend.samples = [inPub, place(friend.samples.at(-1).x, friend.samples.at(-1).z, room)];
};
check("lifting the fishing net", place(camp.x, camp.z), inBar, (net) => {
  heardOnly(net, net.remotes.map.get(FRIEND).samples.at(-1).interior);
  const { said, run, friend, shown, at } = netCamp(net);
  run(0.3);
  friend.visible = true;
  friend.head.set(at.near.x + 90, 1.7, at.near.z);
  run(2);
  assert.equal(said.length, 0, "nobody speaks before they are drawn at the net");
  friend.head.set(at.near.x + 1, 1.7, at.near.z);
  run(0.3);
  assert.equal(said.length, shown() ? 1 : 0, "what came up is said once, when the friend is drawn there");
  return /boot/i.test(said[0]);
});
{
  const net = newNet(place(camp.x, camp.z));
  const { said, run, friend, at } = netCamp(net);
  run(10);
  friend.visible = true;
  friend.head.copy(at.near);
  run(0.3);
  assert.equal(said.length, 0, "words about the net are not kept for a friend who stays out of sight");
}

function throwSeen(net, room) {
  let flying = 0;
  const glue = bare(M.ThrowGlue, {
    net,
    o: { getState: () => ({ player: { x: 0, z: 0 }, interior: room ? { id: room } : null }) },
    env: () => ({}),
    spawn: () => flying++,
    stats: { remote: 0 },
    remoteRel: new Map(),
    clock: 0,
  });
  glue.remoteThrow(FRIEND, M.throwCode("bottle"), 1, 1, 1, 0, 0, 0);
  return flying === 1;
}
for (const [name, room, here, elsewhere] of [
  ["a throw in a bar", "v12", inBar, inPub],
  ["a throw outdoors", "", place(3, 3), inBar],
])
  check(name, here, elsewhere, (net) => {
    heardOnly(net, net.remotes.map.get(FRIEND).samples.at(-1).interior);
    return throwSeen(net, room);
  });
{
  const net = newNet(inPub);
  net.remotes.map.get(FRIEND).cur = inBar;
  assert.ok(!throwSeen(net, "v12"), "a friend still drawn in my bar who has gone to another one throws there, not here");
}
for (const [who, forget] of [
  ["nobody has heard of", (net) => net.remotes.map.clear()],
  ["whose place is not known yet", (net) => Object.assign(net.remotes.map.get(FRIEND), { cur: null, samples: [] })],
]) {
  const net = newNet(inBar);
  forget(net);
  assert.deepEqual([throwSeen(net, ""), throwSeen(net, "v12")], [true, false], `a thrower ${who} counts as outdoors`);
}
console.log("friendcame-unit: ok");
process.exit(0);
