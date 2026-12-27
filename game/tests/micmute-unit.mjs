import { build } from "./helpers/build.mjs";
import { fileURLToPath } from "node:url";
import { ctx2d, installBrowserStubs, memStorage } from "./helpers/browser.mjs";

installBrowserStubs({ storage: memStorage() });

const element = () => {
  const names = new Set();
  const parts = new Map();
  const el = {
    style: {},
    dataset: {},
    textContent: "",
    innerHTML: "",
    className: "",
    parentElement: null,
    offsetParent: null,
    childElementCount: 0,
    attrs: {},
    on: {},
    append() {},
    remove() {},
    pause() {},
    play: async () => {},
    contains: () => false,
    closest: () => null,
    setAttribute: (k, v) => (el.attrs[k] = v),
    removeAttribute: (k) => delete el.attrs[k],
    addEventListener: (type, run) => (el.on[type] = run),
    querySelector: (q) => (parts.has(q) || parts.set(q, element()), parts.get(q)),
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0 }),
    getContext: () => ctx2d(),
    classList: {
      add: (n) => names.add(n),
      remove: (n) => names.delete(n),
      contains: (n) => names.has(n),
      toggle: (n, on = !names.has(n)) => (on ? names.add(n) : names.delete(n)),
    },
  };
  made.push(el);
  return el;
};
let made = [];
let listeners = {};
document.createElement = element;
document.head = element();
document.body = element();
document.documentElement = element();
document.addEventListener = (type, run) => (listeners[type] ??= []).push(run);
globalThis.addEventListener = document.addEventListener;
globalThis.setInterval = () => 0;
let now = 100_000;
performance.now = () => now;
Date.now = () => now;

const tracks = [];
let prompt = null;
let stuckLinks = false;
const stream = () => {
  const track = { kind: "audio", enabled: true, readyState: "live", stop: () => (track.readyState = "ended") };
  tracks.push(track);
  return { getTracks: () => [track], getAudioTracks: () => [track] };
};
Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: "node", maxTouchPoints: 0, mediaDevices: { getUserMedia: async () => (await prompt, stream()), enumerateDevices: async () => [] } },
  configurable: true,
});
globalThis.RTCRtpReceiver = {};
globalThis.RTCPeerConnection = class {
  signalingState = "stable";
  iceGatheringState = "complete";
  connectionState = "connected";
  localDescription = { sdp: "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=candidate:1 1 udp 1 1.2.3.4 5 typ relay\r\n" };
  addTransceiver() {
    const sender = { track: null, replaceTrack: async (t) => void (stuckLinks || (sender.track = t)) };
    return { sender, receiver: { track: { kind: "audio" } }, setCodecPreferences() {} };
  }
  setLocalDescription = async () => {};
  addEventListener() {}
  setConfiguration() {}
  close() {}
};

