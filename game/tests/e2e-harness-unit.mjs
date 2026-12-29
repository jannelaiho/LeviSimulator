import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = new URL("..", import.meta.url).pathname;
const lib = new URL("e2e/lib.mjs", import.meta.url).href;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "levi-harness-"));
const fake = (name, body, nodeArgs = [], env = {}) => {
  const file = path.join(dir, `${name}.mjs`);
  fs.writeFileSync(file, `import { check, exception, finish, skip } from ${JSON.stringify(lib)};\n${body}\n`);
  const r = spawnSync(process.execPath, [...nodeArgs, file], { encoding: "utf8", timeout: 30000, env: { ...process.env, E2E_OUT: dir, ...env } });
  return { rc: r.status, lines: `${r.stdout}${r.stderr}`.split("\n") };
};
const has = (r, re) => r.lines.some((l) => re.test(l));

const pass = fake("pass", `check(true, "fine");\nawait finish();`);
ok(pass.rc === 0 && has(pass, /^ALL OK$/), `a test whose checks hold exits 0 with ALL OK (rc ${pass.rc})`);

const q = fake(
  "query",
  `import { debugQuery, neutralQuery } from ${JSON.stringify(lib)};
for (const x of ["date=2027-02-20T12:00", "&date=2027-02-20T12:00", "?date=2027-02-20T12:00"]) console.log("Q", debugQuery(x), "|", neutralQuery(debugQuery(x)));
console.log("Q", debugQuery(""), "|", neutralQuery(""));`,
);
ok(
  has(q, /^Q &date=2027-02-20T12:00 \| &wx=calm$/) && !has(q, /date.*season=off/) && has(q, /^Q {2}\| &season=off&wx=calm$/),
  "a date= in a boot query, with or without its leading & or ?, keeps the season on",
);

const start = fake(
  "start",
  `import { EventEmitter } from "node:events";
import { tellingPageErrors } from ${JSON.stringify(lib)};
const page = new EventEmitter();
await tellingPageErrors(async function boot(p) {
  p.emit("pageerror", new Error("feature order: cycle a → b → a"));
  p.emit("console", { type: () => "error", text: () => "WebSocket closed" });
  throw new Error("click timed out");
})(page).catch((e) => console.log("THREW", e.message, page.listenerCount("pageerror")));`,
);
ok(
  has(start, /^boot failed; errors on the page:$/) && has(start, /cycle a → b → a/) && has(start, /WebSocket closed/),
  "a start that fails prints the page's errors",
);
ok(has(start, /^THREW click timed out 0$/), "and still fails with its own error, without leaving a listener on the page");

const views = fake(
  "views",
  `import { canvasShot } from ${JSON.stringify(lib)};
const vec = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); }, clone() { return Object.assign(vec(), { x: this.x, y: this.y, z: this.z }); }, copy(o) { this.set(o.x, o.y, o.z); }, distanceTo(o) { return Math.hypot(this.x - o.x, this.y - o.y, this.z - o.z); } });
class Camera { fov = 65; position = vec(); copy() { return this; } lookAt() {} updateProjectionMatrix() {} updateMatrixWorld() {} }
const driveCamera = () => false;
const L = { camera: new Camera(), drive: { camera: driveCamera }, rig: { update() {} }, scene: {}, state: { player: { x: 0, y: 0, z: 0 } }, world: { heightAt: () => 0, update() {}, cullTerrain() {} } };
let asked = 0;
let frames = 0;
globalThis.window = { __levi: L, __gfx: { render() {}, renderer: { domElement: { toDataURL: () => "data:image/jpeg;base64,AA==" } } } };
window.__seed = { standsStill: () => true, run: async () => { if (++asked % 3 === 0) { frames++; L.drive.camera(); } } };
const page = { evaluate: async (script) => eval(script) };
await canvasShot(page, "capped", { offset: [1, 2, 3], when: () => frames === 1 });
console.log("V", asked, frames, L.drive.camera === driveCamera, L.camera.fov);
window.__seed.run = async () => {};
await canvasShot(page, "stuck", { offset: [1, 2, 3] }).catch((e) => console.log("V", e.message));`,
);
ok(has(views, /^V 3 1 true 65$/), "a picture from a view of its own waits out skipped frames, catches the first frame's moment and gives the camera back");
ok(has(views, /^V canvasShot "stuck": the game drew no frame from this view/), "and says so when the game draws none, instead of hanging");

