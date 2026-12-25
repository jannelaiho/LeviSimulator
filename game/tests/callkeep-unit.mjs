import { build } from "./helpers/build.mjs";
import { fileURLToPath } from "node:url";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const element = () => {
  const names = new Set();
  const el = {
    style: {},
    dataset: {},
    textContent: "",
    innerHTML: "",
    parentElement: null,
    childElementCount: 0,
    append() {},
    addEventListener() {},
    querySelector: () => element(),
    querySelectorAll: () => [],
    getContext: () => ({}),
    classList: {
      add: (n) => names.add(n),
      remove: (n) => names.delete(n),
      contains: (n) => names.has(n),
      toggle: (n, on) => (on ? names.add(n) : names.delete(n)),
    },
  };
  return el;
};
document.createElement = element;
document.head = element();
globalThis.setInterval = () => 0;
const onKey = [];
globalThis.addEventListener = (type, fn) => type === "keydown" && onKey.push(fn);
let now = 100_000;
performance.now = () => now;
Date.now = () => now;

const load = async (file) => {
  const out = await build({
    entryPoints: [fileURLToPath(new URL(file, import.meta.url))],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    nodePaths: [fileURLToPath(new URL("../node_modules", import.meta.url))],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const { voiceMessage, voiceOff } = await load("../worker/voice.ts");
const { CallManager } = await load("../src/voice/calls.ts");
const { CallKeep, KEEP_MS, TURN_MS, RETRY_MS } = await load("../src/voice/callKeep.ts");

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const FX_GROUP = 64;

/** Players with the real call screen, on the real voice part of the server; only the network and the page are made up. */
function village(...nicks) {
  let conns = new Map();
  const log = [];
  const players = nicks.map((nick, i) => {
    const p = { id: i + 1, nick, voiceOn: new Set(), phoneOpened: 0, tok: null, old: false, micClosed: 0, muted: new Set() };
    const map = new Map();
    nicks.forEach((n, j) => j !== i && map.set(j + 1, { id: j + 1, nick: n }));
    p.net = {
      serverFx: FX_GROUP,
      get selfId() {
        return p.id;
      },
      remotes: { map },
      mutes: { hasName: (n) => p.muted.has(nicks.indexOf(n) + 1) },
      isMutedAs: (id) => p.muted.has(id),
      client: {
        room: "levi",
        links: 0,
        get isOnline() {
          return !!p.tok;
        },
        send(m) {
          if (!p.tok) return false;
          log.push([nick, ...m]);
          voiceMessage(room(), p.tok, conns.get(p.tok), m, now);
          return true;
        },
      },
    };
    const voice = {
      net: p.net,
      voiceOn: p.voiceOn,
      settings: { on: true },
      inTrip: true,
      handsBusy: false,
      covered: false,
      isMuted: (id) => p.muted.has(id),
      callMic() {},
      callEnded: () => p.micClosed++,
      callCanSend: () => true,
      linkNow() {},
      showPhone() {},
      callable: (id) => !!p.tok && p.announced && p.voiceOn.has(id) && !p.muted.has(id),
      lostTouch: (id) => p.voiceOn.delete(id),
    };
    const phone = { isOpen: true, deadReason: "", open: () => p.phoneOpened++, close() {} };
    p.voice = voice;
    p.phone = phone;
    p.calls = new CallManager(
      voice,
      () => phone,
      () => "",
    );
    return p;
  });
  const room = () => ({
    conns,
    env: {},
    send(ws, m) {
      const p = ws.p;
      if (p.tok !== ws) return;
      if (p.held && m[0] === "Z") return void p.held.push(m);
      if (m[0] === "A" && m[1] !== p.id) m[2] ? p.voiceOn.add(m[1]) : p.voiceOn.delete(m[1]);
      if (m[0] === "Z" && p.previous && (m[1] === "knock" || m[3] === "moved")) m = m[1] === "knock" ? ["Z", "none", 0] : m.slice(0, 3);
      if (m[0] === "Z") p.calls.onMessage(p.old && m[1] === "hangup" ? m.slice(0, 3) : m);
    },
    save() {},
    strike: (ws) => log.push([ws.p.nick, "STRIKE"]),
  });
  const v = {
    players,
    log,
    join(p, announce = true) {
      const ws = { p };
      conns.set(ws, { a: { id: p.id, s: null, nick: p.nick, fx: FX_GROUP } });
      p.tok = ws;
      p.net.client.links++;
      p.announced = false;
      if (announce) v.announce(p);
    },
    announce(p) {
      p.announced = true;
      p.voiceOn.clear();
      p.net.client.send(["a", 1, 0, 0]);
    },
    drop(p) {
      const c = conns.get(p.tok);
      conns.delete(p.tok);
      p.tok = null;
      voiceOff(room(), null, c, false, true);
    },
    restart() {
      conns = new Map();
      for (const p of players) p.tok = null;
    },
    run(seconds) {
      for (let t = 0; t < seconds * 1000; t += 500) {
        now += 500;
        for (const p of players) if (!p.asleep) p.calls.tick();
      }
    },
    states: () => players.map((p) => `${p.calls.st}${[...p.calls.livePeers].sort().join("")}`).join(" "),
    rungOut: () => players.filter((p) => p.calls.st === "in").length,
  };
  for (const p of players) v.join(p);
  v.run(3);
  return v;
}

function talk(v) {
  const [a, b, ...rest] = v.players;
  a.calls.dial(b.id);
  b.calls.answer();
  for (const p of rest) {
    v.run(3);
    a.calls.invite(p.id);
    p.calls.answer();
  }
  v.run(12); // the server takes one ring in ten seconds from a player
  v.log.length = 0;
}
const asks = (v) => v.log.filter((m) => m[1] === "z").map((m) => `${m[0]} ${m[2]} ${m[3]}`);

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  ok(v.states() === "back back" && a.calls.line === "Reconnecting…", "the server restarts: both wait instead of ending the call");
  ok(a.micClosed + b.micClosed === 0, "the microphone stays with the call while it waits");
  v.join(b);
  v.run(2);
  ok(asks(v).length === 0, "nobody dials a friend who is not back");
  v.join(a);
  v.run(1);
  ok(v.states() === "live2 live1", `two friends go on talking (${v.states()})`);
  ok(asks(v).join() === "Aino ring 2,Bert accept 1", `the lower number dials once and the other answers by itself (${asks(v)})`);
  ok(a.calls.t0 < now - 12_000 && b.calls.t0 < now - 12_000, "the call clock goes on");
  ok(b.phoneOpened === 0, "the phone is not opened over the game");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  const up = () => a.calls.screenUp();
  talk(v);
  ok(up(), "a live call fills the open phone");
  a.calls.stepAside();
  v.run(5);
  ok(!up() && a.calls.st === "live", "until the player goes to the other apps, and the call goes on");
  v.restart();
  v.run(1);
  ok(!up() && a.calls.st === "back", "a lost connection does not cover the app again");
  a.phone.isOpen = false;
  v.run(1);
  a.phone.isOpen = true;
  v.run(1);
  ok(up(), "the phone opened again shows the call");
  v.join(a);
  v.join(b);
  v.run(3);
  a.calls.stepAside();
  b.calls.hangup();
  v.run(1);
  ok(a.calls.st === "idle" && !a.calls.aside, "and a call that ends leaves nothing set aside");
}

{
  const v = village("Aino", "Bert", "Cilla");
  talk(v);
  ok(v.states() === "live23 live13 live12", "three in a call");
  v.restart();
  v.run(1);
  for (const p of [...v.players].reverse()) v.join(p), v.run(1);
  v.run(4);
  ok(v.states() === "live23 live13 live12", `three friends go on talking, whatever order they came back in (${v.states()})`);
  ok(!v.log.some((m) => m[1] === "STRIKE"), "the server has nothing to complain about");
}

{
  const v = village("Aino", "Bert", "Cilla", "Daavid", "Eeva", "Frans");
  talk(v);
  v.restart();
  v.run(1);
  for (const p of v.players) v.join(p);
  v.run(15);
  ok(v.states() === "live23456 live13456 live12456 live12356 live12346 live12345", `a full call of six comes back whole (${v.states()})`);
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  v.join(a);
  v.join(b);
  v.run(2);
  ok(v.states() === "live2 live1", `a break too short to be seen offline is noticed too (${v.states()})`);
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  b.calls.hangup();
  v.join(a);
  v.join(b);
  v.run(3);
  ok(v.states() === "idle idle" && !asks(v).includes("Bert accept 1"), `hanging up while reconnecting ends it for both (${v.states()})`);
  v.run(10);
  a.calls.dial(b.id);
  ok(b.calls.st === "in", "a new call soon after that rings as usual");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  b.calls.hangup();
  v.run(1);
  v.join(a);
  v.join(b);
  v.run(3);
  ok(v.states() === "idle idle", `so does hanging up before the game has noticed the break (${v.states()})`);
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  v.join(a);
  v.join(b);
  v.run(KEEP_MS / 1000 + 1);
  ok(a.calls.st === "live" && [...a.calls.livePeers].join() === "2", "the two who came back talk without the third");
  ok(c.calls.st === "idle", "the third, away for more than half a minute, has left the call");
  v.join(c);
  v.run(5);
  ok(c.calls.st === "idle" && !asks(v).some((x) => x.startsWith("Cilla")) && a.calls.livePeers.size === 1, "coming back later starts nothing by itself");
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  a.calls.dial(b.id);
  b.calls.answer();
  v.restart();
  v.run(1);
  v.join(c);
  v.join(b);
  v.run(11);
  c.calls.dial(b.id);
  ok(b.calls.st === "back", "somebody who was not in the call is never answered by itself");
  v.run(1);
  v.join(a);
  v.run(4);
  ok(a.calls.st === "live" && b.calls.st === "live", "and does not disturb the friends who are");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  a.net.remotes.map.set(2, { id: 2, nick: "Stranger" });
  v.join(a);
  v.join(b);
  v.run(8);
  ok(!asks(v).some((x) => x.startsWith("Aino ring")), "a stranger who got the friend's number is not dialled");
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, , c] = v.players;
  talk(v);
  v.drop(a);
  v.run(1);
  ok(v.states() === "back live3 live2", `one lost connection: the other two talk on (${v.states()})`);
  v.join(a);
  v.run(5);
  ok(v.states() === "live23 live13 live12", `and take the lost one back in (${v.states()})`);
  c.calls.hangup();
  v.run(1);
  ok(v.states() === "live2 live1 idle", "a real hang-up still ends it at once for the one who left");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.drop(b);
  v.run(1);
  ok(v.states() === "back back", "in a call of two the friend waits for the one whose connection broke");
  v.join(b);
  v.run(3);
  ok(v.states() === "live2 live1", `and the call goes on (${v.states()})`);
  a.calls.hangup();
  ok(v.states() === "idle idle", "hanging up ends it for both");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  a.old = true;
  talk(v);
  v.drop(b);
  v.run(1);
  ok(a.calls.st === "idle", "an older game hears an ordinary hang-up when a connection breaks");
  v.join(b);
  v.run(TURN_MS / 1000 + 1);
  ok(a.calls.st === "in", "and then an ordinary ring from the friend who came back");
  a.calls.answer();
  ok(v.states() === "live2 live1", "which can be answered");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  a.old = true;
  talk(v);
  v.drop(b);
  v.run(1);
  v.join(b);
  v.run(TURN_MS / 1000 + 1);
  b.calls.hangup();
  ok(v.states() === "idle idle", "hanging up while it rings there stops the ringing");
}

for (const [how, end] of [
  ["hanging up late in the ring", (v, b) => (v.run(8), b.calls.hangup())],
  ["giving up after half a minute", (v) => v.run(KEEP_MS / 1000)],
]) {
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  a.old = true;
  talk(v);
  v.drop(b);
  v.run(1);
  v.join(b);
  v.run(TURN_MS / 1000 + 1);
  end(v, b);
  ok(v.states() === "idle idle", `${how} stops the ringing too (${v.states()})`);
  ok(asks(v).filter((x) => x === "Bert ring 1").length === 1, "and the friend was rung only once");
  v.run(31); // a friend who let it ring out cannot be rung again for half a minute
  b.calls.dial(a.id);
  ok(a.calls.st === "in", "and leaves nobody busy");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  a.calls.dial(b.id);
  a.calls.st = "idle";
  b.calls.answer();
  ok(b.calls.st === "idle", "an answer that comes after the caller gave up does not leave a call with nobody");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  a.calls.hangup();
  b.calls.hangup();
  v.join(a);
  v.join(b);
  a.calls.dial(b.id);
  ok(b.calls.st === "in", "both hung up while reconnecting: a new call right away rings");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  const { tok } = b;
  b.tok = null;
  a.calls.hangup();
  b.tok = tok;
  v.drop(b);
  v.run(14);
  ok(v.states() === "idle back", "hanging up on a friend whose connection is dead does not reach them");
  v.join(b);
  v.run(TURN_MS / 1000 + 1);
  ok(v.states() === "idle idle" && a.phoneOpened === 0, `and their game does not ring by itself when they are back (${v.states()})`);
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  c.calls.hangup();
  for (const p of v.players) v.join(p);
  v.run(10);
  ok(v.states() === "live2 live1 idle" && c.phoneOpened === 0, `a friend who hung up while away is not pulled back into a group (${v.states()})`);
  a.calls.hangup();
  v.run(1);
  c.calls.dial(b.id);
  ok(b.calls.st === "in", "and is not left busy");
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.drop(b);
  v.run(1);
  a.voiceOn.add(b.id);
  v.join(b, false);
  v.run(2);
  ok(asks(v).includes("Aino ring 2") && !asks(v).includes("Bert accept 1"), "a friend whose voice is not announced yet does not answer too early");
  v.announce(b);
  v.run(1);
  ok(v.states() === "live2 live1", `but as soon as it is (${v.states()})`);
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  const { send } = a.net.client;
  a.net.client.send = () => true;
  a.calls.hangup();
  a.net.client.send = send;
  v.drop(a);
  v.run(1);
  ok(b.calls.st === "back", "a hang-up on a dead connection has not reached the friend");
  v.join(a);
  v.run(TURN_MS / 1000 + 1);
  ok(v.states() === "idle idle" && a.phoneOpened === 0, `but does when the player is back (${v.states()})`);
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  v.join(a);
  v.run(4);
  ok(!asks(v).length, "the lowest number, back first, stays silent until the friend is back");
  a.voice.settings.on = false;
  v.run(1);
  v.join(b);
  v.run(1);
  ok(a.calls.st === "idle" && a.micClosed === 1, "turning voice off while waiting ends the call and closes the microphone");
}

for (const [when, seconds] of [
  ["before the break is noticed", 0],
  ["while waiting", 2],
]) {
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.drop(b);
  v.run(seconds);
  b.asleep = true;
  v.run(300);
  b.asleep = false;
  v.join(b);
  v.run(20);
  ok(v.states() === "idle idle" && a.phoneOpened === 0 && !asks(v).length, `a device that falls asleep ${when} rings nobody on waking (${v.states()})`);
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, , c] = v.players;
  talk(v);
  v.drop(c);
  v.run(1);
  c.calls.hangup();
  v.join(c);
  v.run(4);
  ok(c.calls.st === "idle", "a friend who hung up while away turns the group's own invitation down");
  a.calls.invite(c.id);
  ok(c.calls.st === "in", "but is rung when somebody adds them by hand");
}

