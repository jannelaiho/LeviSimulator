import fs from "node:fs";
import { anything, loadFeature } from "./helpers/featureCtx.mjs";

const { M } = await loadFeature(
  `
  export { SnowballGlue } from "./src/snowball/index.ts";
  export { newState } from "./src/sim/state.ts";
  export { modT } from "./src/snowball/proto.ts";
  export { newPose } from "./src/npc/rig.ts";
  export { benchPose } from "./src/player/sit.ts";
  export { toLook } from "./src/net/identity.ts";
  export { crashPose } from "./src/npc/anim.ts";
  export { loadBody } from "./src/npc/body/mesh.ts";
  export { CharacterBatch } from "./src/npc/rig.ts";
  export { Avatar } from "./src/player/avatar.ts";
  export { lookFromWire, lookToWire } from "./src/npcshare/wire.ts";
  export { makeLook } from "./src/npc/look.ts";
  export { Rng } from "./src/npc/rng.ts";
  export { FEAT } from "./src/npc/rigTypes.ts";
  export { default as feature } from "./src/snowball/snowball.feature.ts";
  export * as THREE from "three";`,
  { define: { "import.meta.url": '"file:///"' } },
);
const {
  Avatar,
  CharacterBatch,
  FEAT,
  Rng,
  SnowballGlue,
  THREE,
  benchPose,
  crashPose,
  feature,
  loadBody,
  lookFromWire,
  lookToWire,
  makeLook,
  modT,
  newPose,
  newState,
  toLook,
} = M;

const file = fs.readFileSync(new URL("../src/npc/body/character.bin", import.meta.url));
globalThis.fetch = async () => new Response(file);
await loadBody();

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const FRIEND = 7,
  ME = 3;
const AT = { x: -1310, y: 211, z: -1870 };
const world = anything({
  heightAt: () => AT.y,
  collide: () => false,
  pisteAt: () => null,
  isOnRoad: () => false,
  features: { lifts: [], spawns: [], venues: [] },
});
const places = { square: [0, 0], sculptures: [], santa: [500, 500], hotels: [], torch: { base: [300, 300] } };

function start() {
  const listeners = {};
  const state = { interior: null, player: { x: AT.x, y: AT.y, z: AT.z + 5, yaw: 0, mode: "walk" }, stats: { fun: 0, intox: 0 } };
  const friend = {
    id: FRIEND,
    visible: true,
    cur: { ...AT, yaw: 0, mode: "walk", flags: 0, interior: "" },
    held: { ...AT, yaw: 0 },
    drawnPose: newPose(),
    renderedLook: toLook([1, 1, 1, 1, 1, 0, 0]),
    group: new THREE.Group(),
    samples: [],
  };
  const remotes = { now: 1_700_000_000_000, serverNow: () => remotes.now, map: new Map([[FRIEND, friend]]), list: [friend] };
  const net = anything({
    client: { isOnline: true },
    selfId: ME,
    remotes,
    isMuted: () => false,
    sendQuest: () => true,
    listenQuest: (id, f) => (listeners[id] = f),
  });
  const scene = new THREE.Scene();
  const crowd = new CharacterBatch(8);
  const npcs = anything({ bodies: [], setOnDrawn: (f) => (crowd.onDrawn = f) });
  const avatar = new Avatar();
  const glue = new SnowballGlue(
    anything({ npcs, avatar, scene, world, places, getState: () => state, characterId: () => "aino", clockOffset: () => 0, active: () => null, net }),
  );
  glue.hudPanel = () => {};
  glue.update(0.02, false);
  const hear = Object.values(listeners)[0];
  const marks = () => glue.splats.group.children.filter((m) => m.visible);
  /** The ball as this screen draws it, `side` pointing from the friend to the thrower. */
  const strike = (side, up = 1.25, big = false) => {
    const ball = { owner: ME, npc: -1, big, t0: remotes.now, steps: 30, vx: -side.x * 12, vz: -side.z * 12, mine: true, done: true };
    ball.hit = { kind: "remote", remote: FRIEND, x: AT.x + side.x * 0.35, y: AT.y + up, z: AT.z + side.z * 0.35, nx: side.x, ny: 0, nz: side.z, head: false };
    glue.balls.onHit(ball, ball.hit);
    return ball;
  };
  const told = (t0, { by = ME, who = FRIEND, slot = -1, at = AT } = {}) =>
    hear(who, "", "mark", [3, by, modT(t0), 0, at.x * 100, (at.y + 1.25) * 100, (at.z + 0.35) * 100, 16 * 5 + slot + 1]);
  return { glue, crowd, npcs, avatar, friend, remotes, state, marks, strike, told };
}

