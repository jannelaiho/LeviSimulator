import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/spentrockets/rules.ts";
export * from "./src/spentrockets/limits.ts";
export { validSpent } from "./src/spentrockets/wire.ts";
export { default as feature } from "./src/spentrockets/spentrockets.late.feature.ts";
export { seasonFrame } from "./src/season/index.ts";
export { handCue } from "./src/hands/cue.ts";
export { setThinSolids } from "./src/world/thinSolids.ts";
export { PerspectiveCamera } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const at = (h, m = 0) => 5 * 1440 + h * 60 + m;
ok(!M.liesNow(at(0, 30), true) && !M.liesNow(at(1, 10), true), "nothing lies on the square while the show is still on");
ok(
  M.liesNow(at(1, 25), true) && M.liesNow(at(8), true) && M.liesNow(at(11, 59), true),
  "the spent rockets lie there from the end of the show through the morning",
);
ok(!M.liesNow(at(12), true) && !M.liesNow(at(20), true), "at noon the square has been swept");
ok(!M.liesNow(at(8), false), "outside the New Year season nothing lies there");

const SQ = [-1325, -1633];
const open = () => true;
const a = M.scatter(600, ...SQ, open);
ok(a.length === M.PIECES && a.every((p) => p), "a morning has its twelve pieces");
ok(JSON.stringify(a) === JSON.stringify(M.scatter(600, ...SQ, open)), "everybody in a room finds them in the same places");
ok(JSON.stringify(a) !== JSON.stringify(M.scatter(601, ...SQ, open)), "another morning has them elsewhere");
ok(
  a.every((p) => {
    const d = Math.hypot(p.x - SQ[0], p.z - SQ[1]);
    return d >= 5 && d <= 22;
  }),
  "all lie on the square, clear of the tree in its middle",
);
ok(new Set(a.map((p) => p.kind)).size === 3, "sticks, boxes and tubes");
ok(
  a.every((p, i) => a.every((q, j) => i === j || Math.hypot(p.x - q.x, p.z - q.z) > 0.3)),
  "no two lie in one heap",
);
const east = M.scatter(600, ...SQ, (x) => x > SQ[0]);
ok(east.every((p) => !p || p.x > SQ[0]) && east.filter(Boolean).length >= 10, "a piece keeps off what stands on the square");
ok(
  M.scatter(600, ...SQ, () => false).every((p) => p === null),
  "and is left out when there is no room at all",
);
ok(M.bits(0) === 0 && M.bits(M.ALL_GONE) === M.PIECES && M.bits(0b1010) === 2, "pieces are counted");
ok(M.THANKS.every((t) => t.length <= 60) && M.LAST_ONE.length <= 60 && M.leftText(1) !== M.leftText(2), "the words of thanks are short");

ok(M.validSpent("mark", [600, 1]) && M.validSpent("roster", [600, M.ALL_GONE]) && M.validSpent("pass", [600]), "proper messages pass");
ok(
  !M.validSpent("mark", [600, 0]) &&
    !M.validSpent("mark", [600, M.ALL_GONE + 1]) &&
    !M.validSpent("mark", [600]) &&
    !M.validSpent("pass", [600, 1]) &&
    !M.validSpent("pass", [-1]) &&
    !M.validSpent("pass", [1.5]) &&
    !M.validSpent("done", [600, 1]),
  "wrong ones do not",
);

const said = [];
const sent = [];
const frames = [];
const notes = [];
let hear;
let online = true;
let catchUp = true;
let bends = 0;
let refuseMark = false;
let tries = 0;
M.handCue.fn = () => (bends++, () => true);
const net = {
  selfId: 7,
  client: { isOnline: true, room: "levi" },
  sendQuest: (op, _q, data) => online && !refuseMark && !!sent.push([op, ...data]),
  sendCatchUp: (op, _q, data) => (tries++, online && catchUp && !!sent.push([op, ...data])),
  listenQuest: (_, h) => ((hear = h), () => {}),
};
const villager = { x: 0, y: 0, z: 0, h: 1.8, r: 0.4, role: "tourist", fight: null };
const bodies = [];
const camera = new M.PerspectiveCamera(65);
camera.updateMatrixWorld();
const scene = [];
const handles = { net, worldClock: { dayShift: 0 } };
const day = (y, m, d) => M.seasonFrame(Date.UTC(y, m - 1, d, 10), 1);
day(2026, 12, 31);
const world = { stats: { square: SQ }, heightAt: () => 0, collide: () => false };
const rockets = M.feature.mount({
  get: (k) => handles[k],
  world,
  npcs: { bodiesNear: (_x, _z, _r, out) => (out.push(...bodies), out), bubbles: { say: (t) => said.push(t) } },
  scene: { add: (...o) => scene.push(...o), remove() {} },
  camera,
  onDispose() {},
  onFrame: (_, f) => frames.push(f),
  onPromptNote: (f) => notes.push(f),
  debug() {},
});
const note = () => notes[0]();
const [mesh, spark] = scene;
const game = (time) => ({ interior: null, time, player: { mode: "walk", x: SQ[0] + 30, z: SQ[1], y: 0, yaw: 0, vx: 0, vz: 0 }, stats: {} });
let s = game(at(0, 40));
const run = (seconds, playing = true, paused = false) => {
  for (let i = 0; i < Math.round(seconds * 30); i++) for (const f of frames) f({ playing, paused, dt: 1 / 30, state: s });
};
const standAt = (p, dx = 0.8) => {
  s.player.x = p.x + dx;
  s.player.z = p.z;
};
const lookFrom = (x, z, tx, tz) => {
  camera.position.set(x, 3, z);
  camera.lookAt(tx, 0, tz);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
};
const D = () => rockets.debug();

