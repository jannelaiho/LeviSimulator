import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { friendState } from "./helpers/friend.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const g = await bundleWorld(`
export { default as friendBodies } from "./src/friendBodies/friendBodies.feature.ts";
export { friendCars, setFriendCar, BODY_GAP_M, ROOM_GAP_M, LET_THROUGH_S } from "./src/friendBodies/rules.ts";
export { RemotePlayer, sampleFrom } from "./src/net/remotes.ts";
export { SharedLift } from "./src/friendBodies/sharedLift.ts";
export { newState } from "./src/sim/state.ts";
export { F } from "./src/net/protocol.ts";
export { joinToWire, JK } from "./src/bus/wire.ts";
export { Balls } from "./src/snowball/balls.ts";
export { outdoorEnv } from "./src/player/throwables.ts";
export { VEHICLE_SPECS } from "./src/sim/vehicleBase.ts";
export * as THREE from "three";
`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 60;
const { world, f } = buildWorld(g);
world.features ??= f;

const road = f.roads.flatMap((r) => r.points.map(([x, z]) => ({ x, z })));
const flat = road.find(({ x, z }) => {
  for (let dx = -8; dx <= 8; dx += 2)
    for (let dz = -8; dz <= 8; dz += 2) {
      const at = new g.THREE.Vector3(x + dx, world.heightAt(x + dx, z + dz), z + dz);
      if (world.collide(at, 1) || Math.abs(world.heightAt(x + dx, z + dz) - world.heightAt(x, z)) > 0.6) return false;
    }
  return true;
});
ok(!!flat, "there is open, level road to try it on");
const { x: X, z: Z } = flat;
const Y = world.heightAt(X, Z);

/** One player with real rules and one friend, whose drawn state is `cur`. */
function meet({ cur = {}, car = null, me = {}, room = null, roomWorld = null, handles = {}, online = true, muted = false }) {
  const s = g.newState(X, Z);
  Object.assign(s.player, { x: X, y: Y, z: Z + 2, mode: "walk", grounded: true, vx: 0, vz: 0, ...me });
  if (room) s.interior = { id: room, x: 0, y: 0, z: 2, yaw: 0, seat: -1, ...me.room };
  const c = g.sampleFrom(
    0,
    friendState({ mode: room ? "inside" : "walk", x: room ? 0 : X, y: room ? 0 : Y, z: room ? 0 : Z, interior: room ?? "", flags: g.F.grounded, ...cur }),
  );
  const friend = { id: 7, cur: c, visible: !room, muted, held: { x: c.x, y: c.y, z: c.z }, car };
  const ticks = [];
  const all = {
    net: { client: { isOnline: online }, remotes: { list: [friend] } },
    interiors: { remoteAt: () => friend.held },
    ...handles,
  };
  const avatar = { root: { position: { x: X, y: Y, z: Z } }, chairSide: 0 };
  g.friendBodies.mount({
    world,
    avatar,
    state: () => s,
    simWorld: new Proxy(world, { get: (w, k) => (k === "interior" ? () => roomWorld : typeof w[k] === "function" ? w[k].bind(w) : w[k]) }),
    get: (n) => all[n],
    maybe: (n) => all[n],
    onTick: (_phase, fn) => ticks.push(fn),
    onDispose: noop,
  });
  const at = room ? s.interior : s.player;
  const input = { forward: 0, right: 0 };
  let closest = Infinity;
  return {
    s,
    friend,
    at,
    avatar,
    remotes: all.net.remotes,
    /** walks with a wished speed for some seconds, as physics.ts does: the speed eases to it */
    go(vx, vz, seconds) {
      input.forward = vx || vz ? 1 : 0;
      for (let t = 0; t < seconds; t += DT) {
        s.player.vx += (vx - s.player.vx) * 0.2;
        s.player.vz += (vz - s.player.vz) * 0.2;
        s.player.speed = Math.hypot(s.player.vx, s.player.vz);
        at.x += s.player.vx * DT;
        at.z += s.player.vz * DT;
        for (const fn of ticks) fn({ state: s, dt: DT, input });
        closest = Math.min(closest, Math.hypot(at.x - friend.held.x, at.z - friend.held.z));
      }
      return closest;
    },
  };
}

{
  const m = meet({ me: { x: X + 0.1 } });
  const closest = m.go(0, -3, 1.6);
  ok(closest > 0.6, `walking at a friend a little off centre goes round them (closest ${closest.toFixed(2)} m)`);
  ok(m.at.z < Z - 0.5, "and carries on behind them");
}
{
  const m = meet({});
  const closest = m.go(0, -3, 1.4);
  ok(closest > 0.6 && m.at.z > Z, `walking dead straight at a friend stops in front of them (${closest.toFixed(2)} m)`);
  m.go(0, -3, 2.5);
  ok(m.at.z < Z - 1, "and whoever keeps pushing gets through, so nobody can be shut in");
  m.go(0, 0, 0.3);
  m.at.z = Z - 2;
  m.at.x = X;
  m.go(0, 0, 0.1);
  const back = m.go(0, 3, 0.8);
  ok(m.at.z < Z && back < 1, "once apart, the friend stops them again");
}
{
  const m = meet({ me: { z: Z + 0.2 } });
  m.go(0, 0, 1);
  ok(Math.abs(m.at.z - Z - 0.2) < 1e-6, "whoever stands still is not moved by a friend who walks into them");
}
{
  const m = meet({ me: { z: Z + 2.5, mode: "ski" } });
  m.s.player.vz = -12;
  m.go(0, -12, 0.4);
  ok(m.at.z < Z - 1.5 && Math.abs(m.s.player.vz + 12) < 1, "a skier who brushes a friend at speed is turned aside, not stopped");
}
for (const [what, o] of [
  ["a muted player", { muted: true }],
  ["a friend who lies on the ground", { cur: { flags: g.F.grounded | g.F.down } }],
  ["a friend in the bus", { cur: { vcol: g.joinToWire(g.JK.bus) } }],
  ["a friend on a roof above", { cur: { y: Y + 3 } }],
  ["friends who dance the conga together", { handles: { conga: { active: true } } }],
]) {
  const m = meet(o);
  m.go(0, -3, 1.4);
  ok(m.at.z < Z - 1, `${what} is no obstacle`);
}
for (const kind of ["car", "van", "snowmobile", "snowcat"]) {
  const car = { kind, x: X, y: Y, z: Z, yaw: Math.PI / 2, speed: 0 };
  const half = g.VEHICLE_SPECS[kind].wid / 2;
  const m = meet({ cur: { mode: "drive", vehicle: kind }, car, me: { z: Z + 4 } });
  m.go(0, -3, 1.6);
  ok(m.at.z - Z > half + 0.3, `a friend's ${kind} stops a walker at its side (${(m.at.z - Z - half).toFixed(2)} m from it)`);
  m.go(0, -3, 2);
  ok(m.at.z - Z > half + 0.3, "and holds longer than a person does");
  m.go(0, -3, 5);
  ok(m.at.z < Z - half, "but lets through whoever keeps pushing");
}
{
  const car = { kind: "van", x: X, y: Y, z: Z, yaw: 0, speed: 0 };
  const m = meet({ cur: { mode: "drive", vehicle: "van" }, car, me: { z: Z + 0.5, x: X + 0.5 } });
  let most = 0;
  for (let i = 0; i < 60; i++) {
    const { x, z } = m.at;
    m.go(0, 0, DT / 2);
    most = Math.max(most, Math.hypot(m.at.x - x, m.at.z - z));
  }
  ok(Math.abs(m.at.x - X) > g.VEHICLE_SPECS.van.wid / 2 + 0.3, "whoever stands where a friend's van arrives is moved out of it");
  ok(most < 0.2, `and not in one jump (${most.toFixed(2)} m a tick at most)`);
}
{
  const roomWorld = { collide: () => false, floorAt: () => 0 };
  const m = meet({ room: "v28", roomWorld });
  const closest = m.go(0, -3, 1.4);
  ok(closest > 0.5, `a friend in a room stops a walker (${closest.toFixed(2)} m)`);
  const wall = { floorAt: () => 0, collide: (p) => p.x > 0.3 && ((p.x = 0.3), true) };
  const n = meet({ room: "v28", roomWorld: wall, me: { room: { x: 0.25 } } });
  n.go(0, -3, 1.4);
  ok(n.at.x <= 0.3, "and never pushes them into a wall");
}

