import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs({ noisyPixels: true });
const M = await bundleWorld(`
export { collideThin } from "./src/world/thinSolids.ts";
export { solidToWalkers, meshSolidToWalkers } from "./src/world/walkerSolids.ts";
export { DrivewayHeap, heapReach } from "./src/player/drivewayHeap.ts";
export { Proto } from "./src/world/mesh.ts";
export { onPlaced } from "./src/world/placed.ts";
export { seatsNear } from "./src/world/seats.ts";
export * as THREE from "three";
`);
const { THREE } = M;
const { q, props, world, town } = buildWorld(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const FAR = 9000;
const GROUND = 100;
const flat = () => GROUND;
const blocks = (x, z, y = GROUND) => M.collideThin({ x, y, z }, 0.4);
const box = (w, h, d, y) => new M.Proto([{ geo: new THREE.BoxGeometry(w, h, d).translate(0, y, 0), color: new THREE.Color(1, 1, 1) }]);
const put = (p, x, yaw = 0) => M.solidToWalkers(p, new THREE.Matrix4().makeRotationY(yaw).setPosition(x, GROUND, FAR), flat);

put(box(4, 1.2, 1, 0.6), FAR);
const cells = [];
for (let x = -2; x <= 2; x += 0.1) for (let z = -0.5; z <= 0.5; z += 0.1) cells.push([FAR + x, FAR + z]);
ok(
  cells.every(([x, z]) => blocks(x, z)),
  "nobody stands anywhere inside a heap, not even in its middle",
);
ok(!blocks(FAR, FAR + 1.2) && !blocks(FAR + 2.7, FAR), "there is room beside it");
ok(!blocks(FAR, FAR, GROUND + 0.8), "who stands nearly as high as its top steps on it");
let through = false;
for (let x = FAR - 2; x <= FAR + 2; x += 0.05) {
  const p = { x, y: GROUND, z: FAR + 2 };
  for (let i = 0; i < 80; i++) {
    p.z -= 0.05;
    M.collideThin(p, 0.4);
  }
  if (p.z < FAR && Math.abs(p.x - FAR) < 2) through = true;
}
ok(!through, "walking straight at it leads round it or nowhere");

put(box(2, 0.4, 2, 0.2), FAR + 20);
ok(!blocks(FAR + 20, FAR), "what is lower than a knee is stepped over");
put(box(2, 0.2, 2, 2.4), FAR + 40);
ok(!blocks(FAR + 40, FAR), "what hangs over the head is walked under");

const sign = new THREE.Group();
sign.position.set(FAR + 60, GROUND, FAR);
sign.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.1).translate(0, 0.8, 0)));
sign.add(new THREE.Mesh(new THREE.SphereGeometry(0.9).translate(0, 1.2, 0), new THREE.MeshBasicMaterial({ transparent: true })));
M.meshSolidToWalkers(sign, flat);
ok(blocks(FAR + 60, FAR) && !blocks(FAR + 60.8, FAR), "a signboard's post stops a walker, but not the glow of its lamp");

sign.visible = false;
ok(!blocks(FAR + 60, FAR), "and lets everybody through while it is hidden");
sign.visible = true;
const season = new THREE.Group();
season.add(sign);
season.visible = false;
ok(!blocks(FAR + 60, FAR), "or while what it belongs to is hidden");
season.visible = true;
ok(blocks(FAR + 60, FAR), "and stops them again once it is back");

const HEAP = { x: FAR + 80, z: FAR };
const away = { x: HEAP.x + 10, z: HEAP.z };
const heap = new M.DrivewayHeap(HEAP.x, GROUND, HEAP.z, 0.6);
const stake = [HEAP.x + 1.8 * Math.cos(0.6) + 1.8 * Math.sin(0.6), HEAP.z - 1.8 * Math.sin(0.6) + 1.8 * Math.cos(0.6)];
const around = [0, 1, 2, 3, 4, 5].map((a) => [HEAP.x + 1.4 * Math.cos(a), HEAP.z + 1.4 * Math.sin(a)]);
const heapStops = () => blocks(HEAP.x, HEAP.z) && around.every(([x, z]) => blocks(x, z)) && blocks(...stake);
const heapFree = () => !blocks(HEAP.x, HEAP.z) && !around.some(([x, z]) => blocks(x, z)) && !blocks(...stake);
heap.show(true, 1, away);
ok(heapStops(), "a heap to shovel and its stakes stop a walker from every side");
const reach = M.heapReach(1) + 0.4;
ok(reach < 2.4, `who stands against the heap still reaches it with the shovel (${reach.toFixed(2)} m)`);
heap.show(true, 0.7, away);
ok(blocks(HEAP.x, HEAP.z) && !around.some(([x, z]) => blocks(x, z)), "it stops less as it gets smaller");
heap.show(true, 0.2, away);
ok(!blocks(HEAP.x, HEAP.z) && blocks(...stake), "what is left when most is shovelled is stepped over");
heap.show(false, 1, HEAP);
ok(heapFree(), "a shovelled driveway is free to walk");
heap.show(true, 1, HEAP);
ok(heapFree(), "a heap that comes back round somebody lets them out");
heap.show(true, 1, away);
ok(heapStops(), "and is solid once they have left");

