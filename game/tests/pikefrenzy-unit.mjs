import { installBrowserStubs, memStorage, noop } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { questNet } from "./helpers/questNet.mjs";

const storage = memStorage();
installBrowserStubs({ storage });

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents:
      'export * from "./src/pikefrenzy/rules.ts"; export * from "./src/pikefrenzy/sim.ts"; export { openTrip } from "./src/events/done.ts"; export { default as feature } from "./src/pikefrenzy/pikefrenzy.late.feature.ts";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const R = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// windows: a pure function of the clock, never on day 1, inside the 11:00-14:00 start span, a share of the days
let days = 0;
for (let d = 1; d <= 200; d++) {
  const start = (d - 1) * 1440;
  let first = -1;
  let last = -1;
  for (let m = 0; m < 1440; m++) {
    const w = R.windowAt(start + m);
    if (!w) continue;
    if (first < 0) first = m;
    last = m;
    if (w.day !== d) ok(false, `window day ${d}`);
  }
  if (first < 0) continue;
  days++;
  if (d < R.FIRST_DAY) ok(false, "no frenzy before FIRST_DAY");
  if (first < 9 * 60 || first >= 13 * 60 || last - first + 1 !== R.FRENZY_MIN) ok(false, `day ${d} window ${first}..${last}`);
}
ok(days > 50 && days < 130, `about ${R.DAY_ODDS * 100}% of days have a frenzy (${days} of 200)`);
ok(R.windowAt(0) === null && R.windowAt(1000) === null, "day 1 has none");

ok(R.giantKg(0) > 13.7 && R.giantKg(1) < 50, "the giant pike beats the lake record and fits the wire's grams");

let c = new R.Claims();
ok(c.land(3, 7, 0) && !c.decided(4) && c.decided(3), "a claim is pending");
ok(!c.settle(3, R.HOLD_S - 0.1) && c.settle(3, R.HOLD_S) && !c.settle(3, 99), "it settles once, after the hold");
ok(c.winnerOf(3) === -1 && !c.land(3, 7, 100), "I won it and cannot claim again");
c = new R.Claims();
c.land(3, 7, 0);
ok(!c.heard(3, 9, 7) && c.settle(3, 2), "a rival with a higher id loses to my pending claim");
c = new R.Claims();
c.land(3, 7, 0);
ok(c.heard(3, 5, 7) && !c.settle(3, 5) && c.winnerOf(3) === 5, "a rival with a lower id takes it");
c = new R.Claims();
ok(c.heard(3, 5, 7) && !c.land(3, 7, 1) && c.winnerOf(3) === 5, "a claim heard first stands and I cannot land it after");
ok(!c.heard(3, 6, 7) && c.heard(3, 4, 7) && c.winnerOf(3) === 4, "two rivals settle on the lower id");

c = new R.Claims();
c.land(3, 7, 0);
ok(!c.heard(3, 7, 7) && c.settle(3, 2), "my own echo from the relay changes nothing");
c = new R.Claims();
c.land(3, 7, 0);
c.rehold(3, 10);
ok(!c.settle(3, 11) && c.settle(3, 12), "a claim sent late holds from when it was sent");

c = new R.Claims();
c.land(3, 1, 0);
ok(c.heard(3, 4, 1, true) && !c.settle(3, 9) && c.winnerOf(3) === 4, "a newcomer's claim loses to a pike already paid out, even from a higher id");
ok(!c.heard(3, 4, 1, true) && c.decided(3), "the winner's reminders are news only once");
c = new R.Claims();
c.land(3, 7, 0);
c.settle(3, 2);
ok(c.won(3) && !c.heard(3, 1, 7, true) && c.won(3), "nobody's reminder takes back a prize already paid");
c = new R.Claims();
c.restore(3);
ok(c.won(3) && c.decided(3) && !c.land(3, 7, 0) && !c.won(4), "a winner who reloads cannot land it again that day");
c = new R.Claims();
c.heard(3, 5, 7);
ok(!c.won(3), "a friend's win is not mine");

c = new R.Claims();
c.heard(3, 5, 7);
c.restore(4);
c.changeRoom();
ok(!c.decided(3) && c.won(4), "another room's winner is forgotten, my own win is not");