const state = { player: { x: X, y: Y, z: Z }, drive: { vehicles: [] } };
g.setFriendCar(0, { kind: "van", x: X, y: Y + 0.3, z: Z, yaw: Math.PI / 2, seatUp: 0.3 });
ok(g.friendCars.length === 1 && Math.abs(g.friendCars[0].y - Y) < 1e-9, "a friend's van stands on its wheels, not on its seat");
const env = g.outdoorEnv(world, new g.THREE.Group(), () => state);
const n = new g.THREE.Vector3();
const bottle = new g.THREE.Vector3(X, Y + 1, Z + 0.7);
ok(env.wall(bottle, 0.1, n, Y + 1)?.car && bottle.z > Z + 0.9, "a thrown bottle bounces off a friend's van");
const hits = [];
const balls = new g.Balls({
  scene: new g.THREE.Scene(),
  world,
  npcs: { hittables: (out) => void (out.length = 0), bodies: [], police: { debug: () => ({ vans: [] }) } },
  getState: () => state,
  self: () => null,
  others: () => [],
  selfId: () => 1,
  targets: null,
});
balls.onHit = (_b, h) => hits.push(h);
balls.launch({
  owner: 1,
  npc: -1,
  big: false,
  t0: 0,
  x: X,
  y: Y + 1.2,
  z: Z + 6,
  vx: 0,
  vy: 1,
  vz: -14,
  wx: 0,
  wz: 0,
  mine: true,
  lob: false,
  aim: -1,
  match: 0,
  from: null,
});
for (let t = 0; t <= 3000 && !hits.length; t += 20) balls.update(t);
ok(hits[0]?.kind === "car" && hits[0].z > Z && hits[0].leaves, `a snowball hits a friend's van and leaves no mark in the air (${hits[0]?.kind})`);
g.friendCars.length = 0;