const mute = (p, q) => {
  p.muted.add(q.id);
  p.calls.part(q.id);
};

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  mute(b, a);
  ok(b.calls.st === "idle", "muting the friend the call waits for ends it");
  v.join(a);
  v.join(b);
  v.run(10);
  ok(v.states() === "idle idle" && b.phoneOpened === 0, `and it stays ended for both (${v.states()})`);
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  mute(c, a);
  ok(c.calls.st === "back", "muting one of two friends keeps the call waiting for the other");
  for (const p of v.players) v.join(p);
  v.run(20);
  ok(c.calls.livePeers.has(b.id), `and it goes on with the other (${v.states()})`);
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  talk(v);
  mute(c, a);
  ok(c.calls.st === "live", "muting one friend in a group call keeps the call");
  v.restart();
  v.run(1);
  for (const p of v.players) v.join(p);
  v.run(20);
  ok(c.calls.livePeers.has(b.id) && a.calls.livePeers.has(b.id), `and it goes on after a restart (${v.states()})`);
}

for (const n of [4, 5, 6]) {
  const v = village(...["Aino", "Bert", "Cilla", "Daavid", "Eeva", "Frans"].slice(0, n));
  talk(v);
  v.restart();
  v.run(1);
  const [a, b, ...rest] = v.players;
  for (const p of rest) v.join(p);
  v.run(1);
  v.join(a);
  v.join(b);
  v.run(20);
  ok(
    v.players.every((p) => p.calls.livePeers.size === n - 1),
    `${n} friends, the two lowest numbers back last: one call, not two (${v.states()})`,
  );
}

