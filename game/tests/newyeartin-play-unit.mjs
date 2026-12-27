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
export { applyTinCommand, keptTin } from "./src/newyeartin/kept.ts";
export { heatNear } from "./src/world/heat.ts";
export { CameraRig } from "./src/player/cameraRig.ts";
export { setPrefs } from "./src/ui/prefs.ts";
export { PerspectiveCamera } from "three";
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
const commands = [];
let steam = 0;
let hear;
let online = true;
const send = (op, _qid, data) => online && !!sent.push([op, ...data]);
const net = { selfId: 7, remotes: { map: new Map() }, sendQuest: send, sendCatchUp: send, listenQuest: (_, h) => ((hear = h), () => {}), emoteBits: null };
const camera = new M.PerspectiveCamera(65);
const rig = new M.CameraRig(camera);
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
  commands,
  onDispose() {},
  onTick: (_, f) => ticks.push(f),
  onFrame: (_, f) => frames.push(f),
  debug() {},
});
const feet = tin.spot();
const newGame = () => ({ interior: null, time: 700, player: { mode: "walk", x: feet.x + 0.8, z: feet.z, y: 0, yaw: 0, vx: 0, vz: 0 }, stats: {} });
let s = newGame();
const run = (seconds, playing = true, paused = false, dragged = 0) => {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    if (playing && !paused) for (const f of ticks) f({ state: s });
    for (const c of commands.splice(0)) if (c.type === "tin") M.applyTinCommand(s, c.cmd);
    for (const f of frames) f({ playing, paused, dt: 1 / 30, state: s });
    const { player: p } = s;
    const drag = { dx: dragged / Math.round(seconds * 30), dy: 0, wheel: 0 };
    if (playing && !paused) rig.update(p.x, 0, p.z, p, drag, 1 / 30, i / 30, 0, () => 0);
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

friend(9, 40);
net.remotes.map.get(9).samples = [{ x: feet.x, z: feet.z, interior: "" }];
hear(9, "", "open", [5]);
run(1);
ok(tin.cast?.by === 9, "a friend who came while my page stood still takes the stand, though still drawn far off");
hear(9, "", "leave", []);
run(0.1);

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
run(M.READ_S - 1);
friend(9);
hear(9, "", "open", [5]);
ok(tin.cast.by === 0 && tin.label(s) === "Wait for the shadow", "nobody else's tin counts before the player's own is read");
run(1.5);

const reads = () => {
  s = newGame();
  run(0.1);
  walkTo(0.5);
  tin.use(s);
  run(6.5);
  tin.use(s);
  run(M.READ_S + 0.5);
};
const near = (a, b) => Math.abs(a - b) < 0.1;
friend(10);

reads();
const told = sent.length;
const fortune = said.at(-1);
hear(9, "", "open", [5]);
run(4);
ok(tin.cast.by === 0 && rig.focus !== null && said.at(-1) === fortune, "a friend's tin waits while the player reads their own fortune");
ok(tin.label(s) === null && !tin.use(s) && sent.length === told, "and no new tin is offered meanwhile");
hear(9, "", "open", [5]);
hear(10, "", "open", [6]);
run(4);
ok(tin.cast.by === 9 && tin.cast.seed === 5 && near(tin.cast.melt, 8) && rig.focus === null, "after the reading it is as far along as it really is");

reads();
hear(9, "", "open", [5]);
run(2);
walkTo(1.2);
ok(tin.cast.by === 9 && near(tin.cast.melt, 2.1), "walking off from the reading shows it at once");

reads();
hear(9, "", "open", [5]);
run(6.2);
hear(9, "", "done", [5]);
run(1.8);
ok(tin.cast.by === 9 && near(tin.cast.out, 1.8), "a pour during the reading does not hang early");
run(M.READ_S);
ok(said.at(-1) === M.fortuneOf(5), "and its fortune is told in its time");

reads();
hear(9, "", "open", [5]);
run(6.2);
hear(9, "", "done", [5]);
friend(9, 40);
run(2);
ok(tin.cast.by === 9 && near(tin.cast.out, 2), "a friend's poured tin hangs on when they have walked off");
friend(9);

reads();
hear(9, "", "done", [5]);
ok(tin.label(s) === null, "a pour heard of only during the reading takes the stand too");
run(2);
walkTo(1.2);
ok(tin.cast.by === 9 && near(tin.cast.out, M.HOOK_S + 2.1), "and shows as a hanging lump, not a second pour");

reads();
hear(9, "", "done", [5]);
run(7);
walkTo(0.5);
tin.use(s);
run(1);
ok(tin.cast.by === 0 && tin.label(s) === "Let it melt", "once the friend's is read too, the reader may melt again");

reads();
hear(9, "", "open", [5]);
run(5, true, true);
ok(tin.cast.by === 0 && near(tin.cast.out, M.READ_S + 0.5), "a pause holds the player's own reading");
walkTo(1.2);
ok(tin.cast.by === 9 && near(tin.cast.melt, 5.1), "but not the friend's tin");
run(3, true, true);
ok(near(tin.cast.melt, 8.1), "nor when only watching");
hear(9, "", "done", [5]);
const puffs = steam;
run(1, true, true);
ok(steam === puffs, "no steam piles up during a pause");
run(0.5);
ok(steam > puffs, "and it steams again after it");

const waits = (what, happen) => {
  reads();
  friend(9);
  hear(9, "", "open", [5]);
  run(1);
  const taken = tin.label(s) === null;
  happen();
  run(0.1);
  ok(taken && tin.cast.by === 0 && tin.label(s) !== null, `the reader may melt again when the waiting friend ${what}`);
};
waits("gives up", () => hear(9, "", "leave", []));
waits("walks off unheard", () => friend(9, 40));
waits("disconnects", () => net.remotes.map.delete(9));
friend(9);

reads();
hear(9, "", "open", [5]);
run(1);
run(0.1, false);
ok(!tin.cast && rig.focus === null, "going to the title forgets the friend's tin too");
run(0.1);

online = false;
tin.use(s);
run(6.5);
tin.use(s);
run(1);
online = true;
run(5);
ok(last()[0] === "done" && last()[1] === tin.cast.seed, "a pour the connection swallowed is told again");

const deg = (rad) => Math.abs((Math.atan2(Math.sin(rad), Math.cos(rad)) * 180) / Math.PI);
const offFront = () => deg(Math.atan2(camera.position.x - tin.sheet.x, camera.position.z - tin.sheet.z) - tin.yaw);
const comesFrom = (side) => {
  const a = tin.yaw + side;
  s = newGame();
  Object.assign(s.player, { x: feet.x + Math.sin(a), z: feet.z + Math.cos(a), yaw: a });
  rig.yaw = a;
  rig.snap();
  run(0.5);
  tin.use(s);
};
const worstWhileRead = () => {
  let worst = 0;
  while (tin.cast.out < M.READ_S + 7) {
    run(0.1);
    if (tin.cast.out >= M.HOOK_S) worst = Math.max(worst, offFront());
  }
  return worst;
};
for (let i = 0; i < 8; i++) {
  comesFrom((i * Math.PI) / 4);
  let step = 0;
  for (let k = 0; k < 195; k++) {
    const was = rig.yaw;
    run(1 / 30);
    step = Math.max(step, deg(rig.yaw - was));
  }
  ok(deg(s.player.yaw - tin.yaw) < 1, `from ${i * 45} degrees the player ends up turned to the fire`);
  tin.use(s);
  const worst = worstWhileRead();
  ok(worst < 45, `and sees the front of the sheet from the hanging to the end (${worst.toFixed(0)} degrees off)`);
  ok(step < 9, `the view turns there without a jump (${step.toFixed(1)} degrees in a frame)`);
}

const QUARTER = Math.PI / 2 / 0.0025;
comesFrom(0);
run(6.5);
tin.use(s);
run(8);
run(0.5, true, false, QUARTER);
run(2);
ok(Math.abs(deg(rig.yaw - tin.yaw) - 90) < 1, "the player may turn the view away from the sheet, and it stays there");

comesFrom(Math.PI);
run(0.5);
run(0.5, true, false, QUARTER);
run(4);
ok(Math.abs(deg(rig.yaw - tin.yaw) - 90) < 3, "a drag while the view still turns is not pulled back");

comesFrom(0);
run(3);
run(0.5, true, false, QUARTER);
run(3);
tin.use(s);
run(4.5);
ok(deg(rig.yaw - tin.yaw) < 20, "a view turned away while it melted comes back for the shadow");

M.setPrefs({ calm: "on" });
comesFrom(Math.PI);
let most = 0;
for (let k = 0; k < 15; k++) {
  const was = rig.yaw;
  run(1 / 30);
  most = Math.max(most, deg(rig.yaw - was));
}
ok(most > 90 && deg(rig.yaw - tin.yaw) < 1, "with calmer motion it is there at once");
M.setPrefs({ calm: "off" });
tin.stop();
s = newGame();
run(0.1);

const castOne = () => {
  walkTo(0.5);
  tin.use(s);
  run(6.2);
  tin.use(s);
  const { seed } = tin.cast;
  run(M.READ_S + 0.5);
  return seed;
};
ok(M.keptTin(s) === null, "a new trip has no lump");
s.cabins = { v: 1, owned: ["cabin1"], decor: [], away: [] };
castOne();
run(8);
ok(said.at(-1) === M.HOST.shelf, "a player with a cabin is told it goes on the shelf");
run(M.HANGS_S);
s = newGame();
run(0.1);
const first = castOne();
ok(M.keptTin(s)?.seed === first && M.keptTin(s).winter === 2026, "the lump whose fortune was read is kept, for the winter that began in 2026");
run(8);
ok(said.at(-1) === M.HOST.keep, "and the host says so, to a player with no cabin");
run(M.HANGS_S);
const second = castOne();
run(8);
ok(second !== first && M.keptTin(s).seed === first, "a second lump of the same winter does not take its place");
ok(said.at(-1) === M.fortuneOf(second), "nor is it handed over");
run(M.HANGS_S);
walkTo(40);
walkTo(3);
run(50);
ok(said.at(-1) === `${M.HOST.recall} ${M.fortuneOf(first)}`, "coming back, the player hears the kept fortune again");
run(50);
ok(M.HOST.invite.includes(said.at(-1)), "and is then asked to cast another");
friend(9);
hear(9, "", "open", [77]);
hear(9, "", "done", [77]);
run(M.READ_S + 0.5);
ok(said.at(-1) === M.fortuneOf(77) && M.keptTin(s).seed === first, "a friend's lump is not kept");
run(M.HANGS_S + 1);
net.remotes.map.clear();
day(2027, 1, 2);
const january = castOne();
run(8);
ok(january !== first && M.keptTin(s).seed === first && M.keptTin(s).winter === 2026, "after New Year it is still the same winter, and the December lump stays");
ok(said.at(-1) === M.fortuneOf(january), "so nothing is handed over in January either");
run(M.HANGS_S);
walkTo(40);
walkTo(3);
run(50);
ok(said.at(-1) === `${M.HOST.recall} ${M.fortuneOf(first)}`, "and the host still remembers it");
day(2027, 12, 28);
walkTo(200);
walkTo(3);
run(50);
ok(M.HOST.invite.includes(said.at(-1)), "last winter's lump is not told again at the stand");
walkTo(0.5);
const next = castOne();
ok(M.keptTin(s).seed === next && M.keptTin(s).winter === 2027, "next winter's first lump takes the place of the old one");
s = newGame();
run(0.1);
day(2026, 12, 30);
walkTo(200);
walkTo(0.5);

day(2027, 1, 7);
run(0.1);
ok(tin.label(s) !== null, "the stand stays while somebody is at it on 7 January");
walkTo(200);
walkTo(0.5);
ok(tin.label(s) === null && !M.collideDyn({ x: tin.at.x, z: tin.at.z }, 1.2), "and is gone once they have been away");
ok(!M.heatNear(feet.x, feet.z, 3.2, ["basket", "firepit", "laavu", "kota", "grill"]), "with no fire left to throw a log on");

console.log(bad ? `newyeartin play: ${bad} FAILED` : "newyeartin play: all passed");
process.exit(bad ? 1 : 0);
