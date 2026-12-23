import assert from "node:assert/strict";
import test from "node:test";
import { build } from "./helpers/build.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/render/sight.ts"; export { drawGroundInCells, drawInCells } from "./src/render/cells.ts"; export * as THREE from "three";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { limitSight, endSight, shadeWhole, installSight, drawGroundInCells, drawInCells, THREE } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);
installSight();

const STORM_M = 56;
const camera = new THREE.PerspectiveCamera(60, 1.6, 0.3, 8000);
camera.updateMatrixWorld();
const viewOf = (c) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
const view = viewOf(camera);

const box = new THREE.BoxGeometry(2, 2, 2);
function standing(metres, material = new THREE.MeshLambertMaterial(), x = 0) {
  const mesh = new THREE.Mesh(box, material);
  mesh.position.set(x, 0, -metres);
  mesh.updateMatrixWorld();
  return mesh;
}
const drawn = (o, sight, frustum = view) => {
  limitSight(sight);
  try {
    return o.intersectsFrustum(frustum);
  } finally {
    endSight();
  }
};

test("a house behind the snow is left out, one in front of it is drawn", () => {
  assert.equal(drawn(standing(40), STORM_M), true);
  assert.equal(drawn(standing(55), STORM_M), true);
  assert.equal(drawn(standing(57), STORM_M), true, "its front wall still shows");
  assert.equal(drawn(standing(70), STORM_M), false);
});

test("fog counts metres along the view, so a house at the edge of the picture shows from further away", () => {
  const edge = standing(50, undefined, 40);
  assert.ok(edge.position.length() > STORM_M + 4);
  assert.equal(drawn(edge, STORM_M), true);
});

test("whatever does not take the colour of the fog shines through it", () => {
  const marker = new THREE.MeshBasicMaterial({ fog: false });
  const glow = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending });
  const own = new THREE.ShaderMaterial();
  for (const m of [marker, glow, own, [new THREE.MeshLambertMaterial(), marker]]) assert.equal(drawn(standing(500, m), STORM_M), true);
  assert.equal(drawn(standing(500, new THREE.MeshLambertMaterial({ transparent: true })), STORM_M), false);
  const sprite = new THREE.Sprite();
  sprite.position.z = -500;
  sprite.updateMatrixWorld();
  assert.equal(drawn(sprite, STORM_M), true);
});

test("the sun's shadows are drawn whole", () => {
  const sun = new THREE.DirectionalLight();
  shadeWhole(sun);
  const shade = sun.shadow.getFrustum().copy(view);
  assert.equal(drawn(standing(200), STORM_M, shade), true);
});

test("thin weather and the time after the picture leave everything in", () => {
  assert.equal(drawn(standing(900), 500), true);
  assert.equal(standing(900).intersectsFrustum(view), true);
  assert.equal(drawn(standing(-20), STORM_M), false, "what stands behind the camera is still left out");
});

test("many things in one draw are judged by the whole of them", () => {
  const trees = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial(), 2);
  trees.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, -20));
  trees.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0, 0, -300));
  assert.equal(drawn(trees, STORM_M), true);
  trees.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, -280));
  trees.computeBoundingSphere();
  assert.equal(drawn(trees, STORM_M), false);
});

test("a large piece of the village is drawn as far as the snow lets one see", () => {
  const ground = new THREE.PlaneGeometry(600, 600, 100, 100).rotateX(-Math.PI / 2);
  const mesh = drawInCells(new THREE.Mesh(ground, new THREE.MeshLambertMaterial()));
  mesh.position.y = -2;
  mesh.updateMatrixWorld();
  const pos = ground.getAttribute("position");
  const corners = (sight, material = mesh.material, shadow = false) => {
    const list = new Set();
    const take = (from, count) => {
      for (let i = from; i < from + count; i++) list.add(ground.index.array[i]);
    };
    const renderer = {
      info: { render: { calls: 0, triangles: 0 } },
      getContext: () => ({}),
      extensions: {
        has: () => true,
        get: () => ({
          multiDrawElementsWEBGL(_mode, counts, countsAt, _type, offsets, offsetsAt, draws) {
            for (let i = 0; i < draws; i++) take(offsets[offsetsAt + i] / ground.index.array.BYTES_PER_ELEMENT, counts[countsAt + i]);
          },
        }),
      },
    };
    limitSight(sight);
    if (shadow) mesh.onBeforeShadow(renderer, mesh, null, camera, ground, material);
    else mesh.onBeforeRender(renderer, null, camera, ground, material);
    take(ground.drawRange.start, Math.min(ground.drawRange.count, ground.index.count));
    if (shadow) mesh.onAfterShadow(renderer, mesh, null, camera, ground, material);
    else mesh.onAfterRender(renderer, null, camera, ground, material);
    endSight();
    return list;
  };
  const clear = corners(4000);
  const storm = corners(STORM_M);
  assert.ok(storm.size < clear.size / 2, `${storm.size} of ${clear.size} corners`);
  const at = new THREE.Vector3();
  for (let v = 0; v < pos.count; v++) {
    at.fromBufferAttribute(pos, v).applyMatrix4(mesh.matrixWorld);
    if (-at.z < STORM_M && view.containsPoint(at)) assert.ok(storm.has(v), "a corner that shows was left out");
  }
  assert.equal(corners(STORM_M, new THREE.MeshBasicMaterial({ fog: false })).size, clear.size);
  assert.equal(corners(STORM_M, mesh.material, true).size, clear.size, "its shadow is whole");
  drawGroundInCells(mesh, 32);
  assert.equal(corners(STORM_M).size, clear.size, "the ground stays behind whatever is seen through glass");
});