const film = fake(
  "film",
  `import { canvasFilm } from ${JSON.stringify(lib)};
let drawn = 0;
const L = { simClock: { ticks: 0, dt: 0.05 }, camera: { position: { x: 0, y: 0, z: 0 }, copy() { return this; }, updateProjectionMatrix() {}, updateMatrixWorld() {} }, scene: {}, state: { player: { x: 0, y: 0, z: 0 } }, world: { heightAt: () => 0, update() {}, cullTerrain() {} } };
L.camera.constructor = class { copy() { return L.camera; } };
globalThis.window = { __e2eDraw: 0, __levi: L, __gfx: { render() { drawn++; const t = Date.now(); while (Date.now() - t < 150); }, renderer: { domElement: { toDataURL: () => "data:image/jpeg;base64," + (window.__e2eDraw ? "AA==" : "") } } } };
const page = { evaluate: async (f, a) => (typeof f === "string" ? eval(f) : f(a)), waitForFunction: async (f, a) => { while (!f(a)) L.simClock.ticks++; return { jsonValue: async () => true }; } };
const files = await canvasFilm(page, "walk", { everyMs: 100, seconds: 0.3 });
console.log("F", files.length, drawn, files.every((f) => f.endsWith("s.jpg")), new Set(files).size);
console.log("F", L.simClock.ticks);
await canvasFilm(page, { everyMs: 100, seconds: 1 }).catch((e) => console.log("F", e.message));
await canvasFilm(page, "walk", { seconds: 1 }).catch((e) => console.log("F", e.message));
await canvasFilm(page, "walk", { everyMs: 100, seconds: 1, when: () => true }).catch((e) => console.log("F", e.message));`,
);
ok(has(film, /^F 6$/), "and lets the sim run between them");
ok(has(film, /^F 4 4 true 4$/), "a film from the canvas draws every picture itself, however slowly, and names each apart");
ok(
  has(film, /^F canvasFilm "walk": `everyMs`/) && has(film, /^F canvasFilm "walk": no such option as when/) && has(film, /^F canvasFilm: the second argument/),
  "and refuses no pace or an option it does not take",
);

const assert = fake("assert", `check(false, "wrong");\nawait finish();`);
ok(assert.rc === 1 && has(assert, /^FAIL wrong$/) && has(assert, /^SOME FAILED$/), `a failed check exits 1 (rc ${assert.rc})`);

const thrown = fake("throw", `check(true, "before");\nthrow new Error("boom");`);
ok(thrown.rc === 1, `an uncaught throw exits non-zero (rc ${thrown.rc})`);
ok(has(thrown, /^FAIL exception: Error: boom$/), "an uncaught throw prints a FAIL line naming the error");
ok(has(thrown, /at .*throw\.mjs:\d+/), "an uncaught throw prints its stack");
ok(!has(thrown, /^ALL OK$/) && has(thrown, /^SOME FAILED$/), "an uncaught throw never ends with ALL OK");

const awaited = fake("await", `check(true, "before");\nawait new Promise((_, no) => setTimeout(() => no(new Error("late")), 10));`);
ok(awaited.rc === 1 && has(awaited, /^FAIL exception: Error: late$/), `a rejected top-level await fails (rc ${awaited.rc})`);

const floating = fake(
  "reject",
  `check(true, "before");\nPromise.reject(new Error("nobody waits"));\nawait new Promise((r) => setTimeout(r, 200));\nawait finish();`,
);
ok(floating.rc === 1 && has(floating, /^FAIL exception: Error: nobody waits$/), `an unhandled rejection fails (rc ${floating.rc})`);
ok(!has(floating, /^ALL OK$/), "an unhandled rejection never ends with ALL OK");

const wrapped = fake(
  "wrapped",
  `try {\n  check(true, "before");\n  throw new Error("inside");\n} catch (e) {\n  await exception(e);\n} finally {\n  await finish();\n}`,
);
ok(
  wrapped.rc === 1 && has(wrapped, /^FAIL exception: Error: inside$/) && has(wrapped, /^SOME FAILED$/),
  `try / catch exception / finally finish fails (rc ${wrapped.rc})`,
);

