import { installBody } from "./helpers/body.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(
  `
export { installBody } from "./src/npc/body/mesh.ts";
export * as THREE from "three";
export { buildingClimb, surfaceAt } from "./src/sim/climbShape.ts";
export { picked } from "./src/roofstairs/plan.ts";
export { feetDrop, flightDrop, lyingAt, roofDrop } from "./src/world/drawnRoofs.ts";
export { lootSpots } from "./src/loot/spots.ts";
export { takeSpot } from "./src/world/takenSpots.ts";
export { Builder } from "./src/world/roofs.ts";
export { INKS } from "./src/art/kunta/inks.ts";
export { artVillage } from "./src/world/artVillage.ts";
export { flattenBuilding } from "./src/art/kunta/buildings.ts";
export { signPaint, villageExtras } from "./src/art/kunta/paperwork.ts";
export { minding } from "./src/art/kunta/queue.ts";
`,
  "./tests/helpers/kuntaRoofs.ts",
);
installBody(M);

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
  const { colors, kelo, tray, tin, flat } = M.signPaint();
  const inks = new Set(Object.values(M.INKS));
  ok(flat && [kelo, tray, tin, ...Object.values(colors)].every((c) => inks.has(c)), "the venue signs are printed flat, in the strip's own inks");
}

const w = buildWorld(M);
const { f, props, q, world, keepClear, town } = w;

{
  const roofs = f.buildings.filter((b) => b.points.length > 2).map((b) => ({ b, c: M.buildingClimb(b, w.hf.heightAt.bind(w.hf)) }));
  const middle = (b) => [0, 1].map((k) => b.points.reduce((s, p) => s + p[k], 0) / b.points.length);
  const shapes = (x, z, r, out) => q.climbShapes(x, z, r, out);
  const roofLoot = M.lootSpots({ ...world, climbShapes: shapes }).filter((s) => s.cat === "roof");
  const under = (s) => roofs.filter(({ c }) => Math.abs(c.base + c.h + c.rise - s.y) < 0.01).sort((a, b) => far(a, s) - far(b, s))[0];
  const far = ({ b }, s) => Math.hypot(middle(b)[0] - s.x, middle(b)[1] - s.z);
  const lowered = roofLoot.map((s) => ({ s, y: M.lyingAt(s.x, s.y, s.z), c: under(s)?.c })).filter(({ s, y }) => y < s.y);
  const wall = (c) => c.base + c.h;
  ok(
    lowered.length > 5 && lowered.every(({ y, c }) => c && y > wall(c) + 0.2 && y < wall(c) + 0.57),
    `loot lies on the flat roofs (${lowered.length} of ${roofLoot.length})`,
  );
  ok(
    lowered.every(({ s, c }) =>
      [1, 0.5].every((k) => {
        const [x, z] = [0, 1].map((i) => c.poly[i] + ([s.x, s.z][i] - c.poly[i]) * k);
        const feet = M.surfaceAt({ ...c, x, z }, x, z);
        const y = feet - M.roofDrop(x, feet, z);
        return y > wall(c) - 0.3 && y < wall(c) + 0.57;
      }),
    ),
    "and people walk on them",
  );

  const high = lowered[0].s;
  ok(
    ["walk", "ski", "crashed"].every((m) => M.feetDrop(m, high.x, high.y, high.z) > 1) && M.feetDrop("drive", high.x, high.y, high.z) === 0,
    "on foot, on skis and after a fall, but not in a vehicle",
  );
  const kept = roofs.filter(({ b, c }) => M.picked(b.id) && c.rise > 1);
  ok(
    kept.length > 20 && kept.every(({ b, c }) => M.roofDrop(...((m) => [m[0], c.base + c.h + c.rise, m[1]])(middle(b))) === 0),
    "nobody is moved on a roof with a ladder",
  );
  const { s: spot, c: low } = lowered[0];
  ok(M.roofDrop(spot.x, low.base, spot.z) === 0 && M.roofDrop(spot.x + 500, spot.y, spot.z + 500) === 0, "nor inside the house or beside it");

  const top = M.surfaceAt({ ...lowered[0].c, x: high.x, z: high.z }, high.x, high.z);
  const drawnY = (y) => y - M.flightDrop(high.x, y, high.z);
  const hand = top + 1.5;
  ok(Math.abs(drawnY(hand) - (hand - M.feetDrop("walk", high.x, top, high.z))) < 0.01, "a thing in the hand on a flat roof is drawn at the drawn hand");
  ok(Math.abs(drawnY(top) - M.lyingAt(high.x, top, high.z)) < 0.01, "and one lying there on the drawn snow");
  const climb = Array.from({ length: 120 }, (_, i) => drawnY(top + i * 0.1));
  ok(
    climb.every((y, i) => !i || (y > climb[i - 1] && y - climb[i - 1] < 0.25)) && drawnY(top + 9) === top + 9,
    "high above it is drawn where it is, with no jump on the way",
  );
  const [ex, ez] = lowered[0].c.poly;
  const out = Array.from({ length: 60 }, (_, i) => high.y + 1 - M.flightDrop(high.x + (ex - high.x) * (i / 50), high.y + 1, high.z + (ez - high.z) * (i / 50)));
  ok(out.every((y, i) => !i || Math.abs(y - out[i - 1]) < 0.6) && out.at(-1) === high.y + 1, "nor where it flies out over the eaves");

  const names = [];
  town.group.traverse((o) => o.userData.foot !== undefined && names.push(o));
  const mill = roofs.find(({ b }) => b.landmark === "myllyn");
  ok(names.length === 1 && names[0].position.y - 0.4 > mill.c.base + mill.c.h + 0.56, "the names on the mill's tower stand clear of the snow");
  const flat = roofs.filter(({ b, c }) => M.roofDrop(...middle(b).toSpliced(1, 0, c.base + c.h + c.rise)) > 1.5);
  const over = flat.flatMap(({ b, c }) => {
    const pot = town.roofInfo.get(b.id).chimneys[0];
    const i = pot ? town.chimneys.findIndex((v, k) => k % 3 === 0 && Math.abs(v - pot[0]) < 0.01 && Math.abs(town.chimneys[k + 2] - pot[2]) < 0.01) : -1;
    return i < 0 ? [] : [town.chimneys[i + 1] - wall(c)];
  });
  ok(over.length > 100 && Math.max(...over) < 4.5, `smoke leaves from the chimneys that are left (${over.length})`);
}
for (const [list, r] of [
  [w.season.stalls, 2.2],
  [w.season.trees, 1.3],
  [w.season.chairs, 1],
])
  for (const [x, z] of list) M.takeSpot(x, z, r);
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
for (let i = 0; i < 100 && boxes.length < group.userData.signs.length + 3; i++) await new Promise((r) => setTimeout(r, 20));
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
ok(
  [...w.season.trees, ...w.season.stalls].every(([x, z]) => boxes.every((b) => Math.hypot(b.x - x, b.z - z) >= 1.3 + b.hw)),
  "none stands in a Christmas tree or a stall",
);
ok(props.knockables().length === before, "nothing that other players can knock over is added or renumbered");
const meshes = group.children.filter((o) => o.isMesh);
ok(meshes.length === 2, "all signs together are two draws");