let clock = 1000;
performance.now = () => clock * 1000;
const POND = (x) => ({
  id: `p${x}`,
  kind: "pond",
  area: 1000,
  inlets: [],
  level: 0,
  outline: [
    [x - 100, -100],
    [x + 100, -100],
    [x + 100, 100],
    [x - 100, 100],
  ],
});
const player = (room, tripTime = 5000, dayShift = 0, isOnline = true, { save = {}, mapOpen = false, disk = () => true, kept = () => false } = {}) => {
  const sent = [];
  const paid = [];
  const ice = { camp: null, setCrowd: noop };
  const net = { client: { isOnline, room }, selfId: 1, remotes: { map: new Map([[2, {}]]) }, sendQuest: (...q) => (sent.push(q), true), ...questNet() };
  const handles = {
    net,
    events: {},
    profiles: { save: disk, playing: { id: "me" }, store: { isKept: kept } },
    phone: { camera: { sceneShot: noop } },
    worldClock: { dayShift },
    minigames: { whenLoaded: (fn) => fn(null, ice) },
  };
  let frame;
  const pf = R.feature.mount({
    get: (k) => handles[k],
    world: { heightAt: () => 0, features: { lakes: [POND(0), POND(2000)] } },
    push: (q) => paid.push(q),
    toast: noop,
    onFrame: (_stage, fn) => (frame = fn),
    onDispose: noop,
    debug: noop,
  });
  if (!dayShift) pf.force(tripTime);
  const tick = (sec = 0) => {
    clock += sec;
    const state = Object.assign(save, { time: tripTime, stats: save.stats ?? { money: 0, fun: 0 } });
    const before = paid.length;
    frame({ playing: true, state });
    if (mapOpen || paid.length === before) return;
    for (const command of paid.slice(before)) R.applyPikeCommand(state, command);
    frame({ playing: true, state });
  };
  const sleep = (min) => (tripTime += min);
  const replay = (onDisk) => (save = onDisk);
  tick();
  const online = (on) => {
    net.client.isOnline = on;
    handles.worldClock.dayShift = on ? dayShift : 0;
  };
  return { sent, paid, ice, net, pf, tick, online, sleep, replay };
};
const DAY = 4;
let A = player("a");
A.ice.onGiant(17);
A.tick();
A.net.client.isOnline = false;
A.tick(R.HOLD_S + 0.1);
A.net.client.isOnline = true;
ok(A.paid.length === 1 && storage.getItem("levi.pike.won") === `a:${DAY}`, "a win is remembered even when the connection drops during the hold");
A.sent.length = 0;
A.tick(R.REMIND_S);
ok(JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 1]]]), "the winner reminds the room");
A.tick(1);
ok(A.sent.length === 1, "but not every frame");
A.net.hearQuest(2, "Two", "done", "pike", [DAY]);
A.tick();
ok(A.sent.length === 2, "and answers a rival's claim at once");
A.net.client.room = "b";
A.tick(R.REMIND_S);
ok(A.sent.length === 2 && A.pf.claims.won(DAY), "a win does not end the frenzy in another room");
A = player("a");
A.ice.onGiant(17);
A.tick();
A.tick(R.HOLD_S + 0.1);
ok(!A.paid.length && A.sent.some((q) => q[2][1] === 1), "after a reload the winner is not paid again and still reminds the room");
storage.removeItem("levi.pike.won");
const landOnline = (p) => {
  p.ice.onGiant(17);
  p.tick();
  p.tick(R.HOLD_S + 0.1);
  return p.paid.length;
};
const save = {};
A = player("a", 5000, 0, true, { save, mapOpen: true });
ok(landOnline(A) === 1 && storage.getItem("levi.pike.won") === null, "won online with the map open: no money yet, so no note");
A.tick(R.REMIND_S + 1);
ok(A.sent.some((q) => q[2][1] === 2) && !A.sent.some((q) => q[2][1] === 1), "the room hears that it is won, not that it is paid");
const late = player("a");
late.ice.onGiant(17);
late.tick();
A.sent.length = 0;
A.net.hearQuest(8, "Eight", "done", "pike", [DAY]);
ok(
  JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 2]]]),
  "a newcomer's claim is answered at once while the winner waits for the money, without a frame",
);
A.tick();
ok(A.sent.length === 1, "and only once");
late.net.hearQuest(9, "Nine", "done", "pike", A.sent[0][2]);
late.tick(R.HOLD_S + 0.1);
ok(!late.paid.length, "and the newcomer is not paid, also with the lower id");
A.sent.length = 0;
A.net.hearQuest(8, "Eight", "done", "pike", [DAY, 2]);
A.tick();
ok(!A.sent.length, "two winners do not answer each other for ever");
A.sent.push(["done", "pike", [DAY]], ["done", "pike", [DAY, 2]]);
const friend = player("a");
for (const [op, , data] of A.sent) friend.net.hearQuest(9, "Nine", op, "pike", data);
friend.sent.length = 0;
friend.net.hearQuest(8, "Nine again", "done", "pike", [DAY]);
friend.tick(1);
ok(!friend.sent.length, "so a friend who heard the win does not turn the winner away after a reload");
const waiting = {};
A = player("a", 5000, 0, true, { save: waiting, mapOpen: true });
landOnline(A);
A.tick();
A.sent.length = 0;
A.net.sendQuest = () => false;
A.net.hearQuest(8, "Eight", "done", "pike", [DAY]);
A.net.sendQuest = (...q) => (A.sent.push(q), true);
A.tick(0.1);
ok(JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 2]]]), "an answer that could not be sent goes with the next frame");
A.sent.length = 0;
for (const command of A.paid) R.applyPikeCommand(waiting, command);
A.tick(0.1);
ok(JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 1]]]), "and the room hears that it is paid as soon as it is");
storage.removeItem("levi.pike.won");
A = player("a", 5000, 0, true, { save });
ok(landOnline(A) === 1 && save.stats.money === R.PRIZE_EURO, "the page closed there: the pike can be won again, and is paid");
A.tick();
ok(JSON.stringify(A.sent.slice(1)) === JSON.stringify([["done", "pike", [DAY, 1]]]), "and the room is told so, in one message");
A = player("a", 5000, 0, true, { save });
ok(landOnline(A) === 0, "won online and paid: not again after a reload");
storage.removeItem("levi.pike.won");
A = player("a", 5000, 0, true, { save: JSON.parse(JSON.stringify(save)) });
ok(landOnline(A) === 0 && storage.getItem("levi.pike.won") === `a:${DAY}`, "not even when the money was saved and the browser's note was not");
storage.removeItem("levi.pike.won");
A = player("a", 5000, 0, true, { disk: () => false });
ok(landOnline(A) === 1 && storage.getItem("levi.pike.won") === null, "a prize that could not be saved leaves no note behind either");
let full = true;
let tries = 0;
A = player("a", 5000, 0, true, { disk: () => (tries++, !full) });
landOnline(A);
for (let i = 0; i < 100; i++) A.tick(0.1);
ok(tries === 1, "a refused save is not tried again every frame");
A.tick(R.REMIND_S);
A.net.hearQuest(8, "Eight", "done", "pike", [DAY]);
ok(A.sent.some((q) => q[2][1] === 2) && !A.sent.some((q) => q[2][1] === 1), "while the save is refused the room hears that the pike is won, not paid");
full = false;
A.sent.length = 0;
A.tick(R.SAVE_AGAIN_S);
A.tick();
ok(
  JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 1]]]) && storage.getItem("levi.pike.won") === `a:${DAY}`,
  "once a later save succeeds the room and the browser hear that it is paid",
);
storage.removeItem("levi.pike.won");
let othersSaved = false;
A = player("a", 5000, 0, true, { disk: () => othersSaved, kept: () => othersSaved });
landOnline(A);
A.sent.length = 0;
othersSaved = true;
A.tick(0.1);
ok(JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 1]]]), "a save made by anything else tells the room at once that it is paid");
storage.removeItem("levi.pike.won");
A = player("a", 5000, 0, true, { disk: () => false });
landOnline(A);
A.replay({});
A.sent.length = 0;
A.tick(R.REMIND_S);
ok(!A.sent.length && !A.pf.claims.decided(DAY), "leaving that trip and playing on from the old save gives the pike up");
ok(landOnline(A) === 2, "so it can be won again without a reload");
A = player("a", 5000, 0, true, { mapOpen: true });
landOnline(A);
A.replay({});
A.tick(R.REMIND_S);
ok(A.pf.claims.won(DAY), "but not while the money is still on its way");
A = player("a");
landOnline(A);
A.tick(R.SETTLE_S * 3);
A.sleep(1000);
A.tick(0.1);
A.tick(R.SETTLE_S - 1);
A.sent.length = 0;
A.net.hearQuest(8, "Eight", "done", "pike", [DAY]);
ok(JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 1]]]), "a frenzy that ran for long is still settled after its end");
storage.removeItem("levi.pike.won");
for (const [mapOpen, says] of [
  [true, 2],
  [false, 1],
]) {
  A = player("a", 5000, 0, true, { mapOpen });
  A.ice.onGiant(17);
  A.tick();
  A.sleep(1000);
  A.tick(R.HOLD_S + 0.1);
  A.tick();
  A.sent.length = 0;
  A.net.hearQuest(8, "Eight", "done", "pike", [DAY]);
  ok(
    !A.pf.win && JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, says]]]),
    `a claim on hold when the frenzy ends is answered by a winner ${mapOpen ? "waiting for the money" : "who is paid"}`,
  );
  A.net.sendQuest = () => false;
  A.net.hearQuest(8, "Eight", "done", "pike", [DAY]);
  A.net.sendQuest = (...q) => (A.sent.push(q), true);
  A.tick(0.1);
  ok(A.sent.length === 2, "also when the answer could not be sent at once");
  A.tick(R.SETTLE_S);
  A.tick(R.REMIND_S);
  A.net.hearQuest(8, "Eight", "done", "pike", [DAY]);
  A.tick();
  ok(A.sent.length === 2, "and the day is closed some seconds later");
  storage.removeItem("levi.pike.won");
}
A = player("a");
A.net.hearQuest(2, "Two", "done", "pike", [DAY, 1]);
A.sleep(1000);
A.tick();
A.net.hearQuest(3, "Three", "done", "pike", [DAY]);
A.tick(0.6);
ok(JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 1, 1]]]), "a witness answers such a claim too");
const TRIP_DAY = 2;
const NOON = 720;
let roomDay = 50;
while (!R.windowAt((roomDay - 1) * 1440 + NOON)) roomDay++;
A = player("a", (TRIP_DAY - 1) * 1440 + NOON, roomDay - TRIP_DAY);
A.online(false);
A.tick();
A.ice.onGiant(17);
A.tick();
A.tick(R.HOLD_S + 0.1);
A.online(true);
A.sent.length = 0;
A.tick(R.REMIND_S);
ok(
  A.paid.length === 1 && JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [roomDay, 1]]]) && storage.getItem("levi.pike.won") === `a:${roomDay}`,
  "a pike landed while the connection is down counts on the room's day and is told to the room afterwards",
);

