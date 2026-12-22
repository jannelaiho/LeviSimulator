import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import { HEAP, HEAP_HALF_W, type HeapPlace } from "../world/snowHeaps";
import { KNOCKS } from "./rules";

const RING_Y = 2.04;
const RING_Z = 0.7;
const RING_R = 0.59;
const TILT = 0.5;
const ALONG = 34;
const ACROSS = 14;
const MARGIN_M = 0.5;
const FALL_S = 1.2;
const G = 9.81;

const SNOW = new THREE.Color("#f6f9ff");
const FLANK = new THREE.Color("#d9e4f3");

interface Icicle {
  a: number;
  r: number;
  long: number;
}

/** One chunk per knock: a lump frozen over the ring and what drips from it, heaviest on the left. */
const CHUNKS: { a: number; wide: number; thick: number; icicles: Icicle[] }[] = [
  { a: 3.35, wide: 0.24, thick: 0.13, icicles: [{ a: 3.45, r: 0.05, long: 0.3 }] },
  {
    a: 3.95,
    wide: 0.31,
    thick: 0.2,
    icicles: [
      { a: 3.85, r: 0.09, long: 0.85 },
      { a: 4.1, r: 0.06, long: 0.4 },
    ],
  },
  {
    a: 4.5,
    wide: 0.27,
    thick: 0.17,
    icicles: [
      { a: 4.4, r: 0.1, long: 1.05 },
      { a: 4.62, r: 0.05, long: 0.5 },
    ],
  },
  { a: 5, wide: 0.22, thick: 0.12, icicles: [{ a: 5.05, r: 0.055, long: 0.28 }] },
  { a: 5.5, wide: 0.29, thick: 0.15, icicles: [{ a: 5.4, r: 0.07, long: 0.55 }] },
  { a: 2.75, wide: 0.2, thick: 0.1, icicles: [] },
];

const onRing = (a: number, r: number, out: number): [number, number, number] => [
  Math.cos(a) * r,
  RING_Y + Math.sin(a) * r * Math.cos(TILT) + out * Math.sin(TILT),
  RING_Z - Math.sin(a) * r * Math.sin(TILT) + out * Math.cos(TILT),
];

function chunkGeometry(n: number): THREE.BufferGeometry {
  const { a, wide, thick, icicles } = CHUNKS[n];
  const lump = new THREE.IcosahedronGeometry(1, 1);
  const pos = lump.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const k = 1 + 0.2 * Math.sin(x * 4 + n * 2) * Math.cos(y * 3 + z * 5 + n);
    pos.setXYZ(i, x * thick * 1.25 * k, y * wide * k, z * thick * k);
  }
  lump.rotateZ(a).rotateX(-TILT);
  lump.translate(...onRing(a, RING_R - 0.06, 0.03));
  const parts: THREE.BufferGeometry[] = [lump];
  for (const c of icicles) {
    const cone = new THREE.ConeGeometry(c.r, c.long, 6, 1, true).rotateX(Math.PI);
    const [x, y, z] = onRing(c.a, RING_R + 0.02, 0.04);
    parts.push(cone.translate(x, y - c.long / 2, z).toNonIndexed());
    cone.dispose();
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

export class CannonIce {
  readonly group = new THREE.Group();
  private readonly chunks: THREE.Mesh[] = [];
  private readonly mat = artMaterial("things", new THREE.MeshLambertMaterial({ color: "#cfe0e6", emissive: "#1b272d", flatShading: true }));
  private gone = 0;
  private fallT = FALL_S;

  constructor(x: number, y: number, z: number, yaw: number) {
    this.group.name = "cannon-ice";
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    for (let i = 0; i < KNOCKS; i++) {
      const m = new THREE.Mesh(chunkGeometry(i), this.mat);
      m.castShadow = true;
      this.chunks.push(m);
      this.group.add(m);
    }
  }

  knockOff(hits: number): void {
    for (let i = 0; i < hits - 1; i++) this.chunks[i].visible = false;
    this.gone = hits;
    this.fallT = 0;
  }

  update(dt: number): void {
    if (this.fallT >= FALL_S || !this.gone) return;
    this.fallT += dt;
    const m = this.chunks[this.gone - 1];
    m.position.set(0, -0.5 * G * this.fallT * this.fallT, this.fallT * 0.7);
    m.rotation.z = this.fallT * 0.5;
    if (this.fallT > 0.62) m.visible = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.chunks) m.geometry.dispose();
    this.mat.dispose();
  }
}

export class HeapMesh {
  readonly mesh: THREE.Mesh;
  private readonly mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });

  constructor(
    private readonly place: HeapPlace,
    private readonly groundAt: (x: number, z: number) => number,
    private readonly bump: (x: number, z: number) => number,
  ) {
    const g = new THREE.BufferGeometry();
    const n = (ALONG + 1) * (ACROSS + 1);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const index: number[] = [];
    for (let i = 0; i < ALONG; i++)
      for (let k = 0; k < ACROSS; k++) {
        const a = i * (ACROSS + 1) + k,
          b = a + ACROSS + 1;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, this.mat);
    artMaterial("snowPiles", this.mat);
    this.mesh.name = "cannon-heap";
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.shape();
  }

  shape(): void {
    const { x, z, dx, dz } = this.place;
    const g = this.mesh.geometry;
    const pos = g.getAttribute("position"),
      col = g.getAttribute("color");
    const from = -HEAP.L - MARGIN_M,
      span = HEAP.L + HEAP.K + HEAP.LD + 2 * MARGIN_M,
      half = HEAP_HALF_W + MARGIN_M;
    const c = new THREE.Color();
    for (let i = 0, v = 0; i <= ALONG; i++)
      for (let k = 0; k <= ACROSS; k++, v++) {
        const d = from + (span * i) / ALONG,
          lat = -half + (2 * half * k) / ACROSS;
        const px = x + dx * d - dz * lat,
          pz = z + dz * d + dx * lat;
        const h = this.bump(px, pz);
        pos.setXYZ(v, px, this.groundAt(px, pz) + h + (h > 0 ? 0.02 : -0.05), pz);
        c.lerpColors(FLANK, SNOW, Math.min(1, h / HEAP.H + 0.25));
        col.setXYZ(v, c.r, c.g, c.b);
      }
    pos.needsUpdate = col.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
