import { installBody } from "./helpers/body.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { FriendScreen, friendClock, friendState } from "./helpers/friend.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const g = await bundleWorld(`
export { default as friendBodies } from "./src/friendBodies/friendBodies.feature.ts";
export { friendCars, BODY_GAP_M, ROOM_GAP_M, LET_THROUGH_S } from "./src/friendBodies/rules.ts";
export { RemotePlayers, sampleFrom } from "./src/net/remotes.ts";
export { setShadowReach } from "./src/render/outOfSight.ts";
export { Lifts } from "./src/world/lifts.ts";
export { default as liftClock } from "./src/world/liftClock.feature.ts";
export { makeSimWorld } from "./src/player/worldAdapter.ts";
export { stepLift, stepCrashed, isSurfaceLift, liftPace } from "./src/sim/physics.ts";
export { LiftExitGlue } from "./src/player/liftExit.ts";
export { exitLift } from "./src/sim/liftExit.ts";
export { Avatar } from "./src/player/avatar.ts";
export { seatOnLine } from "./src/friendBodies/rope.ts";
export { SharedLift } from "./src/friendBodies/sharedLift.ts";
export { installBody } from "./src/npc/body/mesh.ts";
export { newState } from "./src/sim/state.ts";
export { crash } from "./src/sim/crashState.ts";
export { applyBrawlCommand, stepBrawl } from "./src/sim/brawl.ts";
export { stepLiftDrop } from "./src/sim/liftExit.ts";
export { F } from "./src/net/protocol.ts";
export { joinToWire, JK } from "./src/bus/wire.ts";
export { Balls, leavesMark } from "./src/snowball/balls.ts";
export { outdoorEnv } from "./src/player/throwables.ts";
export { VEHICLE_SPECS } from "./src/sim/vehicleBase.ts";
export * as THREE from "three";
`);
installBody(g);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 60;
const { world, f, hf, glow, lights, lifts } = buildWorld(g);
const onLifts = g.makeSimWorld({ ...world });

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
  const friend = { id: 7, cur: c, visible: !room, muted, held: { x: c.x, y: c.y, z: c.z, yaw: c.yaw }, velocityX: 0, velocityZ: 0, car };
  const ticks = [];
  const all = {
    net: { client: { isOnline: online }, remotes: { list: [friend], lift: new g.SharedLift() } },
    interiors: { remoteAt: () => friend.held },
    ...handles,
  };
  const avatar = { root: { position: { x: X, y: Y, z: Z } }, chairSide: 0 };
  g.friendBodies.mount({
    world,
    avatar,
    state: () => s,
    simWorld: new Proxy(world, {
      get: (w, k) => (k === "interior" ? () => roomWorld : k === "liftPath" ? onLifts.liftPath : typeof w[k] === "function" ? w[k].bind(w) : w[k]),
    }),
    get: (n) => all[n],
    maybe: (n) => all[n],
    onTick: (_phase, fn) => ticks.push(fn),
    onDispose: noop,
  });
  const at = room ? s.interior : s.player;
  const input = { forward: 0, right: 0 };
  let closest = Infinity;
  const tick = () => {
    for (const fn of ticks) fn({ state: s, dt: DT, input });
  };
  return {
    tick,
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
        tick();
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
  m.go(0, -3, 0.7);
  ok(m.at.z > Z, "and still after 1.5 s of pushing");
  m.go(0, -3, 1.8);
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
for (const [mode, x] of [
  ["ski", 0.05],
  ["walk", 0.05],
  ["ski", 0.4],
]) {
  const m = meet({ me: { x: X + x, y: Y + 3, z: Z, mode, grounded: false } });
  let inHead = 0;
  for (let vy = 0; m.at.y > Y; vy += 9.81 * DT) {
    m.at.y -= vy * DT;
    m.s.player.speed = vy;
    m.tick();
    if (m.at.y < Y + 1.6 && Math.hypot(m.at.x - X, m.at.z - Z) < 0.5) inHead++;
  }
  ok(inHead === 0 && Math.hypot(m.at.x - X, m.at.z - Z) > 0.7, `falling on a friend's head in mode ${mode}, ${x} m off, ends beside them and not in them`);
}
const isDown = (s) => (s.player.mode === "crashed" ? !!s.player.fall : (s.brawl?.downT ?? 0) > 0);
/** The points between hips and chest, and hips and knees, of somebody who lies; one point for somebody who stands. */
const lyingLine = (at, yaw, lies) => {
  const line = [];
  for (let d = -0.55; d < 0.56; d += 0.05) line.push([at.x - Math.sin(yaw) * (lies ? d : 0), at.z - Math.cos(yaw) * (lies ? d : 0)]);
  return line;
};
const bodyGap = (a, b) => Math.min(...a.map(([ax, az]) => Math.min(...b.map(([bx, bz]) => Math.hypot(ax - bx, az - bz)))));
/** Lets a crashed player slide by the game's own rules until they lie; `gap` is the least distance from the friend to the lying body. */
function slide(m, { seconds = 4, step = (s) => g.stepCrashed(s, onLifts, DT) } = {}) {
  const p = m.s.player;
  const friend = { ...m.friend.held };
  const friendLies = m.friend.cur.mode === "crashed" || !!(m.friend.cur.flags & g.F.down);
  let gap = Infinity;
  let jump = 0;
  for (let t = 0; t < seconds; t += DT) {
    step(m.s);
    const { x, z } = p;
    m.tick();
    jump = Math.max(jump, Math.hypot(p.x - x, p.z - z));
    if (p.y > Y + 1.6) continue;
    gap = Math.min(gap, bodyGap(lyingLine(p, p.yaw, isDown(m.s)), lyingLine(friend, friend.yaw, friendLies)));
  }
  const still = m.friend.held.x === friend.x && m.friend.held.z === friend.z;
  return { gap, jump, still };
}
for (const [speed, from] of [
  [20, 6],
  [20, 2.5],
  [10, 4],
  [6, 3],
  [3.5, 1.7],
])
  for (const off of [0, 0.3, -0.3]) {
    const m = meet({ me: { x: X + off, z: Z + from, mode: "ski" } });
    const p = m.s.player;
    p.vz = -speed;
    g.crash(m.s);
    const { gap, jump, still } = slide(m);
    ok(gap > 0.55 && still, `a fall at ${speed} m/s from ${from} m, ${off} m off a friend's middle, does not go through them (${gap.toFixed(2)} m)`);
    ok(jump < 0.16, `and is led aside without a leap (${jump.toFixed(2)} m a tick at most)`);
    if (speed >= 10) ok(p.z < Z - 1, "and slides on behind them");
  }
{
  const down = meet({ cur: { y: Y - 1.6 }, me: { z: Z + 4.5, mode: "crashed", vz: -20, speed: 20 } });
  down.tick();
  down.tick();
  ok(down.at.x !== X, "on a steep slope a fall is led round a friend further down in good time");
  const below = meet({ cur: { y: Y - 1.6 }, me: { z: Z + 0.6, mode: "crashed", vz: -20, speed: 20 } });
  below.tick();
  below.tick();
  ok(below.at.x === X, "but not round one who stands under a ledge");
  const real = world.collide;
  for (const [speed, from, room] of [
    [20, 5, 0.3],
    [10, 5, 0.3],
    [5, 2, 0.3],
    [20, 5, 0.68],
  ]) {
    const m = meet({ me: { x: X + 0.1, z: Z + from, mode: "ski" } });
    m.s.player.vz = -speed;
    g.crash(m.s);
    world.collide = (p) => p.x > X + room && ((p.x = X + room), true);
    const { gap } = slide(m);
    world.collide = real;
    if (room < 0.5) ok(gap > 0.5 && m.at.z > Z, `a fall at ${speed} m/s between a friend and a wall stops against the friend (${gap.toFixed(2)} m)`);
    else ok(gap > 0.6 && m.at.z < Z - 1, `and slides on where the wall leaves ${room} m (${gap.toFixed(2)} m)`);
  }
  const far = meet({ me: { x: X + 0.9, z: Z + 6, mode: "ski" } });
  far.s.player.vz = -20;
  g.crash(far.s);
  ok(slide(far).jump === 0, "a fall that passes beside a friend is left alone");
  const m = meet({ me: { x: X, z: Z + 0.5, mode: "crashed", crashT: 1, fall: { t: 1, pt: 0, phase: 1, lie: 1, up: 1, h: 0, ct: 1 } } });
  ok(slide(m, { seconds: 0.5 }).jump === 0, "nobody who has come to lie is pushed about");
}
for (const [what, cur] of [
  ["crashed", { mode: "crashed" }],
  ["was knocked down", { flags: g.F.grounded | g.F.down }],
])
  for (const speed of [20, 10, 6, 3])
    for (const [yaw, off] of [
      [0, 0],
      [Math.PI / 2, 0.1],
      [Math.PI / 4, -0.3],
    ]) {
      const m = meet({ cur: { ...cur, yaw }, me: { x: X + off, z: Z + (speed > 6 ? 5 : 1.9), mode: "ski" } });
      m.s.player.vz = -speed;
      g.crash(m.s);
      const { gap, still } = slide(m);
      ok(gap > 0.5 && still, `a fall at ${speed} m/s does not end in a friend who ${what} and lies at ${yaw.toFixed(1)}, ${off} m off (${gap.toFixed(2)} m)`);
    }
for (const [yaw, off] of [
  [0.4, 0],
  [0.8, 0.3],
]) {
  const m = meet({ cur: { mode: "crashed", yaw }, me: { x: X + off, z: Z + 2.4, mode: "ski" } });
  m.s.player.vz = -4;
  g.crash(m.s);
  const { gap } = slide(m);
  ok(gap > 0.5, `a slow fall stops short of the chest and legs of a friend who lies at ${yaw}, ${off} m off (${gap.toFixed(2)} m)`);
}
const byRules = (s) => (g.stepBrawl(s, onLifts, DT) || (s.player.mode === "crashed" && g.stepCrashed(s, onLifts, DT)), undefined);
const knockDown = (m, dx, dz, strength = 3) => g.applyBrawlCommand(m.s, { a: "getHit", strength, dx, dz, by: "car" }, onLifts);
for (const [from, off] of [
  [1.5, 0],
  [1.5, 0.3],
  [2, -0.2],
  [1, 0.2],
]) {
  const m = meet({ me: { x: X + off, z: Z + from } });
  knockDown(m, 0, -1);
  const { x } = m.at;
  const { gap, still } = slide(m, { step: byRules, seconds: 1.5 });
  const start = bodyGap(lyingLine({ x, z: Z + from }, 0, true), [[X, Z]]);
  ok(
    gap > Math.min(0.5, start - 0.15) && still,
    `somebody knocked down on foot ${from} m from a friend, ${off} m off, does not slide through them (${gap.toFixed(2)} m)`,
  );
}
{
  const m = meet({ me: { z: Z + 0.9 } });
  knockDown(m, 0, 1);
  slide(m, { step: byRules, seconds: 1.5 });
  ok(
    m.at.z > Z + 1.5 && Math.abs(m.at.x - X) < 0.1,
    `whoever a friend knocks down flies away from them as before (${(m.at.x - X).toFixed(2)}, ${(m.at.z - Z).toFixed(2)})`,
  );
  m.s.player.vx = m.s.player.vz = 0;
  m.friend.held.z = m.at.z;
  m.friend.held.x = m.at.x + 0.3;
  const { x, z } = m.at;
  for (let i = 0; i < 20; i++) m.tick();
  ok(m.at.x === x && m.at.z === z, "and lies still while the friend walks up and stands over them");
}
for (const [strength, from] of [
  [1, 0.75],
  [1, 0.9],
  [2, 0.75],
  [2, 0.9],
]) {
  const flown = [true, false].map((online) => {
    const m = meet({ me: { z: Z + from }, online });
    m.s.brawl = { ...m.s.brawl, groggy: 0.99 };
    g.applyBrawlCommand(m.s, { a: "getHit", strength, dx: 0, dz: 1, by: "person" }, onLifts);
    ok(isDown(m.s), `a dazed player goes down from a blow of strength ${strength}`);
    slide(m, { step: byRules, seconds: 1.5 });
    return m.at.z - Z - from;
  });
  ok(
    Math.abs(flown[0] - flown[1]) < 0.02,
    `and is thrown ${flown[0].toFixed(2)} m from ${from} m away, as by a blow without a friend's body (${flown[1].toFixed(2)} m)`,
  );
}
for (const from of [0.75, 0.85, 1.2]) {
  const m = meet({ me: { z: Z + from } });
  m.s.brawl = { ...m.s.brawl, groggy: 0.99 };
  g.applyBrawlCommand(m.s, { a: "getHit", strength: 1, dx: 0, dz: -1, by: "person" }, onLifts);
  slide(m, { step: byRules, seconds: 1.5 });
  const rest = bodyGap(lyingLine(m.at, m.at.yaw, true), [[X, Z]]);
  ok(rest > 0.5, `somebody knocked gently into a friend ${from} m behind them comes to lie beside them (${rest.toFixed(2)} m)`);
}
for (const [what, wall, yaw, z] of [
  ["in the open", Infinity, 0, 1.6],
  ["in the open, across", Infinity, Math.PI / 2, 1.6],
  ["by a wall", 0.1, 0, 1.6],
  ["by a counter", 0.3, 0, 1.6],
]) {
  const room = { collide: (p) => p.x > wall && ((p.x = wall), true), floorAt: () => 0 };
  const m = meet({ room: "v28", roomWorld: room, me: { mode: "inside", room: { x: 0.05, z, yaw } } });
  const sim = { interior: () => room };
  m.s.brawl = { ...m.s.brawl, downT: 3, downTotal: 3, downBack: false };
  m.s.player.vz = -5;
  let least = Infinity;
  for (let t = 0; t < 1.5; t += DT) {
    g.stepBrawl(m.s, sim, DT);
    m.tick();
    least = Math.min(least, bodyGap(lyingLine(m.at, m.at.yaw, true), [[0, 0]]));
  }
  ok(least > 0.29, `somebody knocked down in a bar ${what} does not slide through a friend (${least.toFixed(2)} m)`);
}
{
  const m = meet({ me: { x: X + 0.05, z: Z + 0.75, mode: "ski" } });
  m.s.player.vz = -8;
  g.crash(m.s);
  let deep = 0;
  for (let i = 0; i < 30; i++) {
    g.stepCrashed(m.s, onLifts, DT);
    m.tick();
    if (bodyGap(lyingLine(m.at, m.at.yaw, true), [[X, Z]]) < 0.5) deep++;
  }
  ok(deep <= 4, `after running into a friend at speed the fall is clear of them in four ticks at the most (${deep})`);
}
const slidingFriend = (z, vz) => {
  const m = meet({ cur: { mode: "crashed", z }, me: { z: Z + 1.9, mode: "crashed", vz: -6, speed: 6, crashT: 9 } });
  m.friend.velocityZ = vz;
  m.tick();
  m.tick();
  return m;
};
ok(slidingFriend(Z + 0.5, -6).at.x === X, "a fall behind a friend who slides on as fast is not led round them");
ok(slidingFriend(Z + 3.2, -7).s.player.vz === -6, "and a friend who slides into it from behind does not speed it up");
/** Two players on two screens: each sees the other `late` seconds late, and only ever moves themselves. */
function collide({ speed, off, late, mode, away = [0, -1] }) {
  const a = meet({ me: { x: X + off, z: Z + 0.8, mode: "ski" } });
  const b = meet({ me: { x: X, z: Z, mode } });
  const seen = { a: [], b: [] };
  const show = (from, to, log) => {
    const { x, y, z, yaw, vx, vz } = from.s.player;
    log.push({ x, y, z, yaw, vx, vz, mode: from.s.player.mode, down: isDown(from.s) });
    const v = log[Math.max(0, log.length - 1 - Math.round(late / DT))];
    Object.assign(to.friend.held, { x: v.x, y: v.y, z: v.z, yaw: v.yaw });
    Object.assign(to.friend.cur, { mode: v.mode, y: v.y, yaw: v.yaw, flags: g.F.grounded | (v.down && v.mode !== "crashed" ? g.F.down : 0) });
    to.friend.velocityX = v.vx;
    to.friend.velocityZ = v.vz;
  };
  a.s.player.vz = -speed * 0.4;
  g.crash(a.s);
  let gap = Infinity;
  for (let t = 0; t < 5; t += DT) {
    if (Math.abs(t - late) < DT / 2) {
      if (mode === "ski") g.crash(b.s);
      else knockDown(b, away[0], away[1]);
      b.s.player.vx = away[0] * speed * 0.5;
      b.s.player.vz = away[1] * speed * 0.5;
    }
    byRules(a.s);
    byRules(b.s);
    show(a, b, seen.a);
    show(b, a, seen.b);
    a.tick();
    b.tick();
    if (isDown(a.s) && isDown(b.s) && t > late + 0.1) gap = Math.min(gap, bodyGap(lyingLine(a.at, a.at.yaw, true), lyingLine(b.at, b.at.yaw, true)));
  }
  return gap;
}
for (const speed of [14, 20])
  for (const mode of ["walk", "ski"])
    for (const late of [0.05, 0.15, 0.3])
      for (const [off, away] of [
        [0, [0, -1]],
        [0.3, [-0.35, -0.94]],
        [0, [0, 0]],
      ]) {
        const gap = collide({ speed, off, late, mode, away });
        ok(gap > 0.45, `after a hit at ${speed} m/s on a friend in mode ${mode}, seen ${late} s late, thrown ${away}, the two lie apart (${gap.toFixed(2)} m)`);
      }
for (const kind of ["car", "van"]) {
  const car = { kind, x: X, y: Y, z: Z, yaw: Math.PI / 2, speed: 0 };
  const m = meet({ cur: { mode: "drive", vehicle: kind }, car, me: { z: Z + 6, mode: "ski" } });
  m.s.player.vz = -20;
  g.crash(m.s);
  slide(m);
  ok(m.at.z > Z + g.VEHICLE_SPECS[kind].wid / 2, `a fall ends against a friend's ${kind} (${(m.at.z - Z).toFixed(2)} m)`);
}
for (const [h, vx, off] of [
  [4, 0, 0.1],
  [4, 5, -2],
  [9, 5, -5],
  [9, 0, 0],
]) {
  const m = meet({ me: { x: X + off, y: Y + h, z: Z, vx, mode: "crashed", grounded: false, crashT: 9 } });
  m.s.player.liftDrop = { h, kind: 1, t: 0, landed: false, lt: 0, impact: 0, deep: false, liftId: "", liftType: "chair_lift", liftS: 0 };
  const { gap, still } = slide(m, { step: (s) => g.stepLiftDrop(s, onLifts, DT) || g.stepCrashed(s, onLifts, DT) });
  ok(gap > 0.5 && still, `a jump off a chair ${h} m up at ${vx} m/s comes down beside a friend and not in them (${gap.toFixed(2)} m)`);
}
{
  const m = meet({ me: { x: X, y: Y + 2, z: Z + 3, mode: "ski", grounded: false } });
  m.go(0, -12, 0.4);
  ok(m.at.x === X && m.at.z < Z - 0.5, "a jump clear over a friend is not turned aside");
}
{
  const m = meet({ me: { x: X, y: Y + 1.5, z: Z + 2 } });
  m.go(0, -3, 1.4);
  ok(m.at.z < Z - 1, "nor is somebody who walks along a ledge over a friend");
}
for (const [what, o] of [
  ["a muted player", { muted: true }],
  ["a friend who lies on the ground", { cur: { flags: g.F.grounded | g.F.down } }],
  ["a friend in the bus", { cur: { vcol: g.joinToWire(g.JK.bus) } }],
  ["a friend on a roof above", { cur: { y: Y + 3 } }],
  ["a friend who bathes", { cur: { flags: g.F.grounded | g.F.seated | g.F.bathing } }],
  ["friends who dance the conga together", { handles: { conga: { active: true } } }],
  ["a friend in the same minigame", { handles: { minigames: { current: {} } } }],
  ["somebody left on the screen without a connection", { online: false }],
]) {
  const m = meet(o);
  m.go(0, -3, 1.4);
  ok(m.at.z < Z - 1, `${what} is no obstacle`);
}
for (const [what, cur] of [
  ["on skis", { mode: "ski" }],
  ["with a torch", { vcol: g.joinToWire(g.JK.torch) }],
]) {
  const m = meet({ cur });
  m.go(0, -3, 1.4);
  ok(m.at.z > Z, `a friend ${what} stops a walker too`);
}
{
  const m = meet({});
  for (let t = 0; t < 4; t += DT) {
    m.at.z = Z + 0.6;
    m.friend.held.x = m.friend.cur.x = X + t * 1.2;
    m.at.x = m.friend.held.x;
    m.go(0, -1, DT / 2);
  }
  ok(m.at.z > Z + 0.62, "walking along beside a friend for four seconds does not open a way through them");
}
for (const [what, me] of [
  ["on a bench", { bench: { key: "b" } }],
  ["riding a lift", { mode: "lift" }],
  ["lying after a fall", { mode: "crashed", fall: { phase: 1 } }],
  ["at the wheel", { mode: "drive" }],
]) {
  const m = meet({ cur: { mode: "drive", vehicle: "van" }, car: { kind: "van", x: X, y: Y, z: Z, yaw: 0, speed: 0 }, me: { x: X + 0.5, z: Z, ...me } });
  for (let i = 0; i < 30; i++) m.tick();
  ok(m.at.x === X + 0.5, `a friend's van does not shove somebody ${what}`);
}
{
  const m = meet({ room: "v28", roomWorld: { collide: () => false, floorAt: () => 0 }, me: { room: { seat: 2, z: 0.2 } } });
  m.go(0, -0.001, 0.5);
  ok(Math.abs(m.at.z - 0.2) < 0.01, "nor does a friend push somebody off their seat in a bar");
}
{
  const m = meet({ me: { x: X + 0.1 } });
  const real = world.collide;
  world.collide = (p) => p.x > X + 0.3 && ((p.x = X + 0.3), true);
  m.go(0, -3, 1.2);
  world.collide = real;
  ok(m.at.x <= X + 0.3, "going round a friend beside a house never leads into its wall");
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
  m.go(0, 0, 0.3);
  m.at.z = Z + 4;
  m.go(0, 0, 0.1);
  m.go(0, -3, 1.6);
  ok(m.at.z - Z > half + 0.3, "and is solid again once they are apart");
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
  m.go(0, -3, 2.5);
  ok(m.at.z < -1, "but shuts nobody in");
  m.go(0, 0, 0.3);
  m.at.x = 0;
  m.at.z = 2;
  m.go(0, 0, 0.1);
  m.go(0, -3, 1.4);
  ok(m.at.z > 0, "and stops them again once they are apart");
  const quiet = meet({ room: "v28", roomWorld, muted: true });
  quiet.go(0, -3, 1.4);
  ok(quiet.at.z < -1, "a muted player in a room is no obstacle");
  const wall = { floorAt: () => 0, collide: (p) => p.x > 0.3 && ((p.x = 0.3), true) };
  const n = meet({ room: "v28", roomWorld: wall, me: { room: { x: 0.25 } } });
  n.go(0, -3, 1.4);
  ok(n.at.x <= 0.3, "and never pushes them into a wall");
}

const state = { player: { x: X, y: Y, z: Z }, drive: { vehicles: [] } };
const drives = { cur: { mode: "drive", vehicle: "van" }, car: { kind: "van", x: X, y: Y + 0.3, z: Z, yaw: Math.PI / 2, seatUp: 0.3 }, me: { z: Z + 30 } };
meet({ ...drives, muted: true }).tick();
ok(g.friendCars.length === 0, "a muted player's van stops no throw");
const driver = meet(drives);
driver.tick();
ok(g.friendCars.length === 1 && Math.abs(g.friendCars[0].y - Y) < 1e-9, "a friend's van stands on its wheels, not on its seat");
const env = g.outdoorEnv(world, new g.THREE.Group(), () => state);
const n = new g.THREE.Vector3();
const bottle = new g.THREE.Vector3(X, Y + 1, Z + 0.85);
ok(env.wall(bottle, 0.1, n, Y + 1)?.car && bottle.z > Z + 0.9, "a thrown bottle bounces off a friend's van");
for (const aside of [0, 0.4, 0.7]) {
  const dropped = new g.THREE.Vector3(X, Y + 1.8, Z + aside);
  ok(
    !env.wall(dropped, 0.1, n, Y + 2.1) && dropped.x === X && dropped.z === Z + aside,
    `one that lands on its roof ${aside} m from the middle does not pop out at the side`,
  );
}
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
ok(hits[0]?.kind === "car" && hits[0].z > Z && !g.leavesMark(hits[0]), `a snowball hits a friend's van and leaves no mark in the air (${hits[0]?.kind})`);
ok(g.leavesMark({ kind: "car" }) && g.leavesMark({ kind: "wall" }) && !g.leavesMark({ kind: "prop" }), "my own car and a wall still get one");
driver.friend.car = null;
driver.tick();
ok(g.friendCars.length === 0, "nothing is left in the air once the van has gone");

const clock = friendClock();
const LOOK = { jacket: 1, pants: 1, hat: 1, skin: 1, gear: 1, scale: 1 };
/** Friends as the game itself draws them, from what their games send. */
function screenOf(ids, over = {}) {
  const camera = new g.THREE.PerspectiveCamera(60, 1.6, 0.1, 3000);
  camera.position.set(0, 8, 20);
  camera.lookAt(0, 5, 0);
  camera.updateMatrixWorld(true);
  const remotes = new g.RemotePlayers(new g.THREE.Scene(), { heightAt: () => 0, collide: () => false, features: { lifts: [] }, ...over });
  for (const id of ids) remotes.add(id, "x", LOOK);
  return { remotes, camera, screen: new FriendScreen(remotes, camera, clock) };
}

for (const [what, state, half, front] of [
  ["car", { mode: "drive", vehicle: "car" }, 0.9, g.VEHICLE_SPECS.car.len / 2 - 0.2],
  ["skier", { mode: "ski" }, 0.3, 0.3],
]) {
  const wall = 20;
  const gap = Math.min(half, 0.7);
  const collide = (p, r) => p.x > wall - r && ((p.x = wall - r), true);
  const drive = (over, side = 0) => {
    const { remotes, screen } = screenOf([2], over);
    const r = remotes.map.get(2);
    for (let t = 0; t <= 1; t += 0.1) {
      screen.hear([{ id: 2, ...state, x: wall - 3 - (1 - t) * 14 + side, y: 0, z: 0, speed: 14, flags: g.F.grounded }]);
      for (let i = 0; i < 6; i++) screen.frame(1 / 60);
    }
    let most = -Infinity;
    for (let i = 0; i < 60; i++) {
      screen.frame(1 / 60);
      most = Math.max(most, r.held.x);
    }
    return most;
  };
  const free = drive({});
  ok(free > wall - gap + 0.1, `a stalled ${what} is guessed on for a moment, here to ${(free - wall).toFixed(1)} m past a wall`);
  const stopped = drive({ collide });
  ok(stopped <= wall - front && stopped > wall - 3.2, `and is drawn no further than the wall (${(wall - stopped).toFixed(1)} m before it)`);
  const scrape = drive({ collide: (p, r) => p.x > wall - 2.8 && r > gap + 0.1 });
  ok(Math.abs(scrape - free) < 0.01, "one that passes close by a wall is not held back");
}

{
  /** A friend on a chairlift without the hurry flag: `mps(t)` is their pace, `quiet(t)` when their line stalls. Returns how far beside the rope they are drawn, by second. */
  const passer = (secs, mps, { quiet = () => false, mode = () => "lift" } = {}) => {
    const { remotes, screen } = screenOf([2]);
    remotes.lift.ropes = { hurries: () => false, hasCarriers: () => true, roomBeside: () => true, clearOfCarriers: () => 0 };
    const r = remotes.map.get(2);
    const beside = [];
    let z = 0;
    for (let n = 0; n < secs * 60; n++) {
      const t = n / 60;
      z -= mps(t) / 60;
      const flags = mode(t) === "lift" ? g.F.seated : g.F.grounded;
      if (n % 6 === 0 && !quiet(t)) screen.hear([{ id: 2, mode: mode(t), x: 0, y: 8, z, yaw: 0, speed: mps(t), flags }]);
      screen.frame(1 / 60);
      beside.push(Math.abs(r.held.x));
    }
    return (from, to) => beside.slice(from * 60, to * 60);
  };
  for (const stall of [1, 2]) {
    const quiet = (t) => t > 4 && t < 4 + stall;
    const least = Math.min(...passer(9, () => 25, { quiet })(3, 9));
    ok(least > 2.5, `a friend who hurries past stays beside the rope when their line stalls for ${stall} s (${least.toFixed(2)} m)`);
    const most = Math.max(...passer(9, () => 5, { quiet })(0, 9));
    ok(most < 0.05, `and one at the usual pace stays on it (${most.toFixed(2)} m)`);
  }
  const again = passer(12, (t) => (t < 4 ? 25 : t < 6 ? 1 : 5), { mode: (t) => (t < 4 || t >= 6 ? "lift" : "walk") });
  ok(
    Math.min(...again(3, 4)) > 2.5 && Math.max(...again(6.5, 12)) < 0.05,
    `who hurried on the last ride starts the next one on the rope (${Math.max(...again(6.5, 12)).toFixed(2)} m)`,
  );
}

{
  const seated = g.F.seated | g.F.hasSkis;
  for (const [what, flags, prop] of [
    ["chair", seated, "chair"],
    ["cabin", seated | g.F.gondola, "gondola"],
  ])
    for (const yaw of [0, 0.8]) {
      const { remotes, screen } = screenOf([2, 3]);
      const on = [2, 3].map((id) => ({ id, mode: "lift", x: 0, y: 5, z: id === 3 ? 0.2 : 0, yaw, flags }));
      screen.arrive(on);
      screen.keep(on, 4);
      const [a, b] = [2, 3].map((id) => remotes.map.get(id));
      const dx = b.held.x - a.held.x;
      const dz = b.held.z - a.held.z;
      const across = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      const along = dx * Math.sin(yaw) + dz * Math.cos(yaw);
      ok(
        Math.abs(across - 0.633) < 0.02 && Math.abs(along) < 0.02,
        `two friends in one ${what} are drawn side by side on its bench (${across.toFixed(2)} m, line at ${yaw})`,
      );
      const seen = [a, b].filter((r) => r[prop].visible);
      ok(seen.length === 1, "with one of it drawn");
      const at = seen[0][prop].position;
      ok(Math.hypot(at.x - (a.held.x + b.held.x) / 2, at.z - (a.held.z + b.held.z) / 2) < 0.02, "and both evenly in it");
    }

  {
    const { remotes, screen } = screenOf([2]);
    let gap = 9;
    let pace = 5;
    let z = 0;
    const mine = () => z;
    remotes.placeMe = (lift, id, dt) => lift.place(id, "chair", { x: 0, y: 8, z: mine(), yaw: 0 }, dt, () => 0);
    const ride = (secs) => {
      for (let n = 0; n < secs * 60; n++) {
        if (n % 6 === 0) screen.hear([{ id: 2, mode: "lift", x: 0, y: 8, z: mine() + gap, yaw: 0, speed: pace ? 5 : 0, flags: seated }]);
        screen.frame(1 / 60);
        z -= pace / 60;
      }
      return remotes.lift.together(1, 2);
    };
    ok(!ride(3), "a friend 9 m behind me is in a chair of their own");
    gap = 5.7;
    ok(ride(3), "and one 5.7 m behind is in mine, though the news of where they are is late");
    gap = 9;
    ride(3);
    pace = 25;
    gap = 4.5;
    ok(ride(3), "on a hurried lift too, where late news is five times as many metres");
    gap = -5.4;
    const hurried = ride(3);
    pace = 0;
    ride(0.1);
    clock.pass(DT * 1000);
    let apart = 0;
    for (let n = 0; n < 120; n++) {
      screen.frame(1 / 60);
      if (!remotes.lift.together(1, 2)) apart++;
    }
    ok(hurried && !apart, `and who sat ahead of me stays when it stops and no more news comes (${apart} frames apart)`);
  }

  {
    const LINE_S = 0.1;
    const STALL_S = 4;
    /**
     * Me and a friend on one lift for `secs`: they start `gap` m ahead, `theirs(t)` is their pace, and what they send at `t` comes at `comes(t)`.
     * Returns in how many frames after the first three seconds we sit together and how many there were, and by how much they are drawn away from me at the most.
     */
    const rideWith = (gap, comes, { secs = 8, theirs = () => 5, rise = 0 } = {}) => {
      const { remotes, screen } = screenOf([2]);
      const level = Math.sqrt(1 - rise * rise);
      let mine = 0;
      let ridden = gap;
      const at = (s) => ({ x: 0, y: 8 + s * rise, z: -s * level, yaw: 0 });
      remotes.placeMe = (lift, id, dt) => lift.place(id, "chair", at(mine), dt, () => 0);
      remotes.lift.seatAt = (_, z) => 8 - (z * rise) / level;
      const r = remotes.map.get(2);
      const post = [];
      let together = 0;
      let frames = 0;
      let away = 0;
      for (let n = 0; n < secs * 60; n++) {
        const t = n / 60;
        mine += 5 / 60;
        ridden += theirs(t) / 60;
        if (n % 6 === 0)
          post.push({ due: Math.max(post.at(-1)?.due ?? 0, comes(t)), state: { id: 2, mode: "lift", ...at(ridden), speed: theirs(t), flags: seated } });
        let newest = null;
        while (post.length && post[0].due <= t) newest = post.shift();
        if (newest) screen.hear([newest.state]);
        screen.frame(1 / 60);
        if (t < 3) continue;
        frames++;
        if (remotes.lift.together(1, 2)) together++;
        away = Math.max(away, Math.abs(r.held.z - at(mine).z));
      }
      return { together, frames, away };
    };
    const good = (t) => t + LINE_S;
    /** nothing comes for `stall` s, then what is older than `old` s, and the rest `gap` s later */
    const stalled = (stall, old, gap) => (t) => {
      const end = STALL_S + stall;
      if (good(t) < STALL_S) return good(t);
      return good(t) < end - old ? end : Math.max(good(t), end + gap);
    };
    const parted = [];
    let tried = 0;
    let away = 0;
    for (const gap of [-5, 5])
      for (const rise of [0, 0.5])
        for (const stall of [0.5, 1, 1.5, 2])
          for (const old of [0.2, 0.6, 1, 1.5, 1.9].filter((s) => s < stall))
            for (const wait of [0.04, 0.12, 0.45]) {
              tried++;
              const ride = rideWith(gap, stalled(stall, old, wait), { rise });
              away = Math.max(away, ride.away);
              if (ride.together < ride.frames) parted.push(`${gap} m, rise ${rise}, ${stall}/${old}/${wait} s`);
            }
    ok(
      !parted.length && away < 0.1,
      `a friend stays in my chair when their line stalls for up to 2 s (${parted.length} of ${tried} stalls part us${parted.length ? `: ${parted[0]}` : ""}; ${away.toFixed(2)} m away at the most)`,
    );
    const next = rideWith(-11, stalled(1.5, 1, 0.12));
    ok(next.together === 0, `and one in the next chair does not hop into mine then (${next.together} frames)`);
    for (const [what, theirs] of [
      ["falls behind", (t) => (t > 4 && t < 7 ? 1 : 5)],
      ["rides ahead", (t) => (t > 4 && t < 7 ? 9 : 5)],
    ]) {
      const [before, after] = [4, 10].map((secs) => rideWith(0, good, { secs, theirs }));
      ok(before.together === before.frames && after.frames - after.together > 2 * 60, `who really ${what} gets a chair of their own`);
    }
    const gone = rideWith(0, (t) => (t < 4 ? good(t) : Infinity), { secs: 12 });
    /**
     * I watch friends 2 and 3 in one chair, 3 rides `gap` m ahead of 2. Messages take `late` s, spread evenly between the two, and nothing comes from `silent` for `stall` s.
     * Returns by how much 3 is drawn behind their place at the most, how often they change seats, and whether they share a chair at the end.
     */
    const watch = (stall, { silent = [2], gap = 0, late = [0, 0] } = {}) => {
      const { remotes, screen } = screenOf([2, 3]);
      const { held } = remotes.map.get(3);
      const at = (id, t) => -5 * t - (id === 3 ? gap : 0);
      const post = { 2: [], 3: [] };
      let most = 0;
      let changes = 0;
      let was = true;
      let seed = 1;
      for (let n = 0; n < (6 + stall + 4) * 60; n++) {
        const t = n / 60;
        const heard = [];
        for (const id of [2, 3]) {
          const line = post[id];
          if (n % 6 === 0) {
            seed = (seed * 16807) % 2147483647;
            const due = t + late[0] + (late[1] - late[0]) * (seed / 2147483647);
            line.push({ due: Math.max(line.at(-1)?.due ?? 0, due), z: at(id, t) });
          }
          if (silent.includes(id) && t > 6 && t < 6 + stall) continue;
          let newest = null;
          while (line.length && line[0].due <= t) newest = line.shift();
          if (newest) heard.push({ id, mode: "lift", x: 0, y: 8, z: newest.z, yaw: 0, speed: 5, flags: seated });
        }
        if (heard.length) screen.hear(heard);
        screen.frame(1 / 60);
        if (t < 3) continue;
        most = Math.max(most, held.z - at(3, t));
        const is = remotes.lift.together(2, 3);
        if (is !== was) changes++;
        was = is;
      }
      return { most, changes, is: was };
    };
    const seen = [1, 2, 4, 8].map((stall) => watch(stall));
    ok(
      seen.every((s) => s.most < 11 && s.is && s.changes <= 2) && !seen[0].changes,
      `nobody is held back for long by a friend whose line stalls (${seen.map((s) => `${s.most.toFixed(1)} m, ${s.changes} changes`).join("; ")})`,
    );
    const uneven = [
      [0.06, 0.2],
      [0.1, 0.4],
      [0.1, 0.6],
    ].flatMap((late) => [-5, 3, 5].map((gap) => watch(20, { silent: [], gap, late }).changes));
    ok(
      uneven.every((n) => n === 0),
      `two friends in one chair keep their seats when messages come unevenly (${uneven} changes)`,
    );
    const mine = [1, 2, 4].flatMap((stall) => [-3, 0, 3].map((gap) => watch(stall, { silent: [2, 3], gap }).changes));
    ok(
      mine.every((n) => n === 0),
      `and when my own line stalls (${mine} changes)`,
    );
    ok(gone.together < 6 * 60, `and so does one whose line stays dead (${(gone.together / 60 - 1).toFixed(1)} s later)`);
  }

  for (const [what, flags, prop, n] of [
    ["chair", seated, "chair", 5],
    ["cabin", seated | g.F.gondola, "gondola", 4],
  ]) {
    const ids = Array.from({ length: n }, (_, i) => i + 2);
    const { remotes, screen } = screenOf(ids);
    const on = ids.map((id) => ({ id, mode: "lift", x: 0, y: world.heightAt(0, 0) + 8, z: 0, yaw: 0, flags }));
    screen.arrive(on);
    screen.keep(on, 6);
    const all = ids.map((id) => remotes.map.get(id));
    const shown = all.filter((r) => r[prop].visible).map((r) => r[prop].position);
    const apart = shown.length === 2 ? Math.hypot(shown[0].x - shown[1].x, shown[0].z - shown[1].z) : 0;
    let least = Infinity;
    for (const a of all) for (const b of all) if (a !== b) least = Math.min(least, Math.hypot(a.held.x - b.held.x, a.held.z - b.held.z));
    ok(apart > 3.4 && least > 0.6, `${n} friends at once are drawn in two ${what}s, ${apart.toFixed(1)} m apart, and in nobody (${least.toFixed(2)} m)`);
  }

  const { remotes, camera, screen } = screenOf([2]);
  const m = meet({ me: { mode: "lift", liftId: f.lifts.find((l) => l.type === "chair_lift").id, yaw: 0 } });
  Object.assign(m.avatar.root.position, { x: 0, y: 5, z: 0 });
  remotes.placeMe = m.remotes.placeMe;
  const behind = [{ id: 2, mode: "lift", x: 0, y: 5, z: 5, flags: seated }];
  camera.position.set(0, 5.6, 0);
  camera.lookAt(5, 5.6, 0.5);
  camera.updateMatrixWorld(true);
  screen.arrive(behind);
  screen.keep(behind, 6);
  const r = remotes.map.get(2);
  ok(
    Math.abs(r.held.x - 0.633) < 0.02 && Math.abs(r.held.z) < 0.02 && !r.chair.visible,
    "a friend who boarded a second after me is drawn beside me in my chair",
  );
  let drawn = 0;
  const { add } = remotes.batch;
  remotes.batch.add = (...a) => {
    drawn++;
    add.apply(remotes.batch, a);
  };
  camera.position.set(0, 5.6, 0);
  camera.lookAt(5, 5.6, -4);
  camera.updateMatrixWorld(true);
  g.setShadowReach(0);
  screen.keep(behind, 0.2);
  ok(drawn > 0, "and is drawn when I look at them, though their own place on the line is out of view");
  const off = [{ id: 2, mode: "walk", x: 0, y: 0, z: 5, flags: g.F.grounded }];
  let last = null;
  let most = 0;
  screen.keep(off, 3, 1 / 60, () => {
    if (last !== null) most = Math.max(most, Math.abs(r.held.z - last));
    last = r.held.z;
  });
  ok(most < 0.5 && Math.abs(r.held.z - 5) < 0.02, `one who gets off glides back to their own place (${most.toFixed(2)} m a frame at most)`);

  const place = (at) => {
    screen.arrive(behind);
    screen.keep(behind, 4);
    at();
    let least = Infinity;
    const there = [{ id: 2, mode: "walk", x: 900, y: 0, z: 0, flags: g.F.grounded }];
    screen.hear(there);
    screen.keep(there, 1, 1 / 60, () => {
      if (r.held.x > 450) least = Math.min(least, 5 - Math.hypot(r.held.x - 900, r.held.z));
    });
    return least;
  };
  ok(place(() => {}) > 4.99, "one who is somewhere else at once is drawn right there");
  ok(
    place(() => {
      for (let i = 0; i < 60; i++) {
        if (i % 6 === 0) screen.hear([{ ...off[0], x: 0 }]);
        clock.pass(1000 / 60);
        remotes.update(1 / 60, 1, camera, 12, true);
      }
      screen.frame(1 / 60);
      ok(Math.abs(r.held.z - 5) < 0.01, "after I have been indoors, one who got off meanwhile stands in their own place");
    }) > 4.99,
    "and wherever they go next",
  );

  const avatar = new g.Avatar({ lifts: f.lifts });
  avatar.chairSide = 0.3;
  const p = { ...m.s.player, yaw: 0.8 };
  avatar.update(p, m.s.stats, DT, 0, 1);
  ok(
    avatar.chair.visible && Math.abs(avatar.chair.position.x - 0.3 * Math.cos(0.8)) < 1e-6 && Math.abs(avatar.chair.position.z + 0.3 * Math.sin(0.8)) < 1e-6,
    "my own chair stands to the side of me, along its bench",
  );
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
  const atOnce = (n, from = 1) => Array.from({ length: n }, (_, i) => [from + i, 0.01 * i]);
  /** The middle of each drawn chair, along the line. */
  const line = (drawn) =>
    [...drawn.values()]
      .filter((d) => d.chair)
      .map((d) => d.z)
      .sort((p, q) => p - q);
  const chairGap = (drawn) => {
    const at = line(drawn);
    return at.length < 2 ? 0 : Math.min(...at.slice(1).map((z, i) => z - at[i]));
  };
  for (const [kind, seats] of [
    ["chair", 4],
    ["cabin", 3],
  ])
    for (const n of [seats + 1, seats * 2, seats * 2 + 1, seats * 3]) {
      for (const [who, seen] of [
        ["seen from the snow", ride(null, atOnce(n), kind, 6)],
        ["as the first of them sees it", ride(1, atOnce(n - 1, 2), kind, 6)],
        ["as the last of them sees it", ride(n, atOnce(n - 1), kind, 6)],
      ])
        ok(
          chairs(seen.drawn) === Math.ceil(n / seats) && chairGap(seen.drawn) > 3.45 && apart(seen.drawn) > 0.6,
          `${n} at once in a ${kind} for ${seats}, ${who}: ${chairs(seen.drawn)} of them ${chairGap(seen.drawn).toFixed(1)} m apart, nobody in anybody (${apart(seen.drawn).toFixed(2)} m)`,
        );
    }
  const spread = ride(
    1,
    [2, 3, 4, 5, 6].map((id, i) => [id, 1.1 * (i - 2)]),
    "chair",
    6,
  );
  ok(
    chairs(spread.drawn) === 2 && chairGap(spread.drawn) > 3.45 && spread.worst < 14,
    `six who board within a few seconds fill two chairs (${spread.worst.toFixed(1)} m/s at most)`,
  );
  const onTheirWay = ride(null, atOnce(4), "chair", 4);
  const joined = ride(9, atOnce(4), "chair", 4, onTheirWay.lift, 4);
  ok(
    [1, 2, 3, 4].every((id) => Math.abs(joined.drawn.get(id).z - joined.drawn.get(1).z) < 0.05) && joined.drawn.get(9).z === 0 && chairGap(joined.drawn) > 3.45,
    "a full chair stays together when I get on at the same place",
  );
  const without = (gone) => atOnce(4, 2).filter(([id]) => id !== gone);
  for (const gone of [2, 3, 4]) {
    const after = ride(1, without(gone), "chair", 4, ride(1, atOnce(4, 2), "chair", 4).lift, 4);
    ok(chairs(after.drawn) === 1 && apart(after.drawn) > 0.6, `when number ${gone} of five gets off, the one left out moves over to the others`);
  }
  const late = ride(1, atOnce(3, 2), "chair", 4, ride(1, atOnce(2, 2), "chair", 4).lift, 4);
  ok(chairs(late.drawn) === 1, "a fourth who gets on later fills the last place");
  const behindUs = [...atOnce(4, 2), [6, -5]];
  ok(chairs(ride(1, behindUs, "chair", 5).drawn) === 2, "a sixth who boards a second later joins the fifth");
  const strung = ride(
    null,
    [0, 0.1, 0.2, 3.4, 3.5, 3.6, 6.9, 7, 7.1, 0.3, 3.7].map((at, i) => [i + 1, at]),
    "cabin",
    8,
  );
  ok(
    chairGap(strung.drawn) > 3.1 && apart(strung.drawn) > 0.6,
    `eleven strung out along the line hang clear of each other (${chairGap(strung.drawn).toFixed(1)} m)`,
  );

  for (const [name, neighbour] of [
    ["just clear", 7],
    ["a little too near", 6.85],
  ]) {
    const lift = new g.SharedLift();
    let sway = 0;
    let least = Infinity;
    let was = null;
    for (let i = 0; i < 600; i++) {
      const at = (id, z) => lift.place(id, "tow", { x: 0, y: 0, z: -z, yaw: 0 }, DT, level).z;
      lift.begin(DT);
      const shake = i % 2 ? 0.05 : -0.05;
      const others = [at(1, 0), at(2, (neighbour * 4) / 7 + shake)];
      const mine = at(3, 0.1);
      if (i > 400) {
        sway = Math.max(sway, Math.abs(mine - was));
        for (const z of others) least = Math.min(least, Math.abs(mine - z));
      }
      was = mine;
    }
    ok(sway < 0.2 && least > 1.75, `with the next one ${name}, a place between two holds still (${sway.toFixed(2)} m a frame, ${least.toFixed(2)} m off)`);
  }

  const between = ride(
    1,
    [
      [2, 0],
      [3, 0.1],
    ].map(([id, at]) => [id, at - 2.1]),
    "tow",
    9,
  );
  ok(apart(between.drawn) >= 1.75, `one moved on into another is moved on again (${apart(between.drawn).toFixed(2)} m)`);

  for (const [kind, n] of [
    ["chair", 5],
    ["cabin", 4],
    ["tow", 2],
  ])
    for (const lag of [2.8, -2.8, 5, -5]) {
      const lift = new g.SharedLift();
      const gap = kind === "tow" ? 2 : 3.5;
      let least = Infinity;
      for (let t = 0; t < 12; t += DT) {
        const mine = t < 4 || t > 4 + Math.PI ? 0 : lag * Math.sin(t - 4);
        lift.begin(DT);
        const at = [];
        for (let id = 1; id <= n; id++) {
          const r = lift.place(id, kind, { x: 0, y: 0, z: (id === 1 ? mine : 0) - 0.02 * id, yaw: 0 }, DT, level);
          if (r.host === id) at.push(r.z);
        }
        if (t > 3) least = Math.min(least, Math.abs(at[0] - at[1]));
      }
      ok(least > gap * 0.8, `when my game slips ${lag} m along the line and back, no other ${kind} goes through mine (${least.toFixed(1)} m)`);
    }

  for (const [kind, n] of [
    ["chair", 5],
    ["cabin", 4],
  ])
    for (const slip of [4.5, -4.5]) {
      const lift = new g.SharedLift();
      let seats = Infinity;
      let gap = Infinity;
      for (let t = 0; t < 10; t += DT) {
        lift.begin(DT);
        const all = [];
        for (let id = 1; id <= n; id++) {
          const r = lift.place(id, kind, { x: 0, y: 0, z: (id === 1 && t > 5 ? slip : 0) - 0.02 * id, yaw: 0 }, DT, level);
          all.push({ x: r.x, z: r.z, chair: r.hasChair });
        }
        if (t < 4) continue;
        for (const a of all)
          for (const b of all) {
            if (a === b) continue;
            seats = Math.min(seats, Math.hypot(a.x - b.x, a.z - b.z));
            if (a.chair && b.chair) gap = Math.min(gap, Math.abs(a.z - b.z));
          }
      }
      ok(
        seats > 0.6 && gap > 3.1,
        `when my game jumps ${slip} m at once, everybody keeps their seat in the ${kind}s (${seats.toFixed(2)} m, ${gap.toFixed(1)} m)`,
      );
    }

  for (const [kind, ids, behind] of [
    ["tow", [2, 3], 1.5],
    ["cabin", [2, 3, 4, 5], 3],
    ["chair", [2, 3, 4, 5, 6], 3],
  ]) {
    const lift = new g.SharedLift();
    const was = new Map();
    let most = 0;
    for (let t = 0; t < 8; t += DT) {
      lift.begin(DT);
      const seen = t < 4 ? ids : [1, ...ids];
      for (const id of seen) {
        const r = lift.place(id, kind, { x: 0, y: 0, z: id === 1 ? behind : 0.02 * id, yaw: 0 }, DT, level);
        if (was.has(id)) most = Math.max(most, Math.hypot(r.x - was.get(id).x, r.z - was.get(id).z));
        was.set(id, { x: r.x, z: r.z });
      }
    }
    ok(most < 0.25, `when I get on a ${kind} just behind a group, they glide to their new places (${most.toFixed(2)} m a frame at most)`);
  }

  const { seatAt } = meet({}).remotes.lift;
  for (const { id, name, type } of f.lifts.filter((l) => !g.isSurfaceLift(l.type))) {
    const kind = type === "gondola" ? "cabin" : "chair";
    const lift = new g.SharedLift(seatAt);
    const s = g.newState(0, 0);
    Object.assign(s.player, { mode: "lift", liftId: id, liftS: 0 });
    const dt = 1 / 30;
    const own = [];
    const drawn = [];
    let hop = 0;
    let ownHop = 0;
    let least = Infinity;
    let last = null;
    for (;;) {
      const before = s.player.y;
      g.stepLift(s, onLifts, dt);
      const { x, y, z, yaw, mode, liftS } = s.player;
      if (mode !== "lift") break;
      if (own.length) ownHop = Math.max(ownHop, Math.abs(y - before));
      own.push({ x, y, z });
      if (liftS > 20) least = Math.min(least, y - world.heightAt(x, z));
      lift.begin(dt);
      let at;
      for (let n = 1; n <= 9; n++) at = lift.place(n, kind, { x, y, z, yaw }, dt, world.heightAt);
      if (last !== null) hop = Math.max(hop, Math.abs(at.y - last));
      last = at.y;
      const ahead = -(at.x - x) * Math.sin(yaw) - (at.z - z) * Math.cos(yaw);
      if (liftS > 30) drawn.push({ ahead, x: at.x, y: at.y, z: at.z, i: own.length });
    }
    ok(
      ownHop < 0.09 && least > 0.54,
      `up ${name ?? id} my own seat comes over the deck without being lifted (${least.toFixed(2)} m over it, ${ownHop.toFixed(2)} m a frame at most)`,
    );
    let off = 0;
    for (const d of drawn) {
      let near = Infinity;
      let y = 0;
      for (const o of own.slice(Math.max(0, d.i - 80), d.i + 80)) {
        const by = Math.hypot(o.x - d.x, o.z - d.z);
        if (by < near) {
          near = by;
          y = o.y;
        }
      }
      if (near < 0.2) off = Math.max(off, Math.abs(y - d.y));
    }
    ok(
      drawn.length > 100 && Math.max(...drawn.map((d) => Math.abs(d.ahead))) > 3.4 && hop < ownHop + 0.03 && off < 0.12,
      `up ${name ?? id} the third ${kind} hangs on the line, ${off.toFixed(2)} m off at most, and rises no more at once than my own ride does (${hop.toFixed(2)} m a frame, mine ${ownHop.toFixed(2)})`,
    );
  }
  const slack = [
    {
      points: [
        { x: 0, y: 4, z: 0 },
        { x: 0, y: 4, z: -50 },
      ],
    },
  ];
  ok(g.seatOnLine(slack, 0, -20, (x, z) => -z / 5) === 4.5, "a chair moved along the line is lifted over the snow there");
  ok(g.seatOnLine(slack, 0, -57, level) === 1.5 && g.seatOnLine(slack, 5, -20, level) === null, "and hangs level past the end, but on no line beside it");
  const beside = new g.SharedLift();
  let cabined;
  for (let i = 0; i < 60; i++) {
    beside.begin(DT);
    beside.place(1, "chair", { x: 0, y: 5, z: 0, yaw: 0 }, DT, level);
    cabined = beside.place(2, "cabin", { x: 2, y: 5, z: 0, yaw: 0 }, DT, level);
  }
  ok(cabined.host === 2 && cabined.x === 2, "somebody in a cabin is never seated in a chair that passes beside it");
  const passing = new g.SharedLift();
  let down = 0;
  for (let i = 0; i < 60; i++) {
    passing.begin(DT);
    passing.place(1, "chair", { x: 0, y: 5, z: 0, yaw: 0 }, DT, level);
    down = passing.place(2, "chair", { x: 2, y: 5, z: 0, yaw: Math.PI }, DT, level).x;
  }
  ok(down === 2, "riders going the other way keep their own chair");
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

{
  const DT_RIDE = 1 / 15;
  const SWEEP = !!process.env.EVERY_LIFT;
  const NEAR_M = 3;
  const kindOf = (type) => (type === "gondola" ? "cabin" : g.isSurfaceLift(type) ? "tow" : "chair");
  const paths = f.lifts.filter((l) => !g.isSurfaceLift(l.type)).map((l) => onLifts.liftPath(l.id));
  const seat = (x, z) => g.seatOnLine(paths, x, z, world.heightAt);

  const kinds = SWEEP
    ? f.lifts.filter((l) => lifts.byId.get(l.id)?.carrierCount)
    : ["chair_lift", "gondola", "t-bar", "platter"].map((t) => f.lifts.find((l) => l.type === t));
  const mine = new g.Lifts(hf, { ...f, lifts: kinds }, glow, lights);
  let clock = 1.8e9;
  const everywhere = new g.THREE.Frustum(...Array.from({ length: 6 }, () => new g.THREE.Plane(new g.THREE.Vector3(1, 0, 0), 1e6)));
  const eye = new g.THREE.Vector3();
  const EVERYTHING = { picture: everywhere, shade: everywhere, eye };
  /** Rides with `friends` more on the same lift; `eachFrame` may stop the lift or hurry the riders. */
  const rideUp = ({ id, type }, { friends = 0, wait = 0, until = Infinity, eachFrame = () => ({}) } = {}) => {
    const kind = kindOf(type);
    const shared = new g.SharedLift(seat);
    mine.riddenChairs = shared.chairs;
    const rt = mine.byId.get(id);
    const im = mine.carriers.get(rt.spec.carrier);
    const { taken, up } = im.userData;
    const s = g.newState(0, 0);
    Object.assign(s.player, { mode: "lift", liftId: id, liftS: 0 });
    let nearest = Infinity;
    let changes = 0;
    let was = null;
    const lap = (rt.groups ? mine.loopLength(rt) / rt.groups[0] : rt.spec.spacing) / rt.spec.speed;
    clock = Math.ceil(clock / lap) * lap + wait * lap;
    mine.update(0, clock);
    for (let n = 0; s.player.liftS < until; n++) {
      const { stopped = false, hurry = false } = eachFrame(n * DT_RIDE);
      mine.stall(id, stopped);
      s.liftStall = stopped;
      s.player.fastForward = hurry;
      const pace = g.liftPace(s);
      for (let k = 0; k < pace && s.player.mode === "lift"; k++) g.stepLift(s, onLifts, DT_RIDE);
      if (pace > 1) mine.hurry(id, (pace - 1) * DT_RIDE);
      if (s.player.mode !== "lift") break;
      mine.update(DT_RIDE, (clock += DT_RIDE));
      const { x, y, z, yaw } = s.player;
      eye.set(x, y, z);
      shared.begin(DT_RIDE);
      const seats = [];
      for (let k = 0; k <= friends; k++) {
        const r = shared.place(k + 1, kind, { x: x + Math.sin(yaw) * k * 0.7, y, z: z + Math.cos(yaw) * k * 0.7, yaw }, DT_RIDE, world.heightAt);
        if (r.hasChair) seats.push({ x: r.x + Math.cos(r.yaw) * r.chairSide, z: r.z - Math.sin(r.yaw) * r.chairSide });
      }
      mine.pick(EVERYTHING);
      const a = im.instanceMatrix.array;
      const hidden = [];
      const drawn = mine.group.getObjectByName(`lift-drawn-${rt.spec.carrier}`).count;
      if (drawn !== taken.length - taken.filter((t) => t).length) nearest = 0;
      for (let i = rt.carrierStart; i < rt.carrierStart + rt.carrierCount; i++) {
        if (taken[i]) hidden.push(i);
        else if (up[i] || kind !== "tow") for (const c of seats) nearest = Math.min(nearest, Math.hypot(a[i * 16 + 12] - c.x, a[i * 16 + 14] - c.z));
      }
      if (was !== null && was !== hidden.join()) changes++;
      was = hidden.join();
    }
    mine.riddenChairs = [];
    return { nearest, changes, hidden: !!was, rt };
  };

  let met = 0;
  for (const l of kinds) {
    const what = `${l.type} ${l.name ?? l.id}`;
    let least = Infinity;
    for (let i = 0; i < 12; i++) {
      const r = rideUp(l, { wait: i / 12, until: 40 });
      if (r.hidden) met++;
      least = Math.min(least, r.nearest);
    }
    ok(least >= NEAR_M, `getting on the ${what} at 12 moments, none of its own is within 3 m (${least.toFixed(2)} m)`);
    const whole = rideUp(l);
    ok(whole.nearest >= NEAR_M && whole.changes <= 3, `and none passes through me on the way up (${whole.nearest.toFixed(2)} m, ${whole.changes} changes)`);
    const party = Math.min(...Array.from({ length: 12 }, (_, i) => rideUp(l, { friends: 6, wait: i / 12, until: 30 }).nearest));
    ok(party >= NEAR_M, `nor through any of seven who ride together (${party.toFixed(2)} m)`);
    const hurried = rideUp(l, { eachFrame: (t) => ({ hurry: t % 10 < 5 }) });
    ok(
      hurried.nearest >= NEAR_M && hurried.changes <= 3,
      `nor when I hurry, and I overtake none (${hurried.nearest.toFixed(2)} m, ${hurried.changes} changes)`,
    );
  }

  ok(met >= kinds.length, `and mine took the place of one ${met} times`);

  const chairLift = f.lifts.find((l) => l.type === "chair_lift");
  const stood = rideUp(chairLift, { eachFrame: (t) => ({ stopped: t > 40 && t < 85 }) });
  ok(stood.nearest >= NEAR_M && stood.changes <= 3, `nor after the lift stood still (${stood.nearest.toFixed(2)} m, ${stood.changes} changes)`);
  ok(stood.rt.lag > 0, "the chairs do not hurry to catch up with the room's clock while I ride");

  const jumpOff = (wait, stopped) => {
    const { id } = chairLift;
    const rt = mine.byId.get(id);
    const lap = rt.spec.spacing / rt.spec.speed;
    clock = Math.ceil(clock / lap) * lap + wait * lap;
    const scene = new g.THREE.Scene();
    const glue = new g.LiftExitGlue({ scene, simWorld: onLifts, npcs: {}, stands: (l) => mine.stands(l), getState: () => m.s });
    const m = meet({ me: { mode: "lift", liftId: id, liftS: 40 }, handles: { liftExit: glue } });
    const shared = new g.SharedLift(seat);
    mine.riddenChairs = shared.chairs;
    const im = mine.carriers.get(rt.spec.carrier);
    const friend = g.newState(0, 0);
    Object.assign(friend.player, { mode: "lift", liftId: id, liftS: 39 });
    const p = m.s.player;
    let nearest = Infinity;
    let hidden = false;
    let left = 0;
    let own = 0;
    let shift = 0;
    let before = null;
    const FRAME = 1 / 30;
    mine.update(0, clock);
    for (let n = 0; n < 900; n++) {
      mine.stall(id, stopped && n > 150 && n < 450);
      const stands = mine.stands(id);
      friend.liftStall = m.s.liftStall = stands;
      if (n === 200) g.exitLift(m.s, onLifts);
      if (p.mode === "lift") g.stepLift(m.s, onLifts, FRAME);
      g.stepLift(friend, onLifts, FRAME);
      mine.update(FRAME, (clock += FRAME));
      m.avatar.root.position = { x: p.x, y: p.y, z: p.z };
      const mapOpen = n > 500 && n < 540;
      if (!mapOpen) glue.update(FRAME, false);
      shared.begin(FRAME);
      m.remotes.placeMe(shared, 1, FRAME);
      const { x, y, z, yaw } = friend.player;
      own += shared.place(2, "chair", { x, y, z, yaw }, FRAME, world.heightAt).hasChair;
      mine.pick(EVERYTHING);
      const chair =
        p.mode === "lift"
          ? { x: p.x + Math.cos(p.yaw) * m.avatar.chairSide, z: p.z - Math.sin(p.yaw) * m.avatar.chairSide }
          : { x: glue.chair.position.x, z: glue.chair.position.z };
      left += !!glue.chair?.visible;
      if (n > 150 && n !== 540 && before) shift = Math.max(shift, Math.hypot(chair.x - before.x, chair.z - before.z));
      before = chair;
      const a = im.instanceMatrix.array;
      for (let i = rt.carrierStart; i < rt.carrierStart + rt.carrierCount; i++) {
        if (im.userData.taken[i]) hidden = true;
        else nearest = Math.min(nearest, Math.hypot(a[i * 16 + 12] - chair.x, a[i * 16 + 14] - chair.z));
      }
    }
    return { nearest, hidden, left, own, shift };
  };
  for (const stopped of [false, true]) {
    const all = Array.from({ length: 8 }, (_, i) => jumpOff(i / 8, stopped));
    const nearest = Math.min(...all.map((r) => r.nearest));
    const when = stopped ? "while the lift stands still" : "on the way";
    ok(all.some((r) => r.hidden) && nearest >= NEAR_M, `the chair I jump off ${when} stays clear of the lift's own (${nearest.toFixed(2)} m)`);
    ok(
      all.every((r) => r.left === 700 && r.own === 0 && r.shift < 0.25),
      `and carries on, with the friend who stayed in it and no second one (${Math.max(...all.map((r) => r.shift)).toFixed(2)} m a frame)`,
    );
  }

  /** I ride, and a friend who got on `behind` metres after me on the same lift; one of us hurries for a while. */
  const overtake = ({ id, type }, behind, wait, whoHurries) => {
    const kind = kindOf(type);
    const rt = mine.byId.get(id);
    const { taken, up } = mine.carriers.get(rt.spec.carrier).userData;
    const places = mine.carriers.get(rt.spec.carrier).instanceMatrix.array;
    const lap = (rt.groups ? mine.loopLength(rt) / rt.groups[0] : rt.spec.spacing) / rt.spec.speed;
    clock = Math.ceil(clock / lap) * lap + wait * lap;
    const from = Math.max(40, 40 + behind);
    const me = g.newState(0, 0);
    const friend = g.newState(0, 0);
    Object.assign(me.player, { mode: "lift", liftId: id, liftS: from });
    Object.assign(friend.player, { mode: "lift", liftId: id, liftS: from - behind });
    const m = meet({ me: me.player });
    m.s.player = me.player;
    const shared = m.remotes.lift;
    shared.seatAt = seat;
    shared.ropes.roomBeside = (x, z) => mine.roomBeside(x, z);
    shared.ropes.clearOfCarriers = (...at) => mine.clearOfCarriers(...at);
    mine.riddenChairs = [];
    eye.set(0, 1e6, 0);
    mine.update(0, clock);
    mine.pick(EVERYTHING);
    mine.riddenChairs = shared.chairs;
    const FRAME = 1 / 60;
    const secs = 14;
    let blinks = 0;
    let nearest = Infinity;
    let passed = false;
    let step = 0;
    let was = null;
    let before = null;
    let end = null;
    for (let t = 0; t < secs; t += FRAME) {
      const hurry = t > 2 && t < 8;
      (whoHurries === "friend" ? friend : me).player.fastForward = hurry;
      for (const s of [me, friend]) for (let k = g.liftPace(s); k > 0; k--) g.stepLift(s, onLifts, FRAME);
      if (g.liftPace(me) > 1) mine.hurry(id, 4 * FRAME);
      mine.update(FRAME, (clock += FRAME));
      const a = me.player;
      const b = friend.player;
      if (a.mode !== "lift" || b.mode !== "lift") break;
      passed ||= (b.liftS - a.liftS) * behind > 0;
      eye.set(a.x, a.y, a.z);
      shared.begin(FRAME);
      m.avatar.root.position = { x: a.x, y: a.y, z: a.z };
      m.remotes.placeMe(shared, 1, FRAME);
      const r = shared.place(2, kind, { x: b.x, y: b.y, z: b.z, yaw: b.yaw }, FRAME, world.heightAt, 0, b.fastForward);
      mine.pick(EVERYTHING);
      const own = [];
      for (let i = rt.carrierStart; i < rt.carrierStart + rt.carrierCount; i++) {
        const [x, z] = [places[i * 16 + 12], places[i * 16 + 14]];
        if (was && t > 2 && was[i] !== taken[i] && Math.hypot(x - a.x, z - a.z) < 30) blinks++;
        if (!taken[i] && (up[i] || kind !== "tow")) own.push(Math.hypot(x - r.chairX, z - r.chairZ));
      }
      own.push(Math.hypot(r.chairX - a.x, r.chairZ - a.z));
      if (t > 3 && t < 8.3) nearest = Math.min(nearest, ...own);
      const at = { x: r.x - b.x, y: r.y - b.y, z: r.z - b.z };
      if (before) step = Math.max(step, Math.hypot(at.x - before.x, at.y - before.y, at.z - before.z) / FRAME);
      before = at;
      was = taken.slice();
      end = { clear: Math.min(...own), out: r.out };
    }
    return { blinks, nearest, passed, step, end };
  };
  for (const l of kinds) {
    if (l.type !== "chair_lift" && l.type !== "gondola" && l.type !== "t-bar") continue;
    for (const [who, behind] of [
      ["friend", 30],
      ["me", -30],
    ]) {
      const all = Array.from({ length: 11 }, (_, i) => overtake(l, behind, i / 11, who));
      const what = `${l.type}, ${who === "me" ? "I overtake a friend" : "a friend overtakes me"}`;
      const beside = l.type === "t-bar" ? 1.5 : 2.7;
      const nearest = Math.min(...all.map((r) => r.nearest));
      ok(
        all.every((r) => r.passed && r.blinks === 0),
        `${what}: no carrier near me goes or comes (${all.map((r) => r.blinks).join()})`,
      );
      ok(nearest > beside, `and all go past beside each other (${nearest.toFixed(2)} m)`);
      ok(
        all.every((r) => Math.abs(r.end.out) < 0.1 && r.end.clear > 1.9),
        `then hang on the rope again with room to both sides (${Math.min(...all.map((r) => r.end.clear)).toFixed(2)} m)`,
      );
      ok(
        all.every((r) => r.step < 14),
        `without a jump (${Math.max(...all.map((r) => r.step)).toFixed(1)} m/s at most)`,
      );
    }
  }

  {
    const { ropes } = meet({}).remotes.lift;
    const under = (type) => onLifts.liftPath(f.lifts.find((l) => l.type === type).id).points.at(3);
    const has = (type, kind) => ropes.hasCarriers(kind, under(type).x, under(type).z);
    ok(has("t-bar", "tow") && has("platter", "tow") && has("chair_lift", "chair") && !has("magic_carpet", "tow"), "on a magic carpet nobody is passed aside");
    const at = { x: X, y: Y, z: Z, yaw: 0 };
    let asked = 0;
    const out = (hasCarriers) => {
      const shared = new g.SharedLift();
      shared.ropes = { hurries: () => false, hasCarriers: () => (asked++, hasCarriers), roomBeside: () => true, clearOfCarriers: () => 0 };
      let r;
      for (let i = 0; i < 90; i++) {
        shared.begin(DT);
        r = shared.place(2, "tow", at, DT, () => Y, 0, true);
      }
      return r.x - X;
    };
    ok(out(false) === 0 && out(true) > 1.5, "but stays on the belt, however they hurry");
    ok(asked === 2, "which is asked once a ride, not every frame");
  }

  mine.riddenChairs = [];
  eye.set(0, 1e6, 0);
  for (let i = 0; i < 600; i++) {
    mine.pick(EVERYTHING);
    mine.update(1, ++clock);
  }
  ok(stood.rt.lag === 0, "and do once nobody rides");
  ok(
    [...mine.carriers.values()].every((m) => m.userData.taken.every((t) => t === 0)),
    "with nobody on the lifts every chair is drawn",
  );
}

{
  const s = g.newState(0, 0);
  const frames = {};
  const hurried = [];
  g.liftClock.mount({
    get: () => ({ client: { isOnline: false } }),
    onFrame: (phase, fn) => (frames[phase] = fn),
    world: { hurryLift: (id, sec) => hurried.push([id, sec]) },
  });
  const frame = (player, { paused = false, stalled = false } = {}) => {
    Object.assign(s.player, { mode: "lift", liftId: "a", fastForward: true }, player);
    s.liftStall = stalled;
    hurried.length = 0;
    frames.afterVehicles({ state: s, dt: 0.1, paused });
    return hurried.map(([id, sec]) => `${id} ${sec.toFixed(2)}`).join();
  };
  ok(frame({}) === "a 0.40", "the lift hurries with me, by as much as my ride is faster");
  ok(frame({ fastForward: false }) === "", "and not when I sit still");
  ok(frame({ mode: "walk", liftId: null }) === "", "nor when I am off it");
  ok(frame({}, { paused: true }) === "" && frame({}, { stalled: true }) === "", "nor in a pause, nor while it stands still");
}

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
