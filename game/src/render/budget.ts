/**
 * Phone / low-memory render budget. Desktop: BUDGET.on = false and nothing here runs.
 *
 * iOS WebKit kills the WebGL context (or the tab) well before a desktop GPU would notice, so on LOW_END devices
 * (src/ui/device.ts: phones, every iOS device, ≤ 4 GB, or after two context losses):
 *  - the quality tier is Low (render/quality.ts: DPR 1, no post / bloom / MSAA / shadows),
 *  - the terrain mesh is built at half resolution (world/index.ts),
 *  - the NPC crowd budget is capped (npc/index.ts),
 *  - fog closes in a little (the far fell still reads as a silhouette), and
 *  - distanceCull() hides merged world chunks (buildings, props, yards, trees…) beyond `range` for the render
 *    call only: their owners never see the change (visibility is put back right after the frame).
 * Targets on an iPhone: < ~250 draw calls, < ~600k triangles.
 */
import * as THREE from "three";
import { LOW_END, MIN_GFX_KEY } from "../ui/device";

let minGfx = false;
try {
  minGfx = localStorage.getItem(MIN_GFX_KEY) === "1";
} catch {}

export const BUDGET = {
  on: LOW_END,
  min: minGfx,
  /** metres: merged world chunks whose bounding sphere is beyond this are skipped */
  range: minGfx ? 130 : 180,
  /** fog far cap (m) */
  fogFar: minGfx ? 1100 : 1600,
  npc: minGfx ? 0.35 : 0.5,
  terrainStep: minGfx ? 8 : 4,
};

const ROOTS = new Set(["world"]);
/**
 * never culled: the ground and sky have to be there. The lifts are instanced over the whole map, so their
 * sphere is huge and says little about what is near the camera.
 */
const KEEP = /terrain|sky|snowfall|plumes|aurora|water|lake|^lifts$/i;
/** Trees are the bulk of what a correct cull lets back in; the fog hides their far edge, so they get a shorter reach. */
const TREE_REACH = 0.55;
const tmpS = new THREE.Sphere();
const hidden: THREE.Object3D[] = [];
let list: THREE.Mesh[] = [];
let reach: number[] = [];
let listT = 0;

/** An instanced mesh stands where its instances do, so its own sphere is the one that says where it is. */
function cullSphere(m: THREE.Mesh): THREE.Sphere | null {
  const im = m as THREE.InstancedMesh;
  if (im.isInstancedMesh) {
    if (!im.boundingSphere) im.computeBoundingSphere();
    return im.boundingSphere;
  }
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  return m.geometry.boundingSphere;
}

function collect(scene: THREE.Scene): void {
  list = [];
  reach = [];
  for (const root of scene.children) {
    if (!ROOTS.has(root.name)) continue;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry || KEEP.test(m.name) || KEEP.test(m.parent?.name ?? "")) return;
      if (!m.frustumCulled) return;
      if (!cullSphere(m) || cullSphere(m)!.radius > 1500) return;
      list.push(m);
      reach.push(m.name.startsWith("trees-") ? BUDGET.range * TREE_REACH : BUDGET.range);
    });
  }
}

export function distanceCull(scene: THREE.Scene, camera: THREE.Camera, now = performance.now()): void {
  if (!BUDGET.on) return;
  if (now - listT > 2000) {
    collect(scene);
    listT = now;
  }
  const p = camera.position;
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!m.visible) continue;
    tmpS.copy(cullSphere(m)!).applyMatrix4(m.matrixWorld);
    const d = tmpS.center.distanceTo(p) - tmpS.radius;
    if (d > reach[i]) {
      m.visible = false;
      hidden.push(m);
    }
  }
}

export function restoreCull(): void {
  for (const m of hidden) m.visible = true;
  hidden.length = 0;
}

export function capFog(scene: THREE.Scene): void {
  if (!BUDGET.on) return;
  const f = scene.fog as THREE.Fog | null;
  if (f && (f as THREE.Fog).isFog && f.far > BUDGET.fogFar) {
    f.far = BUDGET.fogFar;
    f.near = f.far * 0.08;
  }
}
