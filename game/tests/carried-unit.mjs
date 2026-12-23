import { build } from "./helpers/build.mjs";
import { installBody } from "./helpers/body.mjs";

const noop = () => {};
const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : k in t ? t[k] : noop), set: (t, k, v) => ((t[k] = v), true) });
globalThis.window = globalThis;
globalThis.document = {
  createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx }),
  addEventListener: noop,
  documentElement: { classList: { add: noop } },
};
Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null, setItem: noop }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };
const out = await build({
  stdin: {
    contents: [
      `export { installBody } from "./src/npc/body/mesh.ts";`,
      `export { remoteMount, RemotePlayers } from "./src/net/remotes.ts";`,
      `export { F } from "./src/net/protocol.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { Avatar } from "./src/player/avatar.ts";`,
      `export { applyEmote, emoteToBits } from "./src/player/emotes.ts";`,
      `export { tossPose } from "./src/player/throwables.ts";`,
      `export { weaponToBits } from "./src/combat/weapons.ts";`,
      `export { COLD_EMOTE, lookPose } from "./src/coldspot/pose.ts";`,
      `export { handPose } from "./src/hands/pose.ts";`,
      `export { newAct } from "./src/hands/timing.ts";`,
      `export { astridePose, newGait } from "./src/player/reindeerRidePose.ts";`,
      `export * as THREE from "three";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { THREE, F } = M;
installBody(M);

let clock = 1e6;
performance.now = () => clock;

let bad = 0;
const is = (got, want, what) => {
  console.log(`${got === want ? "PASS" : "FAIL"} ${what}: ${want}${got === want ? "" : `, not ${got}`}`);
  if (got !== want) bad++;
};
const RIGHT = "under the right arm";
const LEFT = "under the left arm";
const AWAY = "not drawn";
const where = (p) => (!p.boardCarry ? AWAY : p.boardLeft ? LEFT : RIGHT);
const WAVE = 1;
const SHRUG = 6;

class Spots {
  hands = new Set();
  onFeet = [];
  see(pose) {
    this.onFeet.push(pose.board);
    if (pose.boardCarry) this.hands.add(where(pose));
  }
  toString() {
    return [...this.hands].join(" and ") || AWAY;
  }
}
const change = (spots, on, want, what) => {
  is(String(spots), want, what);
  is(spots.onFeet[0], !on, `${what}, on the feet at first`);
  is(spots.onFeet.at(-1), on, `${what}, on the feet at last`);
};
function figure() {
  const s = M.newState(0, 0, 7);
  Object.assign(s.player, { mode: "walk", grounded: true });
  s.stats.hasSkis = true;
  const avatar = new M.Avatar();
  avatar.board = true;
  const frames = (n) => {
    const spots = new Spots();
    for (let i = 0; i < n; i++) {
      avatar.update(s.player, s.stats, 1 / 60, 0, 10 + i / 60);
      spots.see(avatar.pose);
    }
    return spots;
  };
  return { s, avatar, frames };
}
function own(change) {
  const { s, avatar, frames } = figure();
  change(avatar, s);
  frames(40);
  return avatar.pose;
}
const act = (side) => {
  const a = Object.assign(M.newAct("give", 0), { side });
  a.t = a.dur / 2;
  return (t) => M.handPose(t, a, { yaw: 0, turn: false });
};
for (const [what, want, change] of [
  ["walking", RIGHT, () => {}],
  ["a wave", LEFT, (a) => (a.emote = (t) => M.applyEmote(t, WAVE, 1))],
  ["a shrug", AWAY, (a) => (a.emote = (t) => M.applyEmote(t, SHRUG, 1))],
  ["a snowball throw", LEFT, (a) => (a.toss = (t) => (M.tossPose(t, false, 0.5, -1), 14))],
  ["a big throw", AWAY, (a) => (a.toss = (t) => (M.tossPose(t, true, 0.5, -1), 14))],
  ["a drink", LEFT, (a) => (a.hold.cup = true)],
  ["a drink and a cigarette", AWAY, (a) => Object.assign(a.hold, { cup: true, smoke: true })],
  ["a cigarette", RIGHT, (a) => (a.hold.smoke = true)],
  ["a wave with a cigarette", AWAY, (a) => ((a.hold.smoke = true), (a.emote = (t) => M.applyEmote(t, WAVE, 1)))],
  ["a pistol held", LEFT, (a) => Object.assign(a.hold, { weapon: true, gun: "pistol" })],
  ["a pistol aimed", AWAY, (a) => Object.assign(a.hold, { weapon: true, gun: "pistol", aim: 1 })],
  ["a rifle held", AWAY, (a) => Object.assign(a.hold, { weapon: true, gun: "rifle" })],
  ["a flare gun aimed", LEFT, (a) => Object.assign(a.hold, { weapon: true, gun: "flaregun", aim: 1 })],
  ["the right hand giving", LEFT, (a) => (a.hands = act(1))],
  ["the left hand giving", RIGHT, (a) => (a.hands = act(-1))],
  ["the left hand giving, a stick in the right", AWAY, (a) => ((a.hold.weapon = true), (a.hands = act(-1)))],
  ["groceries", RIGHT, (a) => (a.hold.load = "groceries")],
  ["a wave with groceries", LEFT, (a) => ((a.hold.load = "groceries"), (a.emote = (t) => M.applyEmote(t, WAVE, 1)))],
  ["the thermometer", LEFT, (a) => (a.emote = M.lookPose)],
  ["fists up", AWAY, (_a, s) => (s.brawl = { ...s.brawl, downT: 0, calm: 0, guard: 1 })],
])
  is(
    where(
      own((a, s) => {
        change(a, s);
        if (what === "fists up") a.fight = s.brawl;
      }),
    ),
    want,
    `own figure, ${what}`,
  );

is(own((a) => ((a.board = false), (a.emote = M.lookPose))).skis, 2, "own figure, the thermometer with skis, on the shoulder");

for (const [what, want, hold] of [
  ["empty hands", RIGHT, {}],
  ["a drink", LEFT, { cup: true }],
  ["a rifle", AWAY, { weapon: true, gun: "rifle" }],
])
  for (const [from, to, how] of [
    ["ski", "walk", "coming off"],
    ["walk", "ski", "going on"],
  ]) {
    const { s, avatar, frames } = figure();
    Object.assign(avatar.hold, hold);
    s.player.mode = from;
    frames(1);
    s.player.mode = to;
    change(frames(60), to === "ski", want, `own figure, the board ${how} with ${what}`);
  }

const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 3000);
cam.position.set(0, 2, 0);
cam.lookAt(0, 2, -1);
cam.updateMatrixWorld(true);
let id = 2;
const SKI = 1;
function friend(flags, changesTo = null) {
  const remotes = new M.RemotePlayers(new THREE.Scene(), { heightAt: () => 0, features: { lifts: [] } });
  const n = id++;
  const r = remotes.add(n, "x", { jacket: 0xff0000, pants: 0x0000ff, hat: 0, skin: 0xffccaa, gear: 0xffffff, scale: 1 });
  const send = (dt, mode) => remotes.ingest(clock - dt, [[n, 0, 0, 0, -1000, 0, mode, 0, 0, flags | F.grounded | F.hasSkis | F.board, 0, 0, 0, 0, ""]], 1);
  for (const dt of [1200, 900, 600]) send(dt, changesTo === null ? 0 : SKI - changesTo);
  const frame = () => {
    clock += 1000 / 60;
    remotes.update(1 / 60, 1, cam, 12, false);
  };
  for (let i = 0; i < 90; i++) frame();
  if (changesTo === null) return r.pose;
  for (const dt of [300, 200, 100, 0]) send(dt, changesTo);
  const spots = new Spots();
  for (let i = 0; i < 90; i++) {
    frame();
    if (r.prevMode === (changesTo === SKI ? "ski" : "walk")) spots.see(r.pose);
  }
  return spots;
}
for (const [what, want, flags] of [
  ["walking", RIGHT, 0],
  ["a wave", LEFT, M.emoteToBits(WAVE)],
  ["a shrug", AWAY, M.emoteToBits(SHRUG)],
  ["groceries", RIGHT, M.emoteToBits(25)],
  ["the thermometer", LEFT, M.emoteToBits(M.COLD_EMOTE)],
  ["a drink", LEFT, F.cup],
  ["a pistol held", LEFT, M.weaponToBits("pistol", false, false)],
  ["a rifle held", AWAY, M.weaponToBits("rifle", false, false)],
])
  is(where(friend(flags)), want, `a friend, ${what}`);

for (const [what, want, flags] of [
  ["empty hands", RIGHT, 0],
  ["a drink", LEFT, F.cup],
  ["a rifle", AWAY, M.weaponToBits("rifle", false, false)],
]) {
  change(friend(flags, 0), false, want, `a friend, the board coming off with ${what}`);
  change(friend(flags, SKI), true, want, `a friend, the board going on with ${what}`);
}

const ride = (t) =>
  M.astridePose(t, {
    sc: 1,
    bulk: 1,
    ds: 1,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    fig: { saddle: { x: 0, y: 1.41, z: -0.3 }, pitch: 0, buckP: 0 },
    gait: M.newGait(),
    time: 1,
    seed: 0,
  });
is(own((a) => (a.emote = ride)).aloft, true, "own figure on a reindeer, off the ground");
const rider = figure();
rider.avatar.emote = ride;
rider.frames(5);
rider.avatar.emote = null;
rider.frames(5);
is(rider.avatar.pose.aloft, false, "own figure back on foot, off the ground");
M.remoteMount.pose = (_id, _s, _on, tp) => ride(tp);
is(friend(0).aloft, true, "a friend on a reindeer, off the ground");
M.remoteMount.pose = null;
is(friend(0).aloft, false, "a friend on foot, off the ground");

if (bad) process.exit(1);