storage.removeItem("levi.pike.won");
let sleepDay = roomDay;
while (!R.windowAt((sleepDay - 1) * 1440 + NOON) || !R.windowAt(sleepDay * 1440 + NOON)) sleepDay++;
A = player("a", (TRIP_DAY - 1) * 1440 + NOON, sleepDay - TRIP_DAY);
A.online(false);
A.tick();
A.sleep(1440);
A.tick();
A.ice.onGiant(17);
A.tick();
A.tick(R.HOLD_S + 0.1);
ok(A.paid.length === 1 && storage.getItem("levi.pike.won") === null, "a pike landed after sleeping offline is paid but is not the room's next pike");

A = player("a", (TRIP_DAY - 1) * 1440 + NOON, roomDay - TRIP_DAY);
A.online(false);
A.tick();
A.sleep(100);
A.tick();
A.ice.onGiant(17);
A.tick();
A.tick(R.HOLD_S + 0.1);
ok(A.paid.length === 1 && storage.getItem("levi.pike.won") === `a:${roomDay}`, "a blackout within the day keeps the win for the room");

storage.removeItem("levi.pike.won");
A = player("a", (TRIP_DAY - 1) * 1440 + 1290, sleepDay - TRIP_DAY);
A.online(false);
A.tick();
A.sleep(120);
A.tick();
for (let i = 0; i < 4; i++) {
  A.sleep(20);
  A.tick();
}
A.sleep(660);
A.tick();
A.ice.onGiant(17);
A.tick();
A.tick(R.HOLD_S + 0.1);
ok(A.paid.length === 1 && storage.getItem("levi.pike.won") === null, "nor is one landed after two skips with midnight between them");

