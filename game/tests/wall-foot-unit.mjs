import assert from "node:assert/strict";
import { build } from "./helpers/build.mjs";

const out = await build({ entryPoints: ["src/world/wallFoot.ts"], bundle: true, format: "esm", write: false, logLevel: "silent" });
const { snowFootMeshes } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const flat = { heightAt: () => 0, trodden: () => false };
const pts = [
  [0, 0],
  [12, 0],
  [12, -8],
  [5, -8],
  [5, -4],
  [0, -4],
];
const outward = [
  [0, 0, -1, 1],
  [12, 0, 1, 1],
  [12, -8, 1, -1],
  [5, -8, -1, -1],
  [0, -4, -1, -1],
];

const heightOver = (meshes, x, z) => {
  let top = -Infinity;
  for (const { positions: p, index } of meshes)
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => p.slice(index[i + k] * 3, index[i + k] * 3 + 3));
      const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
      const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) top = Math.max(top, u * a[1] + v * b[1] + (1 - u - v) * c[1]);
    }
  return top;
};

for (const coarse of [false, true]) {
  const meshes = snowFootMeshes({ pts, doorEdge: 0, doorS: 6 }, flat, coarse);
  assert.equal(meshes.length, 1, "one piece of snow from one side of the door round to the other");
  for (const [x, z, dx, dz] of outward) assert.ok(heightOver(meshes, x + dx * 0.12, z + dz * 0.12) > 0.05, `snow lies round the corner at ${x},${z}`);
  assert.equal(heightOver(meshes, 6, 0.2), -Infinity, "the doorway is clear");
  const { positions, index } = meshes[0];
  const row = coarse ? 3 : 4;
  for (const start of [0, positions.length - row * 3])
    for (let i = 0; i < row; i++) assert.ok(positions[start + i * 3 + 1] < 0.001, "the snow ends in nothing beside the door");
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => positions.slice(index[i + k] * 3, index[i + k] * 3 + 3));
    assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > -1e-9, "every face looks up");
  }

  for (const doorS of [0.9, 11.1])
    for (const { positions: p } of snowFootMeshes({ pts, doorEdge: 0, doorS }, flat, coarse))
      for (const start of [0, p.length - row * 3]) assert.ok(p[start + 1] < 0.001, "the snow also ends in nothing beside a door at the end of its wall");

  const whole = snowFootMeshes({ pts, doorEdge: -1, doorS: -1 }, flat, coarse);
  assert.equal(whole.length, 1);
  assert.deepEqual(whole[0].positions.slice(0, 3), whole[0].positions.slice(-row * 3).slice(0, 3), "without a door the snow closes round the house");

  const passed = snowFootMeshes({ pts, doorEdge: -1, doorS: -1 }, { ...flat, trodden: () => true }, coarse)[0].positions;
  assert.ok(Math.max(...passed.filter((_, i) => i % 3 === 2)) < 0.55, "only a narrow rim is left beside a road");
}
console.log("wall-foot-unit: PASSED");
