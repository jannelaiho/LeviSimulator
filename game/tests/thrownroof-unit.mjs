import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Balls, SMALL, H } from "./src/snowball/balls.ts";
export { outdoorEnv } from "./src/player/throwables.ts";
export { landingY, landingNormal, landsInSnow, thrownIntoSide } from "./src/world/landing.ts";
export { setThinSolids } from "./src/world/thinSolids.ts";
export { applyCarryCommand, reachable } from "./src/sim/carry.ts";
export { newState } from "./src/sim/state.ts";
export { RoofSolids } from "./src/roofstairs/solids.ts";
export * as THREE from "three";
`);
const { THREE } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { f, world } = buildWorld(M);
const state = { drive: null };
const env = M.outdoorEnv(world, new THREE.Group(), () => state);

const middle = (pts) => pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
const roofs = [];
for (const b of f.buildings) {
  const [x, z] = middle(b.points);
  const g = world.heightAt(x, z);
  const top = M.landingY(world, x, z, g + 40);
  if (top > g + 2) roofs.push({ x, z, g, top });
}
ok(roofs.length > 300, `${roofs.length} roofs to throw from`);

const STREET = 1.2;
function fly(at, y0, dir, speed, up) {
  const b = { x: at.x, y: y0, z: at.z };
  const v = { x: Math.sin(dir) * speed, y: up, z: Math.cos(dir) * speed };
  const pos = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < 8 / M.H; i++) {
    const was = b.y;
    v.y -= 9.81 * M.H;
    b.x += v.x * M.H;
    b.y += v.y * M.H;
    b.z += v.z * M.H;
    pos.set(b.x, b.y, b.z);
    if (env.wall(pos, 0.08, n, was)) return { what: "wall", steps: i, ...b };
    const floor = env.floor(b.x, b.z, was);
    if (b.y <= floor) return { what: floor > world.heightAt(b.x, b.z) + 0.3 ? "roof" : "ground", steps: i, y: floor, x: b.x, z: b.z };
  }
  return { what: "never", steps: 0, ...b };
}

let hits = [];
const balls = new M.Balls({
  scene: new THREE.Scene(),
  world,
  npcs: { hittables: (out) => void (out.length = 0), bodies: [], police: { debug: () => ({ vans: [] }) } },
  getState: () => state,
  self: () => null,
  others: () => [],
  selfId: () => 1,
  targets: null,
});
balls.onHit = (b, h) => hits.push({ b, h });
function throwBall(at, y0, dir, speed, up) {
  hits = [];
  balls.clear();
  const v = { vx: Math.sin(dir) * speed, vy: up, vz: Math.cos(dir) * speed };
  balls.launch({ owner: 1, npc: -1, big: false, t0: 0, x: at.x, y: y0, z: at.z, ...v, wx: 0, wz: 0, mine: true, lob: false, aim: -1, match: 0, from: null });
  for (let t = 0; t <= 6000 && !hits.length; t += 100) balls.update(t);
  const hit = hits[0];
  return hit ? { kind: hit.h.kind, steps: hit.b.steps, x: hit.h.x, y: hit.h.y, z: hit.h.z, ny: hit.h.ny } : { kind: "never", steps: 0 };
}

const HAND = 1.5;
const dropped = roofs.map((r) => ({ r, bottle: fly(r, r.top + HAND, 0, 0, 0), ball: throwBall(r, r.top + HAND, 0, 0, 0) }));
const onRoof = (d) => d.bottle.what === "roof" && Math.abs(d.bottle.y - d.r.top) < 0.05 && d.ball.kind === "snow" && Math.abs(d.ball.y - d.r.top) < 0.05;
const missed = dropped.filter((d) => !onRoof(d));
ok(missed.length <= roofs.length * 0.02, `what is let go on a roof lies on that roof (${missed.length} of ${roofs.length} do not)`);

const thrown = roofs.map((r) => ({ r, bottle: fly(r, r.top + HAND, 1, 14, 3), ball: throwBall(r, r.top + HAND, 1, 14, 3) }));
const early = thrown.filter((d) => d.bottle.steps * M.H < 0.25 || d.ball.steps * M.H < 0.25);
ok(early.length <= roofs.length * 0.02, `throws from a roof leave the hand (${early.length} of ${roofs.length} stop within a quarter of a second)`);
ok(
  thrown.some((d) => d.ball.kind !== "never" && Math.abs(d.ball.y - world.heightAt(d.ball.x, d.ball.z)) < 0.05),
  "some fly over the eaves down to the street",
);

const slope = dropped.find((d) => onRoof(d) && d.r.top > d.r.g + 5).r;
const n = M.landingNormal(world, slope.x, slope.z, slope.top + 1, new THREE.Vector3());
ok(Math.abs(n.length() - 1) < 1e-6 && n.y > 0.5, "a roof has a normal that points up");
ok(M.landsInSnow(world, slope.x, slope.z, slope.top + 1), "a roof is snowy");
ok(M.landingY(world, slope.x, slope.z, slope.g + 1.5) === slope.g, "nobody indoors or below lands on the roof above");

const lands = (y) => {
  const s = M.newState(slope.x, slope.z, 1);
  Object.assign(s.player, { mode: "walk", x: slope.x, y: slope.g, z: slope.z });
  M.applyCarryCommand(s, { a: "tossLand", item: "beer", x: slope.x, y, z: slope.z, yaw: 0, total: 4 }, world);
  return s;
};
const up = lands(slope.top);
ok(up.carry.ground[0].high && !M.reachable(up), "nobody on the street picks up a can that lies on the roof");
up.player.y = slope.top;
ok(M.reachable(up)?.item === "beer", "someone on the roof does");
ok(!lands(slope.g).carry.ground[0].high && M.reachable(lands(slope.g)), "a can on the street is picked up as before");

let walls = 0;
let tried = 0;
for (const b of f.buildings.slice(0, 200)) {
  const [ax, az] = b.points[0];
  const [bx, bz] = b.points[1];
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 4) continue;
  const [cx, cz] = middle(b.points);
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  let nx = (bz - az) / len;
  let nz = -(bx - ax) / len;
  if (nx * (cx - mx) + nz * (cz - mz) > 0) {
    nx = -nx;
    nz = -nz;
  }
  const from = { x: mx + nx * STREET, z: mz + nz * STREET };
  if (world.collide(new THREE.Vector3(from.x, 0, from.z), 0.3)) continue;
  tried++;
  if (throwBall(from, world.heightAt(from.x, from.z) + HAND, Math.atan2(-nx, -nz), 14, 1).kind === "wall") walls++;
}
ok(tried > 50 && walls === tried, `a wall still stops a snowball from the street (${walls} of ${tried})`);

let clear = null;
for (let i = 0; !clear && i < 4000; i++) {
  const x = -300 + (i % 80) * 10;
  const z = -300 + Math.floor(i / 80) * 10;
  if (!world.placement.obstacleNear(x, z, 12) && !world.placement.nearBuilding(x, z, 12)) clear = { x, z };
}
const base = world.heightAt(clear.x, clear.z);
const over = { x: clear.x, z: clear.z - 3 };
M.setThinSolids("test", [clear.x, clear.z, 0.4, 0, 0], undefined, [base + 1.6]);
ok(throwBall(over, base + 1.2, 0, 14, 0).kind === "wall", "a snowball at chest height hits a snowman");
ok(throwBall(over, base + 2, 0, 14, 1).kind !== "wall" && fly(over, base + 2, 0, 14, 1).what === "ground", "one thrown over the snowman flies on");
ok(world.collide(new THREE.Vector3(clear.x, 0, clear.z), 0.3, base + 3), "a player still cannot walk through or climb it");
M.setThinSolids("test", [clear.x, clear.z, 1, 1, 0], [base, 1.2]);
ok(throwBall(over, base + 1, 0, 14, 0).kind === "wall", "the side of a parked snowmobile stops a snowball just below its top");
ok(throwBall(over, base + 1.6, 0, 14, 1).kind !== "wall", "one thrown over the snowmobile flies on");
M.setThinSolids("test", []);

if (bad) process.exit(1);
console.log("thrownroof-unit ok");