A = player("a");
A.ice.onGiant(17);
A.tick();
A.pf.win = A.pf.forced = null;
A.net.hearQuest(0, "Zero", "done", "pike", [DAY]);
A.tick(R.HOLD_S + 0.1);
ok(!A.paid.length, "a rival's claim counts also when the window closes during the hold");

storage.setItem("levi.pike.won", `a:${DAY}`);
A = player("", 5000, 0, false);
A.ice.onGiant(17);
A.tick();
A.tick(R.HOLD_S + 0.1);
A.net.client.room = "a";
A.online(true);
A.sent.length = 0;
A.tick(R.REMIND_S);
ok(
  A.paid.length === 1 && storage.getItem("levi.pike.won") === `a:${DAY}` && A.sent.some((q) => q[2][1] === 1),
  "a win before ever connecting leaves the win remembered for a room alone",
);
storage.removeItem("levi.pike.won");

A = player("a");
A.net.hearQuest(2, "Two", "done", "pike", [DAY]);
A.net.hearQuest(3, "Three", "done", "pike", [DAY]);
A.tick(0.6);
ok(!A.sent.length, "a claim nobody has been paid for is not vouched for");
A.net.hearQuest(2, "Two", "done", "pike", [DAY, 1]);
A.net.hearQuest(1, "Me", "done", "pike", [DAY]);
A.tick(0.6);
ok(!A.sent.length, "nor is my own echo answered");
A.net.hearQuest(3, "Three", "done", "pike", [DAY]);
A.net.hearQuest(3, "Three", "done", "pike", [DAY]);
A.tick(0.6);
A.tick(0.6);
ok(JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 1, 1]]]), "a player who saw the prize paid tells a newcomer so within the hold, once");
A.net.hearQuest(3, "Three", "done", "pike", [DAY]);
A.net.hearQuest(4, "Four", "done", "pike", [DAY, 1, 1]);
A.tick(0.6);
ok(A.sent.length === 1, "but not after another witness has");
A.net.hearQuest(3, "Three", "done", "pike", [DAY]);
const send = A.net.sendQuest;
A.net.sendQuest = () => false;
A.tick(0.6);
A.net.sendQuest = send;
A.tick(0.6);
ok(A.sent.length === 2, "an answer the relay's rate held back is sent again");
A.net.client.room = "b";
A.tick();
A.sent.length = 0;
A.net.hearQuest(3, "Three", "done", "pike", [DAY]);
A.tick(0.6);
ok(!A.sent.length, "but not in another room");
storage.setItem("levi.pike.won", `a:${DAY}`);
A = player("b");
A.net.hearQuest(2, "Two", "done", "pike", [DAY, 1]);
A.net.hearQuest(3, "Three", "done", "pike", [DAY]);
A.tick(0.6);
ok(JSON.stringify(A.sent) === JSON.stringify([["done", "pike", [DAY, 1, 1]]]), "a player who won in another room is a witness too");
storage.removeItem("levi.pike.won");
const newcomer = player("a");
newcomer.ice.onGiant(17);
newcomer.tick();
newcomer.net.hearQuest(9, "Nine", "done", "pike", [DAY, 1, 1]);
newcomer.tick(R.HOLD_S + 0.1);
ok(!newcomer.paid.length, "and the newcomer is not paid, whoever has the lower id");