const skipped = fake("skip", `await skip(undefined, "no GPU here");`);
ok(skipped.rc === 0 && has(skipped, /^SKIP no GPU here$/) && !has(skipped, /^ALL OK$/), `a skip exits 0 with a SKIP line and no ALL OK (rc ${skipped.rc})`);

const held = fake(
  "held",
  `import { suppressDraws } from ${JSON.stringify(lib)};
globalThis.window = globalThis;
await suppressDraws({ addInitScript: (script) => script() });
let draws = 0;
const scene = { traverse() {} };
window.__gfx = { render: () => draws++ };
const drawnIn = (frames) => {
  draws = 0;
  for (let i = 0; i < frames; i++) window.__gfx.render(scene, {}, true);
  return draws;
};
console.log("DRAWN before the game", drawnIn(3));
const camera = { wantShot: false, sceneCap: null };
window.__levi = { phone: { camera } };
console.log("DRAWN idle", drawnIn(3));
window.__e2eDraw = 2;
console.log("DRAWN asked", drawnIn(5), window.__e2eDraw);
camera.wantShot = true;
console.log("DRAWN camera", drawnIn(1), window.__e2eDraw);
camera.wantShot = false;
camera.sceneCap = "";
console.log("DRAWN offered", drawnIn(1), window.__e2eDraw);
camera.sceneCap = null;
console.log("DRAWN after", drawnIn(3));
window.__levi = { phone: { wantShot: true } };
console.log("DRAWN camera of an old build", drawnIn(1));
window.__levi = { phone: { wantShot: false } };
console.log("DRAWN old build", drawnIn(3));`,
  [],
  { E2E_RENDER: "software" },
);
ok(
  has(held, /^DRAWN before the game 0$/) &&
    has(held, /^DRAWN idle 0$/) &&
    has(held, /^DRAWN asked 2 0$/) &&
    has(held, /^DRAWN after 0$/) &&
    has(held, /^DRAWN old build 0$/),
  "held draws draw only the frames asked for",
);
ok(
  has(held, /^DRAWN camera 1 0$/) && has(held, /^DRAWN offered 1 0$/) && has(held, /^DRAWN camera of an old build 1$/),
  "and the frame that a phone photo is read from",
);

const seeded = fake(
  "standing",
  `import { standing, until } from ${JSON.stringify(lib)};
let looks = 0;
const page = { evaluate: async (fn) => fn(), waitForFunction: async () => ({ jsonValue: async () => "polled by the page" }) };
console.log("U", await until(page, () => 1));
console.log("N", await until(page, (n) => n, 7, 100));
await until(page, () => 1, 60000).catch((e) => console.log("W", e.message));
standing.add(page);
console.log("S", await until(page, () => ++looks > 2 && "seen", null, 2000), looks);
await until(page, () => false, null, 50).catch((e) => console.log("T", e.message));`,
  [],
  { E2E_SLACK: "1" },
);
ok(has(seeded, /^U polled by the page$/), "a wait in a page without a seed is left to the page");
ok(has(seeded, /^N polled by the page$/), "a number is an argument when a timeout follows it");
ok(
  has(seeded, /^W until: 60000 is passed as the argument.*until\(page, fn, null, 60000\)/),
  "a number with no timeout after it throws, since it is most likely the timeout",
);
ok(has(seeded, /^S seen 3$/), "a wait in a standing seeded page looks again until the condition is true");
ok(has(seeded, /^T until: .*untilSeeded/), "and one that never comes true throws, naming untilSeeded");

