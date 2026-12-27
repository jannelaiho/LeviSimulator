import assert from "node:assert/strict";
import * as THREE from "three";
import { findLoneTree, holdCamera, readTree, TREE_KINDS } from "./e2e/helpers/loneTree.mjs";
import { frameLimit } from "./e2e/helpers/frameLimits.mjs";

const test = (name, f) => {
  f();
  console.log(`PASS ${name}`);
};

const [SPRUCE, , PINE] = TREE_KINDS.keys();

/** Trees are [type, x, z, height]. */
function game(trees, { blocked = () => false, ground = () => 0, typed = true } = {}) {
  const scene = new THREE.Scene();
  for (const type of new Set(trees.map((t) => t[0]))) {
    const own = trees.filter((t) => t[0] === type);
    const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), own.length);
    mesh.name = "trees-hi";
    if (typed) mesh.userData.type = type;
    own.forEach(([, x, z, h], i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(h * 0.8, h, h * 0.8).setPosition(x, 0, z)));
    scene.add(mesh);
  }
  return { scene, camera: new THREE.PerspectiveCamera(), rig: {}, world: { heightAt: ground, collide: (p) => blocked(p.x, p.z) } };
}
const find = (L, type = SPRUCE, dist = 4) => findLoneTree(L, { type, x: 0, z: 0, dist });
const spot = (view) => [view.tree.x, view.tree.z];

test("the nearest tree of that kind which stands alone", () => {
  const L = game([
    [SPRUCE, 10, 0, 9],
    [PINE, 12, 0, 9],
    [SPRUCE, 40, 0, 9],
    [SPRUCE, 90, 0, 9],
    [PINE, 20, 30, 12],
  ]);
  assert.deepEqual(spot(find(L)), [40, 0]);
  assert.deepEqual(spot(find(L, PINE)), [20, 30]);
});
test("a sapling is not the tree one asks for, and none at all is null", () => {
  assert.equal(find(game([[SPRUCE, 10, 0, 2]])), null);
  assert.equal(find(game([[PINE, 10, 0, 9]])), null);
  assert.equal(find(game([[SPRUCE, 900, 0, 9]])), null);
});
test("the camera stands as far from the stem as asked, the player behind it on the same line", () => {
  for (const dist of [1, 4, 15]) {
    const { eye, player, tree } = find(game([[SPRUCE, 30, 5, 9]]), SPRUCE, dist);
    const away = (x, z) => Math.hypot(x - tree.x, z - tree.z);
    assert.ok(Math.abs(away(eye[0], eye[2]) - dist) < 1e-9);
    assert.ok(Math.abs(away(player.x, player.z) - dist - 2.5) < 1e-9);
    const ahead = [player.x - Math.sin(player.yaw) * 2.5, player.z - Math.cos(player.yaw) * 2.5];
    assert.ok(Math.hypot(ahead[0] - eye[0], ahead[1] - eye[2]) < 1e-9);
  }
});
test("walls, other trees and hills are never between the camera and the tree", () => {
  const wall = game([[SPRUCE, 30, 0, 9]], { blocked: (_x, z) => z > 1 });
  assert.ok(find(wall).eye[2] <= 1);
  const other = game([
    [SPRUCE, 30, 0, 9],
    [PINE, 30, 8, 9],
  ]);
  const { eye } = find(other, SPRUCE, 12);
  assert.ok(Math.abs(eye[0] - 30) > 2 || eye[2] < 0);
  const hill = game([[SPRUCE, 30, 0, 9]], { ground: (_x, z) => (z > 5 && z < 8 ? 3 : 0) });
  assert.ok(find(hill, SPRUCE, 12).eye[2] < 5);
  assert.equal(find(game([[SPRUCE, 30, 0, 9]], { blocked: () => true })), null);
});
test("a build that does not name its trees is refused", () => assert.throws(() => find(game([[SPRUCE, 30, 0, 9]], { typed: false })), /23 December/));

test("the camera is held over the game's own until it is let go", () => {
  const L = game([[SPRUCE, 30, 0, 9]]);
  class Rig {
    seen = 0;
    update(by) {
      this.seen += by;
      L.camera.position.set(1, 1, 1);
    }
  }
  L.rig = new Rig();
  const view = find(L);
  holdCamera(L, view);
  holdCamera(L, view);
  L.rig.update(2);
  assert.equal(L.rig.seen, 2);
  assert.deepEqual(L.camera.position.toArray(), view.eye);
  holdCamera(L, null);
  L.rig.update(1);
  assert.deepEqual(L.camera.position.toArray(), [1, 1, 1]);
});

test("--tree takes a kind and a distance, near the stop before it", () => {
  const near = { label: "summit", where: "summit" };
  assert.deepEqual(readTree("pine", near), { label: "pine_summit", where: "summit", venue: false, tree: { kind: "pine", dist: 4 } });
  assert.equal(readTree("birch@dist=2.5", near).tree.dist, 2.5);
  for (const bad of ["oak", "pine@dist=0", "pine@dist=x", "pine@yaw=1", "pine@dist=4,yaw=1", "pine@dist=500"])
    assert.throws(() => readTree(bad, near), /--tree is/);
  assert.throws(() => readTree("pine", { ...near, yaw: 2 }), /takes the place/);
  assert.throws(() => readTree("pine", { ...near, cam: [1, 2, 3, 4, 5, 6] }), /takes the place/);
});

test("the measured frames say what held them back", () => {
  assert.equal(frameLimit(false, 60), "the display's rate and the game's 60 fps");
  assert.equal(frameLimit(false, 0), "the display's rate");
  assert.equal(frameLimit(true, 0), "none");
  assert.equal(frameLimit(true, 30), "the game's 30 fps");
  assert.match(frameLimit(true, null), /cannot say/);
});
