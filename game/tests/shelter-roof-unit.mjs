import assert from "node:assert/strict";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildArt } from "./helpers/art.mjs";

installBrowserStubs();

const out = await buildArt({
  contents: `
export * as THREE from "three";
export { hutRoofGeos, hutWallGeo } from "./src/sledhill/models.ts";
export { HUT } from "./src/sledhill/site.ts";
export { laavuGeo } from "./src/npc/forestModels.ts";
`,
});
const { THREE, hutRoofGeos, hutWallGeo, HUT, laavuGeo } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

const down = new THREE.Vector3(0, -1, 0);
const topAt = (geos, z) => {
  const meshes = geos.map((g) => new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  const hit = new THREE.Raycaster(new THREE.Vector3(0.3, 10, z), down).intersectObjects(meshes)[0];
  assert.ok(hit, `nothing at z=${z}`);
  return hit.point.y;
};

const { boards, snow } = hutRoofGeos();
const hd = HUT.d / 2;
const eaves = [topAt(boards, -hd), topAt(boards, hd)];
for (const eave of eaves) assert.ok(topAt(boards, 0) > eave + 0.5, "the hut's roof must rise to a ridge");
for (const z of [-hd, -hd / 2, 0, hd / 2, hd]) {
  assert.ok(topAt(snow, z) > topAt(boards, z), `snow lies on the boards at z=${z}`);
  assert.ok(topAt([hutWallGeo()], z * 0.99) < topAt(boards, z * 0.99), `the gable wall stays under the roof at z=${z}`);
}

const laavu = [laavuGeo()];
assert.ok(topAt(laavu, 1.6) > topAt(laavu, 3.5) + 0.5, "the lean-to's roof must be high at the open front and low at the back");

console.log("shelter-roof-unit OK");
