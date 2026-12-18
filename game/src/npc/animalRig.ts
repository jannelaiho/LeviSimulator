import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Ctx } from "./common";

export function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const col = new THREE.Color(c);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}

export function mergeOrThrow(gs: THREE.BufferGeometry[], name: string): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error(`${name} merge failed`);
  return m;
}

export function hideRig(root: THREE.Object3D): void {
  root.traverse((o) => {
    o.frustumCulled = false;
    (o as THREE.Mesh).castShadow = false;
  });
  root.visible = false;
}

export function playerHeading(c: Ctx): [number, number] {
  let fx = -Math.sin(c.pyaw),
    fz = -Math.cos(c.pyaw);
  if (c.pmode === "drive") {
    fx = c.px - c.cam.x;
    fz = c.pz - c.cam.z;
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
  }
  return [fx, fz];
}
