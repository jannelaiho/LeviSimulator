import { build } from "./helpers/build.mjs";
import { flatSource } from "./flat-source.mjs";
import { installStorageStub } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `export { HeldSlots, hasPlace, keepsSlot, RESUME_GRACE_MS, CLOSE_RECONNECTING, SeatPatience, SEAT_WAIT_S, BACK_WAIT_S, followRide, sameRide } from "./src/net/resume.ts"; export { shortHold } from "./worker/feedLimits.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { HeldSlots, hasPlace, keepsSlot, RESUME_GRACE_MS, CLOSE_RECONNECTING, SeatPatience, SEAT_WAIT_S, BACK_WAIT_S, followRide, sameRide, shortHold } =
  await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

ok(!keepsSlot(1000) && !keepsSlot(1001), "a deliberate close or a closed page leaves at once");
ok(keepsSlot(1006) && keepsSlot(CLOSE_RECONNECTING) && keepsSlot(1011), "a lost network, a client reconnecting or a server error keeps the slot");

const slot = (tok, id, extra = {}) => ({ tok, id, nick: `P${id}`, look: null, s: null, rx: 0, ...extra });
const H = new HeldSlots();
ok(H.nextDue(0) === -1, "nothing held, nothing due");
H.hold(slot("aaaaaaaa", 3, { pk: [17] }), 1000);
H.hold(slot("bbbbbbbb", 5), 6000);
ok(H.hasId(3) && H.hasId(5) && !H.hasId(4), "held ids stay reserved so nobody new takes them");
ok(H.owns(17) && !H.owns(18), "a held player's parked car stays theirs");
ok(H.nextDue(1000) === RESUME_GRACE_MS, "the first slot is due one grace period after the drop");
const short = new HeldSlots(6000);
short.hold(slot("eeeeeeee", 9), 1000);
ok(short.nextDue(1000) === 6000, "a shorter grace given to the constructor is the one used");
ok(H.take(undefined, 2000) === null && H.take("cccccccc", 2000) === null, "an unknown or missing token resumes nothing");
const back = H.take("aaaaaaaa", 1000 + RESUME_GRACE_MS - 1);
ok(back?.id === 3 && back.pk?.[0] === 17 && !H.hasId(3), "the same page back within the grace gets its id and cars back, once");
ok(H.expire(6000 + RESUME_GRACE_MS - 1).length === 0, "a slot is kept until its grace is over");
const gone = H.expire(6000 + RESUME_GRACE_MS);
ok(gone.length === 1 && gone[0].id === 5 && H.map.size === 0, "then it is given up, for the room to announce");
H.hold(slot("dddddddd", 7), 0);
ok(H.take("dddddddd", RESUME_GRACE_MS) === null && H.map.size === 1, "a token back too late is a new arrival; its old slot waits to be announced as gone");
ok(H.expire(RESUME_GRACE_MS)[0]?.id === 7 && H.map.size === 0, "and expire() announces it");

const live = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, tok: `page${i + 1}` }));
const none = new HeldSlots();
const one = new HeldSlots();
one.hold(slot("dropped1", 40), 0);
ok(hasPlace("newcomer", live(39), none, 40) && !hasPlace("newcomer", live(40), none, 40), "a room takes players up to its cap");
ok(hasPlace("page7", live(40), none, 40), "a player whose old connection is still open comes back into a full room");
ok(hasPlace("dropped1", live(39), one, 40), "so does one whose place is held");
ok(!hasPlace("newcomer", live(39), one, 40), "a newcomer does not get a held place");
ok(!hasPlace(undefined, live(40), none, 40), "a client that sends no page token is a newcomer");
ok(hasPlace("newcomer", [...live(39), { id: 0 }, { id: 0, tok: "page7" }], none, 40), "a connection that has not joined takes no place");

const room = flatSource(new URL("../worker/room.ts", import.meta.url));
const client = flatSource(new URL("../src/net/client.ts", import.meta.url));
ok(/this\.leave\(\w+,keepsSlot\(\w+\)\)/.test(room), "the room holds a slot only for a close that is not a goodbye");
ok(/\.re=1/.test(room), "the room tells a resumed player it is a resume");
ok(
  /this\.expireHeld\(\);.{0,200}hasPlace\(.{0,300}this\.held\.take\(/s.test(room),
  "a hello first announces slots past their time, so none is dropped silently",
);
ok(/failed\(\w+:string\):void\{this\.drop\(CLOSE_RECONNECTING\)/.test(client), "a client that gives up on a socket says it is coming back");
ok(/if\(!\w+\.persisted\)\{?this\.drop\(\);/.test(client), "a page that goes away says goodbye with 1000");

installStorageStub();
let now = 1000;
performance.now = () => now;
let slept = 0;
Date.now = () => now + slept;
const timers = [];
const sockets = [];
globalThis.window = { setTimeout: (f) => timers.push(f), setInterval: () => 0, addEventListener() {} };
globalThis.document = { addEventListener() {}, visibilityState: "visible" };
globalThis.location = { search: "", protocol: "https:", host: "levi.test" };
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  constructor() {
    sockets.push(this);
  }
  send() {}
  close() {}
};
const net = await build({
  stdin: { contents: `export { NetClient } from "./src/net/client.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { NetClient } = await import("data:text/javascript;base64," + Buffer.from(net.outputFiles[0].text).toString("base64"));

