import { anything, loadFeature } from "./helpers/featureCtx.mjs";

const { M } = await loadFeature(`
  export { SnowballGlue } from "./src/snowball/index.ts";
  export { modT } from "./src/snowball/proto.ts";
  export { newPose } from "./src/npc/rig.ts";
  export { benchPose } from "./src/player/sit.ts";
  export { toLook } from "./src/net/identity.ts";
  export * as THREE from "three";`);
const { SnowballGlue, THREE, benchPose, modT, newPose, toLook } = M;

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
  const glue = new SnowballGlue(
    anything({ scene, world, places, getState: () => state, characterId: () => "aino", clockOffset: () => 0, active: () => null, net }),
  );
  glue.hudPanel = () => {};
  const hear = Object.values(listeners)[0];
  const marks = () => glue.splats.group.children.filter((m) => m.visible);
  /** The ball as this screen draws it, `side` pointing from the friend to the thrower. */
  const strike = (side, up = 1.25) => {
    const ball = { owner: ME, npc: -1, big: false, t0: remotes.now, steps: 30, vx: -side.x * 12, vz: -side.z * 12, mine: true, done: true };
    ball.hit = { kind: "remote", remote: FRIEND, x: AT.x + side.x * 0.35, y: AT.y + up, z: AT.z + side.z * 0.35, nx: side.x, ny: 0, nz: side.z, head: false };
    glue.balls.onHit(ball, ball.hit);
    return ball;
  };
  const told = (t0) => hear(FRIEND, "", "mark", [3, ME, modT(t0), 0, AT.x * 100, (AT.y + 1.25) * 100, (AT.z + 0.35) * 100, 16 * 5]);
  return { glue, friend, remotes, marks, strike, told };
}

const off = (m, f) => ({ x: m.position.x - f.held.x, y: m.position.y - f.held.y, z: m.position.z - f.held.z });
const outOf = (o) => Math.hypot(o.x, o.z);
const facing = (m) => new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion);

{
  const { glue, friend, marks, strike } = start();
  strike({ x: 0, z: 1 });
  glue.followFriends();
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
  glue.followFriends();
  const moved = off(m, friend);
  ok(Math.hypot(moved.x - back.x, moved.z - back.z) < 0.01, "it goes with the friend who moves");

  friend.held.yaw = Math.PI / 2;
  glue.followFriends();
  ok(off(m, friend).x > 0.1 && facing(m).x > 0.9, "and round with the friend who turns, the way the body turns");

  friend.held.yaw = 0;
  benchPose(friend.drawnPose, 0, 0, 0.48);
  glue.followFriends();
  ok(off(m, friend).y < 1.1, `it comes down with the friend who sits down (${off(m, friend).y.toFixed(2)} m)`);

  friend.cur.interior = "v1";
  glue.followFriends();
  ok(marks().length === 0, "and is gone when the friend goes in");
}

{
  const { glue, friend, marks, strike } = start();
  benchPose(friend.drawnPose, 0, 0, 0.48);
  strike({ x: 0, z: 1 }, 1.8);
  glue.followFriends();
  const o = off(marks()[0], friend);
  ok(o.y > 1 && o.y < 1.6, `a high ball at a seated friend stays on the head, not in the air above (${o.y.toFixed(2)} m)`);
}

for (const [name, side] of [
  ["left", { x: -1, z: 0 }],
  ["right", { x: 1, z: 0 }],
]) {
  const { glue, friend, marks, strike } = start();
  strike(side);
  glue.followFriends();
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
  glue.followFriends();
  ok(marks().length === 0, "the snow of a friend who left is gone too");
}

process.exit(bad ? 1 : 0);