const watcher = ({ sawIt = true, at = 5000, who = 9, inside = "" } = {}) => {
  const w = player("a");
  w.ice.camp = { x: 0, z: 0 };
  const cur = (x) => ({ cur: { x, z: 0, interior: "" } });
  w.net.remotes.map.set(who, { cur: { x: at, z: 0, interior: inside } });
  w.pf.win = null;
  w.pf.forced = { day: DAY, start: sawIt ? 5000 : 4900, end: 5200 };
  for (let i = 0; i < 20; i++) w.tick(1);
  w.move = (x) => w.net.remotes.map.set(who, cur(x));
  w.says = (...data) => w.net.hearQuest(who, "Nine", "done", "pike", data);
  w.taken = () => w.pf.claims.decided(DAY);
  return w;
};
let W = watcher();
W.says(DAY);
W.says(DAY, 1);
W.says(DAY, 1, 1);
ok(!W.taken(), "nobody who was on no lake all along can end the frenzy");
W.sleep(1000);
for (let i = 0; i < 5; i++) W.tick(1);
W.says(DAY, 1);
ok(!W.pf.win && !W.taken(), "nor just after it");
W = watcher({ at: 2050 });
W.says(DAY);
ok(W.taken(), "a giant landed on another lake counts");
W = watcher({ at: 2105 });
W.says(DAY);
ok(W.taken(), "also when its winner is seen just off the ice");
W = watcher({ at: 50 });
W.says(DAY);
ok(W.taken(), "a claim from the camp counts");
W = watcher({ at: 50 });
W.move(5000);
W.tick(1);
W.says(DAY, 1);
ok(W.taken(), "so does the reminder of a winner who has gone home since");
W = watcher({ at: 2050 });
for (let x = 2050; x < 2500; x += 20) {
  W.move(x);
  W.tick(1);
}
W.says(DAY, 1);
ok(W.taken(), "also when they were seen walking off the ice all the way");
W = watcher({ inside: "hut" });
W.move(5000);
W.tick(1);
W.says(DAY, 1);
ok(W.taken(), "and of one who was indoors until just now");
W = watcher();
W.says(DAY, 2);
ok(!W.taken(), "a win that waits for its money is doubted like a paid one");
W = watcher({ at: 50 });
W.move(5000);
W.tick(1);
W.says(DAY, 2);
ok(W.taken(), "and believed like one");
W = watcher();
W.net.remotes.map.delete(9);
W.says(DAY);
ok(W.taken(), "and the claim of somebody whose place is not known");
W = watcher({ sawIt: false });
W.says(DAY, 1, 1);
ok(W.taken(), "who came in the middle believes a witness");
W = watcher();
W.net.onWelcome("a", true);
W.says(DAY, 1);
ok(W.taken(), "and after a lost connection nobody is doubted");