const resumes = [];
const nc = new NetClient({ welcome: (w) => resumes.push(!!w.re), status() {}, notice() {} }, () => ["P", [0, 0, 0]]);
const hello = () => sockets.at(-1).onopen();
const welcome = (re) => sockets.at(-1).onmessage({ data: JSON.stringify(["w", { room: "levi", ...(re ? { re: 1 } : {}) }]) });
const lose = (after) => {
  sockets.at(-1).onclose({ code: 1006, reason: "" });
  now += after;
  timers.at(-1)();
};
const last = (after, ...welcomes) => {
  nc.start();
  hello();
  welcome(false);
  for (let i = 0; i < welcomes.length - 1; i++) {
    lose(after);
    hello();
  }
  lose(after);
  hello();
  welcome(welcomes.at(-1));
  nc.stop();
  return resumes.at(-1);
};
ok(last(5000, true) === true, "a resume after a short drop is one");
ok(last(5000, null, true) === true, "also when a welcome was lost within the grace");
ok(last(RESUME_GRACE_MS + 5000, true) === true, "a slot the room still held after a long silence is a resume");
ok(last(RESUME_GRACE_MS + 1000, null, true) === false, "a welcome lost after a long drop does not make the next one a resume");
ok(!nc.trying, "a player who chose to play alone is not looking for a connection");
nc.start();
ok(nc.trying, "one whose server has not answered is");
hello();
welcome(false);
ok(!nc.trying && nc.isOnline, "and one who is online no longer");
for (let i = 0; i < 20; i++) {
  now += 4000;
  sockets.at(-1).onmessage({ data: "pong" });
}
lose(1000);
hello();
lose(1000);
hello();
welcome(true);
nc.stop();
ok(resumes.at(-1) === true, "the silence is counted from the last word, not from the welcome");
ok(last(20000, null, true) === true, "one late hello after an early lost one still resumes the held slot");

nc.start();
hello();
sockets.at(-1).onmessage({ data: JSON.stringify(["e", "version", ""]) });
sockets.at(-1).onclose({ code: 1008, reason: "" });
ok(nc.outdated && !nc.trying, "an outdated page has stopped looking for a connection");
nc.start();
ok(!nc.outdated && nc.trying, "and looks again once it is started again");
nc.stop();