const NAMES = ["Aino", "Bert", "Cilla", "Daavid", "Eeva", "Frans"];
const whole = (v) => v.players.every((p) => p.calls.livePeers.size === v.players.length - 1);
/** `back`: the second in which each player returns after a restart */
function comeBack(v, back, seconds = 30) {
  v.restart();
  for (let t = 0; t < seconds; t += 0.5) {
    v.players.forEach((p, i) => back[i] === t && v.join(p));
    v.run(0.5);
  }
}
const orders = (xs) => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((o) => [x, ...o])));

{
  const v = village(...NAMES);
  talk(v);
  const [a, b, c, d, e, f] = v.players;
  comeBack(v, [6, 6.5, 0, 1, 1, 7], 7.5);
  let split = false;
  for (let t = 0; t < 40 && !whole(v); t++) {
    v.run(0.5);
    split ||= a.calls.livePeers.has(b.id) && d.calls.livePeers.has(e.id) && !a.calls.livePeers.has(d.id);
  }
  ok(split && whole(v), `two halves of a call of six find each other (split ${split}, ${v.states()})`);
  ok(
    v.players.every((p) => !p.phoneOpened && !p.micClosed),
    "without a ring or a closed microphone",
  );
  ok(!v.log.some((m) => m[1] === "STRIKE"), "and the server has nothing to complain about");
  a.calls.hangup();
  v.run(5);
  ok(!a.calls.livePeers.size && [b, c, d, e, f].every((p) => p.calls.livePeers.size === 4), `hanging up afterwards is for good (${v.states()})`);
}

