import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * as THREE from "three";
export { Builder } from "./src/world/roofs.ts";
export { artVillage } from "./src/world/artVillage.ts";
export { flattenBuilding } from "./src/art/kunta/buildings.ts";
export { venueBoard, villageExtras } from "./src/art/kunta/paperwork.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const house = [
    [0, 0],
    [0, 8],
    [12, 8],
    [12, 0],
  ];
  const TOP = 105;
  const build = (peak, points = house) => {
    const bend = M.flattenBuilding(points, 100, TOP, false);
    const walls = new M.Builder(),
      roofs = new M.Builder();
    const c = new M.THREE.Color(1, 1, 1);
    roofs.tri([90, 1, 90], [91, 1, 90], [90, 1, 91], c);
    const from = roofs.pos.length;
    walls.tri([0, 100, 0], [0, TOP, 0], [0, peak, 4], c);
    roofs.tri([-1, TOP - 1, 0], [-1, TOP - 1, 8], [6, peak, 4], c);
    for (const [b, at] of [
      [walls, 0],
      [roofs, from],
    ]) {
      bend.split(b, at / 3, peak);
      for (let i = at; i < b.pos.length; i += 3) bend.move(b.pos, i);
    }
    return { bend, walls, roofs, from };
  };
  const ys = (pos, from = 0) => pos.filter((_, i) => i >= from && i % 3 === 1);
  for (const points of [house, house.slice().reverse()]) {
    const { roofs, walls, bend, from } = build(TOP + 4, points);
    const roof = ys(roofs.pos, from);
    const snow = Math.max(...roof);
    const xs = roofs.pos.filter((_, i) => i >= from && i % 3 === 0);
    ok(snow > TOP && snow < TOP + 1 && Math.min(...roof) > TOP - 0.5, "a pitched roof becomes a low flat slab");
    ok(Math.min(...xs) < -0.3 && Math.max(...xs) > 12.3, "the flat roof reaches past the walls on every side");
    ok(Math.max(...ys(walls.pos)) < snow, "the gable ends inside the new roof");
    ok(
      roofs.pos.slice(0, from).every((v, i) => v === [90, 1, 90, 91, 1, 90, 90, 1, 91][i]),
      "the neighbour's roof is left alone",
    );
    const verts = roofs.pos.length / 3;
    ok(
      roofs.col.length === verts * 3 && roofs.uv.length === verts * 2 && roofs.gnd.length === verts,
      "every point of the new roof has its colour, texture and ground",
    );
    const chimney = [6, TOP + 3, 4];
    bend.move(chimney, 0);
    ok(chimney[1] > TOP && chimney[1] < snow, "a chimney's foot comes down into the flat roof");
  }
  const { roofs, from } = build(TOP + 9);
  ok(Math.max(...ys(roofs.pos, from)) === TOP + 9, "a house that is mostly roof keeps it");
}

{
  let width = 0;
  const drawn = [];
  const real = document.createElement;
  document.createElement = (n) => {
    const cv = real(n);
    cv.getContext = () =>
      new Proxy(
        {},
        { get: (_, k) => (k === "fillText" ? (t) => drawn.push(t) : k === "measureText" ? (t) => ({ width: t.length * 30 }) : () => {}), set: () => true },
      );
    return cv;
  };
  const lines = (name) => {
    drawn.length = 0;
    width = M.venueBoard({ name, kind: "hotel" }).width;
    return drawn.join("|");
  };
  ok(lines("Bistro") === "Bistro", "a short venue name takes one line");
  ok(lines("Sokkelo Hotel Levi (your hotel)") === "Sokkelo Hotel Levi|(your hotel)" && width < 700, "a long one breaks before its bracket");
  ok(lines("Rinneravintola Pitkänimi Siwakka") === "Rinneravintola|Pitkänimi Siwakka", "or at the space nearest the middle");
  document.createElement = real;
}

const w = buildWorld(M);
const { f, props, q, world, keepClear, town } = w;
const before = props.knockables().length;
const boxes = [];
const village = M.artVillage(f, props, {
  heightAt: w.heightAt,
  pisteAt: world.pisteAt,
  onXc: (x, z, m) => q.onXc(x, z, m),
  treeNear: () => false,
  placement: {
    ...world.placement,
    addBox(x, z, hw, hd, yaw, h) {
      boxes.push({ x, z, hw, clear: !q.obstacleNear(x, z, hw) });
      q.addBox(x, z, hw, hd, yaw, h);
    },
  },
  keepClear,
});
const group = M.villageExtras(village);
const signs = group.userData.signs;
const count = (kind) => signs.filter((s) => s.kind === kind).length;

ok(signs.length > 40 && signs.length < 90, `the village has signs, but is not full of them (${signs.length})`);
for (const kind of ["tree", "fire", "sculpture", "snowman", "queue", "bus", "lift", "rack", "cannon", "bay", "seat", "bin", "lamp"])
  ok(count(kind) > 0, `${kind}: ${count(kind)}`);
ok(boxes.length === signs.length + 3 && boxes.every((b) => b.clear), "every sign and all three people in the queue have collision, on ground that was free");
ok(
  boxes.every((b) => town.doors.every((d) => Math.hypot(b.x - d.x, b.z - d.z) > 1.4 + b.hw) && !keepClear.hit(b.x, b.z, b.hw)),
  "none stands in front of a door or a counter",
);
ok(
  boxes.every((b) => world.placement.roadEdge(b.x, b.z) > b.hw + 2 && !world.pisteAt(b.x, b.z) && !q.onXc(b.x, b.z, b.hw)),
  "none stands on a road, a path, a piste or a ski track",
);
ok(props.knockables().length === before, "nothing that other players can knock over is added or renumbered");
const meshes = group.children.filter((o) => o.isMesh);
ok(meshes.length === 2, "all signs together are two draws");

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}
