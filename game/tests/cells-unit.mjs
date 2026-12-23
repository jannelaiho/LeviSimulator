import assert from "node:assert/strict";
import test from "node:test";
import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { drawInCells, sortIntoCells } from "./src/render/cells.ts"; export { SnowBankField } from "./src/world/snowBanks.ts"; export * as THREE from "three";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { drawInCells, sortIntoCells, SnowBankField, THREE } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

const SIZE = 600;
const ground = (segments = 100) => new THREE.PlaneGeometry(SIZE, SIZE, segments, segments).rotateX(-Math.PI / 2);
const corners = (index, t) => [index[t], index[t + 1], index[t + 2]].join();
const all = (index) => Array.from({ length: index.length / 3 }, (_, t) => corners(index, t * 3)).sort();

function draw(mesh, camera, { shadow = false, multi = true } = {}) {
  const { geometry } = mesh;
  const drawn = [];
  const take = (from, count) => {
    for (let i = from; i < from + count; i += 3) drawn.push(corners(geometry.index.array, i));
  };
  const bytes = geometry.index.array.BYTES_PER_ELEMENT;
  const renderer = {
    info: { render: { calls: 1, triangles: 0 } },
    getContext: () => ({ TRIANGLES: 4, UNSIGNED_INT: 5125, UNSIGNED_SHORT: 5123 }),
    extensions: {
      has: () => multi,
      get: () => ({
        multiDrawElementsWEBGL(mode, counts, countsAt, type, offsets, offsetsAt, draws) {
          assert.equal(mode, 4);
          assert.equal(type, bytes === 4 ? 5125 : 5123);
          for (let i = 0; i < draws; i++) take(offsets[offsetsAt + i] / bytes, counts[countsAt + i]);
        },
      }),
    },
  };
  camera.updateMatrixWorld();
  if (shadow) mesh.onBeforeShadow(renderer, mesh, null, camera, geometry);
  else mesh.onBeforeRender(renderer, null, camera, geometry, mesh.material);
  const { start, count } = geometry.drawRange;
  take(start, Math.min(count, geometry.index.count - start));
  if (shadow) mesh.onAfterShadow(renderer, mesh, null, camera, geometry);
  else mesh.onAfterRender(renderer, null, camera, geometry, mesh.material);
  assert.deepEqual({ ...geometry.drawRange }, { start: 0, count: Infinity });
  assert.equal(new Set(drawn).size, drawn.length, "a triangle was drawn twice");
  return { drawn, info: renderer.info.render };
}

function seen(mesh, camera) {
  const { index } = mesh.geometry;
  const pos = mesh.geometry.getAttribute("position");
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const list = [];
  for (let t = 0; t < index.count; t += 3) {
    const at = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, index.array[t + k]).applyMatrix4(mesh.matrixWorld));
    if (at.some((p) => frustum.containsPoint(p))) list.push(corners(index.array, t));
  }
  return list;
}

const eye = (x, z, yaw, pitch = 0) => {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 4000);
  camera.position.set(x, 3, z);
  camera.rotation.set(pitch, yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  return camera;
};

test("sorting keeps every triangle, its corners in order and its vertices in place", () => {
  const geometry = ground();
  const before = all(geometry.index.array);
  const positions = geometry.getAttribute("position").array.slice();
  sortIntoCells(geometry);
  assert.deepEqual(all(geometry.index.array), before);
  assert.deepEqual(geometry.getAttribute("position").array, positions);
});

for (const segments of [100, 300])
  test(`everything a camera sees is drawn, and much of the rest is not (${segments * segments * 2} triangles)`, () => {
    const mesh = drawInCells(new THREE.Mesh(ground(segments)));
    mesh.position.set(40, 0, -25);
    mesh.updateMatrixWorld();
    const whole = mesh.geometry.index.count / 3;
    let total = 0;
    let several = 0;
    for (let i = 0; i < 24; i++) {
      const camera = eye(Math.sin(i * 7) * 250, Math.cos(i * 5) * 250, i * 0.7, (i % 3) * -0.3);
      const { drawn, info } = draw(mesh, camera);
      const got = new Set(drawn);
      for (const t of seen(mesh, camera)) assert.ok(got.has(t), `view ${i} lost triangle ${t}`);
      total += drawn.length;
      several += info.calls - 1;
    }
    assert.ok(total / 24 < whole * 0.7, `${total / 24} of ${whole} drawn`);
    assert.ok(several > 0, "no view needed more than one range");
  });