{
  const queue = group.getObjectByName("kunta-queue");
  for (let i = 0; i < 100 && queue.children.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
  const [near, far] = queue.children;
  const at = signs.find((s) => s.kind === "queue");
  const from = (m) => {
    M.minding({ focus: { x: at.x + m, z: at.z } });
    return [near.visible, far.visible].join();
  };
  ok(queue.parent === group && queue.children.length === 2, "the name finds the whole queue, not one of its two bodies");
  ok(
    from(5) === "true,false" && from(80) === "false,true" && from(200) === "false,false",
    "the queue is drawn whole close by, simply further off, and not from afar",
  );
  queue.visible = false;
  from(5);
  ok(!queue.visible, "a queue the nightmare has hidden stays hidden in the next frame");
}

{
  const at = new M.THREE.Vector3();
  const moved = (g, out, y) => {
    const x = g.x + g.nx * out,
      z = g.z + g.nz * out;
    q.clearEaves(at.set(x, y, z));
    return Math.hypot(at.x - x, at.y - y, at.z - z) > 0.05;
  };
  const gablesOf = (climbed) =>
    [...town.roofInfo]
      .filter(([id]) => M.picked(id) === climbed)
      .flatMap(([, info]) => info.gables.filter((g) => !g.dormer && g.rise > 1.5 && g.rise < 3).map((g) => ({ ...g, info })));
  const gables = gablesOf(false);
  const drawn = gables.filter((g) => moved(g, 0.5, g.y + 0.1)).length;
  const planned = gables.filter((g) => moved(g, 0.5, g.y + g.rise)).length;
  ok(gables.length > 200 && drawn > gables.length * 0.9, `the camera keeps off the flat roofs that are drawn (${drawn} of ${gables.length})`);
  ok(planned < gables.length * 0.1, `and not off the gables they replaced (${planned} of ${gables.length})`);

  const climbed = gablesOf(true);
  const lowered = climbed.filter((g) => {
    const top = [g.x, g.y + g.rise, g.z];
    g.info.bend(top, 0);
    return moved(g, 0.5, top[1]);
  }).length;
  const unlowered = climbed.filter((g) => moved(g, 0.5, g.y + g.rise + 0.1)).length;
  ok(climbed.length > 100 && lowered > climbed.length * 0.9, `the camera keeps off the lowered roofs that people climb (${lowered} of ${climbed.length})`);
  ok(unlowered < climbed.length * 0.1, `and not off where those were planned (${unlowered} of ${climbed.length})`);
}

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}
