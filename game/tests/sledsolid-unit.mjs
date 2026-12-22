import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { SledSolids, depthIn } from "./src/ownsled/solid.ts";
export { ParkedSleds } from "./src/ownsled/parked.ts";
export { dynClimbShapes } from "./src/world/thinSolids.ts";
export { step } from "./src/sim/index.ts";
export { newState } from "./src/sim/state.ts";
export { driveOf, makeVehicle } from "./src/sim/vehicle.ts";
export { Scene } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
const features = { venues: [], lifts: [], pistes: [], roads: [], spawns: [], buildings: [], areas: [], water: [] };
/** `wallX`: everything with a larger x is a wall. */
const flat = (wallX = Infinity) => {
  const wall = (pos, r) => {
    if (pos.x <= wallX - r) return false;
    pos.x = wallX - r;
    return true;
  };
  return {
    features,
    heightAt: () => 0,
    normalAt: (_x, _z, out) => Object.assign(out, { x: 0, y: 1, z: 0 }),
    pisteAt: () => null,
    isOnRoad: () => false,
    liftPath: () => null,
    climbShapes: (x, z, r, out) => g.dynClimbShapes(x, z, r, out, 0, () => 0),
    collide(pos, r, feetY) {
      let hit = wall(pos, r);
      if (g.collideDyn(pos, r, feetY)) {
        wall(pos, r);
        hit = true;
      }
      return hit;
    },
  };
};
const STILL = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
const fresh = (x, z, mode = "walk") => {
  const s = g.newState();
  g.driveOf(s).seeded = true;
  Object.assign(s.player, { mode, x, y: 0, z, yaw: 0, vx: 0, vy: 0, vz: 0, grounded: true });
  return s;
};
const sled = (over = {}) => ({ id: 7, x: 0, y: 0, z: 0, yaw: 0, solid: false, ...over });
const play = (s, stands, w, seconds, input = STILL, each = () => {}) => {
  const solids = new g.SledSolids();
  solids.update(stands, s, true);
  for (let t = 0; t < seconds; t += DT) {
    g.step(s, { ...STILL, ...(typeof input === "function" ? input(t) : input) }, [], w, DT);
    solids.update(stands, s, false);
    each(s);
  }
  return solids;
};
const ride = (s, x, z, yaw, kind = "snowmobile") => {
  const v = g.makeVehicle(s, kind, x, z, yaw, "#123456", flat());
  g.driveOf(s).current = v.id;
  Object.assign(s.player, { mode: "drive", x, z, yaw });
  return v;
};