test("a hill drawn in larger squares keeps all that is seen up its slope", () => {
  const hill = ground(300);
  const pos = hill.getAttribute("position");
  for (let i = 0; i < pos.count; i++) pos.setY(i, Math.max(0, pos.getZ(i) * -0.4 + pos.getX(i) * 0.1));
  const mesh = drawInCells(new THREE.Mesh(hill), 128);
  mesh.updateMatrixWorld();
  let total = 0;
  for (let i = 0; i < 12; i++) {
    const camera = eye(-30, 200, i * 0.5, 0.2 + (i % 3) * 0.2);
    const { drawn } = draw(mesh, camera);
    const got = new Set(drawn);
    for (const t of seen(mesh, camera)) assert.ok(got.has(t), `view ${i} lost triangle ${t}`);
    total += drawn.length;
  }
  assert.ok(total / 12 < (hill.index.count / 3) * 0.7);
});

test("the shadow pass draws what the sun's box holds", () => {
  const mesh = drawInCells(new THREE.Mesh(ground(300)));
  mesh.updateMatrixWorld();
  const sun = new THREE.OrthographicCamera(-70, 70, 70, -70, 1, 900);
  sun.position.set(300, 100, 40);
  sun.lookAt(0, 0, 0);
  sun.updateMatrixWorld();
  const { drawn } = draw(mesh, sun, { shadow: true });
  const got = new Set(drawn);
  const need = seen(mesh, sun);
  assert.ok(need.length > 0);
  for (const t of need) assert.ok(got.has(t));
  assert.ok(drawn.length < (mesh.geometry.index.count / 3) * 0.7);
});

test("only the bank of a sorted drift is snow to wade in, not the snow at the foot of the wall", () => {
  const bank = ground().toNonIndexed().translate(0, 0.5, 0);
  const foot = ground().toNonIndexed().translate(SIZE, 0.8, 0);
  const one = bank.getAttribute("position").array;
  const two = foot.getAttribute("position").array;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([...one, ...two], 3));
  const count = (one.length + two.length) / 3;
  const triangles = Array.from({ length: count / 3 }, (_, t) => t);
  geometry.setIndex(triangles.flatMap((t) => [t * 3, t * 3 + 1, t * 3 + 2]));
  geometry.userData.bankVertices = one.length / 3;
  const mesh = drawInCells(new THREE.Mesh(geometry));
  mesh.name = "wall-drifts";
  assert.ok(
    geometry.index.array.slice(0, one.length / 3).some((v) => v >= one.length / 3),
    "the sorting mixed the two",
  );
  const field = new SnowBankField({ heightAt: () => 0 }, [mesh]);
  field.build(Infinity);
  assert.ok(Math.abs(field.depthAt(10, 10) - 0.5) < 0.02);
  assert.equal(field.depthAt(SIZE, 10), 0);
  assert.ok(Math.abs(field.depthAt(10, 250) - 0.5) < 0.02);
  assert.equal(field.depthAt(400, -200), 0);
});

test("without the browser's multi draw one range covers all that is seen", () => {
  const mesh = drawInCells(new THREE.Mesh(ground(300)));
  mesh.updateMatrixWorld();
  for (let i = 0; i < 12; i++) {
    const camera = eye(0, 0, i * 0.55);
    const { drawn, info } = draw(mesh, camera, { multi: false });
    assert.equal(info.calls, 1);
    const got = new Set(drawn);
    for (const t of seen(mesh, camera)) assert.ok(got.has(t));
  }
});

test("nothing is drawn when the mesh is behind the camera", () => {
  const mesh = drawInCells(new THREE.Mesh(ground()));
  mesh.updateMatrixWorld();
  assert.equal(draw(mesh, eye(0, 600, Math.PI)).drawn.length, 0);
});

test("a mesh whose index was changed afterwards is drawn whole", () => {
  const mesh = drawInCells(new THREE.Mesh(ground()));
  mesh.updateMatrixWorld();
  mesh.geometry.setIndex(mesh.geometry.index.clone());
  assert.equal(draw(mesh, eye(0, 0, 0)).drawn.length, mesh.geometry.index.count / 3);
});