const out = await build({
  stdin: {
    contents: `export { VoiceSystem } from "./src/voice/index.ts"; export { runFrameTasks } from "./src/render/frameTasks.ts"; export { audio } from "./src/audio"; export { PlayerGive } from "./src/social/players.ts"; export { ActionKeys, debugAction, promptFor } from "./src/player/actions.ts";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "error",
  loader: { ".css": "text", ".png": "dataurl", ".bin": "dataurl", ".json": "json" },
  define: { "import.meta.env.DEV": "false" },
});
const { VoiceSystem, runFrameTasks, audio, PlayerGive, ActionKeys, debugAction, promptFor } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);
audio.start = () => {};

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const ME = 1;
const NEAR = 2;
const PARTNER = 3;
const THIRD = 4;
const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

let last = null;
async function player({ mode = "ptt", meetOpen = false, ownMic = true } = {}) {
  if (last) last.active = false;
  listeners = {};
  made = [];
  localStorage.setItem("levi.voice", JSON.stringify({ on: true, off: false, mode, meetOpen }));
  const remotes = new Map([NEAR, PARTNER, THIRD].map((id) => [id, { id, nick: `P${id}`, cur: { x: id === NEAR ? 2 : 900, y: 0, z: 0, interior: undefined } }]));
  const p = { active: true, state: { player: { x: 0, y: 0, z: 0, yaw: 0, mode: "walk" }, interior: null }, sent: [] };
  last = p;
  const client = { room: "levi", links: 0, isOnline: true, send: (m) => p.sent.push(m) };
  const net = {
    client,
    selfId: ME,
    serverFx: 64,
    remotes: { map: remotes, list: [...remotes.values()] },
    mutes: { names: [] },
    onMute() {},
    isMuted: () => false,
    isMutedAs: () => false,
    setMuted() {},
  };
  const v = new VoiceSystem({
    net,
    getState: () => p.state,
    active: () => p.active,
    doorOf: () => null,
    camera: {},
    interiorTag: () => null,
    profileId: () => "me",
    phone: () => ({ isOpen: true, deadReason: null, open() {}, close() {} }),
  });
  v.icons.update = () => {};
  v.simulateMicLevel(0.2);
  p.v = v;
  const chip = made.find((el) => el.className === "vc-chip");
  p.client = client;
  p.chip = chip;
  p.lies = 0;
  p.hears = (id) => {
    const t = v.peers.get(id)?.tx?.sender.track;
    return !!t && t.enabled && t.readyState === "live";
  };
  p.heardBy = () => [NEAR, PARTNER, THIRD].filter(p.hears).join();
  p.says = () => {
    const call = v.calls.going ? v.calls.info.querySelector(".st").textContent.includes("you are muted") : null;
    return `${v.calls.st}${call ? " muted" : ""}, chip${chip.classList.contains("muted") || chip.querySelector("span").textContent.startsWith("Room mic muted") ? " muted" : ""}`;
  };
  p.run = async (seconds = 1) => {
    for (let t = 0; t < seconds * 1000; t += 40) {
      now += 40;
      runFrameTasks(now);
      if (Math.floor(now / 500) !== Math.floor((now - 40) / 500)) v.calls.tick();
      await settle();
      for (const [id, q] of v.peers) if (!q.connected) q.pc.onconnectionstatechange(), (q.connected = v.peers.has(id));
      if (v.micMuted && p.heardBy()) p.lies++;
    }
  };
  p.meet = () => {
    for (const id of [NEAR, PARTNER, THIRD]) v.onMessage(["A", id, 1, 1, 0]);
    v.onMessage(["I", 1, [{ urls: "turn:x" }], 600]);
  };
  p.key = (code, type = "keydown", repeat = false) => {
    const e = { code, isTrusted: true, repeat, target: null, preventDefault() {}, stopPropagation() {} };
    for (const run of listeners[type] ?? []) run(e);
  };
  p.call = async () => {
    v.calls.dial(PARTNER);
    v.onMessage(["Z", "accept", PARTNER]);
    await p.run(1.5);
  };
  p.hangup = async () => {
    v.onMessage(["Z", "hangup", PARTNER]);
    await p.run(1.5);
  };
  p.room = async (on) => {
    p.state.interior = on ? { id: "meetroom", x: 0, z: 0, yaw: 0 } : null;
    remotes.get(NEAR).cur.interior = on ? "meetroom" : undefined;
    await p.run(1);
  };
  await p.run(2);
  p.meet();
  if (mode === "open" && ownMic) v.tryTalk();
  await p.run(3);
  return p;
}
const M = (p) => p.key("KeyM");
const T = (p) => (p.key("KeyT"), p.key("KeyT", "keyup"));

const is = (p, heard, says, m) => {
  const h = p.heardBy();
  const t = p.says();
  ok(h === heard && t === says && !p.lies, `${m} (heard by "${h}", shows "${t}"${p.lies ? `, heard while muted ${p.lies} times` : ""})`);
};
const BOTH = `${NEAR},${PARTNER}`;

{
  const p = await player({ mode: "open" });
  is(p, `${NEAR}`, "idle, chip", "open mic: heard by a player nearby");
  await p.call();
  is(p, BOTH, "live, chip", "open mic in a call: heard by both");
  M(p);
  ok(!p.heardBy(), "Mute on the call screen silences the microphone at once, before the next frame");
  await p.run();
  is(p, "", "live muted, chip muted", "muted on the call screen: nobody hears, nearby neither");
  p.v.onMessage(["Z", "join", THIRD]);
  await p.run(2);
  ok(p.v.peers.has(THIRD), "a third player joined the call and has a link");
  is(p, "", "live muted, chip muted", "a player who joins the call hears nothing");
  p.v.drop(NEAR, false);
  await p.run(2);
  ok(p.v.peers.has(NEAR), "the link to the player nearby was made again");
  is(p, "", "live muted, chip muted", "a new link made while muted carries nothing");
  p.v.setDevice("other");
  await p.run();
  is(p, "", "live muted, chip muted", "another microphone chosen while muted stays silent");
  ok(tracks.at(-1).readyState === "live" && !tracks.at(-1).enabled, "the new microphone is switched off itself");
  M(p);
  await p.run();
  is(p, `${BOTH},${THIRD}`, "live, chip", "Unmute brings the open mic back for everybody");
}
{
  const p = await player({ mode: "open" });
  await p.call();
  M(p);
  await p.hangup();
  is(p, "", "idle, chip muted", "the call ends while muted: the open mic does not come back by itself");
  await p.call();
  is(p, "", "live muted, chip muted", "a call that starts while muted: silent, and the call screen says so");
  M(p);
  await p.run();
  is(p, BOTH, "live, chip", "Unmute on the call screen opens it for both");
  T(p);
  ok(p.says().startsWith("live muted"), "T mutes the call too, and the call screen says so at once");
  await p.run();
  is(p, "", "live muted, chip muted", "nobody hears after T");
  T(p);
  await p.hangup();
  is(p, `${NEAR}`, "idle, chip", "unmuted with T before the call ended: open mic as chosen");
}
{
  const p = await player();
  await p.call();
  is(p, `${PARTNER}`, "live, chip", "push to talk in a call: only the call hears");
  p.key("KeyT");
  await p.run();
  is(p, BOTH, "live, chip", "holding T: both hear");
  p.key("KeyT", "keyup");
  M(p);
  p.key("KeyT");
  await p.run();
  is(p, "", "live muted, chip muted", "muted on the call and holding T: nobody hears");
  await p.hangup();
  p.key("KeyT", "keydown", true);
  await p.run();
  is(p, "", "idle, chip", "the call ends with T still held: nothing goes out until T is pressed again");
  p.key("KeyT", "keyup");
  p.key("KeyT");
  await p.run();
  is(p, `${NEAR}`, "idle, chip", "after the call, push to talk works as before");
  p.key("KeyT", "keyup");
  await p.call();
  is(p, `${PARTNER}`, "live, chip", "the next call starts unmuted");
  M(p);
  await p.run();
  ok(p.v.talkPill === "unmute", "touch: the Talk button says Unmute while the call is muted");
  p.v.setTalking(true);
  p.v.setTalking(false);
  await p.run();
  is(p, `${PARTNER}`, "live, chip", "touch: it unmutes, and the player nearby hears nothing");
}
for (const mode of ["open", "ptt"]) {
  const p = await player({ mode });
  await p.call();
  M(p);
  p.client.links++;
  await p.run(2);
  is(p, "", `back muted, chip muted`, `${mode}: the connection breaks while muted`);
  p.meet();
  await p.run(3);
  p.v.onMessage(["Z", "live", PARTNER]);
  await p.run(3);
  ok(p.v.peers.has(PARTNER), `${mode}: the call has a link again`);
  is(p, "", `live muted, chip muted`, `${mode}: the call comes back muted`);
  M(p);
  await p.run();
  is(p, mode === "open" ? BOTH : `${PARTNER}`, "live, chip", `${mode}: Unmute after a reconnect brings back what was chosen`);
}
{
  const p = await player({ meetOpen: true });
  await p.room(true);
  await p.call();
  is(p, BOTH, "live, chip", "push to talk, the room's open mic and a call: both hear");
  T(p);
  await p.run();
  is(p, "", "live muted, chip muted", "T mutes the room and the call");
  await p.room(false);
  is(p, "", "live muted, chip muted", "leaving the room while muted: the call stays muted");
  await p.room(true);
  await p.hangup();
  is(p, "", "idle, chip muted", "the call ends while muted in the room: the room mic stays muted");
  T(p);
  await p.run();
  is(p, `${NEAR}`, "idle, chip", "T opens the room mic again");
}
{
  const p = await player({ mode: "open", meetOpen: true });
  T(p);
  await p.room(true);
  is(p, "", "idle, chip muted", "open mic muted outside: the room mic starts muted");
  T(p);
  await p.room(false);
  is(p, `${NEAR}`, "idle, chip", "unmuted in the room: open mic outside too");
}
{
  const p = await player({ mode: "open" });
  T(p);
  for (const hidden of [true, false]) {
    document.hidden = hidden;
    for (const run of listeners.visibilitychange) run();
    await p.run();
  }
  ok(p.v.isTalker, "the microphone is open again after the page was hidden");
  is(p, "", "idle, chip muted", "it comes back muted");
}
{
  const p = await player({ mode: "open", ownMic: false });
  await p.call();
  M(p);
  await p.hangup();
  ok(!p.v.isTalker, "a microphone opened for a call closes with it");
  await p.call();
  is(p, "", "live muted, chip muted", "the next call starts muted too");
  await p.hangup();
  T(p);
  await p.run();
  is(p, `${NEAR}`, "idle, chip", "T with the microphone closed opens it, not muted");
}
for (const other of ["listen", "ptt"]) {
  const p = await player({ mode: "open" });
  T(p);
  await p.run();
  await p.v.setMode(other);
  await p.run();
  is(p, "", "idle, chip", `open mic muted, then ${other}: silent`);
  await p.v.setMode("open");
  await p.run(3);
  is(p, "", "idle, chip muted", `back from ${other}: the open mic is still muted`);
}
{
  const p = await player({ mode: "open" });
  T(p);
  await p.v.setMode("ptt");
  await p.run();
  await p.call();
  M(p);
  await p.hangup();
  await p.v.setMode("open");
  await p.run(3);
  is(p, "", "idle, chip muted", "open mic muted, a push-to-talk call muted too, back to open mic: still muted");
  await p.v.setMode("ptt");
  await p.run();
  await p.call();
  is(p, `${PARTNER}`, "live, chip", "push to talk in between: the call hears");
  await p.v.setMode("open");
  ok(!p.heardBy() && p.says().startsWith("live muted"), "back to the muted open mic in the call: silent, and the call screen says so at once");
}
{
  const p = await player({ meetOpen: true });
  await p.room(true);
  T(p);
  await p.run();
  for (const mode of ["listen", "ptt"]) {
    await p.v.setMode(mode);
    await p.run(3);
    ok(!p.heardBy(), `the room mic muted, then ${mode}: silent`);
  }
  T(p);
  await p.run(3);
  is(p, `${NEAR}`, "idle, chip", "T opens the room mic again");
}
{
  const p = await player({ mode: "open" });
  T(p);
  let allow;
  prompt = new Promise((done) => (allow = done));
  p.v.setDevice("slow");
  T(p);
  allow();
  prompt = null;
  await p.run();
  is(p, "", "idle, chip muted", "T while the browser still opens the microphone does not unmute it unseen");
}
{
  let allow;
  prompt = new Promise((done) => (allow = done));
  const p = await player();
  await p.call();
  M(p);
  await p.run();
  allow();
  await p.run();
  ok(p.v.isTalker, "the player allows the microphone after muting");
  is(p, "", "live muted, chip muted", "it opens muted");
  prompt = null;
  M(p);
  await p.run();
  is(p, `${PARTNER}`, "live, chip", "Unmute opens it for the call");
  stuckLinks = true;
  M(p);
  await p.run();
  is(p, "", "live muted, chip muted", "a link that never lets go of the microphone carries no sound while muted");
  stuckLinks = false;
  p.v.ui.live(true, false);
  p.chip.on.click({ preventDefault() {}, stopPropagation() {} });
  await p.run();
  is(p, `${PARTNER}`, "live, chip", "a click on the muted sign unmutes a push-to-talk call");
}
{
  const p = await player({ mode: "open" });
  const { net } = p.v;
  const muted = new Set();
  net.setMuted = (id) => muted.add(id);
  net.isMuted = (id) => muted.has(id);
  net.listenQuest = () => {};
  net.sendQuest = () => true;
  Object.assign(p.state, { time: 0, stats: { money: 0 }, carry: { hand: { item: "beer", sips: 3, total: 5 }, cigs: 0 } });
  net.remotes.map.get(NEAR).cur = { x: 0, y: 0, z: -2, mode: "walk" };
  let wheel = null;
  const giving = new PlayerGive({ net, getState: () => p.state, toast() {}, commands: [], choice: { open: (w) => (wheel = w) } });
  const keys = new ActionKeys([]);
  const shows = (seconds = 0.5) => {
    let text = "";
    for (let t = 0; t < seconds; t += 0.05) {
      now += 50;
      giving.update();
      keys.tick(p.state);
      text = promptFor("E", p.state);
    }
    return text;
  };
  const tap = () => {
    const { runs } = debugAction(p.state);
    keys.press("E", p.state);
    keys.release("E", p.state);
    const { ran, runs: after } = debugAction(p.state);
    return after > runs ? ran : null;
  };
  const holdOut = () => {
    shows();
    const ran = tap();
    wheel.onPick(wheel.choices[0]);
    return ran === "social:give" && !!giving.give.out;
  };
  ok(holdOut(), "E holds a drink out to a friend nearby whose voice is on");
  ok(shows() === "" && tap() === null && !muted.size, "a second tap of E does not mute them");
  shows(20);
  ok(!giving.give.out && holdOut(), "nobody took it, and it is held out again");
  p.state.player.z = -0.7;
  ok(shows(4) === "" && tap() === null && !muted.size, "nor does a tap after a step closer, while it is still held out");
  giving.give.receive(NEAR, "P2", "join", "give", [ME, giving.give.out.oid]);
  ok(!giving.give.out && !p.state.carry.hand, "the friend takes it");
  ok(shows(0.3) === "" && tap() === null && !muted.size, "nor does a tap just as they take it");
  shows(20);
  p.state.player.z = 0;
  ok(shows(3) === `<b>E</b>: Mute P${NEAR}`, "muting is on offer again once that is over");
  ok(tap() === "voice-mute" && muted.has(NEAR), "and works");
}
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