const reopened = (character) => {
  R.openTrip(character);
  return player("", 5000, 0, false);
};
const TRIP_TIME = 5000;
const land = (p, character) => {
  p.ice.onGiant(17);
  p.tick();
  p.tick(R.HOLD_S + 0.1);
  Object.assign(character, { time: TRIP_TIME, stats: { money: 0, fun: 0 } });
  for (const command of p.paid) R.applyPikeCommand(character, command);
  return character.stats.money;
};
const winAlone = (character) => land(reopened(character), character);
storage.removeItem("levi.pike.won");
const anna = {};
ok(winAlone(anna) === R.PRIZE_EURO && storage.getItem("levi.pike.won") === null, "a pike landed offline is paid and kept out of the browser's own notes");
const kept = JSON.parse(JSON.stringify(anna));
ok(winAlone(kept) === 0, "after a reload the same character is not paid again that day");
ok(winAlone({}) === R.PRIZE_EURO, "another character still gets the pike that day");
const unpaid = reopened({});
const closedEarly = {};
R.openTrip(closedEarly);
unpaid.ice.onGiant(17);
unpaid.tick();
unpaid.tick(R.HOLD_S + 0.1);
ok(unpaid.paid.length === 1 && !closedEarly.claims, "a page closed before the money is paid leaves no mark, so the pike can be won again");
const online = {};
R.openTrip(online);
const roomFrenzy = Array.from({ length: 200 }, (_, i) => i + 10).find((d) => R.windowAt((d - 1) * 1440 + (TRIP_TIME % 1440)));
ok(land(player("a", TRIP_TIME, roomFrenzy - DAY), online) === R.PRIZE_EURO, "a pike landed online is paid");
storage.removeItem("levi.pike.won");
ok(winAlone(online) === 0, "and is that character's one pike of the trip day, also offline");

const s = { stats: { money: 10, fun: 5 } };
R.applyPikeCommand(s, { type: "pike", kg: 16 });
ok(s.stats.money === 10 + R.PRIZE_EURO && s.stats.fun === 5 + R.PRIZE_FUN, "the prize is paid");

process.exit(bad ? 1 : 0);
