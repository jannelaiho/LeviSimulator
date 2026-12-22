import * as THREE from "three";
import { box, C, cyl, Proto, sphere, type Part } from "../mesh";

const TIMBER = C("#33241b");
const LIGHT_TIMBER = C("#5a4230");
const SNOW = C("#eef3fa");
const SNOW_SHADE = C("#d5deea");
const PAPER = C("#ffd59a");

/** Snow the way it sits after weeks: a deep rounded loaf, wider than what carries it. */
export function loaf(w: number, d: number, h: number, x = 0, y = 0, z = 0): Part[] {
  const mid = new THREE.CylinderGeometry(0.93, 1.02, h * 0.55, 4, 1).rotateY(Math.PI / 4).scale(w / Math.SQRT2, 1, d / Math.SQRT2);
  const cap = new THREE.CylinderGeometry(0.62, 0.93, h * 0.45, 4, 1).rotateY(Math.PI / 4).scale(w / Math.SQRT2, 1, d / Math.SQRT2);
  return [
    { geo: mid.translate(x, y + h * 0.275, z), color: SNOW_SHADE },
    { geo: cap.translate(x, y + h * 0.775, z), color: SNOW },
  ];
}

const slidingDoor = (leaf: THREE.Color): Proto => {
  const parts: Part[] = [
    { geo: box(2.0, 2.3, 0.08, 0, 1.15, 0.04), color: TIMBER },
    { geo: box(1.8, 2.05, 0.1, 0, 1.06, 0.06), color: leaf },
  ];
  for (let i = 0; i <= 12; i++) parts.push({ geo: box(0.03, 1.5, 0.04, -0.87 + i * 0.145, 1.3, 0.13), color: TIMBER });
  for (const y of [0.55, 1.3, 2.05]) parts.push({ geo: box(1.8, 0.05, 0.05, 0, y, 0.13), color: TIMBER });
  parts.push({ geo: box(0.09, 2.1, 0.06, 0, 1.05, 0.14), color: TIMBER });
  return new Proto(parts);
};

const gablePorch = (w: number, dep: number): Proto => {
  const parts: Part[] = [];
  for (const s of [-1, 1]) {
    const slab = box(w * 0.62, 0.1, dep, 0, 0, 0);
    parts.push({ geo: slab.rotateZ(-s * 0.42).translate(s * w * 0.27, 2.78, dep / 2), color: TIMBER });
    parts.push({
      geo: new THREE.CapsuleGeometry(0.3, w * 0.36, 3, 8)
        .rotateZ(Math.PI / 2)
        .scale(1, 1, (dep + 0.25) / 0.6)
        .rotateZ(-s * 0.42)
        .translate(s * w * 0.25, 3.02, dep / 2 + 0.05),
      color: SNOW,
    });
    parts.push({ geo: box(0.13, 2.6, 0.13, s * w * 0.42, 1.3, dep - 0.2), color: LIGHT_TIMBER });
  }
  parts.push({ geo: box(w * 0.92, 0.16, 0.12, 0, 2.5, dep - 0.2), color: LIGHT_TIMBER });
  return new Proto(parts);
};

const lantern = (color: THREE.Color): Proto =>
  new Proto([
    { geo: sphere(1, 10, 8).scale(0.17, 0.24, 0.17).translate(0, 0, 0.42), color },
    { geo: cyl(0.1, 0.1, 0.05, 8, 0, 0.23, 0.42), color: C("#1a120c") },
    { geo: cyl(0.1, 0.1, 0.05, 8, 0, -0.23, 0.42), color: C("#1a120c") },
  ]);

export function doorProtos() {
  const paper = C("#d8d0bc");
  const door = slidingDoor(paper);
  return {
    door: () => door,
    porch: gablePorch(2.6, 1.5),
    canopy: gablePorch(3.2, 1.6),
    lampBox: lantern(PAPER),
    glassDoor: new Proto([{ geo: box(1.7, 1.5, 0.03, 0, 1.3, 0.13), color: C("#e8a860") }]),
  };
}
