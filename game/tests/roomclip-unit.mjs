import { readFileSync } from "node:fs";
import { installBody } from "./helpers/body.mjs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export { makeLayout, makeCollider } from "./src/interiors/layout.ts";
export { cabinLayout } from "./src/cabins/layout.ts";
export { DECOR } from "./src/cabins/catalogue.ts";
export { hutLayout } from "./src/hut/layout.ts";
export { airportLayout } from "./src/airport/layout.ts";
export { InteriorLife } from "./src/interiors/life.ts";
export { buildInterior } from "./src/interiors/build.ts";
export { CameraRoom } from "./src/interiors/cameraRoom.ts";
export { alongWay, WaysOut } from "./src/interiors/wayOut.ts";
export * as THREE from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);
const { venues, buildings } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));

let bad = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
  if (!cond) bad++;
};

const areaOf = (id) => {
  const pts = buildings.find((b) => b.venueId === id)?.points ?? [];
  return Math.abs(pts.reduce((sum, [x, y], i) => sum + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y, 0)) / 2;
};
const rooms = venues.map(({ id, kind, name }) => M.makeLayout({ id, kind, name, area: areaOf(id) }));
rooms.push(...["meetroom", "meetroom-panodraama"].map((id) => M.makeLayout({ id, kind: "shop", name: id, area: 0 })));
rooms.push(
  M.cabinLayout(
    "c1",
    "Cabin",
    M.DECOR.map((d) => d.id),
  ),
  M.hutLayout(9, false),
  M.airportLayout(),
);

const PLAYER_R = 0.3;
/** Doors that slide, a board somebody holds, and a stage people step up on. */
const PASSABLE = new Set(["slidingDoor", "nameBoard", "stage"]);
const at = new M.THREE.Vector3();
const corner = [new M.THREE.Vector3(), new M.THREE.Vector3(), new M.THREE.Vector3()];

/** Places on the solid faces of something, between the knees and the chest of somebody walking by. */
function* surface({ solid, thingsFrom }) {
  if (!solid) return;
  const pos = solid.getAttribute("position");
  const index = solid.getIndex().array;
  for (let t = thingsFrom; t < index.length; t += 3) {
    corner.forEach((v, k) => v.fromBufferAttribute(pos, index[t + k]));
    const [a, b, c] = corner;
    if (Math.max(a.y, b.y, c.y) < 0.4 || Math.min(a.y, b.y, c.y) > 1.4) continue;
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)) / 0.1));
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n - i; j++) {
        at.set(0, 0, 0)
          .addScaledVector(a, i / n)
          .addScaledVector(b, j / n)
          .addScaledVector(c, (n - i - j) / n);
        if (at.y >= 0.4 && at.y <= 1.4) yield at;
      }
  }
}