const still = fake(
  "still",
  `import { simWait, untilSim } from ${JSON.stringify(lib)};
let stands = true;
globalThis.window = { __seed: { standsStill: () => stands }, __levi: { simClock: { ticks: 0, dt: 0.1 } } };
const page = { evaluate: async (fn, arg) => fn(arg), waitForFunction: async (fn, arg) => { window.__levi.simClock.ticks = arg; return { jsonValue: async () => true }; } };
await simWait(page, 1).catch((e) => console.log("S", e.message));
await untilSim(page, () => true, null, 1).catch((e) => console.log("U", e.message));
stands = false;
console.log("R", await simWait(page, 1));`,
  [],
  { E2E_SLACK: "1" },
);
ok(has(still, /^S simWait: .*__seed\.run/) && has(still, /^U untilSim: .*__seed\.run/), "a sim-time wait on a seeded page that stands still throws at once");
ok(has(still, /^R true$/), "and waits as usual while the page runs frames");

const framed = fake(
  "framed",
  `import { shot, standing, worldTo } from ${JSON.stringify(lib)};
let frames = 0, asked = 0;
globalThis.window = {
  __e2eDraw: 0,
  __seed: { run: async (n) => { frames += n; asked = window.__e2eDraw || asked; window.__e2eDraw = 0; window.__levi.state.time += window.__leviClock.debugOffsetMs && 700 - window.__levi.state.time; } },
  __levi: { state: { time: 100, clockShared: true } },
  __leviNet: { client: { status: "online" } },
  __leviClock: { debugOffsetMs: 0, timeScale: 0.5, shared: true },
};
globalThis.document = { getElementById: () => null };
const page = { evaluate: async (fn, arg) => fn(arg), screenshot: async () => "picture" };
standing.add(page);
console.log("P", await shot(page, "standing"), frames, asked);
console.log("W", await worldTo(page, 700), frames);`,
  [],
  { E2E_SLACK: "1" },
);
ok(has(framed, /^P picture 2 2$/), "a screenshot of a standing seeded page asks for a draw and runs the frames for it");
ok(has(framed, /^W true 4$/), "and worldTo runs frames there, so that the game reads the new time");

const midnight = fake(
  "midnight",
  `import { beforeMidnight } from ${JSON.stringify(lib)};
const state = { time: 100, clockShared: false };
globalThis.window = { __levi: { state }, __leviNet: { client: { status: "idle" } }, __leviClock: { debugOffsetMs: 0, timeScale: 0.5 } };
const asked = [];
const page = {
  evaluate: async (fn, arg) => (arg?.m !== undefined && asked.push(arg.m), fn(arg)),
  waitForFunction: async () => ({ jsonValue: async () => true }),
};
for (const time of [600, 1440 + 10, 2 * 1440 - 6]) {
  state.time = time;
  asked.length = 0;
  await beforeMidnight([page]);
  console.log("M", time, state.time, asked.join());
}
const own = (time) => {
  const w = { ...window, __levi: { state: { time, clockShared: false } } };
  return { state: w.__levi.state, evaluate: async (fn, arg) => ((globalThis.window = w), (w.__levi.state.time += 0.05), fn(arg)), waitForFunction: page.waitForFunction };
};
const apart = [own(1430), own(840)];
await beforeMidnight(apart);
console.log("A", ...apart.map((p) => Math.round(p.state.time)));
await beforeMidnight([page], 0).catch((e) => console.log("E", e.message));`,
  [],
  {},
);
ok(has(midnight, /^M 600 1424 1424$/), "beforeMidnight goes forward to 23:44 of the same day");
ok(has(midnight, /^M 1450 2864 720,1424$/), "just after a midnight it goes by noon, so that the next one is not taken for the last");
ok(has(midnight, /^A 1431 1431$/), "one page already past brings the others to its time, not over its midnight");
ok(has(midnight, /^M 2874 2874 $/) && has(midnight, /^E beforeMidnight: /), "a page already that close stays, and a number outside 1 to 120 throws");

