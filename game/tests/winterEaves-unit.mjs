// The Blender export must still fit a one-metre bay and keep its surface properties.
import { readFileSync } from "node:fs";
import { Box3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const bytes = readFileSync(new URL("../src/world/winterEaves.glb", import.meta.url));
const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "");
const bounds = new Box3().setFromObject(scene);
const materials = new Map();
let triangles = 0;
scene.traverse((part) => {
  if (!part.isMesh) return;
  materials.set(part.material.name, part.material);
  triangles += (part.geometry.index?.count ?? part.geometry.attributes.position.count) / 3;
});

let failed = false;
function check(ok, label) {
  console.log(ok ? "PASS" : "FAIL", label);
  if (!ok) failed = true;
}
check(Math.abs(bounds.min.x + 0.5) < 0.02 && Math.abs(bounds.max.x - 0.5) < 0.02, "the bay meets its neighbours");
check(bounds.max.z > 0.6 && bounds.min.z > -0.25, "the overhang faces out of the building");
check(materials.get("Wind packed snow")?.roughness > materials.get("Oiled cedar")?.roughness, "snow and wood keep distinct roughness");
check(materials.get("Amber downlights")?.emissive.r > 0, "downlights glow");
check(triangles <= 700 && materials.size === 4, "four materials and at most 700 triangles per bay");
console.log(failed ? "SOME FAILED" : "ALL OK");
process.exitCode = failed ? 1 : 0;