const flush = (p, but = () => false) => {
  const { held } = p;
  p.held = null;
  for (const m of held) if (!but(m)) p.calls.onMessage(m);
};
/** Aino with Bert and Cilla with Daavid, each waiting for the other two */
function twoHalves() {
  const v = village(...NAMES.slice(0, 4));
  talk(v);
  const holdBack = (p, mates) => {
    const { callable } = p.voice;
    p.voice.callable = (id) => mates.includes(id) && callable(id);
    return () => (p.voice.callable = callable);
  };
  const free = v.players.map((p, i) => holdBack(p, [[2], [1], [4], [3]][i]));
  comeBack(v, [1, 1, 1, 1], 12);
  return { v, meet: () => free.forEach((f) => f()) };
}

{
  const { v, meet } = twoHalves();
  const [, , c, d] = v.players;
  ok(v.states() === "live2 live1 live4 live3", `two halves (${v.states()})`);
  c.held = [];
  d.held = [];
  meet();
  v.run(3);
  flush(c, () => true);
  flush(d, () => true);
  v.run(20);
  ok(whole(v), `a lost knock is followed by another (${v.states()})`);
}

{
  const { v, meet } = twoHalves();
  const [a, , c, d] = v.players;
  for (const p of [c, d]) {
    const { send } = p.net.client;
    let lost = false;
    p.net.client.send = (m) => (m[1] === "accept" && !lost ? (lost = true) : send(m));
  }
  meet();
  v.run(25);
  ok(whole(v), `an answer the server never read is given again (${v.states()})`);
  ok(a.phoneOpened + c.phoneOpened === 0, "and nobody hears a ring");
}