const hours = fake(
  "hours",
  `import { setClock, worldTo, worldTogether } from ${JSON.stringify(lib)};
globalThis.window = { __levi: { state: { time: 100, clockShared: true } }, __leviNet: { client: { status: "online" } }, __leviClock: { debugOffsetMs: 0, timeScale: 0.5, shared: true } };
const page = {
  evaluate: async (fn, arg) => fn(arg),
  waitForFunction: async () => ({ jsonValue: async () => true }),
};
for (const set of [() => worldTo(page, 12.2), () => worldTogether([page], 18), () => setClock(page, 7)])
  await set().then(() => console.log("H accepted"), (e) => console.log("H", e.message));
for (const time of [{ hour: 12 }, "12:00", Number.NaN, undefined])
  for (const set of [() => worldTo(page, time), () => worldTogether([page], time)]) await set().then(() => console.log("N accepted"), (e) => console.log("N", e.message));
console.log("O", await worldTogether([page], null, 4000), window.__leviClock.debugOffsetMs);
window.__leviClock.debugOffsetMs = 0;
await setClock(page, "00:12");
console.log("C", window.__leviClock.debugOffsetMs);
const { state } = window.__levi;
Object.assign(state, { clockShared: false, time: 1500 });
window.__leviNet.client.status = "idle";
window.__leviClock.debugOffsetMs = 0;
console.log("F", await worldTo(page, 720), state.time, window.__leviClock.debugOffsetMs);
console.log("G", await worldTogether([page], 60), state.time, window.__leviClock.debugOffsetMs);
await worldTogether([page], null, 4000).catch((e) => console.log("I", e.message));
Object.assign(state, { clockShared: true, time: 1500 });
window.__leviNet.client.status = "offline";
console.log("K", await worldTo(page, 720), state.time, window.__leviClock.debugOffsetMs);
await setClock(page, "13:00");
console.log("L", state.time, window.__leviClock.debugOffsetMs);
await worldTogether([page], null, 4000).catch((e) => console.log("M", e.message));
window.__leviNet.client.status = "connecting";
page.waitForFunction = async () => { window.__leviNet.client.status = "online"; return { jsonValue: async () => true }; };
state.time = 100;
console.log("Q", await worldTo(page, 720), state.time, window.__leviClock.debugOffsetMs);
window.__leviNet.client.status = "offline";
page.waitForFunction = async () => { throw new Error("Timeout"); };
Object.defineProperty(state, "time", { get: () => 100, set() {} });
await worldTo(page, 720).catch((e) => console.log("J", e.message));`,
  [],
  {},
);
ok(
  has(hours, /^H .*minutes from midnight, got 12\.2/) && has(hours, /^H .*minutes from midnight, got 18/) && has(hours, /^H .*minutes from midnight, got 7/),
  "the clock helpers refuse a number that looks like an hour",
);
const notNumbers = hours.lines.filter((line) => line.startsWith("N "));
ok(notNumbers.length === 8 && notNumbers.every((line) => line.includes("minutes from midnight, got")), "they refuse a time that is not a finite number");
ok(has(hours, /^O 4000 4000$/), "and worldTogether still takes the offset of the other pages");
ok(has(hours, /^C 2704000$/), "and setClock still takes a time just after midnight");

ok(has(hours, /^F true 2160 0$/), "worldTo moves the time of an offline page, on to the next noon");
ok(has(hours, /^G null 2940 0$/), "and worldTogether does so too");
ok(has(hours, /^I .*offline/), "an offset, which an offline page does not read, is refused there");
ok(
  has(hours, /^K true 2160 0$/) && has(hours, /^L 780 0$/) && has(hours, /^M .*offline/),
  "also a page whose connection was stopped, which still counts its clock as shared",
);
ok(has(hours, /^Q true 100 1240000$/), "while a page about to connect is waited for and follows the room's clock");
const dropped = fake(
  "dropped",
  `import { setClock, worldTo, worldTogether } from ${JSON.stringify(lib)};
const state = { clockShared: true };
const client = {};
const clock = { timeScale: 0.5 };
globalThis.window = { __levi: { state }, __leviNet: { client }, __leviClock: clock };
let next;
const page = {
  evaluate: async (fn, arg) => fn(arg),
  waitForFunction: async (fn, arg) => {
    for (let i = 0; i < 4; i++) {
      const value = fn(arg);
      if (value) return { jsonValue: async () => value };
      next?.();
    }
    throw new Error("Timeout");
  },
};
const frame = () => {
  if (client.status === "online") {
    state.time = 600 + (clock.debugOffsetMs * clock.timeScale) / 1000;
    clock.shared = true;
  } else clock.shared = false;
};
const rejoin = () => Object.assign(client, { status: "online", trying: false });
const breaks = {
  rejoined: () => (rejoin(), (next = frame)),
  between: () => (Object.assign(client, { status: "offline", trying: true }), (next = () => (client.status === "online" ? frame() : rejoin()))),
  gone: () => (Object.assign(client, { status: "offline", trying: true }), (next = null)),
};
const sets = { to: () => worldTo(page, 720), together: () => worldTogether([page], 720), clock: () => setClock(page, "12:00") };
for (const [how, drop] of Object.entries(breaks))
  for (const [name, set] of Object.entries(sets)) {
    Object.assign(state, { time: 100 });
    Object.assign(clock, { debugOffsetMs: 0, shared: false });
    drop();
    const said = await set().then(() => "set", (e) => e.message);
    if (how !== "gone") (rejoin(), frame());
    console.log("D", how, name, state.time % 1440, said);
  }`,
  [],
  { E2E_SLACK: "1" },
);
for (const set of ["to", "together", "clock"]) {
  ok(has(dropped, new RegExp(`^D rejoined ${set} 720 set$`)), `a page that has just rejoined is set from the room's time, not its old one (${set})`);
  ok(has(dropped, new RegExp(`^D between ${set} 720 set$`)), `a dropped page is set once it is back (${set})`);
  ok(has(dropped, new RegExp(`^D gone ${set} 100 the page lost its connection`)), `and one that stays away throws, its time left alone (${set})`);
}
ok(has(hours, /^J .*did not follow the clock/), "and a time that does not follow is never passed over in silence");

