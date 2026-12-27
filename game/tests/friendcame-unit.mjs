// A page that stood still hears a friend's messages before it draws them where they came to. Each shared thing must count them all the same.
import assert from "node:assert/strict";
import { anything, loadFeature, mountFeature } from "./helpers/featureCtx.mjs";
import { questNet } from "./helpers/questNet.mjs";

const FAR = { x: 900, y: 0, z: 900, interior: "" };
const FRIEND = 2;
const SELF = 1;

const { M } = await loadFeature(
  `
export { default as barShare } from "./src/interiors/barShare.feature.ts";
export { default as loyly } from "./src/interiors/loyly.feature.ts";
export { default as avanto } from "./src/avanto/avanto.feature.ts";
export { default as cabins } from "./src/cabins/cabins.feature.ts";
export { default as roadMoose } from "./src/roadmoose/roadMoose.feature.ts";
export { default as race } from "./src/race/race.feature.ts";
export { STANDUP_QID, Standup } from "./src/interiors/meetroom.ts";
export { ShotSkiGlue } from "./src/player/shotski.ts";
export { CongaGlue } from "./src/player/conga.ts";
export { CABINS } from "./src/cabins/catalogue.ts";
export { ARM_QID, AVANTO_QID, CONGA_QID, SHOTSKI_QID, RACE_QID } from "./src/net/protocol.ts";
export { ROADMOOSE_QID } from "./src/roadmoose/proto.ts";
export { BARGAME_QID } from "./src/interiors/barWire.ts";
export { LOYLY_QID } from "./src/interiors/loylyWire.ts";
export { CABIN_QID } from "./src/cabins/guests.ts";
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

const bar = (net) => {
  const bubbles = [];
  const duel = { onMsg: (...m) => bubbles.push(m), tick() {} };
  const interiors = anything({ bar: { duel }, chatBubble: (...m) => bubbles.push(m) });
  mount(M.barShare, net, barState(), {}, { interiors });
  return { bubbles, duel };
};
check("a bar game's result", inBar, inPub, (net) => {
  const { bubbles } = bar(net);
  say(net, M.BARGAME_QID, "done", [0, 1, 6]);
  return bubbles.length === 1;
});
check("an arm wrestling challenge", inBar, inPub, (net) => {
  const { bubbles, duel } = bar(net);
  say(net, M.ARM_QID, "open", [FRIEND, 5, 0, 0]);
  return bubbles.length === 1 && duel.link.inRoom(FRIEND);
});
check("steam in the sauna", inBar, inPub, (net) => {
  let steam = 0;
  mount(M.loyly, net, barState(), {}, { interiors: { loyly: () => steam++ } });
  say(net, M.LOYLY_QID, "mark", []);
  return steam === 1;
});
check("the ice hole", inBar, inPub, (net) => {
  let calls = 0;
  mount(M.avanto, net, barState(), {}, { interiors: anything({ chatBubble: () => calls++ }) });
  say(net, M.AVANTO_QID, "open", [FRIEND, 3, 777, 0]);
  return calls === 1;
});
{
  const room = `${M.CABINS[0].id}:abc123`;
  check("a cabin's decorations", place(1, 1, room), inPub, (net) => {
    const drawn = [];
    mount(M.cabins, net, { ...barState(), interior: { id: room, x: 1, z: 1, yaw: 0 } }, {}, { interiors: anything({ refreshRoom: (id) => drawn.push(id) }) });
    say(net, M.CABIN_QID, "prog", [room, 3, 0]);
    return drawn.includes(room);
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

const conga = (net, roster) =>
  bare(M.CongaGlue, {
    o: { net, getState: () => ({}), toast() {} },
    joinToasts: { ok: () => false },
    mode: 1,
    run: 7,
    roster,
    heads: new Map(),
    pos: () => ({ x: 0, z: 0 }),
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
console.log("friendcame-unit: ok");
process.exit(0);