{
  const wall = X + 20;
  const walled = {
    collide(p, r) {
      const hit = p.x > wall - r;
      if (hit) p.x = wall - r;
      return hit;
    },
  };
  for (const [mode, metres] of [
    ["drive", 0.9],
    ["ski", 0.3],
  ]) {
    const r = new g.RemotePlayer(3, "x", { jacket: 1, pants: 1, hat: 1, skin: 1, gear: 1, scale: 1 });
    const pose = (t) => friendState({ mode, x: wall - 3 - (500 - t) * 0.014, y: Y, z: Z, speed: 14, vehicle: mode === "drive" ? "car" : null });
    for (let t = 0; t <= 500; t += 100) r.push(g.sampleFrom(t, pose(t)));
    const free = r.sampleAt(750);
    ok(free.x > wall - metres + 0.1, `a stalled ${mode} is guessed on for a moment, here into a wall (${(free.x - wall).toFixed(1)} m past it)`);
    r.stopAtWall(free, walled);
    ok(free.x <= wall - metres && free.x > wall - metres - 0.8, `and is drawn no further than the wall (${(wall - free.x).toFixed(1)} m before it)`);
    const early = r.sampleAt(550);
    const { x } = early;
    r.stopAtWall(early, walled);
    ok(early.x === x, "a guess that meets no wall is left alone");
  }
}

