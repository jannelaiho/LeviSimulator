import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildArt } from "./helpers/art.mjs";
import { readFileSync } from "node:fs";

installBrowserStubs();
const out = await buildArt({
  contents: `export { makeLayout } from "./src/interiors/layout.ts"; export { dressVenue, leavesOut } from "./src/interiors/venueLook.ts"; export { VENUE_LOOKS } from "../places/levi/content/interiors/looks.ts"; export { venueStyle } from "./src/sim/venueStyle.ts"; export { ROOM_PAINTS } from "./src/interiors/roomPaint.ts"; export { KEEPSAKES } from "./src/interiors/keepsakes.ts"; export { buildInterior } from "./src/interiors/build.ts"; export * as THREE from "three";`,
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
const eachCorner = (root, see) => {
  const at = new M.THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    const pos = o.geometry?.getAttribute("position");
    for (let i = 0; i < (pos?.count ?? 0); i++) see(at.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
  });
};
const onScreen = (q, at) => {
  const c = Math.cos(q.yaw ?? 0),
    s = Math.sin(q.yaw ?? 0),
    dx = at.x - q.x,
    dz = at.z - q.z;
  const along = Math.abs(dx * c - dz * s),
    ahead = -(dx * s + dz * c);
  const middle = q.t === "menuBoard" ? q.y + (q.h ?? 1) / 2 : q.y;
  return ahead > -0.05 && ahead < 0.2 && along < (q.w ?? 1.4) / 2 && Math.abs(at.y - middle) < (q.h ?? 0.4) / 2;
};
/** They hang on the wall: a player walks under them or brushes past. */
const HANGING = new Set(["pizzaLine", "cricket", "cuckooClock"]);
const usual = new Set(["fireplace", "taps", "sign", "paperLantern", "towels"]);

const paints = Object.values(M.VENUE_LOOKS).map((l) => l.paint);
const taken = new Map();
for (const paint of Object.keys(M.ROOM_PAINTS)) ok(paints.includes(paint), `${paint}: a paint somebody uses`);

for (const [id, look] of Object.entries(M.VENUE_LOOKS)) {
  const v = venues.find((x) => x.id === id);
  ok(v, `${id}: a venue of this place`);
  if (!v) continue;
  const shade = `${M.venueStyle(v.kind, v.name)} ${look.paint}`;
  ok(!taken.has(shade), `${v.name}: not the paint of ${taken.get(shade)}, a place of the same kind`);
  taken.set(shade, v.name);
  M.VENUE_LOOKS[id] = undefined;
  const plain = M.makeLayout({ id, kind: v.kind, name: v.name, area: areaOf(id) });
  M.VENUE_LOOKS[id] = look;
  const lay = structuredClone(plain);
  M.dressVenue(lay);
  ok(
    shared({ ...lay, solids: lay.solids.slice(0, plain.solids.length) }) === shared(plain),
    `${v.name}: seats, people, points, lamps and walls are where other players have them`,
  );
  for (const t of look.without ?? [])
    ok(
      plain.props.some((p) => M.leavesOut({ without: [t] }, p)),
      `${v.name}: there is a ${t} to leave out`,
    );

  const own = lay.solids.slice(plain.solids.length);
  const main = lay.rooms[0];
  ok(
    own.every((q) => q.x0 > main.x0 - 0.05 && q.x1 < main.x1 + 0.05 && q.z0 > main.z0 - 0.05 && q.z1 < main.z1 + 0.05),
    `${v.name}: things on the floor stand inside the room`,
  );
  for (const s of own)
    for (const q of [lay.spawn, ...lay.seats, ...lay.points, ...lay.spots]) {
      const away = Math.hypot(Math.max(s.x0 - q.x, 0, q.x - s.x1), Math.max(s.z0 - q.z, 0, q.z - s.z1));
      ok(away > 0.35, `${v.name}: a thing on the floor leaves room at ${q.x.toFixed(1)}, ${q.z.toFixed(1)}`);
    }

  const [room] = lay.rooms;
  const kept = plain.props.filter((p) => !M.leavesOut(look, p));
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
    const { root, anims, dispose } = M.buildInterior({ ...lay, rooms: [], props: [p], solids: [] });
    let out = false;
    const beyond = p.t === "crabLift" ? 1 : 0.15;
    const hit = new Set();
    const see = (at) => {
      if (at.x < room.x0 - beyond || at.x > room.x1 + beyond || at.z < room.z0 - beyond || at.z > room.z1 + beyond || at.y < -0.02 || at.y > room.h + 0.05)
        out = true;
      if (at.y < 0.05) return;
      const fromWall = Math.min(at.x - room.x0, room.x1 - at.x, at.z - room.z0, room.z1 - at.z);
      if (
        at.y > 0.05 &&
        at.y < 1.7 &&
        fromWall > (at.y < 0.2 ? 0.3 : HANGING.has(p.t) ? 0.58 : 0.4) &&
        !lay.solids.some((q) => at.x > q.x0 - 0.2 && at.x < q.x1 + 0.2 && at.z > q.z0 - 0.2 && at.z < q.z1 + 0.2)
      )
        hit.add("the way of a player");
      for (const s of lay.seats) if (at.y < s.y + 0.95 && Math.hypot(at.x - s.x, at.z - s.z) < 0.22) hit.add(`a guest at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
      for (const s of lay.spots)
        if (s.seat === undefined && at.y < (s.y ?? 0) + 1.75 && Math.hypot(at.x - s.x, at.z - s.z) < 0.2)
          hit.add(`the ${s.role} at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
      for (const q of kept)
        if ((q.t === "tv" || q.t === "menuBoard" || q.t === "neon" || q.t === "sign") && onScreen(q, at)) hit.add(`the ${q.t} ${q.s ?? ""}`);
    };
    for (const t of anims.length ? [0, 3.1, 7.7, 12.4, 19] : [0]) {
      for (const a of anims) a({ t, dt: 0.016, beat: t * 2, bar: t / 2, gig: true });
      eachCorner(root, see);
    }
    ok(!out, `${v.name}: ${p.t} stays within the walls`);
    ok(!hit.size, `${v.name}: ${p.t} does not go through ${[...hit].join("; ")}`);
    dispose();
  }
}

for (const v of venues) {
  const lay = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: areaOf(v.id) });
  const [main] = lay.rooms;
  const { root, dispose } = M.buildInterior({
    ...lay,
    props: [],
    solids: [],
    openings: lay.openings.map((o) => ({ ...o, color: undefined, swing: undefined })),
  });
  let poking = 0;
  eachCorner(root, ({ x, y, z }) => {
    if (x > main.x0 + 0.11 && x < main.x1 - 0.11 && z > main.z0 + 0.11 && z < main.z1 - 0.11 && y > 0.15 && y < main.h - 0.25) {
      const sill = lay.openings.some((o) => !o.walk && Math.abs(y - o.y0) < 0.1 && Math.hypot(x - o.x, z - o.z) < o.w);
      if (!sill) poking++;
    }
  });
  ok(!poking, `${v.name}: no side room shows through the main room's walls (${poking} corners)`);
  root.updateMatrixWorld(true);
  for (const o of lay.openings) {
    const side = lay.rooms.find((r) => r !== main && !r.outdoor && (o.axis === "x" ? [r.z0, r.z1].includes(o.z) : [r.x0, r.x1].includes(o.x)));
    if (!side) continue;
    const way = o.axis === "x" ? Math.sign(o.z - (side.z0 + side.z1) / 2) : Math.sign(o.x - (side.x0 + side.x1) / 2);
    const from = o.axis === "x" ? [o.x + 0.013, o.y1 + 0.043, o.z - way] : [o.x - way, o.y1 + 0.043, o.z + 0.013];
    const ray = new M.THREE.Raycaster(new M.THREE.Vector3(...from), new M.THREE.Vector3(...(o.axis === "x" ? [0, 0, way] : [way, 0, 0])));
    const [first, second] = ray
      .intersectObject(root, true)
      .filter((h) => h.object.name === "interior-solid")
      .map((h) => h.distance);
    ok(
      first !== undefined && (second === undefined || second - first > 0.004),
      `${v.name}: the frame over the opening of ${side.name} and the wall do not share a face`,
    );
  }
  dispose();
}

if (bad) process.exit(1);
console.log("venue looks: ok");
