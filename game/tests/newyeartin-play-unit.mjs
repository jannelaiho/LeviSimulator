import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld } from "./helpers/world.mjs";

const stored = new Map();
installBrowserStubs({ storage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) } });
const M = await bundleWorld(`
export * from "./src/newyeartin/cast.ts";
export { default as feature } from "./src/newyeartin/newyeartin.feature.ts";
export { seasonFrame } from "./src/season/index.ts";
export { emoteFromBits } from "./src/player/emotes.ts";
export { newPose } from "./src/npc/rig.ts";
export { tinMark } from "./src/newyeartin/castMark.ts";
export { heatNear } from "./src/world/heat.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const said = [];
const sent = [];
const ticks = [];
const frames = [];
let steam = 0;
let hear;
let online = true;
const send = (op, _qid, data) => online && !!sent.push([op, ...data]);
const net = { selfId: 7, remotes: { map: new Map() }, sendQuest: send, sendCatchUp: send, listenQuest: (_, h) => ((hear = h), () => {}), emoteBits: null };
const rig = { focus: null, focusDist: 3.2, focusSide: 1.1 };
const avatar = { emote: null, renderedYaw: 0 };
const handles = { net, breath: { steam: () => steam++ }, crime: { view: { handPos: (h) => h.set(0, 1, 0), handOf() {} } } };
const day = (y, m, d) => M.seasonFrame(Date.UTC(y, m - 1, d, 10), 1);
day(2026, 12, 30);
const tin = M.feature.mount({
  get: (k) => handles[k],
  world: { stats: { square: [-1325, -1633] }, heightAt: () => 0, clearGround() {}, addLight() {} },
  npcs: { extras: [], bubbles: { say: (t) => said.push(t) } },
  scene: { add() {}, remove() {} },
  rig,
  avatar,
  onDispose() {},
  onTick: (_, f) => ticks.push(f),
  onFrame: (_, f) => frames.push(f),
  debug() {},
});
const feet = tin.spot();
const newGame = () => ({ interior: null, time: 700, player: { mode: "walk", x: feet.x + 0.8, z: feet.z, y: 0, yaw: 0, vx: 0, vz: 0 }, stats: {} });
let s = newGame();
const run = (seconds, playing = true) => {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    if (playing) for (const f of ticks) f({ state: s });
    for (const f of frames) f({ playing, paused: false, dt: 1 / 30, state: s });
  }
};
const walkTo = (dx) => {
  s.player.x = feet.x + dx;
  s.player.z = feet.z;
  run(0.1);
};
const last = () => sent.at(-1);
const marked = () => !!localStorage.getItem(M.tinMark());

run(0.1);
ok(tin.label(s) === "Melt a tin horseshoe", "the stand offers a horseshoe in the season");
ok(M.collideDyn({ x: tin.at.x, z: tin.at.z }, 1.2), "its parts stop a walker");
s.player.mode = "ski";
tin.use(s);
ok(!tin.cast && said.at(-1) === M.HOST.skis, "not with skis on");
s.player.mode = "walk";
s.carry = { hand: { item: "beer" } };
tin.use(s);
ok(!tin.cast && said.at(-1) === M.HOST.hands, "not with full hands");
delete s.carry;

tin.use(s);
run(1);
const { seed } = tin.cast;
ok(sent.length === 1 && last()[0] === "open" && last()[1] === seed && tin.label(s) === "Let it melt", "friends hear that the tin melts");
ok(Math.hypot(s.player.x - feet.x, s.player.z - feet.z) < 0.05, "the player steps up to the fire");
ok(M.emoteFromBits(net.emoteBits()) === 31 && avatar.emote(M.newPose(), "walk", 1) !== null, "and holds the ladle");
ok(rig.focus !== null, "the camera looks at the fire");
tin.use(s);
ok(tin.cast.out < 0, "it cannot be poured before it has melted");
run(5.2);
ok(sent.length === 2 && last()[0] === "open" && last()[1] === seed, "a friend who comes late hears of it too");
tin.use(s);
ok(last()[0] === "done" && last()[1] === seed && M.emoteFromBits(net.emoteBits()) === 32, "it pours, and friends hear that");
ok(!marked(), "before the shadow is read it does not count as done");
run(M.READ_S + 0.5);
ok(said.at(-1) === M.fortuneOf(seed) && steam > 0, "it steams, and the fortune is told");
ok(marked(), "then the guide and the Today card take it as done");
stored.clear();
ok(tin.label(s) === "Melt a tin horseshoe", "and the next one may be cast");
walkTo(5);
ok(rig.focus === null, "the camera is given back");

walkTo(0.8);
tin.use(s);
run(1);
walkTo(1.2);
ok(!tin.cast && last()[0] === "leave" && rig.focus === null, "walking off while it melts gives the ladle back");

walkTo(0.5);
tin.use(s);
run(6.2);
tin.use(s);
run(0.5);
walkTo(4);
ok(tin.cast?.out > 0 && net.emoteBits() === 0 && avatar.emote(M.newPose(), "walk", 1) === null, "running off after the pour frees the hands");
run(M.READ_S + M.HANGS_S);

walkTo(0.5);
tin.use(s);
run(62);
ok(!tin.cast && last()[0] === "leave", "a player who only stands there loses the ladle");

tin.use(s);
run(1);
run(0.1, false);
ok(!tin.cast && last()[0] === "leave" && rig.focus === null, "going to the title ends it");
tin.use(s);
run(1);
s = newGame();
run(0.1);
ok(!tin.cast && last()[0] === "leave", "so does another character");

const friend = (id, dx = 0, interior = "") => net.remotes.map.set(id, { cur: { x: feet.x + dx, z: feet.z, interior }, held: {}, visible: false });
const quiet = sent.length;
stored.clear();
friend(9);
friend(10);
friend(11, 30);
hear(11, "", "open", [5]);
ok(!tin.cast, "somebody far from the stand casts nothing");
hear(9, "", "open", [5]);
ok(tin.cast?.by === 9 && tin.label(s) === null && !tin.use(s), "a friend's tin takes the stand");
run(3);
hear(9, "", "open", [5]);
ok(tin.cast.melt > 2.9, "hearing of it again does not start it over");
hear(10, "", "open", [6]);
ok(tin.cast.by === 9, "nor does a third player take it");
hear(9, "", "done", [5]);
ok(tin.cast.out === 0, "whoever saw the melting sees the pour");
run(2);
hear(9, "", "done", [5]);
run(M.READ_S - 1.9);
ok(said.at(-1) === M.fortuneOf(5) && tin.label(s) !== null, "the friend's fortune is told here too, and the stand is free");
ok(!marked(), "a tin that was only watched does not count as the player's own");
hear(10, "", "done", [6]);
ok(tin.cast.by === 10 && tin.cast.out === M.HOOK_S, "whoever missed the melting sees the lump hang, not a second pour");
run(M.READ_S + M.HANGS_S + 1);

const frees = (what, happen, seconds = 0.1) => {
  friend(9);
  hear(9, "", "open", [5]);
  run(0.1);
  const taken = tin.cast?.by === 9;
  happen();
  run(seconds);
  ok(taken && !tin.cast && tin.label(s) !== null, `the stand is free again when the friend ${what}`);
};
frees("gives up", () => hear(9, "", "leave", []));
frees("walks off unheard", () => friend(9, 40));
frees("goes indoors", () => friend(9, 0, "zone"));
frees("disconnects", () => net.remotes.map.delete(9));
frees("is not heard of any more", () => {}, 15);
ok(sent.length === quiet, "watching sends nothing");

walkTo(0.5);
tin.use(s);
run(6.5);
tin.use(s);
run(M.READ_S + 1);
hear(9, "", "done", [5]);
ok(tin.cast.by === 0 && rig.focus !== null, "a friend's lump waits while the player reads their own");
run(8);
hear(9, "", "done", [5]);
ok(tin.cast.by === 9, "and comes after that");
run(M.READ_S + M.HANGS_S + 1);

online = false;
tin.use(s);
run(6.5);
tin.use(s);
run(1);
online = true;
run(5);
ok(last()[0] === "done" && last()[1] === tin.cast.seed, "a pour the connection swallowed is told again");

day(2027, 1, 7);
run(0.1);
ok(tin.label(s) !== null, "the stand stays while somebody is at it on 7 January");
walkTo(200);
walkTo(0.5);
ok(tin.label(s) === null && !M.collideDyn({ x: tin.at.x, z: tin.at.z }, 1.2), "and is gone once they have been away");
ok(!M.heatNear(feet.x, feet.z, 3.2, ["basket", "firepit", "laavu", "kota", "grill"]), "with no fire left to throw a log on");

console.log(bad ? `newyeartin play: ${bad} FAILED` : "newyeartin play: all passed");
process.exit(bad ? 1 : 0);