{
  const { v, meet } = twoHalves();
  const [a, b, c] = v.players;
  c.held = [];
  const { send } = c.net.client;
  c.net.client.send = (m) => (m[1] === "accept" ? ((c.held = []), send(m)) : send(m));
  c.held = null;
  meet();
  for (let t = 0; t < 20 && !c.held?.some((m) => m[1] === "live"); t++) v.run(0.5);
  now += KEEP_MS;
  c.calls.keep.expire(now);
  c.net.client.send = send;
  flush(c);
  ok(c.calls.livePeers.has(a.id) && c.calls.livePeers.has(b.id), `going over near the end of the half minute still works (${v.states()})`);
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  talk(v);
  v.drop(c);
  v.run(1);
  const { send } = c.net.client;
  c.net.client.send = (m) => (m[1] === "accept" ? ((c.held = []), send(m)) : send(m));
  v.join(c);
  for (let t = 0; t < 20 && !c.held; t++) v.run(0.5);
  c.net.client.send = send;
  mute(c, a);
  flush(c);
  v.run(5);
  ok(c.calls.livePeers.has(b.id) && b.calls.livePeers.has(c.id), `muting the friend whose group is just being joined keeps the group (${v.states()})`);
}

{
  const { v, meet } = twoHalves();
  const [a, b, c, d] = v.players;
  for (const p of [c, d]) mute(p, a);
  b.voice.callable = () => false;
  v.players[0].voice.callable = (id) => a.voiceOn.has(id);
  v.run(4);
  ok(v.states() === "live2 live1 live4 live3", `the knock of a muted friend is not answered (${v.states()})`);
  meet();
  for (const p of [c, d]) p.muted.clear();
  v.run(20);
  ok(whole(v), `after unmuting it is (${v.states()})`);
}