for (const [what, x, z, camYaw] of [
  ["from behind", 0.1, 4, 0],
  ["from the side", -4, 0.2, -Math.PI / 2],
  ["at an angle", -3, 3, -Math.PI / 4],
]) {
  const s = fresh(x, z);
  const q = sled();
  let deepest = -9;
  const solids = play(s, [q], flat(), 6, { forward: 1, camYaw }, () => {
    deepest = Math.max(deepest, g.depthIn(q, s.player.x, s.player.z, 0.4));
  });
  ok(q.solid && deepest < 0.05, `walking into a friend's sled ${what} stops you (${deepest.toFixed(3)} m in)`);
  solids.dispose();
}
for (const kind of ["snowmobile", "car", "van", "kicksled"])
  for (const yaw of [0, 0.4, 0.9]) {
    const s = fresh(0, 0);
    const v = ride(s, Math.sin(yaw) * 9, Math.cos(yaw) * 9, yaw, kind);
    v.vx = -Math.sin(yaw) * 16;
    v.vz = -Math.cos(yaw) * 16;
    const q = sled({ yaw: 0.3 });
    let open = false,
      inside = false;
    const solids = play(s, [q], flat(), 4, { forward: 1 }, () => {
      open ||= !q.solid;
      inside ||= g.depthIn(q, v.x, v.z, 0) > 0;
    });
    ok(!open && !inside, `a ${kind} at full speed does not go through it (from ${yaw} rad)`);
    solids.dispose();
  }
{
  const s = fresh(0.2, 0.3);
  const q = sled();
  const solids = play(s, [q], flat(), 1);
  ok(!q.solid && Math.hypot(s.player.x - 0.2, s.player.z - 0.3) < 0.01, "a sled that turns up on top of you neither shoves nor holds you");
  for (let t = 0; t < 3; t += DT) {
    g.step(s, { ...STILL, forward: 1 }, [], flat(), DT);
    solids.update([q], s, false);
  }
  ok(q.solid && s.player.z < -1.8, "you walk out of it and then it is solid");
  solids.dispose();
}
{
  const s = fresh(0, 0);
  const v = ride(s, 0.3, 0.5, 1);
  const q = sled();
  const solids = play(s, [q], flat(), 1);
  ok(!q.solid && Math.hypot(v.x - 0.3, v.z - 0.5) < 0.05 && v.damage === 0, "nor does it touch a vehicle it turns up on");
  for (let t = 0; t < 5; t += DT) {
    g.step(s, { ...STILL, forward: 1 }, [], flat(), DT);
    solids.update([q], s, false);
  }
  ok(q.solid && Math.hypot(v.x, v.z) > 3, "you drive out of it and then it is solid");
  solids.dispose();
}
{
  const s = fresh(9, 9);
  g.makeVehicle(s, "car", 0.5, 0, 0, "#123456", flat());
  const q = sled();
  const solids = play(s, [q], flat(), 0.2);
  ok(!q.solid, "it stays open while it overlaps a car you have parked");
  solids.dispose();
}
{
  const s = fresh(0.85, 0);
  const q = sled({ solid: true });
  const solids = play(s, [q], flat(1.15), 3, { forward: 1 });
  ok(s.player.z < -2, "someone pinned between it and a wall can walk out");
  solids.dispose();
}
{
  const s = fresh(0.8, 0);
  const q = sled({ solid: true });
  const solids = new g.SledSolids();
  solids.update([q], s, true);
  ok(q.solid && solids.without(() => !g.collideDyn({ x: 0, z: 0 }, 0.4)), "a brush with it leaves it solid, and the ground under it can be asked about");
  ok(g.collideDyn({ x: 0, z: 0 }, 0.4), "asking does not open it");
  s.player.x = 0.65;
  solids.update([q], s, false);
  ok(!q.solid && !g.collideDyn({ x: 0, z: 0 }, 0.4), "someone pressed deep into it is let through");
  solids.dispose();
}
{
  const s = fresh(0, 0);
  s.player.y = 1;
  const q = sled();
  const solids = play(s, [q], flat(), 1);
  ok(q.solid && s.player.y > 0.9, "you can stand on it");
  solids.dispose();
}
{
  const s = fresh(-4, 0);
  const q = sled();
  let open = false;
  const solids = play(s, [q], flat(), 2, { forward: 1, run: true, camYaw: -Math.PI / 2 }, () => (open ||= !q.solid));
  ok(!open && s.player.x > 1, "running at its side vaults over it, as over any other");
  solids.dispose();
}
{
  const s = fresh(0, 1.95);
  const q = sled();
  const tapJump = (t) => ({ forward: t < 0.4 ? 1 : 0, jumpCharge: true, jump: t === 0, jumpHeld: t === 0, jumpRelease: t === DT });
  let open = false,
    top = 0;
  const solids = play(s, [q], flat(), 3, tapJump, () => {
    open ||= !q.solid;
    top = Math.max(top, s.player.perch ? s.player.y : 0);
  });
  ok(!open && top > 0.9, "you can climb onto it from the end");
  solids.dispose();
}
{
  const s = fresh(0, 3, "ski");
  const q = sled();
  const solids = new g.SledSolids();
  Object.assign(s.player, { y: 2, grounded: false });
  solids.update([q], s, true);
  ok(!q.solid, "a skier in the air flies over it");
  Object.assign(s.player, { y: 0, grounded: true });
  solids.update([q], s, false);
  ok(q.solid, "and meets it again on the ground");
  solids.dispose();
}
{
  const world = { heightAt: () => 0 };
  const parked = new g.ParkedSleds(new g.Scene(), world, () => true);
  const at = (x) => ({ x, z: 0, yaw: 0, paint: 0 });
  const others = new Map([[3, at(0)]]);
  const refresh = (px = 5, mine = null, ridden = () => false) => parked.refresh(others, mine, px, 0, 12, ridden);
  ok(refresh() && parked.stands.length === 1, "a parked sled stands where it is drawn");
  parked.stands[0].solid = true;
  ok(!refresh() && parked.stands[0].solid, "one that has not moved stays solid");
  others.set(3, at(4));
  ok(refresh() && !parked.stands[0].solid && parked.stands[0].x === 4, "one that moved has to be checked again");
  refresh(5, { x: 5.2, z: 0 });
  ok(parked.stands[0].x === 4, "parking your own beside it does not move it");
  ok(refresh(5, null, () => true) && !parked.stands.length, "it is gone while its owner rides it");
  refresh();
  ok(refresh(500) && !parked.stands.length, "and when it is far away");
  parked.dispose();
}
console.log(bad ? `${bad} failed` : "sledsolid ok");
process.exit(bad ? 1 : 0);