{
  const level = () => 0;
  for (const [type, kind] of [
    ["chair_lift", "chair"],
    ["gondola", "cabin"],
    ["t-bar", "tow"],
  ]) {
    const liftId = f.lifts.find((l) => l.type === type).id;
    const m = meet({ me: { mode: "lift", liftId } });
    const lift = new g.SharedLift();
    let theirs;
    for (let i = 0; i < 120; i++) {
      lift.begin(DT);
      m.remotes.placeMe(lift, 1, DT);
      theirs = lift.place(7, kind, { x: X, y: Y, z: Z, yaw: 0 }, DT, level);
    }
    ok(
      kind === "tow" ? theirs.hasChair && m.avatar.chairSide === 0 : !theirs.hasChair && m.avatar.chairSide > 0.3,
      `on a ${type} my own ride makes room for a friend's`,
    );
    m.s.player.mode = "ski";
    m.remotes.placeMe(lift, 1, DT);
    ok(m.avatar.chairSide === 0, "and is put back once off it");
  }
  /** One screen: me at `z` 0 of the line, friends by how far ahead of me they are; everybody rides towards -z. */
  const ride = (me, friends, kind, seconds, lift = new g.SharedLift(), from = 0) => {
    const drawn = new Map();
    let worst = 0;
    for (let t = from; t < from + seconds; t += DT) {
      const z = -4.5 * t;
      lift.begin(DT);
      const mine = me === null ? null : lift.place(me, kind, { x: 0, y: 5, z, yaw: 0 }, DT, level);
      if (mine) drawn.set(me, { x: mine.x, z: mine.z - z, y: mine.y, chair: mine.hasChair, side: mine.chairSide });
      for (const [id, ahead] of friends) {
        const a = typeof ahead === "function" ? ahead(t) : ahead;
        const r = lift.place(id, kind, { x: 0, y: 5, z: z - a, yaw: 0 }, DT, level);
        const was = drawn.get(id);
        if (was) worst = Math.max(worst, Math.hypot(r.x - was.x, r.z - z - was.z) / DT);
        drawn.set(id, { x: r.x, z: r.z - z, y: r.y, chair: r.hasChair, side: r.chairSide });
      }
    }
    return { drawn, worst, lift };
  };
  const apart = (drawn) => {
    const all = [...drawn.values()];
    let least = Infinity;
    for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) least = Math.min(least, Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z));
    return least;
  };
  const chairs = (drawn) => [...drawn.values()].filter((d) => d.chair).length;

  const two = ride(1, [[2, 0.2]], "chair", 3);
  ok(apart(two.drawn) > 0.6 && chairs(two.drawn) === 1, `two who board together sit side by side in one chair (${apart(two.drawn).toFixed(2)} m)`);
  ok(two.drawn.get(1).x === 0 && two.drawn.get(1).z === 0, "and my own place does not move");
  const later = ride(1, [[2, -5.7]], "chair", 4);
  ok(
    chairs(later.drawn) === 1 && apart(later.drawn) < 0.7 && later.worst < 14,
    `one who boards a second later comes up to the same chair (${later.worst.toFixed(1)} m/s at most)`,
  );
  const other = ride(2, [[1, -0.2]], "chair", 3);
  ok(two.drawn.get(2).x > 0 && other.drawn.get(1).x < 0, "both see the same one on the right");
  ok(Math.abs(two.drawn.get(1).side - 0.317) < 0.02, "the chair is drawn with me on the left half of its bench");
  const four = ride(
    3,
    [
      [1, 0.5],
      [2, -1],
      [9, 1.5],
    ],
    "chair",
    4,
  );
  ok(apart(four.drawn) > 0.6 && chairs(four.drawn) === 1, `four fill one chair (${apart(four.drawn).toFixed(2)} m apart)`);
  const cabin = ride(
    3,
    [
      [1, 0.5],
      [2, -1],
    ],
    "cabin",
    4,
  );
  ok(apart(cabin.drawn) > 0.6 && chairs(cabin.drawn) === 1, "three share a cabin");
  const watched = ride(
    null,
    [
      [1, 0],
      [2, 0.4],
    ],
    "chair",
    3,
  );
  ok(apart(watched.drawn) > 0.6 && chairs(watched.drawn) === 1, "two friends seen from the snow share a chair too");
  const far = ride(1, [[2, 9]], "chair", 2);
  ok(chairs(far.drawn) === 2 && far.drawn.get(2).z === -9, "somebody further up the line keeps their own chair");
  const alone = ride(1, [], "chair", 2);
  ok(alone.drawn.get(1).side === 0, "alone, the chair is where it always was");
  const pass = ride(1, [[2, (t) => 3 * t - 12]], "chair", 9);
  ok(pass.worst < 16 && chairs(pass.drawn) === 2, `one who fast-forwards past slides over and on without a jump (${pass.worst.toFixed(1)} m/s at most)`);
  const left = ride(
    null,
    [
      [2, 0.4],
      [3, 0.8],
    ],
    "chair",
    2,
    ride(
      1,
      [
        [2, 0.4],
        [3, 0.8],
      ],
      "chair",
      3,
    ).lift,
    3,
  );
  ok(chairs(left.drawn) === 1 && apart(left.drawn) > 0.6, "when the first gets off, the others go on in one chair");
  for (const at of [0, 0.3, -0.3, 1.5]) {
    const tow = ride(1, [[2, at]], "tow", 9);
    ok(
      apart(tow.drawn) >= 1.98 && tow.drawn.get(2).x === 0 && tow.drawn.get(2).y < 0.02,
      `on a drag lift one boarding ${at} m ahead is towed clear of me, on the snow (${apart(tow.drawn).toFixed(2)} m)`,
    );
  }
  const queue = ride(
    1,
    [
      [2, 0.2],
      [3, 0.4],
      [4, -0.2],
    ],
    "tow",
    9,
  );
  ok(apart(queue.drawn) >= 1.98, `four at once on a drag lift are all clear of each other (${apart(queue.drawn).toFixed(2)} m)`);
}

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