const lostThen = (away) => {
  nc.start();
  hello();
  welcome(false);
  away();
  hello();
  lose(1000);
  hello();
  welcome(true);
  nc.stop();
  return resumes.at(-1);
};
ok(lostThen(() => lose(RESUME_GRACE_MS + 1000)) === false, "nor when the retry after the lost welcome is quick");
ok(lostThen(() => lose(RESUME_GRACE_MS - 500)) === false, "a hello close to the end of the grace counts as late");
const asleep = () => {
  slept += 300_000;
  lose(1000);
};
ok(lostThen(asleep) === false, "time a phone spent asleep counts");
ok(lostThen(() => (nc.stop(), nc.start())) === false, "leaving on purpose gives the slot up at once");
ok(lostThen(() => (nc.switchRoom("other"), undefined)) === false, "so does changing rooms");

let trusted = 0;
let beat = () => {};
window.setInterval = (f) => ((beat = f), 0);
const pinger = new NetClient({ welcome() {}, status() {}, awake: () => trusted++ }, () => ["P", [0, 0, 0]]);
pinger.start();
hello();
welcome(false);
const pong = () => sockets.at(-1).onmessage({ data: "pong" });
now += 50;
pong();
ok(trusted === 1, "an answered ping tells that the page is awake");
slept += 36_000_000;
now += 4000;
beat();
now += 50;
pong();
ok(trusted === 2, "also just after the device clock was set forward");
beat();
slept += 36_000_000;
now += 50;
pong();
ok(trusted === 2, "an answer from before the device slept tells nothing");
beat();
slept += 36_000_000;
beat();
pong();
ok(trusted === 2, "nor does one that is read only after the next ping went out");
now += 50;
pong();
ok(trusted === 3, "the answer to that next ping does");
beat();
now += 20 * 60_000;
pong();
ok(trusted === 3, "one that took as long as a sleep does not, also where the page's own timer runs on");
pong();
ok(trusted === 3, "an answer nobody asked for is ignored");
pinger.stop();

const ride = { x: 0, z: 0, kind: "car", nick: "Aino" };
ok(sameRide(ride, { x: 20, z: 0, kind: "car" }, "Aino2"), "the car beside us is ours, whatever its driver is called now");
ok(sameRide(ride, { x: 400, z: 0, kind: "car" }, "Aino"), "a driver back from a lost connection far ahead still has us aboard");
ok(!sameRide(ride, { x: 400, z: 0, kind: "car" }, "Boris"), "a stranger with the driver's old id does not");
ok(!sameRide(ride, { x: 400, z: 0, kind: "snowmobile" }, "Aino"), "nor does the driver in something else far away");

const aboard = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, kind: "car", nick: "Aino" };
ok(followRide(aboard, { x: 5, y: 1, z: 0, yaw: 2, speed: 9, kind: "car" }, "Aino2") && aboard.x === 5 && aboard.speed === 9, "a passenger moves with the car");
ok(followRide(aboard, { ...aboard, x: 400 }, "Aino2") && aboard.x === 400, "a driver who renamed on the way and comes back far ahead still has us aboard");
ok(!followRide(aboard, { ...aboard, x: 900 }, "Boris") && aboard.x === 400, "a stranger far away moves nobody");

const seat = new SeatPatience();
ok(!seat.tick(true, 1), "with a steady connection a lost ride is not waited for");
ok(seat.tick(false, 1) && seat.tick(false, 60), "while the connection is away nothing seen of the ride counts");
ok(seat.tick(true, 1) && seat.tick(true, BACK_WAIT_S - 1.5), "nor in the first moments back");
ok(!seat.tick(true, 1), "after that the ride counts again");
seat.tick(false, 1);
seat.reset();
ok(!seat.tick(true, 0), "a new ride starts without the old one's trouble");
ok(SEAT_WAIT_S * 1000 < RESUME_GRACE_MS, "a seat is given up before the room gives up the player");

ok(shortHold({ FEED_DEBUG: "1" }), "a local test holds a dropped place only briefly");
ok(!shortHold({ FEED_DEBUG: "1", REAL_RESUME_HOLD: "1" }), "unless the run asks for the real time");
ok(!shortHold({ REAL_RESUME_HOLD: "1" }) && !shortHold({}), "a live server never shortens the hold");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
