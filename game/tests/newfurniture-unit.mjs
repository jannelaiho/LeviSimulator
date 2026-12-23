import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `export { makeLayout, makeCollider } from "./src/interiors/layout.ts"; export { cabinLayout } from "./src/cabins/layout.ts"; export { leaveNewFurniture } from "./src/sim/roomSpot.ts"; export { newState } from "./src/sim/state.ts";`,
});
const { makeLayout, makeCollider, cabinLayout, leaveNewFurniture, newState } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const worldOf = (lay, solids = lay.solids) => {
  const col = makeCollider({ ...lay, solids });
  return { spawn: lay.spawn, seats: lay.seats, collide: col.collide, floorAt: col.floorAt };
};
const savedAt = (x, z, seat = -1) => {
  const s = newState(0, 0, 7);
  s.interior = { id: "r", x, y: 0, z, yaw: 1, seat };
  return s;
};
const after = (iw, x, z, seat) => {
  const s = savedAt(x, z, seat);
  leaveNewFurniture(s, iw);
  return s.interior;
};

const cabin = cabinLayout("cabin1", "Kelo cabin", []);
const { x, z } = cabin.spawn;
const box = (cx, cz, w, d) => ({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 });
const stay = after(worldOf(cabin), x, z - 0.4);
ok(stay.x === x && stay.z === z - 0.4 && stay.yaw === 1, "on open floor the player stays where the trip was saved");

const spot = { x, z: z - 1.5 };
const besideTable = after(worldOf(cabin, [box(spot.x, spot.z, 1, 1)]), spot.x, spot.z);
ok(Math.hypot(besideTable.x - spot.x, besideTable.z - spot.z) < 0.01, "a table on the spot only pushes the player aside, as it always did");

const ring = [box(spot.x - 0.8, spot.z, 0.4, 2), box(spot.x + 0.8, spot.z, 0.4, 2), box(spot.x, spot.z - 0.8, 2, 0.4), box(spot.x, spot.z + 0.8, 2, 0.4)];
const freed = after(worldOf(cabin, ring), spot.x, spot.z);
ok(freed.x === x && freed.z === z && freed.yaw === cabin.spawn.yaw, "shut in by new shelves on every side, the player starts at the door");

const sofa = cabin.seats[0];
const round = [box(sofa.x, sofa.z, 2, 2)];
const seated = after(worldOf(cabin, round), sofa.x, sofa.z, 0);
ok(seated.x === sofa.x && seated.z === sofa.z && seated.yaw === 1 && seated.seat === 0, "somebody sitting stays seated");

const lounge = cabinLayout("cabin1", "Kelo cabin", ["armchair"]);
const armchair = lounge.seats.findIndex((q) => q.type === "armchair");
const { x: ax, z: az } = lounge.seats[armchair];
for (const saved of [armchair - 2, armchair, armchair + 5])
  ok(after(worldOf(lounge), ax, az, saved).seat === armchair, `saved in the armchair as seat ${saved}, the player wakes up in the armchair`);

for (const [sx, sz] of [
  [2.75, -5.03],
  [2, -5.03],
  [3.5, -5.03],
]) {
  const at = after(worldOf(lounge), sx, sz, 5);
  const seat = lounge.seats[at.seat];
  ok(seat ? Math.hypot(seat.x - sx, seat.z - sz) <= 0.5 : at.seat === -1, `saved on the old sauna bench at ${sx}, the player sits on a seat there or stands`);
}

const outside = newState(5, 6, 7);
leaveNewFurniture(outside, null);
ok(!outside.interior && outside.player.x === 5, "a trip saved outdoors is left alone");

const area = (pts) => Math.abs(pts.reduce((sum, [x, z], i) => sum + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * z, 0)) / 2;
const { venues, buildings } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const moved = venues.filter((v) => {
  const b = buildings.find((q) => q.venueId === v.id);
  const lay = makeLayout({ id: v.id, kind: v.kind, name: v.name, area: b ? area(b.points) : 0, own: /your hotel/i.test(v.name) });
  const at = after(worldOf(lay), lay.spawn.x, lay.spawn.z);
  return at.yaw !== 1;
});
ok(venues.length > 40 && !moved.length, `nobody at the door of ${venues.length} rooms counts as shut in ${moved.map((v) => v.name).join(", ")}`);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
