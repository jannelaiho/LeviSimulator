import * as THREE from "three";
import { deferredMeshes } from "../world/mesh";
import { LOW_END, MIN_GFX_KEY } from "../ui/device";
import { isSet } from "./crashLog";
import { setShown } from "./parking";

const minGfx = isSet(MIN_GFX_KEY);

export const BUDGET = {
  on: LOW_END,
  min: minGfx,
  range: minGfx ? 130 : 180,
  fogFar: minGfx ? 1100 : 1600,
  npc: minGfx ? 0.35 : 0.5,
  terrainStep: minGfx ? 8 : 4,
};

let reachScale = 1;

export function setCullReachScale(scale: number): void {
  reachScale = scale;
  if (BUDGET.on) deferredMeshes.drawRange = BUDGET.range * scale;
}

const ROOTS = new Set(["world"]);
const KEEP = /terrain|sky|snowfall|plumes|aurora|water|lake|^lifts$/i;
const TREE_REACH = 0.55;
const tmpS = new THREE.Sphere();
const hidden: THREE.Object3D[] = [];
let hiddenNow = 0;
const list: THREE.Mesh[] = [];
const reach: number[] = [];
let listT = 0;

const FILL_MS = 1200;
const JUMP_M = 40;

/** A forest at the edge of the reach comes and goes tree by tree, not all at once. A part drawn in place of its `whole` goes on with the trees that stood there. */
interface Grove {
  mesh: THREE.InstancedMesh;
  full: number;
  share: number;
  frame: number;
  whole: THREE.InstancedMesh | undefined;
  /** where the trees of this part begin among those of the whole */
  start: number;
  parts: Grove[];
}
/** By the matrices, which the levels of detail of one part share. */
const groves = new Map<THREE.InstancedBufferAttribute, Grove>();
const standIns: THREE.Object3D[] = [];
const eye = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, 0);
let frame = 0;
let lastT = 0;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function draw(g: Grove, share: number): boolean {
  g.frame = frame;
  g.share = share;
  g.mesh.count = Math.ceil(g.full * share);
  return share > 0;
}

/** The share that every part stood at in the last frame, or -1 when they differ or are half filled. */
function partsShare(g: Grove): number {
  let all: number | undefined;
  for (const part of g.parts) {
    const share = part.frame === frame - 1 ? part.share : partsShare(part);
    if (all === undefined) all = share;
    if (share !== all || (share > 0 && share < 1)) return -1;
  }
  return all ?? 0;
}

function drawParts(g: Grove, change: number): void {
  for (const part of g.parts) {
    if (part.frame !== frame - 1) drawParts(part, change);
    else if (draw(part, clamp01(part.share + change))) {
      setShown(part.mesh, true);
      standIns.push(part.mesh);
    }
  }
}

const wasDrawn = (g: Grove): boolean => g.frame === frame - 1 || g.parts.some(wasDrawn);

function thinOut(m: THREE.InstancedMesh, g: Grove, near: boolean, step: number): boolean {
  g.mesh = m;
  const change = near ? step : -step;
  let before: Grove | undefined = g;
  let start = 0;
  while (before && before.frame !== frame - 1) {
    start += before.start;
    before = before.whole && groves.get(before.whole.instanceMatrix);
  }
  if (before) return draw(g, clamp01(clamp01((before.full * before.share - start) / g.full) + change));
  if (step === 1 || !wasDrawn(g)) return draw(g, near ? 1 : 0);
  const share = partsShare(g);
  if (share >= 0) return draw(g, clamp01(share + change));
  drawParts(g, change);
  return false;
}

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
  let n = 0;
  const found: Grove[] = [];
  for (const root of scene.children) {
    if (!ROOTS.has(root.name)) continue;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry || KEEP.test(m.name) || KEEP.test(m.parent?.name ?? "")) return;
      if (!m.frustumCulled) return;
      if (!cullSphere(m) || cullSphere(m)!.radius > 1500) return;
      const tree = m.name.startsWith("trees-");
      list[n] = m;
      reach[n++] = tree ? BUDGET.range * TREE_REACH : BUDGET.range;
      const im = m as THREE.InstancedMesh;
      if (!tree || !im.isInstancedMesh || groves.has(im.instanceMatrix)) return;
      const { whole, start = 0 } = im.userData;
      const grove: Grove = { mesh: im, full: im.count, share: 0, frame: -9, whole, start, parts: [] };
      groves.set(im.instanceMatrix, grove);
      found.push(grove);
    });
  }
  // cut only at the end: lists of 23,000 meshes that start empty make a megabyte of new objects as they grow
  list.length = reach.length = n;
  for (const g of found) if (g.whole) groves.get(g.whole.instanceMatrix)?.parts.push(g);
}

export function distanceCull(scene: THREE.Scene, camera: THREE.Camera, now = performance.now()): void {
  if (!BUDGET.on) return;
  if (now - listT > 2000) {
    collect(scene);
    listT = now;
  }
  const p = camera.position;
  const step = p.distanceTo(eye) < JUMP_M ? Math.min(100, now - lastT) / FILL_MS : 1;
  eye.copy(p);
  lastT = now;
  frame++;
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!m.visible) continue;
    const grove = groves.get((m as THREE.InstancedMesh).instanceMatrix);
    if (grove?.frame === frame) continue;
    tmpS.copy(cullSphere(m)!).applyMatrix4(m.matrixWorld);
    const d = tmpS.center.distanceTo(p) - tmpS.radius;
    const near = d <= reach[i] * reachScale;
    if (grove ? !thinOut(m as THREE.InstancedMesh, grove, near, step) : !near) {
      m.visible = false;
      hidden[hiddenNow++] = m;
    }
  }
  hidden.length = hiddenNow;
}

export function restoreCull(): void {
  for (let i = 0; i < hiddenNow; i++) {
    const m = hidden[i];
    m.visible = true;
    m.updateWorldMatrix(true, false);
  }
  hiddenNow = 0;
  for (const m of standIns) setShown(m, false);
  standIns.length = 0;
}

export function capFog(scene: THREE.Scene): void {
  if (!BUDGET.on) return;
  const f = scene.fog as THREE.Fog | null;
  if (f && (f as THREE.Fog).isFog && f.far > BUDGET.fogFar) {
    f.far = BUDGET.fogFar;
    f.near = f.far * 0.08;
  }
}