lookFrom(SQ[0], SQ[1] - 80, SQ[0], SQ[1] - 200);
run(1);
ok(D().left === 0 && !mesh.visible, "during the show the square is bare");
s.time = at(1, 30);
lookFrom(SQ[0] + 30, SQ[1], SQ[0], SQ[1]);
run(1);
const facing = D().left;
ok(facing < M.PIECES, "nothing appears in front of a player who is looking at the square");
lookFrom(SQ[0] + 30, SQ[1], SQ[0] + 200, SQ[1]);
run(2.5);
ok(D().left === M.PIECES && mesh.visible, "they lie there once the player has looked away");
ok(sent.length === 1 && sent[0][0] === "pass" && sent[0][1] === D().day, "a player who comes asks the room which are gone already");

s = game(at(7));
sent.length = 0;
run(0.1);
ok(D().left === M.PIECES && mesh.visible, "a player who starts in the morning finds them all at once");
run(9);
ok(sent.length === 2 && sent[1][0] === "pass", "a question that nobody answered is asked once more");
run(14);
ok(sent.length === 2, "and then no more");
s = game(at(7));
sent.length = 0;
run(2.5);
hear(9, "Bea", "roster", [D().day, 1 << 11]);
run(9);
ok(sent.length === 1 && D().left === M.PIECES - 1, "an answered one is not asked again");
s = game(at(7));
run(8);
ok(
  mesh.geometry.getAttribute("position").array.some((v) => v !== 0),
  "and they are drawn",
);
const pieces = D().pieces;
ok(rockets.label(s) === null && !spark.visible, "far from one there is nothing to pick up");
standAt(pieces[0], 5);
run(0.1);
ok(rockets.label(s) === null && spark.visible, "near one it twinkles");
standAt(pieces[0]);
run(0.1);
ok(rockets.label(s) === M.NAMES[pieces[0].kind] && rockets.at(s).x === pieces[0].x, "in reach it can be picked up");
s.player.mode = "drive";
ok(rockets.label(s) === null, "but not from a car");
s.player.mode = "walk";
sent.length = 0;
ok(rockets.use(s) && D().left === M.PIECES - 1 && bends === 1, "the player bends down and it is gone");
ok(sent.length === 1 && sent[0].join() === `mark,${D().day},1`, "friends hear of it");
ok(note() === M.leftText(M.PIECES - 1) && said.length === 0, "with nobody about, the line says how many are left");
ok(rockets.label(s) === null && !rockets.use(s), "it cannot be picked up twice");
run(6);
ok(note() === null, "the line goes away again");

bodies.push({ ...villager, x: pieces[1].x + 3, z: pieces[1].z });
standAt(pieces[1]);
rockets.use(s);
ok(said.length === 1 && M.THANKS.includes(said[0]) && note() === null, "a villager close by says thanks");
standAt(pieces[2]);
bodies[0] = { ...villager, x: pieces[2].x + 3, z: pieces[2].z };
rockets.use(s);
ok(said.length === 1 && note() === M.leftText(M.PIECES - 3), "but not for every single one in a row");
bodies[0] = { ...villager, x: pieces[3].x + 3, z: pieces[3].z, role: "driver" };
run(5);
standAt(pieces[3]);
rockets.use(s);
ok(said.length === 1, "somebody driving past says nothing");
bodies.length = 0;