const joining = fake(
  "joining",
  `import { setClock, standing } from ${JSON.stringify(lib)};
const state = {};
const client = {};
const clock = { timeScale: 0.5 };
let waits, frames;
const frame = () => {
  frames++;
  if (client.status !== "online") return;
  state.time = 600 + (clock.debugOffsetMs * clock.timeScale) / 1000;
  clock.shared = state.clockShared = true;
};
globalThis.window = { __levi: { state }, __leviNet: { client }, __leviClock: clock, __seed: { run: (n) => { for (let i = 0; i < n; i++) frame(); } } };
let next;
const pageOf = () => ({
  evaluate: async (fn, arg) => fn(arg),
  waitForFunction: async (fn, arg) => {
    for (let i = 0; i < 4; i++) {
      const value = fn(arg);
      if (value) return { jsonValue: async () => value };
      waits++;
      next?.();
    }
    throw new Error("Timeout");
  },
});
const connect = () => (client.status = "online");
const pages = {
  connecting: ["connecting", false, () => (client.status === "online" ? frame() : connect())],
  unread: ["online", false, frame],
  refused: ["connecting", false, () => (client.status = "offline")],
  alone: ["idle", false, null],
  seeded: ["online", true, null],
  seededConnecting: ["connecting", true, null],
  seededAlone: ["offline", true, null],
};
for (const [name, [status, still, step]] of Object.entries(pages)) {
  Object.assign(state, { time: 100, clockShared: false });
  Object.assign(clock, { debugOffsetMs: 0, shared: false });
  Object.assign(client, { status, trying: false });
  waits = frames = 0;
  next = step;
  const page = pageOf();
  if (still) standing.add(page);
  if (name === "seededConnecting") setTimeout(connect, 20);
  const said = await setClock(page, "12:00").then(() => "set", (e) => e.message);
  const waited = waits;
  if (client.status === "connecting") connect();
  frame();
  console.log("S", name, state.time % 1440, waited, said);
}`,
  [],
  { E2E_SLACK: "1" },
);
ok(has(joining, /^S connecting 720 \d+ set$/), "setClock on a page that is still connecting ends at the asked time once it is online");
ok(has(joining, /^S unread 720 \d+ set$/), "and so on one that is online and has not read the room's clock yet");
ok(has(joining, /^S refused 720 1 set$/), "a page that gets no connection keeps its own time, set as soon as that is known");
ok(has(joining, /^S seeded 720 0 set$/) && has(joining, /^S seededConnecting 720 0 set$/), "a seeded page runs the frame that reads the room's clock");
ok(has(joining, /^S alone 720 0 set$/) && has(joining, /^S seededAlone 720 0 set$/), "and a page without a server waits for nothing");

