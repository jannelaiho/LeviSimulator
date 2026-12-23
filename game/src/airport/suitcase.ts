import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GeoBag } from "../interiors/geo";
import { roundedBox, slab } from "../interiors/slab";

const DARK = "#26292d";

/** A bag lying on its side in a box of one metre, to be stretched; its colours multiply the instance's own. */
export function lyingBag(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, shade: number) => {
    const n = g.getAttribute("position").count;
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(shade), 3));
    g.deleteAttribute("uv");
    parts.push(g);
  };
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, shade: number) =>
    add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), shade);
  add(
    slab(roundedBox(1, 1, 0.1, 0.14, 2), 1)
      .rotateX(Math.PI / 2)
      .translate(0, 1, -0.5),
    1,
  );
  for (const z of [-0.26, 0, 0.26]) box(0, 0.5, z, 0.84, 1.05, 0.06, 0.8);
  box(0, 0.5, 0, 1.012, 0.09, 1.012, 0.3);
  box(0.53, 0.5, 0, 0.05, 0.2, 0.34, 0.15);
  for (const z of [-0.36, 0.36]) box(-0.52, 0.2, z, 0.06, 0.3, 0.12, 0.1);
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

const cases = new Map<string, THREE.BufferGeometry>();

/** Stands on its wheels at `y`. */
export function standingCase(b: GeoBag, x: number, y: number, z: number, w: number, h: number, d: number, color: string): void {
  const key = `${w} ${h} ${d}`;
  let body = cases.get(key);
  if (!body) cases.set(key, (body = slab(roundedBox(w, h - 0.04, 0.06, 0.06, 2), d)));
  b.as({ surface: "none" }, () => {
    b.geo(body, x, y + 0.04, z - d / 2, color);
    for (const s of [-1, 0, 1]) b.box(x + s * w * 0.27, y + 0.1, z, 0.025, h - 0.16, d + 0.016, color);
    for (const s of [-1, 1]) b.box(x + s * (w / 2 - 0.07), y, z, 0.05, 0.05, d * 0.7, DARK);
    b.box(x, y + h - 0.005, z, w * 0.4, 0.03, 0.035, DARK);
  });
}