/** The collider lets somebody who gets up from a chair walk off it. */
const onChair = (lay, x, z) => lay.props.some((p) => (p.t === "chair" || p.t === "stool") && Math.hypot(p.x - x, p.z - z) < 0.2);
const indoors = (lay, x, z) => lay.rooms.some((r) => !r.closed && x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
const roomOf = (lay, props) => ({ ...lay, rooms: [], platforms: [], solids: [], props });
const through = [],
  lens = [],
  walls = [];
for (const lay of rooms) {
  const col = M.makeCollider(lay);
  for (const p of lay.props) {
    if (PASSABLE.has(p.t)) continue;
    const thing = M.buildInterior(roomOf(lay, [p]));
    for (const { x, y, z } of surface(thing)) {
      if (y - col.floorAt(x, z) < 0.4 || col.collide({ x, z }, PLAYER_R) || onChair(lay, x, z)) continue;
      through.push(`${lay.name}: ${p.t} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      break;
    }
    thing.dispose();
  }

  const built = M.buildInterior(lay);
  const camera = new M.CameraRoom(lay, built);
  for (const p of lay.props) if (p.t === "wardrobe" && !camera.taken(p.x, 1.6, p.z)) lens.push(`${lay.name}: in the wardrobe at ${p.x}, ${p.z}`);
  for (const { x, y, z } of surface(built))
    if (y > 0.7 && indoors(lay, x, z) && !camera.taken(x, y, z)) lens.push(`${lay.name}: at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`);
  if (camera.taken(lay.spawn.x, 1.7, lay.spawn.z - 0.5)) lens.push(`${lay.name}: no room at the door`);
  built.dispose();

  const ways = new M.WaysOut(lay, col);
  for (const s of lay.spots) {
    if (s.act === "staff" || (s.y ?? 0) > 0.35) continue;
    const way = ways.from(s.x, s.z);
    if (!way) continue;
    for (let d = way[1].at; d < way[way.length - 1].at; d += 0.1) {
      const q = M.alongWay(way, d, { x: 0, z: 0 });
      if (col.collide({ ...q }, 0.15)) walls.push(`${lay.name}: ${s.role} at ${q.x.toFixed(1)}, ${q.z.toFixed(1)}`);
    }
  }
}
const first = (list) => `${list.length}: ${list.slice(0, 6).join("; ")}`;
ok(rooms.length > 45 && !through.length, `nobody walks through the furniture of ${rooms.length} rooms (${first(through)})`);
ok(!lens.length, `the camera stays out of the furniture, and has room in the open (${first(lens)})`);
ok(!walls.length, `guests on their way to the door walk round the furniture (${first(walls)})`);

{
  const lay = rooms[0];
  const life = new M.InteriorLife();
  life.setLayout(lay);
  life.setHour(21);
  const eye = new M.THREE.PerspectiveCamera(60, 1.7, 0.1, 100);
  life.see(eye, M.makeCollider(lay));
  life.update(40, 0);
  const guest = life.active.find((n) => ["talk", "drink", "stand"].includes(n.spot.act) && !n.spot.y);
  const { x, z } = guest;
  let t = 40;
  const wait = (seconds, by) => {
    for (const end = t + seconds; t < end; ) {
      if (by) life.passBy(by.x, by.z);
      life.update((t += 1 / 60), 0);
    }
  };
  const by = { x: x + 0.1, z };
  wait(1, by);
  const gap = Math.hypot(guest.dx - by.x, guest.dz - by.z);
  ok(gap > 0.4, `a guest steps aside for the player (${gap.toFixed(2)} m between them)`);
  ok(life.inGuest(guest.dx, 1.5, guest.dz) && !life.inGuest(guest.dx, 2.3, guest.dz), "the camera knows where a guest is");
  wait(3);
  const back = Math.hypot(guest.dx - x, guest.dz - z);
  ok(back < 0.1, `and comes back when the player has passed (${back.toFixed(2)} m off)`);
}

{
  const astray = [];
  let seated = 0;
  for (const lay of rooms) {
    const life = new M.InteriorLife();
    life.setLayout(lay);
    life.setHour(21);
    const eye = new M.THREE.PerspectiveCamera(60, 1.7, 0.1, 100);
    eye.position.set(lay.spawn.x, 1.7, lay.spawn.z);
    life.see(eye, M.makeCollider(lay));
    life.setHour(9);
    const arrived = new Set();
    let t = 40;
    for (; t < 60; t += 1 / 10) life.update(t, 0);
    life.setHour(21);
    for (; t < 110; t += 1 / 10) {
      life.passBy(lay.spawn.x, lay.spawn.z);
      life.update(t, 0);
      for (const n of life.active) if (n.walk && !n.walk.out) arrived.add(n);
    }
    for (const n of arrived) {
      if (n.walk || n.spot.seat === undefined || n.dx === undefined || t - n.wasT < 2 || !life.active.includes(n)) continue;
      seated++;
      const off = Math.hypot(n.dx - n.spot.x, n.dz - n.spot.z);
      if (off > 0.12) astray.push(`${lay.name}: ${n.spot.role} ${off.toFixed(2)} m off`);
    }
  }
  ok(seated > 100 && !astray.length, `${seated} guests who walk in end up on their own seats (${first(astray)})`);
}

{
  const lay = rooms.find((r) => r.name === "Taiga");
  const life = new M.InteriorLife();
  life.setLayout(lay);
  life.setHour(12);
  const balcony = lay.spots.find((s) => (s.y ?? 0) > 0.35);
  const eye = new M.THREE.PerspectiveCamera(60, 1.7, 0.1, 100);
  eye.position.set(lay.spawn.x, 1.7, lay.spawn.z);
  eye.lookAt(balcony.x, balcony.y + 1, balcony.z);
  eye.updateMatrixWorld();
  const col = M.makeCollider(lay);
  life.see(eye, col);
  life.update(40, 0);
  life.setHour(23.5);
  const came = new Set();
  for (let t = 40; t < 70; t += 1 / 10) {
    life.update(t, 0);
    life.see(eye, col);
    for (const n of life.active) if (n.walk) came.add(n);
  }
  ok(came.size > 15, `guests come and go while somebody looks at the balcony (${came.size})`);
}

if (bad) process.exit(1);