const entered = fake(
  "entered",
  `import { standing } from ${JSON.stringify(lib)};
import { enterSeeded } from ${JSON.stringify(new URL("e2e/helpers/seededTrip.mjs", import.meta.url).href)};
const nothing = async () => {};
let loaded = false;
const page = {
  waitForSelector: async () => { loaded = true; },
  evaluate: async () => {
    if (!loaded) throw new Error("asked a page that has not loaded");
    return true;
  },
  $: async () => null,
  click: nothing,
  waitForTimeout: nothing,
  keyboard: { down: nothing, up: nothing },
  waitForFunction: async () => ({ jsonValue: async () => true }),
};
console.log("E", await enterSeeded(page), standing.has(page));`,
  [],
  { E2E_RENDER: "software" },
);
ok(has(entered, /^E true true$/), "enterSeeded waits for the title screen and leaves its page known as standing");

const preload = new URL("e2e/preload.mjs", import.meta.url).href;
const stamped = fake("stamped", `check(true, "before");\nthrow new Error("boom");`, ["--import", preload]);
const T = "^(\\[\\d+\\.\\d+s\\] )?";
ok(
  stamped.rc === 1 && has(stamped, new RegExp(`${T}FAIL exception: Error: boom$`)) && has(stamped, new RegExp(`${T}SOME FAILED$`)),
  `with the suite preload an uncaught throw fails the same way (rc ${stamped.rc})`,
);

fs.rmSync(dir, { recursive: true, force: true });

const unhandled = (src) => {
  const lines = src.split("\n");
  const catchesOf = (i, end, pad) => {
    const out = [];
    for (let j = i + 1; j < end; j++) {
      if (lines[j].trimEnd() === `${pad}}`) return null;
      if (lines[j].startsWith(`${pad}} catch`)) out.push(j);
    }
    return out;
  };
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)\} (catch|finally)\b/.exec(lines[i]);
    if (!m) continue;
    const pad = m[1];
    if (m[2] === "catch") {
      if (pad === "" && !/^\s+await exception\(e\);$/.test(lines[i + 1] ?? "")) return `line ${i + 1}: a catch that does not call exception(e)`;
      continue;
    }
    if (pad !== "" && !/^\s*await (finish|skip)\(/.test(lines[i + 1] ?? "")) continue;
    let t = i - 1;
    while (t >= 0 && !lines[t].startsWith(`${pad}try {`)) t--;
    const arms = t >= 0 ? catchesOf(t, i, pad) : null;
    if (!arms?.length) return `line ${i + 1}: a finally with no catch in its own try`;
    if (!arms.some((c) => /^\s+await exception\(e\);$/.test(lines[c + 1] ?? ""))) return `line ${i + 1}: its try's catch does not call exception(e)`;
  }
  return "";
};
const good = "try {\n  a();\n} catch (e) {\n  await exception(e);\n} finally {\n  await finish(browser);\n}\n";
ok(unhandled(good) === "", "the static check accepts try / catch exception / finally finish");
ok(
  unhandled(`${good}try {\n  b();\n} finally {\n  await finish(browser);\n}\n`) !== "",
  "the static check refuses a bare try / finally after an earlier try / catch",
);
ok(unhandled("try {\n  a();\n} catch (e) {\n  check(false, String(e));\n}\n") !== "", "the static check refuses a catch that does not call exception(e)");
const nested = (arm) => `if (x) {\n  try {\n    b();\n  }${arm} finally {\n    await finish(browser);\n  }\n}\n`;
ok(unhandled(nested("")) !== "", "the static check refuses an indented bare try / finally that ends the test");
ok(unhandled(nested(" catch (e) {\n    await exception(e);\n  }")) === "", "the static check accepts an indented try / catch exception / finally finish");
const testsDir = path.join(root, "tests/e2e/tests");
for (const f of fs.readdirSync(testsDir).filter((f) => f.endsWith(".mjs"))) {
  const src = fs.readFileSync(path.join(testsDir, f), "utf8");
  if (/^\s*try \{/m.test(src)) {
    const why = unhandled(src);
    ok(!why, `${f}: its try blocks hand exceptions to exception()${why ? ` (${why})` : ""}`);
  }
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
