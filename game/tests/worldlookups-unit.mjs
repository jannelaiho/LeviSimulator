import assert from "node:assert/strict";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { WorldQueries } from "./src/world/queries.ts"; export { Proto } from "./src/world/mesh.ts"; export { distSqToSegment, pointInPolygon } from "./src/world/util.ts"; export { BufferAttribute, BufferGeometry, Color } from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let seed = 7;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const within = (a, b) => a + random() * (b - a);

const HALF = 200;
const buildings = Array.from({ length: 40 }, (_, i) => {
  const [x, z, w, d, turn] = [within(-150, 150), within(-150, 150), within(3, 30), within(3, 12), within(0, 3)];
  const corner = (a, b) => [x + a * Math.cos(turn) - b * Math.sin(turn), z + a * Math.sin(turn) + b * Math.cos(turn)];
  return { id: `b${i}`, kind: "house", points: [corner(0, 0), corner(w, 0), corner(w, d), corner(w / 2, d), corner(w / 2, d * 2), corner(0, d * 2)] };
});
const roads = Array.from({ length: 12 }, (_, i) => ({
  id: `r${i}`,
  kind: i % 3 ? "street" : "path",
  width: within(2, 8),
  points: [0, 1, 2].map(() => [within(-150, 150), within(-150, 150)]),
}));
const q = new M.WorldQueries({ buildings, roads, pistes: [], lifts: [], venues: [] }, HALF);
const solids = Array.from({ length: 300 }, (_, i) => {
  const [x, z, r] = [within(-150, 150), within(-150, 150), within(0.05, 4)];
  if (i % 2) q.addCircle(x, z, r);
  else q.addBox(x, z, r, r / 3, 0.4);
  return { x, z, reach: i % 2 ? r : Math.hypot(r, r / 3) };
});

const nearWalls = (x, z, margin) =>
  buildings.some(
    ({ points }) =>
      M.pointInPolygon(x, z, points) ||
      points.some((a, i) => {
        const b = points[(i + 1) % points.length];
        return M.distSqToSegment(x, z, a[0], a[1], b[0], b[1]) < margin * margin;
      }),
  );
const roadEdge = (x, z, skip, kinds) =>
  Math.min(
    ...roads.flatMap(({ points, width, kind }, owner) =>
      owner === skip || (kinds && !kinds.has(kind))
        ? []
        : [1, 2].map((i) => Math.sqrt(M.distSqToSegment(x, z, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1])) - width / 2),
    ),
  );

const seen = { solid: 0, wall: 0, road: 0 };
for (let i = 0; i < 20000; i++) {
  const [x, z] = [within(-160, 160), within(-160, 160)];
  const r = [0, 0.5, 1.4, 2][i % 4];
  const solid = solids.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < (s.reach + r) ** 2);
  assert.equal(q.obstacleNear(x, z, r), solid, `obstacleNear at ${x}, ${z} within ${r}`);
  const margin = [0, 0.8, 1.5, 3][i % 4];
  const wall = nearWalls(x, z, margin);
  assert.equal(q.nearBuilding(x, z, margin), wall, `nearBuilding at ${x}, ${z} within ${margin}`);
  const skip = i % 5 ? -1 : i % roads.length;
  const kinds = i % 3 ? undefined : new Set(["street"]);
  const edge = roadEdge(x, z, skip, kinds);
  const road = q.nearestRoad(x, z, skip, kinds);
  if (edge < 14) {
    assert.equal(road.edge, edge, `nearestRoad at ${x}, ${z}`);
    assert.equal(road.width, roads[road.owner].width);
    assert.ok(Math.abs(Math.hypot(road.dx, road.dz) - 1) < 1e-9);
  }
  seen.solid += solid;
  seen.wall += wall;
  seen.road += edge < 14;
}
for (const [what, n] of Object.entries(seen)) assert.ok(n > 500 && n < 19500, `${what}: both answers are tried (${n})`);
console.log("PASS the quick lookups answer as slow ones do", seen);

const flat = new M.BufferGeometry();
flat.setAttribute("position", new M.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
const packed = new M.BufferGeometry();
packed.setAttribute("position", new M.BufferAttribute(new Float32Array([5, 0, 0, 6, 0, 0, 5, 1, 0]), 3));
packed.setAttribute("normal", new M.BufferAttribute(new Int8Array([0, 0, -127, 0, 0, 0, -127, 0, 0, 0, -127, 0]), 4, true));
packed.setAttribute("uv", new M.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
packed.setAttribute("color", new M.BufferAttribute(new Float32Array([1, 0.5, 0, 1, 0.5, 0, 1, 0.5, 0]), 3));
packed.setIndex([2, 1, 0]);
const shape = new M.Proto(
  [
    { geo: flat, color: new M.Color(0.25, 0.5, 1) },
    { geo: packed, color: new M.Color(0.5, 0.5, 0.5), vertexColors: true },
  ],
  true,
);
assert.deepEqual([...shape.pos], [0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 0, 0, 6, 0, 0, 5, 1, 0]);
assert.deepEqual([...shape.nor], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1]);
assert.deepEqual([...shape.col], [0.25, 0.5, 1, 0.25, 0.5, 1, 0.25, 0.5, 1, 0.5, 0.25, 0, 0.5, 0.25, 0, 0.5, 0.25, 0]);
assert.deepEqual([...shape.uv], [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1]);
assert.deepEqual([...shape.idx], [0, 1, 2, 5, 4, 3]);
console.log("PASS a shape template joins its parts, whatever way their numbers are stored");

const yard = new M.WorldQueries({ buildings: [], roads: [], pistes: [], lifts: [], venues: [] }, HALF);
yard.addCircle(9, 10, 0.5);
yard.addCircle(120, 120, 0.5);
assert.ok(yard.obstacleNear(13.6, 10, 4.4), "a long reach finds a solid that is not in the same small square");
assert.ok(!yard.obstacleNear(13.6, 10, 2), "a short reach does not");
yard.moveObstacle(0, 40, 10);
assert.ok(!yard.obstacleNear(9, 10, 1), "a moved solid has left its old place");
assert.ok(yard.obstacleNear(40.8, 10, 1), "a moved solid is found in its new place");
yard.dropObstacle(0);
assert.ok(!yard.obstacleNear(40.8, 10, 1), "a dropped solid is gone");
assert.ok(yard.obstacleNear(120, 120, 1), "the other solid still stands");
console.log("PASS solids that are far, moved or dropped");
