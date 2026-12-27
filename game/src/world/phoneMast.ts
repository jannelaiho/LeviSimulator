import * as THREE from "three";
import { box, C, cyl, rod, type Part } from "./mesh";

export const DISH_UP = 0.62;
const DISH_LEG = 1;
const DISH_OUT_M = 0.16;

export interface PhoneMast {
  parts: Part[];
  /** Where leg `k` is at the share `f` of the mast's height. */
  leg: (k: number, f: number) => THREE.Vector3;
  foot: number;
}

const legAngle = (k: number): number => (k / 3) * Math.PI * 2;

export function phoneMast(H: number): PhoneMast {
  const green = C("#3d6b4a"),
    parts: Part[] = [];
  const w0 = H > 40 ? 1.9 : 1.2,
    w1 = H > 40 ? 1.0 : 0.9;
  const leg = (k: number, f: number) => {
    const a = legAngle(k),
      w = w0 + (w1 - w0) * f;
    return new THREE.Vector3(Math.cos(a) * w * 0.58, f * H, Math.sin(a) * w * 0.58);
  };
  for (let k = 0; k < 3; k++) parts.push({ geo: rod(leg(k, 0), leg(k, 1), 0.06, 3), color: green });
  const step = H > 40 ? 2.4 : 1.8;
  for (let y = step; y < H; y += step) {
    const f0 = (y - step) / H,
      f1 = y / H;
    for (let k = 0; k < 3; k++) {
      parts.push({ geo: rod(leg(k, f1), leg((k + 1) % 3, f1), 0.025, 3), color: green });
      parts.push({ geo: rod(leg(k, f0), leg((k + 1) % 3, f1), 0.02, 3), color: green });
    }
  }
  for (let k = 0; k < 3; k++) {
    const p = leg(k, 0.93);
    parts.push({ geo: box(0.3, 2.2, 0.12, p.x * 1.6, H - 3, p.z * 1.6), color: C("#d9dcdf") });
  }
  parts.push({ geo: dish(leg(DISH_LEG, DISH_UP)), color: C("#d9dcdf") });
  parts.push({ geo: box(0.05, 4, 0.05, 0, H + 2, 0), color: C("#9aa0a6") });
  return { parts, leg, foot: w0 };
}

function dish(at: THREE.Vector3): THREE.BufferGeometry {
  const a = legAngle(DISH_LEG);
  return cyl(0.45, 0.45, 0.2, 10)
    .rotateX(Math.PI / 2)
    .rotateY(Math.PI / 2 - a)
    .translate(at.x + Math.cos(a) * DISH_OUT_M, at.y, at.z + Math.sin(a) * DISH_OUT_M);
}