const thrownAt = (t0) => ({
  ...{ owner: ME, npc: -1, big: false, mine: true, lob: false, aim: -1, match: 0, from: null, t0 },
  ...{ x: AT.x, y: AT.y + 1.5, z: AT.z + 8, vx: 0, vy: 2, vz: -12, wx: 0, wz: 0 },
});
const off = (m, f) => ({ x: m.position.x - f.held.x, y: m.position.y - f.held.y, z: m.position.z - f.held.z });
const outOf = (o) => Math.hypot(o.x, o.z);
const facing = (m) => new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion);

{
  const { glue, friend, marks, strike } = start();
  strike({ x: 0, z: 1 });
  glue.followPlayers();
  ok(marks().length === 1, "a hit leaves one mark");
  const [m] = marks();
  const back = off(m, friend);
  ok(
    outOf(back) > 0.12 && outOf(back) < 0.3 && back.z > 0.1,
    `it lies on the friend, on the side of the thrower (${outOf(back).toFixed(2)} m from the middle)`,
  );
  ok(Math.abs(back.y - 1.25) < 0.05, "and as high as the ball came");
  ok(facing(m).z > 0.9, "and it faces out");

  Object.assign(friend.held, { x: AT.x + 20, z: AT.z - 8 });
  glue.followPlayers();
  const moved = off(m, friend);
  ok(Math.hypot(moved.x - back.x, moved.z - back.z) < 0.01, "it goes with the friend who moves");

  friend.held.yaw = Math.PI / 2;
  glue.followPlayers();
  ok(off(m, friend).x > 0.1 && facing(m).x > 0.9, "and round with the friend who turns, the way the body turns");

  friend.held.yaw = 0;
  benchPose(friend.drawnPose, 0, 0, 0.48);
  glue.followPlayers();
  ok(off(m, friend).y < 1.1, `it comes down with the friend who sits down (${off(m, friend).y.toFixed(2)} m)`);

  friend.cur.interior = "v1";
  glue.followPlayers();
  ok(marks().length === 0, "and is gone when the friend goes in");
}

{
  const { glue, friend, marks, strike } = start();
  benchPose(friend.drawnPose, 0, 0, 0.48);
  strike({ x: 0, z: 1 }, 1.8);
  glue.followPlayers();
  const o = off(marks()[0], friend);
  ok(o.y > 1 && o.y < 1.6, `a high ball at a seated friend stays on the head, not in the air above (${o.y.toFixed(2)} m)`);
}

for (const [name, side] of [
  ["left", { x: -1, z: 0 }],
  ["right", { x: 1, z: 0 }],
]) {
  const { glue, friend, marks, strike } = start();
  strike(side);
  glue.followPlayers();
  const o = off(marks()[0], friend);
  ok(o.x * side.x > 0.2, `from the ${name} it lies outside the arm (${o.x.toFixed(2)} m)`);
}

{
  const { marks, strike, told } = start();
  const ball = strike({ x: 0, z: 1 });
  told(ball.t0);
  ok(marks().length === 1, "the friend's own word of the same hit adds no second mark");
  told(ball.t0 - 900);
  ok(marks().length === 2, "a hit that this screen did not see leaves its mark when the friend tells of it");
}

{
  const { glue, remotes, marks, strike } = start();
  strike({ x: 0, z: 1 });
  remotes.map.delete(FRIEND);
  glue.followPlayers();
  ok(marks().length === 0, "the snow of a friend who left is gone too");
}

{
  const { friend, marks, strike } = start();
  friend.renderedLook.feat |= FEAT.BACKPACK;
  strike({ x: 0, z: 1 });
  const o = off(marks()[0], friend);
  ok(o.z > 0.27, `on a friend with a backpack it lies on the pack, not inside (${o.z.toFixed(2)} m)`);
}

{
  const { marks, strike } = start();
  strike({ x: 0, z: 1 }, 1.85);
  const [m] = marks();
  ok(facing(m).y > 0.3 && facing(m).z > 0.3, "on the top of the head it leans in with the round of the head");
}

for (const big of [false, true]) {
  const { friend, marks, strike } = start();
  strike({ x: 0, z: 1 }, 1.85, big);
  const [m] = marks();
  const edge = off(m, friend).y + (m.scale.y / 2) * new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion).y;
  ok(edge < 1.97, `the upper edge of a ${big ? "big" : "small"} ball's snow is no higher than the helmet (${edge.toFixed(2)} m)`);
}

{
  const { friend, marks, strike } = start();
  strike({ x: 0, z: -1 }, 1.4);
  const o = off(marks()[0], friend);
  ok(-o.z < 0.16, `high on the chest it lies close, where the chest slopes in (${(-o.z).toFixed(2)} m)`);
}