{
  const { v, meet } = twoHalves();
  const [a, b, c] = v.players;
  const { send } = c.net.client;
  let first = 0;
  c.net.client.send = (m) => {
    if (m[1] === "accept" && !first) (first = m[2]), (c.held = []);
    return send(m);
  };
  meet();
  for (let t = 0; t < 30 && !first; t++) v.run(0.5);
  v.run(5.5);
  const { held } = c;
  c.held = [];
  c.calls.onMessage(["Z", "knock", first === a.id ? b.id : a.id]);
  c.held = [...held, ...c.held];
  flush(c);
  ok(c.calls.livePeers.has(a.id) && c.calls.livePeers.has(b.id), `a late answer still counts after another friend knocked (${v.states()})`);
  v.run(20);
  ok(whole(v), `and everybody ends up together (${v.states()})`);
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  talk(v);
  v.drop(c);
  v.run(1);
  for (const p of [a, b]) p.voiceOn.add(c.id);
  v.join(c, false);
  v.run(3);
  ok(c.calls.st === "back" && c.calls.answers === a.id, "a group asks before the player's voice is announced");
  mute(c, a);
  v.announce(c);
  v.run(10);
  ok(c.calls.livePeers.has(b.id), `muting that friend then leaves the way open for the others (${v.states()})`);
}

for (const who of [0, 1, 2, 3, 4, 5]) {
  const v = village(...NAMES);
  v.players[who].previous = true;
  talk(v);
  comeBack(v, [6, 6.5, 0, 1, 1, 7], 40);
  ok(whole(v), `the same six, player ${who + 1} with a game that knows nothing of halves (${v.states()})`);
}

