import assert from "node:assert/strict";
import { buildArt } from "./helpers/art.mjs";
import { questNet } from "./helpers/questNet.mjs";

let clock = 100_000;
performance.now = () => clock;

const out = await buildArt({
  contents: `
export { ActionKeys, debugAction, PRIORITY, promptFor, registerAction } from "./src/player/actions.ts";
export { GiveNet } from "./src/social/give.ts";
export { PlayerGive } from "./src/social/players.ts";`,
});
const { ActionKeys, debugAction, PRIORITY, promptFor, registerAction, GiveNet, PlayerGive } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

const person = (interior) => ({
  player: { x: 0, z: 0, yaw: 0, mode: interior ? "inside" : "walk" },
  interior: interior ? { id: interior, x: 0, z: 0, yaw: 0, seat: -1 } : null,
  blackout: false,
  time: 0,
  stats: { money: 0, fun: 0 },
  carry: { hand: null, smoke: null, cigs: 0, ground: [] },
});

const giver = person(null);
const taker = person(null);
const post = [];
let online = true;
let handsBusy = false;
const net = {
  ...questNet(),
  selfId: 2,
  client: { isOnline: true },
  sendQuest: (op, _qid, data) => online && !!post.push([2, op, data]),
  remotes: { map: new Map() },
};
const { give: takes } = new PlayerGive({ net, getState: () => taker, toast: () => {}, commands: [], choice: {}, handsBusy: () => handsBusy });
const gives = new GiveNet({ send: (op, _qid, data) => !!post.push([1, op, data]), selfId: () => 1, getState: () => giver, toast: () => {} });
const deliver = () => {
  for (let m = post.shift(); m; m = post.shift()) {
    const [from, op, data] = m;
    if (from === 1) net.hearQuest(1, "Friend", op, "give", data);
    else gives.receive(2, "Me", op, "give", data);
  }
};

const keys = new ActionKeys([]);
const frame = () => {
  clock += 50;
  gives.update();
  takes.update();
  keys.tick(taker);
  return promptFor("E", taker);
};
const frames = (n) => Array.from({ length: n }, frame).at(-1);
const pressE = () => {
  const before = debugAction(taker).runs;
  keys.press("E", taker);
  keys.release("E", taker);
  deliver();
  const { ran, runs } = debugAction(taker);
  return runs > before ? ran : null;
};

const standIn = (room) => {
  for (const s of [giver, taker]) {
    const fresh = person(room);
    s.player = fresh.player;
    s.interior = fresh.interior;
    s.carry.hand = null;
  }
  net.remotes.map.set(1, { id: 1, nick: "Friend", cur: { x: 1, z: 0, interior: room ?? "", mode: taker.player.mode }, samples: [] });
  frames(250);
};
const holdOut = () => {
  giver.carry.hand = { item: "beer", sips: 3, total: 5 };
  assert.ok(gives.offer(2, "Me", { kind: "drink", item: "beer", n: 1, sips: 3, total: 5 }), "the friend holds out the beer");
  deliver();
};
const hands = () => [giver.carry.hand?.item ?? null, taker.carry.hand?.item ?? null, taker.carry.hand?.sips ?? null];
const MOVED = [null, "beer", 3];
const KEPT = ["beer", null, null];

const others = [];
const alsoHere = (id, priority, label, extra = {}) => others.push(registerAction({ id, priority, where: "both", label: () => label, run: () => {}, ...extra }));
const alone = () => others.splice(0).forEach((off) => void off());

{
  standIn(null);
  alsoHere("door", PRIORITY.door, "Enter the hotel");
  assert.match(frames(5), /Enter the hotel/);
  holdOut();
  assert.match(frames(10), /Take the beer from Friend/, "the offer is shown instead of the door");
  assert.equal(pressE(), "social:take");
  assert.deepEqual(hands(), MOVED, "the beer changes hands, with what was left in it");
  frames(5);
  pressE();
  assert.deepEqual([giver.gift.given, taker.gift.got], [1, 1], "exactly once");
}

{
  standIn(null);
  frames(5);
  holdOut();
  clock += 100;
  assert.equal(pressE(), "door", "a page that has not drawn the offer yet does what it shows");
  assert.deepEqual(hands(), KEPT);
  assert.match(frames(10), /Take the beer/, "and the offer still comes up");
  pressE();
  assert.deepEqual(hands(), MOVED);
}

{
  standIn(null);
  holdOut();
  frames(10);
  online = false;
  assert.equal(pressE(), "social:take", "a take that could not be sent does not open the door instead");
  assert.deepEqual(hands(), KEPT);
  online = true;
  pressE();
  assert.deepEqual(hands(), MOVED, "and works on the next press");
  alone();
}

{
  standIn(null);
  alsoHere("sit:stand", PRIORITY.seat, "Stand up", { focus: "static", standing: true });
  holdOut();
  assert.match(frames(10), /Take the beer/, "on a bench the offer goes before standing up");
  pressE();
  assert.deepEqual(hands(), MOVED);
  alone();
}

{
  standIn(null);
  alsoHere("seat", PRIORITY.seat, "Get out");
  holdOut();
  taker.player.mode = "drive";
  assert.match(frames(10), /Get out/, "at the wheel E still gets out");
  assert.equal(pressE(), "seat");
  alone();
}

for (const [where, label] of [
  ["on the open floor", ""],
  ["at the counter", "<b>E</b>: Order at the bar"],
  ["on a chair", "<b>WASD</b>: stand up"],
]) {
  standIn("bar");
  alsoHere("interior", PRIORITY.interior, label, { raw: true });
  alsoHere("barfight:chair", PRIORITY.interior + 20, label, { raw: true, holdLabel: () => "Grab the chair", hold: () => {} });
  frames(5);
  holdOut();
  assert.match(frames(10), /Take the beer from Friend/, `in a bar ${where} the offer is shown`);
  assert.equal(pressE(), "social:take:in");
  assert.deepEqual(hands(), MOVED, `in a bar ${where} the beer changes hands`);
  alone();
}

for (const [room, id, priority, label] of [
  ["bar", "shotski:accept", PRIORITY.interior + 25, "Join their shot ski"],
  [null, "sled:off", PRIORITY.seat + 4, "Get up"],
]) {
  standIn(room);
  alsoHere(id, priority, label);
  holdOut();
  assert.ok(frames(10).includes(label), `the offer waits behind "${label}"`);
  assert.equal(pressE(), id);
  alone();
}

{
  standIn("bar");
  alsoHere("interior", PRIORITY.interior, "");
  holdOut();
  handsBusy = true;
  assert.equal(frames(10), "", "no prompt during a bar game, a song or a fight, where E is taken");
  handsBusy = false;
  assert.match(frames(10), /Take the beer/, "it comes when that ends in time");
  pressE();
  assert.deepEqual(hands(), MOVED);
  alone();
}

{
  standIn(null);
  holdOut();
  frames(250);
  assert.deepEqual([gives.out, takes.pendingLabel()], [null, null], "an offer nobody takes runs out");
  assert.deepEqual(hands(), KEPT, "and the friend keeps it");
}
console.log("handover-unit: ok");