const sleds = props.takeables().filter((t) => t.kind === "kicksled");
const sled = sleds.find((t) => sleds.every((o) => o === t || Math.hypot(o.x - t.x, o.z - t.z) > 3) && !world.collide(new THREE.Vector3(t.x, 0, t.z), 0.6));
const at = (t) => [t.x, t.z, world.heightAt(t.x, t.z)];
ok(sled && blocks(...at(sled)), "a parked kick sled stops a walker, and no vehicle or camera");
props.setTakeableHidden(sled.id, true);
ok(!blocks(...at(sled)), "and is gone when somebody has taken it");
props.setTakeableHidden(sled.id, false);

const walk = new THREE.Vector3();
const leaves = (d) =>
  [0, 0.5, -0.5, 1, -1].some((turn) => {
    const c = Math.cos(turn),
      s = Math.sin(turn);
    const dx = d.nx * c - d.nz * s,
      dz = d.nx * s + d.nz * c;
    walk.set(d.x, d.y, d.z);
    for (let i = 0; i < 80; i++) {
      walk.x += dx * 0.06;
      walk.z += dz * 0.06;
      const feet = world.heightAt(walk.x, walk.z);
      walk.y = feet;
      world.collide(walk, 0.4, feet);
      if (M.collideThin(walk, 0.4)) world.collide(walk, 0.4, feet);
    }
    return Math.hypot(walk.x - d.x, walk.z - d.z) > 2.5;
  });
const shut = town.doors.filter((d) => !leaves(d));
ok(town.doors.length > 300 && !shut.length, `everybody gets out of every door (${shut.length} of ${town.doors.length} shut)`);
if (shut.length) console.log(shut.slice(0, 5).map((d) => [d.x, d.z, d.kind]));

const room = (x, z) => {
  const feet = world.heightAt(x, z);
  const p = new THREE.Vector3(x, feet, z);
  world.collide(p, 0.4, feet);
  M.collideThin(p, 0.4);
  return Math.hypot(p.x - x, p.z - z) < 0.02;
};
const inReach = (o, reach) => {
  for (let r = 0; r < reach; r += 0.2) for (let a = 0; a < 6.28; a += 0.4) if (room(o.x + Math.cos(a) * r, o.z + Math.sin(a) * r)) return true;
  return false;
};
const bare = (o, reach) => {
  globalThis.__thinSolids.off = true;
  const yes = inReach(o, reach);
  globalThis.__thinSolids.off = false;
  return yes;
};
const cutOff = (o, reach) => !inReach(o, reach) && bare(o, reach);
const USED = { woodpiles: 2.5, leaningSkis: 1.9, shovelPiles: 2.3, mailboxes: 1.7, mailboxRacks: 1.7, grills: 2.5, firePits: 1.9, snowLanterns: 1.7 };
const used = [];
M.onPlaced((o) => USED[o.name] && used.push(o));
const lost = used.filter((o) => cutOff(o, USED[o.name] - 0.2));
ok(used.length > 500 && !lost.length, `what is used in the yards stays in reach (${lost.length} of ${used.length} out of reach)`);
const seats = M.seatsNear(-1400, -1900, 1500);
const unseated = seats.filter((o) => cutOff(o, 1.4));
ok(seats.length > 100 && !unseated.length, `so does every seat (${unseated.length} of ${seats.length} out of reach)`);

const under = town.doors.find((d) => d.venue);
const sheds = [];
M.onPlaced((o) => o.name === "sheds" && sheds.push(o));
const alongWall = (o) =>
  [
    [1.72, 0],
    [0, 1.42],
  ].some(([lx, lz]) => {
    const c = Math.cos(o.yaw),
      s = Math.sin(o.yaw);
    const x = o.x + lx * c + lz * s,
      z = o.z - lx * s + lz * c;
    return [1.6, 2, 2.4, 2.8, 3.2].some((up) => q.inEave(x, o.y + up, z));
  });
ok(sheds.length > 20 && sheds.every((o) => q.inEave(o.x, o.y + 2.5, o.z)), "a camera does not go into a shed's roof");
ok(!sheds.some(alongWall), "but follows somebody who walks along its wall");
const inRoof = (out, up) => q.inEave(under.x + under.nx * out, under.y + up, under.z + under.nz * out);
ok(inRoof(1, 3), "a camera does not go into a door's canopy");
ok(!inRoof(1, 2) && !inRoof(1, 4) && !inRoof(6, 3), "but under it, over it and past it");

