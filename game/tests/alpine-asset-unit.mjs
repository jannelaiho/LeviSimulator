// Load the shipped Alpine GLB through Three's real GLTFLoader and guard its contract with the game.
import { readFile } from "node:fs/promises";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Vector3 } from "three";

const ROOT = new URL("..", import.meta.url);
const bytes = await readFile(new URL("src/world/alpine.glb", ROOT));
const glb = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const { scene } = await new GLTFLoader().parseAsync(glb, "");

let fails = 0;
const check = (ok, message) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  if (!ok) fails++;
};
const expected = ["Alloy", "Backrest", "Birch", "Pine", "PickupKit", "Sled", "SnowcatKit", "SnowmobileKit", "Spire", "Spruce", "Tykky"];
const meshes = [];
scene.traverse((object) => {
  if (object.isMesh) meshes.push(object);
});
const byName = new Map(meshes.map((mesh) => [mesh.name, mesh]));
check(meshes.length === expected.length, `asset has ${expected.length} named meshes (${meshes.length})`);
check(
  expected.every((name) => byName.has(name)),
  `mesh names are ${expected.join(", ")}`,
);

let vertices = 0;
let triangles = 0;
let coloredMeshes = 0;
let tintedMeshes = 0;
let saneBounds = true;

for (const name of expected) {
  const mesh = byName.get(name);
  if (!mesh) continue;
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position");
  const color = geometry.getAttribute("color");
  const index = geometry.index;
  vertices += position?.count ?? 0;
  triangles += (index?.count ?? position?.count ?? 0) / 3;
  if (color && position && color.count === position.count) coloredMeshes++;
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  const size = bounds?.getSize(new Vector3());
  // Local model dimensions: the tree and sled meshes should be recognizably sized, with no huge outliers.
  if (["Spruce", "Spire", "Birch", "Tykky", "Pine"].includes(name))
    check(Math.abs(size.y - 1) < 0.05 && Math.abs(bounds.min.y) < 0.05, name + " is unit height and rooted at the origin");
  if (name === "Sled") check(size.z > 1.9 && size.y > 0.95 && size.x < 0.7, "sled faces along Z with full-height handles");
  if (name === "Alloy") check(size.x < 0.3 && size.y === 2 && size.z === 2, "wheel is a unit disk facing X");
  if (name === "SnowmobileKit") check(size.x < 1.1 && size.y < 1.3 && size.z < 3, "snowmobile touring kit fits the sled footprint");
  if (name === "SnowcatKit") check(size.x < 4.3 && size.y < 3.6 && size.z < 7.1, "snowcat groomer kit stays within the machine envelope");
  if (name === "PickupKit") check(size.x < 1.7 && size.y < 1.4 && size.z < 2.2, "pickup utility rack and bed box fit behind the cab");
  check(geometry.getAttribute("normal")?.count === position.count, name + " includes vertex normals");
  const dims = [size?.x, size?.y, size?.z];
  const maxDimension = name === "SnowcatKit" ? 7.1 : 3;
  if (dims.some((n) => !Number.isFinite(n) || n <= 0 || n > maxDimension)) saneBounds = false;
  if (color) {
    let nonNeutral = false;
    for (let i = 0; i < color.count; i++) {
      const r = color.getX(i),
        g = color.getY(i),
        b = color.getZ(i);
      if (![r, g, b].every(Number.isFinite) || Math.min(r, g, b) < 0 || Math.max(r, g, b) > 1) saneBounds = false;
      if (Math.max(r, g, b) - Math.min(r, g, b) > 0.035) nonNeutral = true;
    }
    if (nonNeutral) tintedMeshes++;
  }
}
check(coloredMeshes === expected.length && tintedMeshes === expected.length, "each mesh has tinted vertex colors");
check(saneBounds, "mesh dimensions and vertex colors stay within sane ranges");
check(vertices <= 10000, `vertex budget is at most 10,000 (${vertices})`);
check(triangles <= 4000, `triangle budget is at most 4,000 (${triangles})`);
check(bytes.byteLength <= 300_000, `GLB file budget is at most 300 KB (${bytes.byteLength})`);
process.exit(fails ? 1 : 0);