sent.length = 0;
hear(9, "Bea", "mark", [D().day, 0b110000]);
ok(D().left === M.PIECES - 6 && D().gone === 0b111111, "what a friend picks up is gone here too");
hear(9, "Bea", "mark", [D().day + 1, 0b1000000]);
hear(9, "Bea", "mark", [D().day, 0]);
hear(9, "Bea", "mark", [D().day, "64"]);
hear(7, "Me", "mark", [D().day, 0b1000000]);
ok(D().gone === 0b111111, "another morning's message, a wrong one and the player's own echo change nothing");
hear(9, "Bea", "pass", [D().day]);
run(3);
ok(sent.length === 1 && sent[0].join() === `roster,${D().day},63`, "a friend who asks is told what is gone");
hear(9, "Bea", "pass", [D().day]);
hear(11, "Cai", "roster", [D().day, 0b1111111]);
run(3);
ok(sent.length === 1 && D().gone === 0b1111111, "but not when somebody who knows as much answered first");
hear(9, "Bea", "pass", [D().day]);
hear(11, "Cai", "roster", [D().day, 0b1]);
run(3);
ok(sent.length === 2, "an answer that knows less does not stop the player's own");
catchUp = false;
hear(9, "Bea", "pass", [D().day]);
run(3);
catchUp = true;
run(1);
ok(sent.length === 3, "an answer that found no room is sent again");
hear(9, "Bea", "pass", [D().day]);
run(3, true, true);
ok(sent.length === 4, "a friend who asks while the player has the map open is answered too");
hear(9, "Bea", "mark", [D().day, 0b1]);
run(3);
ok(sent.length === 5 && sent[4].join() === `roster,${D().day},127`, "a friend who knows less is told the rest");
hear(9, "Bea", "mark", [D().day, 0b1111111]);
run(3);
ok(sent.length === 5, "and one who knows it all is not");
refuseMark = true;
standAt(pieces[7]);
rockets.use(s);
refuseMark = false;
run(1);
ok(sent.length === 6 && sent[5].join() === `roster,${D().day},255`, "a pick-up that could not be told at once is told a moment later");
net.client.isOnline = false;
run(1);
ok(D().gone === 255 && D().left === M.PIECES - 8, "a dropped connection changes nothing on the square");
net.client.isOnline = true;
sent.length = 0;
run(2.5);
ok(D().gone === 255 && sent.length === 1 && sent[0][0] === "pass", "and when it is back the player asks the room again");

for (let i = 8; i < M.PIECES - 1; i++) {
  standAt(pieces[i]);
  rockets.use(s);
}
standAt(pieces[M.PIECES - 1]);
ok(rockets.use(s) && D().left === 0 && note() === M.LAST_ONE, "the last one clears the square and earns the thanks");
run(0.1);
ok(!mesh.visible && !spark.visible, "then nothing is drawn");

s.time = at(7) + 1440;
lookFrom(SQ[0] + 30, SQ[1], SQ[0] + 200, SQ[1]);
run(1);
ok(D().left === M.PIECES && D().gone === 0, "the next morning there are new ones");
standAt(D().pieces[0]);
const outside = rockets.label(s);
s.interior = "v1";
run(0.1);
ok(outside !== null && !mesh.visible && rockets.label(s) === null, "indoors they are neither drawn nor in reach");
s.interior = null;
s.time = at(12, 5) + 1440;
lookFrom(SQ[0] + 30, SQ[1], SQ[0], SQ[1]);
run(1);
ok(D().left > 0, "at noon they do not vanish before the player's eyes");
lookFrom(SQ[0] + 30, SQ[1], SQ[0] + 200, SQ[1]);
run(1);
ok(D().left === 0, "but are swept away behind the player's back");

s = game(at(7));
day(2027, 1, 20);
run(0.1);
ok(D().left === 0, "in late January nothing lies there");
day(2027, 1, 1);
online = net.client.isOnline = false;
s = game(at(7));
tries = 0;
run(3);
standAt(D().pieces[0]);
rockets.use(s);
run(3);
ok(D().left === M.PIECES - 1 && tries === 0, "playing alone it works without a room");
online = net.client.isOnline = true;
sent.length = 0;
s.player.x = SQ[0] + 400;
run(4);
ok(
  !sent.some((m) => m[0] === "pass") && sent.some((m) => m.join() === `roster,${D().day},1`),
  "back in a room the player tells what was picked up alone, and far from the square asks nothing",
);
s.player.x = SQ[0] + 30;
run(4);
ok(
  sent.some((m) => m[0] === "pass"),
  "back at the square the player asks",
);
standAt(D().pieces[1]);
refuseMark = true;
rockets.use(s);
refuseMark = false;
sent.length = 0;
net.client.room = "other";
lookFrom(SQ[0] + 30, SQ[1], SQ[0] + 200, SQ[1]);
run(1);
ok(D().gone === 0 && D().left === M.PIECES, "another room has its own square");
run(4);
ok(!sent.some((m) => m[0] === "roster"), "and is told nothing of the first room's");
online = net.client.isOnline = false;
run(0.1, false);
ok(!mesh.visible, "on the title screen nothing is drawn");

s = game(at(7));
world.collide = (p) => p.x < SQ[0];
run(0.1);
ok(
  D().pieces.every((p) => !p || p.x >= SQ[0] - 0.4),
  "pieces keep off the solid things of the square",
);

process.exit(bad ? 1 : 0);
