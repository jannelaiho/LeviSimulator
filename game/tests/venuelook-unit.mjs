import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildArt } from "./helpers/art.mjs";
import { readFileSync } from "node:fs";

installBrowserStubs();
const out = await buildArt({
  contents: `export { makeLayout } from "./src/interiors/layout.ts"; export { dressVenue } from "./src/interiors/venueLook.ts"; export { VENUE_LOOKS } from "../places/levi/content/interiors/looks.ts"; export { ROOM_PAINTS } from "./src/interiors/roomPaint.ts"; export { KEEPSAKES } from "./src/interiors/keepsakes.ts"; export { buildInterior } from "./src/interiors/build.ts"; export * as THREE from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { venues, buildings } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const areaOf = (id) => {
  const pts = buildings.find((b) => b.venueId === id)?.points ?? [];
  return Math.abs(pts.reduce((sum, [x, y], i) => sum + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y, 0)) / 2;
};
const shared = ({ seats, points, spots, lights, solids, openings, platforms, spawn }) =>
  JSON.stringify({ seats, points, spots, lights, solids, openings, platforms, spawn });
const usual = new Set(["fireplace", "taps", "sign"]);

const paints = Object.values(M.VENUE_LOOKS).map((l) => l.paint);
ok(new Set(paints).size === paints.length, "no two venues share a paint");
for (const paint of Object.keys(M.ROOM_PAINTS)) ok(paints.includes(paint), `${paint}: a paint somebody uses`);

for (const [id, look] of Object.entries(M.VENUE_LOOKS)) {
  const v = venues.find((x) => x.id === id);
  ok(v, `${id}: a venue of this place`);
  if (!v) continue;
  M.VENUE_LOOKS[id] = undefined;
  const plain = M.makeLayout({ id, kind: v.kind, name: v.name, area: areaOf(id) });
  M.VENUE_LOOKS[id] = look;
  const lay = structuredClone(plain);
  M.dressVenue(lay);
  ok(shared(lay) === shared(plain), `${v.name}: seats, people, points, lamps and walls are where other players have them`);
  for (const t of look.without ?? [])
    ok(
      plain.props.some((p) => p.t === t),
      `${v.name}: there is a ${t} to leave out`,
    );

  const [room] = lay.rooms;
  const kept = plain.props.filter((p) => !look.without?.includes(p.t));
  const things = lay.props.slice(kept.length);
  ok(things.length > 0, `${v.name}: has something of its own`);
  for (const p of things) {
    ok(M.KEEPSAKES[p.t] || usual.has(p.t), `${v.name}: ${p.t} can be drawn`);
    ok(
      Object.values(p).every((x) => typeof x !== "number" || Number.isFinite(x)),
      `${v.name}: ${p.t} has a place and a size`,
    );
    ok(p.x >= room.x0 && p.x <= room.x1 && p.z >= room.z0 && p.z <= room.z1, `${v.name}: ${p.t} is in the room`);
    if (!M.KEEPSAKES[p.t]) continue;
    const { root, dispose } = M.buildInterior({ ...lay, rooms: [], props: [p], solids: [] });
    const box = new M.THREE.Box3().setFromObject(root);
    const inside = box.min.x > room.x0 - 0.15 && box.max.x < room.x1 + 0.15 && box.min.z > room.z0 - 0.15 && box.max.z < room.z1 + 0.15;
    ok(inside && box.min.y > -0.02 && box.max.y < room.h + 0.05, `${v.name}: ${p.t} stays within the walls`);
    for (const s of lay.seats) {
      const head = s.y + 0.95;
      const over = s.x > box.min.x && s.x < box.max.x && s.z > box.min.z && s.z < box.max.z;
      ok(!over || box.min.y > head || p.t === "kettles", `${v.name}: ${p.t} does not go through a guest at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
    }
    dispose();
  }
}

if (bad) process.exit(1);
console.log("venue looks: ok");
