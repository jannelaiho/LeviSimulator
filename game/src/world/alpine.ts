import type { BufferGeometry, Mesh } from "three";

const parts = ["Spruce", "Spire", "Tykky", "Pine", "Birch", "Sled", "Backrest", "Alloy", "SnowmobileKit", "SnowcatKit", "PickupKit"] as const;
type Part = (typeof parts)[number];
let pending: Promise<void> | undefined;
let models: Map<Part, BufferGeometry> | undefined;

export function alpineModel(name: Part) {
  return models?.get(name);
}

// Keep the procedural meshes available during loading and for offline clients.
export function loadAlpine() {
  return (pending ??= readModels().catch((error) => console.warn("Using procedural winter models", error)));
}

async function readModels() {
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const { scene } = await new GLTFLoader().loadAsync(new URL("./alpine.glb", import.meta.url).href);
  const loaded = new Map<Part, BufferGeometry>();
  for (const name of parts) {
    const mesh = scene.getObjectByName(name) as Mesh | undefined;
    if (!mesh?.isMesh || !mesh.geometry.hasAttribute("color")) throw new Error("Missing colored mesh: " + name);
    mesh.geometry.name = name;
    mesh.geometry.userData.shared = true;
    loaded.set(name, mesh.geometry);
    for (const material of [mesh.material].flat()) material.dispose();
  }
  models = loaded;
}