{
  const { friend, marks, strike } = start();
  friend.drawnPose.elbowR = friend.drawnPose.elbowL = 1.5;
  strike({ x: 1, z: 0 }, 0.8);
  const o = off(marks()[0], friend);
  ok(o.y > 1.08, `with a bent elbow it stays on the upper arm, not in the air below (${o.y.toFixed(2)} m)`);
}

for (const kind of [0, 1])
  for (const z of [-1, 1]) {
    const { friend, marks, strike } = start();
    crashPose(friend.drawnPose, kind, 0, 0);
    strike({ x: 0, z }, 0.3);
    ok(facing(marks()[0]).y > 0.5, `on a friend who lies down (${kind}, from ${z}) it is on the upper side, not in the snow`);
  }

{
  const { glue, remotes, marks, told, friend } = start();
  const t0 = remotes.now;
  glue.balls.launch(thrownAt(t0));
  const run = (ms) => {
    for (let t = 0; t < ms; t += 20) {
      remotes.now += 20;
      glue.update(0.02, false);
    }
  };
  run(200);
  ok(marks().length === 0, "a ball in the air leaves nothing yet");
  ok(glue.balls.list.length === 1, "and is still flying");
  told(t0);
  run(1500);
  ok(
    marks().length === 1 && off(marks()[0], friend).z > 0.1,
    "the friend's word that comes before the ball lands here leaves one mark, on the side of the thrower",
  );
}

{
  const { glue, remotes, marks, told, friend } = start();
  const t0 = remotes.now;
  glue.balls.launch(thrownAt(t0));
  for (let t = 0; t < 2000; t += 20) {
    remotes.now += 20;
    glue.update(0.02, false);
  }
  ok(marks().length === 1 && off(marks()[0], friend).z > 0.1, "a ball that flies all the way leaves one mark");
  told(t0);
  ok(marks().length === 1, "and the friend's word after it no second one");
}

{
  const { remotes, friend, marks, strike, told } = start();
  const { t0 } = strike({ x: 0, z: 1 });
  remotes.map.set(8, { ...friend, id: 8 });
  told(t0, { who: 8 });
  ok(marks().length === 2, "another friend's hit is not taken for the same one");
  told(t0, { by: 9 });
  ok(marks().length === 3, "nor another thrower's");
  told(t0, { by: ME, slot: 2 });
  ok(marks().length === 4, "nor a villager's");
}

{
  const { friend, state, marks, told } = start();
  Object.assign(state.player, { x: AT.x, z: AT.z + 5 });
  told(1_700_000_000_000 - 900, { at: { ...AT, z: AT.z - 1.5 } });
  ok(off(marks()[0], friend).z > 0.1, "a friend drawn late at speed still gets it on the side of the thrower");
}

{
  const { glue, friend, marks, strike } = start();
  strike({ x: 0, z: 1 });
  const wall = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < 72; i++) glue.splats.surface(100 + i, 5, 100, wall, 1, "wall");
  const before = marks().map((m) => m.position.x);
  glue.followPlayers();
  ok(
    marks().length === 72 && marks().every((m, i) => m.position.x === before[i] && Math.abs(m.position.x - friend.held.x) > 50),
    "a mark used again on a wall stays there",
  );
  ok(new Set(marks().map((m) => m.geometry)).size === 1, "and is flat again");
}

{
  const hooks = {};
  const ctx = anything({ onFrame: (phase, fn) => (hooks[phase] = fn), state: () => ({ interior: null, player: {} }), scene: new THREE.Scene(), world });
  const glue = feature.mount(ctx);
  let followed = 0;
  glue.splats.followPlayers = () => followed++;
  hooks.afterRemotes?.({ dt: 0.02 });
  ok(followed === 1, "in the game the snow is moved right after the friends are drawn");
}

const from = (side, kind, x, y, z) => ({ kind, x: x + side.x * 0.4, y: y + 1.25, z: z + side.z * 0.4, nx: side.x, ny: 0, nz: side.z, head: false });
const ballFrom = (side, npc) => ({ owner: 9, npc, big: false, t0: 0, steps: 30, vx: -side.x * 12, vz: -side.z * 12, mine: false, done: true });

function villagers() {
  const game = start();
  const { glue, crowd } = game;
  const make = (seed, x) => ({
    x,
    y: AT.y,
    z: AT.z,
    yaw: 0,
    r: 0.35,
    h: 1.8,
    role: "local",
    kind: "person",
    look: makeLook(new Rng(seed), "street"),
    pose: newPose(),
  });
  const [hit, other] = [make(1, AT.x), make(2, AT.x + 1)];
  const draw = (...people) => {
    glue.update(0.02, false);
    crowd.begin();
    for (const v of people) crowd.add(v.x, v.y, v.z, v.yaw, v.pose, v.look, 0);
    crowd.end();
    glue.followPlayers();
  };
  const strikeOne = (side, body = hit) => glue.balls.onHit(ballFrom(side, -2), { ...from(side, "body", hit.x, hit.y, hit.z), body });
  return { ...game, hit, other, draw, strikeOne };
}

