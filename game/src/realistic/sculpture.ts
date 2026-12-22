import * as THREE from "three";
import { REINDEER_MESH } from "./reindeerMesh";

/** The square's snow reindeer, carved from one block: positions, baked occlusion and triangles. */
export function carvedReindeer(): THREE.BufferGeometry {
  const raw = Uint8Array.from(atob(REINDEER_MESH), (c) => c.charCodeAt(0));
  const [n, tris] = new Uint32Array(raw.buffer, 0, 2);
  const p = new Int16Array(raw.buffer, 8, n * 3);
  const ao = new Uint8Array(raw.buffer, 8 + n * 6, n);
  const start = 8 + n * 7;
  const idx = new Uint16Array(raw.buffer, start + (start % 2), tris * 3);
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const red = Math.hypot(p[i * 3], p[i * 3 + 1] - (5.42 / 12) * 32767, p[i * 3 + 2] - (4.78 / 12) * 32767) < (0.27 / 12) * 32767;
    for (let c = 0; c < 3; c++) {
      pos[i * 3 + c] = (p[i * 3 + c] / 32767) * 12;
      col[i * 3 + c] = red ? [0.42, 0.02, 0.02][c] : [0.8, 0.82, 0.86][c] * (0.8 + 0.2 * (ao[i] / 255));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  g.computeVertexNormals();
  return g;
}

/** A heap of shovelled snow: a low dome broken into lumps. */
export function shovelledSnow(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 48, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const p = g.getAttribute("position");
  const v = new THREE.Vector3();
  const lump = (x: number, y: number, z: number, f: number, s: number) =>
    Math.abs(Math.sin(x * f + s) * Math.cos(z * f * 1.13 - s) + 0.6 * Math.sin(y * f * 1.7 + x * f * 0.6 + s * 2));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.14 * Math.sin(v.x * 2.3 + 1) * Math.cos(v.z * 2.9) + 0.09 * lump(v.x, v.y, v.z, 5, 0.4) + 0.05 * lump(v.x, v.y, v.z, 12, 1.9);
    p.setXYZ(i, v.x * k * 1.7, v.y > 0 ? v.y ** 1.25 * k * 0.62 : v.y * 0.4, v.z * k * 1.8);
  }
  g.computeVertexNormals();
  return g;
}

export function starGeometry(r: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const q = i % 2 ? r * 0.42 : r;
    if (i) shape.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    else shape.moveTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  return new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.05, bevelSegments: 1 });
}
