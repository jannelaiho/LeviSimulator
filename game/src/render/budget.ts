/**
 * (mobile) Phone / low-memory render budget. Desktop: BUDGET.on = false and nothing here runs.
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
} catch {
  /* private mode */
}

export const BUDGET = {
  on: LOW_END,
  /** lowest settings (after two context losses) */
  min: minGfx,
  /** metres: merged world chunks whose bounding sphere is beyond this are skipped */
  range: minGfx ? 130 : 180,
  /** fog far cap (m) */
  fogFar: minGfx ? 1100 : 1600,
  /** max NPC crowd budget (npc/index.ts, 1 = desktop) */
  npc: minGfx ? 0.35 : 0.5,
  /** terrain mesh step (2 = full) */
  terrainStep: minGfx ? 8 : 4,
};

const ROOTS = new Set(["world"]);
/** never culled: the ground and sky have to be there */
const KEEP = /terrain|sky|snowfall|plumes|aurora|water|lake/i;
const tmpS = new THREE.Sphere();
const hidden: THREE.Object3D[] = [];
let list: THREE.Mesh[] = [];
let listT = 0;

function collect(scene: THREE.Scene): void {
  list = [];
  for (const root of scene.children) {
    if (!ROOTS.has(root.name)) continue;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry || KEEP.test(m.name) || KEEP.test(m.parent?.name ?? "")) return;
      if (!m.frustumCulled) return; // custom-placed (shader / instancing tricks): leave alone
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      if (!m.geometry.boundingSphere || m.geometry.boundingSphere.radius > 1500) return; // map-wide sets
      list.push(m);
    });
  }
}

/** Before the main render: hide far chunks (the shadow pass, if any, skips them too). */
export function distanceCull(scene: THREE.Scene, camera: THREE.Camera, now = performance.now()): void {
  if (!BUDGET.on) return;
  if (now - listT > 2000) {
    collect(scene); // systems add meshes lazily (LODs, yards, events)
    listT = now;
  }
  const p = camera.position;
  const r = BUDGET.range;
  for (const m of list) {
    if (!m.visible) continue;
    tmpS.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
    const d = tmpS.center.distanceTo(p) - tmpS.radius;
    if (d > r) {
      m.visible = false;
      hidden.push(m);
    }
  }
}

/** After the render: put everything back exactly as its owner left it. */
export function restoreCull(): void {
  for (const m of hidden) m.visible = true;
  hidden.length = 0;
}

/** Fog closes in a little on phones (call after the sky updated it this frame). */
export function capFog(scene: THREE.Scene): void {
  if (!BUDGET.on) return;
  const f = scene.fog as THREE.Fog | null;
  if (f && (f as THREE.Fog).isFog && f.far > BUDGET.fogFar) {
    f.far = BUDGET.fogFar;
    f.near = f.far * 0.08;
  }
}