{
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const bad = [];
  for (let k = 0; k < 300; k++) {
    const v = village(...NAMES);
    talk(v);
    const back = v.players.map(() => Math.round(rnd() * 24) / 2);
    comeBack(v, back, 40);
    if (!whole(v)) bad.push(`${back}: ${v.states()}`);
  }
  ok(!bad.length, `300 calls of six, back over twelve seconds: ${bad.length} stay apart ${bad.slice(0, 3).join(" | ")}`);
}

{
  const v = village(...NAMES.slice(0, 5));
  const [a, b, c, d, e] = v.players;
  a.calls.dial(b.id);
  b.calls.answer();
  v.run(12);
  c.calls.dial(d.id);
  d.calls.answer();
  v.run(12);
  a.net.client.send(["z", "invite", c.id, "u"]);
  c.net.client.send(["z", "accept", e.id]);
  v.run(5);
  ok(
    v.states() === "live2 live1 live4 live3 idle" && c.phoneOpened === 0,
    `friends who talk with each other are not drawn into a stranger's call (${v.states()})`,
  );
}

for (const n of [3, 4, 5]) {
  const bad = [];
  let runs = 0;
  for (const gap of [0.5, 2])
    for (const order of orders([...Array(n).keys()]))
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          if (i === j || (n === 5 && (order[0] + i + j) % 3)) continue;
          const v = village(...NAMES.slice(0, n));
          talk(v);
          mute(v.players[i], v.players[j]);
          const back = [];
          order.forEach((who, at) => (back[who] = 1 + at * gap));
          comeBack(v, back, 35);
          runs++;
          if (!whole(v)) bad.push(`${i + 1} muted ${j + 1}, order ${order.map((x) => x + 1)}: ${v.states()}`);
        }
  ok(!bad.length, `a call of ${n} with one mute comes back whole in every order (${bad.length} of ${runs} do not) ${bad.slice(0, 3).join(" | ")}`);
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  mute(a, b);
  a.muted.delete(b.id);
  a.calls.hangup();
  c.calls.hangup();
  v.join(a);
  v.join(b);
  v.run(12);
  ok(a.calls.st === "idle" && a.phoneOpened === 0, `muted and unmuted while reconnecting: their game does not ring by itself (${v.states()})`);
}

{
  const v = village("Aino", "Bert");
  const [a, b] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  a.muted.add(b.id);
  a.calls.part(0);
  ok(a.calls.st === "idle" && a.micClosed === 1, "muting a friend by name while they are away ends the wait");
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  talk(v);
  mute(c, a);
  b.calls.hangup();
  v.drop(a);
  v.run(1);
  ok(c.calls.st === "idle", `nobody waits for a friend who was muted before the break (${v.states()})`);
}

{
  const v = village("Aino", "Bert");
  const [a] = v.players;
  talk(v);
  v.restart();
  v.run(1);
  a.net.client.room = "levi-2";
  v.join(a);
  v.run(1);
  ok(a.calls.st === "idle", "landing in another room ends the call");
}

{
  const k = new CallKeep();
  k.lose(1, "Aino", 0);
  k.lose(3, "Cilla", 0);
  const all = () => true;
  ok(k.pick(2, new Set(), all, 100) === 0, "the second number leaves the first turn to the lowest");
  ok(k.pick(2, new Set(), all, 100 + TURN_MS) === 3, "then takes over, and asks one who still waits first");
  ok(k.pick(2, new Set(), all, 200 + TURN_MS) === 0, "a new try waits a moment");
  ok(k.pick(2, new Set(), all, 100 + TURN_MS + RETRY_MS) === 1, "the next try goes to the one not asked yet");
  ok(!k.expects(1, "Aino", KEEP_MS) && k.expects(1, "Aino", KEEP_MS - 1), "after half a minute nobody is expected any more");
  k.expire(KEEP_MS);
  ok(!k.waiting, "and the call has nobody to wait for");
}