const inOverhang = (x, z) => [3, 3.5, 4].some((up) => q.inEave(x, world.heightAt(x, z) + up, z));
const BALCONIES = [
  [-1435.8, -1823.4],
  [-1768.3, -1755.6],
  [-1517.3, -2259.8],
];
ok(
  BALCONIES.every(([x, z]) => inOverhang(x, z)),
  "a camera stays out of the village's balconies",
);
const NEVER_BUILT = [
  [-1272.3, -2126.8],
  [-1257.9, -2098.5],
  [-1405.6, -1797.6],
  [-1422.2, -1818.3],
  [-1438.5, -1818],
];
ok(!NEVER_BUILT.some(([x, z]) => inOverhang(x, z)), "and does not keep out of one that only the older shape of a house had");
q.addEave(FAR, FAR, 0, 2, 0.6, 103, 104);
ok(q.inEave(FAR, 102.8, FAR) && !q.inEave(FAR, 102, FAR), "a camera does not go into a balcony");
const eaves = [...town.roofInfo.values()].flatMap((info) => info.eaves);
const cam = new THREE.Vector3();
const moved = (x, y, z) => {
  q.clearEaves(cam.set(x, y, z));
  return Math.hypot(cam.x - x, cam.y - y, cam.z - z);
};
const atEdge = ([ax, ay, az, bx, by, bz]) => moved((ax + bx) / 2, (ay + by) / 2 - 0.1, (az + bz) / 2 + 0.05);
const cut = eaves.filter((e) => atEdge(e) < 0.1).length;
ok(eaves.length > 1000 && cut < eaves.length / 50, `nor right at the edge of a roof (${cut} of ${eaves.length} are)`);

const roofAt = (n, slope, icicle = 0) => {
  const x = FAR + 30 * n;
  q.overhangs.add({ edge: [x, 103, FAR, x, 103 + 10 * slope, FAR + 10], inX: -0.8, inZ: 0, thick: 1, icicles: icicle > 0 }, icicle);
  return (out, y, along = 5) => {
    q.clearEaves(cam.set(x + out, y, FAR + along));
    return [cam.x - x, cam.y, cam.z - FAR].map((v) => +v.toFixed(2)).join();
  };
};
const level = roofAt(1, 0);
ok(!q.inEave(FAR + 30.1, 103.5, FAR + 5), "the edge of a roof does not pull the camera in");
ok(level(0.1, 103.5) === "0.4,103.5,5" && level(-0.1, 103.5) === "0.4,103.5,5", "but the picture's near edge stays outside it");
ok(level(-0.4, 103.2) === "-0.4,102.6,5" && level(-0.4, 102.8) === "-0.4,102.6,5", "a camera close to the wall goes down from under the roof, not up into it");
ok(level(-0.7, 103.9) === "-0.7,104.4,5", "and one that is nearly over it goes up");
ok(
  level(0.5, 103.5) === "0.5,103.5,5" && level(-0.4, 102.5) === "-0.4,102.5,5" && level(0.1, 103.5, 11) === "0.1,103.5,11",
  "nothing moves a camera that is clear of it",
);
const iced = roofAt(2, 0, 0.6);
ok(iced(0.1, 102.5) === "0.4,102.5,5" && iced(-0.1, 102.5) === "-0.4,102.5,5", "it stays off the icicles from both sides");

const gable = roofAt(3, 1);
const offLine = (y, up) => Math.abs(y - 108 - up) / Math.SQRT2;
const below = Number(gable(-0.4, 107.8).split(",")[1]);
ok(offLine(below + (5 - (cam.z - FAR)), 0).toFixed(1) === "0.4", `under a gable's sloping edge it goes as far as under a level one (${below})`);
ok(gable(0.1, 108.5) === "0.4,108.5,5" && gable(0.1, 103.5) === "0.1,103.5,5" && gable(0.1, 103.5, 0) === "0.4,103.5,0", "and follows its slope");
const gables = [...town.roofInfo.values()].flatMap((info) => info.gables).filter((g) => !g.dormer && Math.hypot(g.x + 1400, g.z + 1900) < 900);
const bareGables = gables.filter((g) => {
  const y = g.y + g.rise / 2;
  const spots = [0.3, 0.45, 0.6].map((out) => moved(g.x + (g.ux * g.half) / 2 + g.nx * out, y, g.z + (g.uz * g.half) / 2 + g.nz * out));
  return Math.max(...spots) < 0.1;
}).length;
ok(gables.length > 300 && bareGables < gables.length / 10, `the village's gables keep it off as well (${bareGables} of ${gables.length} do not)`);

process.exit(bad ? 1 : 0);