{
  const { marks, hit, other, draw, strikeOne } = villagers();
  const at = (m) => off(m, { held: hit });
  strikeOne({ x: 1, z: 1 });
  draw(other, hit);
  ok(marks().length === 1, "a hit leaves one mark on a villager");
  const [m] = marks();
  const first = at(m);
  ok(outOf(first) > 0.12 && outOf(first) < 0.3, `on the coat, not in the air (${outOf(first).toFixed(2)} m from the middle)`);
  ok(first.x > 0.05 && first.z > 0.05, "on the side of the thrower");
  for (const yaw of [Math.PI / 2, -Math.PI / 2, 2.5]) {
    hit.yaw = yaw;
    draw(hit, other);
    const want = new THREE.Vector3(first.x, 0, first.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    ok(Math.hypot(at(m).x - want.x, at(m).z - want.z) < 0.02, `it turns with the villager who turns by ${yaw.toFixed(1)}`);
  }
  Object.assign(hit, { x: AT.x + 30, y: AT.y + 4 });
  draw(other, hit);
  ok(outOf(at(m)) < 0.3 && Math.abs(at(m).y - first.y) < 0.02, "and goes along with one who walks off uphill");
  crashPose(hit.pose, 0, 0, 0);
  draw(other, hit);
  ok(at(m).y < 0.7, `it comes down with the villager who falls (${at(m).y.toFixed(2)} m)`);
  draw(other);
  ok(marks().length === 0, "it does not stay in the air when the villager is not drawn");
  const sent = [];
  lookToWire(hit.look, sent);
  const taken = { ...hit, look: lookFromWire(sent, 0) };
  draw(other, taken);
  ok(marks().length === 1, "and is back when another player takes the villager over");
}

{
  const { glue, hit, draw, strikeOne, marks } = villagers();
  strikeOne({ x: 0, z: 1 });
  draw();
  ok(marks().length === 0, "a villager hit out of sight has no snow in the air");
  draw(hit);
  ok(marks().length === 1, "but has it once in sight");
  for (let i = 0; i < 1200; i++) glue.update(0.02, false);
  draw(hit);
  ok(marks().length === 0, "and it melts");
}

{
  const { npcs, hit, draw, strikeOne, marks } = villagers();
  const deer = { ...hit, look: undefined, kind: "deer", role: null };
  npcs.bodies.push(deer);
  strikeOne({ x: 0, z: 1 }, deer);
  draw();
  const [m] = marks();
  ok(off(m, { held: deer }).z > 0.35 && facing(m).z > 0.9, "a reindeer has its snow on the side of the thrower");
  deer.yaw = Math.PI / 2;
  draw();
  ok(off(m, { held: deer }).x > 0.35 && facing(m).x > 0.9, "and it turns with the reindeer");
  npcs.bodies.length = 0;
  draw();
  ok(marks().length === 0, "and is gone with it");
}

{
  const { glue, avatar, state } = start();
  const p = { ...newState().player, x: AT.x, y: AT.y, z: AT.z, yaw: 0 };
  Object.assign(state, newState(), { player: p });
  const frame = () => {
    avatar.root.position.set(p.x, p.y, p.z);
    for (let i = 0; i < 80; i++) avatar.update(p, state.stats, 0.05, 0, 1);
    glue.followPlayers();
    avatar.root.updateMatrixWorld(true);
  };
  frame();
  glue.balls.onHit(ballFrom({ x: 0, z: 1 }, -2), from({ x: 0, z: 1 }, "self", p.x, p.y, p.z));
  frame();
  const m = avatar.root.children.find((c) => c.geometry?.type === "PlaneGeometry" && c.visible);
  const back = m.position.clone();
  ok(back.z > 0.1 && back.length() < 1.5 && Math.hypot(back.x, back.z) < 0.3, "snow on yourself lies on the coat, on the side of the thrower");
  p.yaw = Math.PI / 2;
  frame();
  ok(m.position.x > 0.1 && facing(m).x > 0.9, "and turns with you");
  const high = from({ x: 0, z: 1 }, "self", p.x, p.y + 0.6, p.z);
  glue.balls.onHit(ballFrom({ x: 0, z: 1 }, -2), high);
  frame();
  const top = avatar.root.children.at(-1);
  ok(top !== m && top.visible && top.position.y > 1.5, "a high ball leaves it on the head");
  avatar.headless = true;
  frame();
  ok(!top.visible && m.visible, "which is not seen from your own eyes, the rest is");
  avatar.headless = false;
  frame();
  ok(top.visible, "and is there again from outside");
}

process.exit(bad ? 1 : 0);