{
  const v = village("Aino", "Bert", "Cilla");
  const [a, b, c] = v.players;
  const box = { innerHTML: "", childElementCount: 1, times: [], querySelector: () => null };
  box.querySelectorAll = (q) =>
    q === ".ago"
      ? (box.times = box.innerHTML
          .split('class="ago"')
          .slice(1)
          .map(() => ({ textContent: "" })))
      : [];
  const opens = (opened = true) => b.phone.calls(box, opened);
  const rows = () =>
    [...box.innerHTML.matchAll(/data-call="(\d+)" (disabled)?>.*?<b>(.*?)<\/b>(?:<small.*?>(.*?) ·.*?<\/small>)?<\/span><span class="m">(.*?)</g)].map((m) =>
      m.slice(1).join("|"),
    );
  const giveUp = (p) => {
    p.calls.dial(b.id);
    v.run(2);
    p.calls.hangup();
    v.run(31);
  };
  b.voiceOn.add(1).add(3);
  ok(!opens() && rows().join() === "1||Aino||Call,3||Cilla||Call", "nobody has called: a plain list");
  giveUp(c);
  ok(!opens(false), "a refresh of the open list does not move it");
  ok(
    opens() && rows().join() === "3||Cilla|Missed call|Call back,1||Aino||Call",
    "the missed caller comes first, with a way to call back, and the list opens at it",
  );
  ok(!opens(), "it is news only once");
  now += 150_000;
  opens(false);
  ok(box.times[0].textContent === "3 min", "it says how long ago");
  giveUp(c);
  giveUp(a);
  ok(
    opens() && rows().join() === "1||Aino|Missed call|Call back,3||Cilla|2 missed calls|Call back",
    "the newest caller is first, and calls of one friend are counted",
  );
  b.voice.settings.on = false;
  opens();
  ok(rows().join() === "1|disabled|Aino|Missed call|,3|disabled|Cilla|2 missed calls|", "with voice chat off the list still says who called");
  b.voice.settings.on = true;
  b.net.remotes.map.delete(3);
  opens();
  ok(rows()[1] === "0|disabled|Cilla|2 missed calls|Not here now", "a caller who left is still named");
  b.net.remotes.map.set(7, { id: 7, nick: "Cilla" });
  b.voiceOn.add(7);
  opens();
  ok(rows()[1] === "7||Cilla|2 missed calls|Call back", "a caller who came back under a new number can be called");
  b.muted.add(3);
  opens();
  ok(!rows().some((r) => r.includes("Cilla|2")), "a muted player's missed calls are not shown");
  b.calls.dial(a.id);
  opens();
  ok(
    rows().some((r) => r.includes("Aino|Missed call")),
    "a call back that nobody has answered yet leaves the missed call listed",
  );
  a.calls.answer();
  opens();
  ok(b.calls.st === "live" && !box.innerHTML.includes("Aino</b><small"), "it is settled once they talk");
  b.muted.clear();
  b.net.remotes.map.delete(7);
  b.net.remotes.map.set(3, { id: 3, nick: "Cilla" });
  opens();
  const listed = box.innerHTML.includes("Cilla</b><small");
  v.run(12);
  a.calls.invite(c.id);
  c.calls.answer();
  opens();
  ok(listed && b.calls.livePeers.has(3) && !box.innerHTML.includes("vc-miss"), "and by a friend who joins the group call");
}

{
  onKey.length = 0;
  const v = village("Aino", "Bertta");
  const [a, b] = v.players;
  const press = (code, button) => onKey[1]({ code, target: { closest: () => button ?? null }, preventDefault() {}, stopPropagation() {} });
  let closed = 0;
  b.phone.close = () => closed++;
  v.join(a);
  v.join(b);
  a.calls.dial(b.id);
  ok(b.calls.st === "in", "the phone rings");
  press("Enter", { click: () => b.calls.hangup() });
  ok(b.calls.st === "idle" && a.calls.st === "idle", "Enter on Decline declines the call, it does not answer it");
  v.run(12);
  a.calls.dial(b.id);
  press("Escape");
  ok(closed === 1 && b.calls.st === "in", "Esc puts the phone away and the call rings on");
  press("Enter");
  ok(b.calls.st === "live", "Enter with no button chosen answers");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
