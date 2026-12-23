import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/drive/chaseCamera.ts";
export { DriveSystem } from "./src/drive/index.ts";
export { newState } from "./src/sim/state.ts";
export { swayRoom } from "./src/player/swayRoom.ts";
export { buildingClimb } from "./src/sim/climbShape.ts";
export { pointInPolygon } from "./src/world/util.ts";
export * as THREE from "three";
`);
const { THREE } = M;

let bad = 0;
const ok = (c, m) => {
  if (c) return;
  bad++;
  console.log("FAIL", m);
};

const { f, world, q } = buildWorld(M);
const probe = new THREE.Vector3();
const blocked = (x, z, y) => world.collide(probe.set(x, 0, z), 0.3, y === undefined ? undefined : y - 0.75);
const LOG_END = 0.3;
const PICTURE_EDGE = 0.45;

const SLED = [5, 2.1];
const CAR = [7, 2.6];
const VAN = [8.5, 3.2];
const scene = {
  ...world,
  clearLogEnds: (pos) => q.clearLogEnds(pos),
};
const s = M.newState();
s.player.mode = "drive";
s.drive = { current: 1, vehicles: [{ id: 1, kind: "car", yaw: 0, speed: 0 }] };
const mouse = { dx: 0, dy: 0, wheel: 0 };
/** The game's own vehicle camera, for a vehicle standing at x, z with the camera on the `yaw` side of it. */
function parked(x, z, yaw, cam, { zoom = 1, intox = 0, solid = blocked } = {}) {
  s.stats.intox = intox;
  s.drive.vehicles[0].yaw = yaw;
  const camera = new THREE.PerspectiveCamera(65);
  const at = new THREE.Vector3(x, world.heightAt(x, z), z);
  const drive = Object.assign(Object.create(M.DriveSystem.prototype), {
    d: { camera, world: scene },
    models: new Map([[1, { cam, root: { position: at } }]]),
    camPos: new THREE.Vector3(),
    camInit: false,
    camPitch: 0.18,
    zoom,
    idle: 0,
    orbit: 0,
    turnLag: 0,
    shake: 0,
  });
  return { camera, frame: (time) => drive.camera(s, at, mouse, 1 / 30, time, solid), drive };
}
function chase(x, z, yaw, cam) {
  const { camera, frame } = parked(x, z, yaw, cam);
  ok(frame(0), "the vehicle's camera is in use");
  return camera.position;
}

const logs = f.buildings.filter((b) => b.logs ?? b.kind === "cabin");
ok(logs.length > 400, `${logs.length} log houses`);
const near = (p, [x, z]) => Math.hypot(p.x - x, p.z - z);
const inHouse = (p) =>
  f.buildings.some((b) => Math.abs(b.points[0][0] - p.x) < 60 && Math.abs(b.points[0][1] - p.z) < 60 && M.pointInPolygon(p.x, p.z, b.points));

/** A corner that points out of the house, where the logs cross; the others have no log ends. */
const pointsOut = (pts, k) => {
  const [x, z] = pts[k];
  let inside = 0;
  for (let a = 0; a < 16; a++) if (M.pointInPolygon(x + 0.05 * Math.sin((a * Math.PI) / 8), z + 0.05 * Math.cos((a * Math.PI) / 8), pts)) inside++;
  return inside < 7;
};

{
  const room = (solid) => M.chaseRoom(0, 0, 0, 0, 1, 5, solid);
  ok(room(() => false) === 5, "open ground leaves the camera where it was");
  for (let wall = 0.4; wall < 5; wall += 0.1) {
    const d = room((_x, z) => z >= wall);
    ok(d < wall && d > wall - 0.4, `a wall ${wall.toFixed(1)} m behind: the camera stands just before it (${d.toFixed(2)} m)`);
  }
  ok(room((_x, z, y) => z >= 1.9 && z < 2.6 && !(y > 1.8)) === 5 * 0.45, "a fence behind leaves the camera above it, not at the driver's neck");
  ok(room((_x, z, y) => z >= 1 && z < 1.4 && y < 1) === 5, "a crate right behind does not pull the camera in");
  ok(M.chaseHeight(1.3, 2.1, M.chaseTight(0.6, 5)) >= 2.5, "with a wall right behind the camera stands over the rider, zoomed in or not");
  ok(M.chaseHeight(2.6, 2.1, M.chaseTight(4, 5)) === 2.6, "with room behind the height is the usual one");
  const lag = new THREE.Vector3(0, 2, 0);
  M.keepOutside(lag, new THREE.Vector3(4, 2, 0), (x) => x < 2);
  ok(lag.x >= 2, "a camera that trails into a house comes out on its own side");
}

let stood = 0;
const LOG_WALL = 1.5;
const longWall = (pts, k) => {
  const [x, z] = pts[k];
  return [k - 1, k + 1].some((j) => near({ x, z }, pts[(j + pts.length) % pts.length]) > LOG_WALL);
};
for (const b of logs)
  for (let k = 0; k < b.points.length; k++) {
    if (!pointsOut(b.points, k) || !longWall(b.points, k)) continue;
    const [x, z] = b.points[k];
    const { base, h } = M.buildingClimb(b, q.groundAt);
    for (let a = 0; a < 8; a++) {
      const out = (a * Math.PI) / 4;
      for (const [kind, cam, reach] of [
        ["snowmobile", SLED, 1.4],
        ["car", CAR, 2.4],
        ["van", VAN, 2.8],
      ]) {
        const px = x + Math.sin(out) * reach,
          pz = z + Math.cos(out) * reach;
        if (world.collide(probe.set(px, 0, pz), 0.6)) continue;
        for (const turn of [-0.5, 0, 0.5]) {
          stood++;
          const pos = chase(px, pz, out + Math.PI + turn, cam);
          const at = `${kind} at ${px.toFixed(1)}, ${pz.toFixed(1)} beside ${b.id}`;
          ok(!inHouse(pos), `${at}: the camera is outside every house`);
          if (pos.y < base + h)
            ok(near(pos, b.points[k]) > LOG_END + PICTURE_EDGE, `${at}: the camera is clear of the log ends (${near(pos, b.points[k]).toFixed(2)} m)`);
        }
      }
    }
  }
{
  const [x, z] = [0, 0];
  const top = world.heightAt(x, z) + 1.4;
  const fence = (_x, pz, y) => pz >= z + 3.6 && pz < z + 4.4 && !(y - 0.75 >= top - 0.35);
  const { camera, frame } = parked(x, z, 0, SLED, { zoom: 0.6, intox: 100, solid: fence });
  let inside = 0;
  for (let i = 0; i < 600; i++) {
    frame(i / 15);
    if (fence(camera.position.x, camera.position.z, camera.position.y)) inside++;
  }
  ok(!inside, `drunk and zoomed in before a fence: the camera sways into it in ${inside} of 600 frames`);
}
{
  const [x, z] = [0, 0];
  const { camera, frame, drive } = parked(x, z, 0, SLED, { solid: (px) => px > x + 1 });
  frame(0);
  drive.camPos.x = x + 4;
  frame(1 / 30);
  ok(camera.position.x <= x + 1, `a camera that trails through a house comes out at once (${camera.position.x.toFixed(2)} m)`);
}

let swayed = 0;
for (const b of logs.slice(0, 60)) {
  const [ax, az] = b.points[0],
    [bx, bz] = b.points[1];
  const len = Math.hypot(bx - ax, bz - az);
  for (const side of [-1, 1]) {
    const nx = (side * (bz - az)) / len,
      nz = (-side * (bx - ax)) / len;
    const x = (ax + bx) / 2 + nx * 1.9,
      z = (az + bz) / 2 + nz * 1.9;
    if (inHouse({ x, z }) || world.collide(probe.set(x, 0, z), 0.6)) continue;
    for (const zoom of [0.6, 1, 2.5]) {
      const { camera, frame } = parked(x, z, Math.atan2(-nx, -nz), SLED, { zoom, intox: 100 });
      let inside = 0;
      for (let i = 0; i < 300; i++) {
        frame(i / 15);
        if (inHouse(camera.position)) inside++;
      }
      swayed++;
      ok(!inside, `drunk with the back to ${b.id}, zoom ${zoom}: the camera sways into the house in ${inside} of 300 frames`);
    }
  }
}
ok(swayed > 60, `${swayed} drunk drivers with their back to a wall`);
ok(stood > 10000, `${stood} places beside log house corners`);
console.log(`${stood} places, ${bad} bad`);
process.exit(bad ? 1 : 0);
