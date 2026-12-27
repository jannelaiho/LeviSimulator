import * as THREE from "three";
import { Proto, cyl, sphere, type Part } from "./mesh";

const WHITE = new THREE.Color("#f2f0ea"),
  BLACK = new THREE.Color("#141414"),
  ANTLER = new THREE.Color("#8a7a62");
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

const BODY = V(0, 1.14, 0);
const PATCH_LIFT = 1.025;

function onBody(dir: THREE.Vector3): THREE.Vector3 {
  const { x, y, z } = dir.normalize();
  const chest = 1 + 0.14 * z;
  return V(x * 0.31 * chest, y * 0.35 * chest, z * 0.8);
}

function bodyGeo(): THREE.BufferGeometry {
  const g = sphere(1, 24, 16);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const v = onBody(V(p.getX(i), p.getY(i), p.getZ(i)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g.translate(BODY.x, BODY.y, BODY.z);
}

function patchGeo(towards: THREE.Vector3, size: number, phase: number): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.01, 1, 20, 4);
  const turn = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), towards.clone().normalize());
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      a = Math.atan2(y, x),
      wobble = size * (1 + 0.2 * Math.sin(2 * a + phase) + 0.13 * Math.sin(3 * a - phase));
    const v = onBody(V(x * wobble, y * wobble, 1).applyQuaternion(turn)).multiplyScalar(PATCH_LIFT);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g.translate(BODY.x, BODY.y, BODY.z);
}

function limb(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, seg = 8): THREE.BufferGeometry {
  const along = to.clone().sub(from);
  const mid = from.clone().add(to).multiplyScalar(0.5);
  return cyl(r1, r0, along.length(), seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.normalize())).translate(mid.x, mid.y, mid.z);
}

function ball(at: THREE.Vector3, r: number, seg = 10): THREE.BufferGeometry {
  return sphere(r, seg, Math.ceil(seg * 0.7), at.x, at.y, at.z);
}

function chain(points: THREE.Vector3[], radii: number[], color: THREE.Color, seg: number): Part[] {
  const parts: Part[] = [];
  for (let i = 1; i < points.length; i++) {
    parts.push({ geo: limb(points[i - 1], points[i], radii[i - 1], radii[i], seg), color });
    parts.push({ geo: ball(points[i], radii[i], seg), color });
  }
  return parts;
}

function legParts(side: number, z: number, knee: number): Part[] {
  const x = side * 0.17;
  return [
    ...chain([V(x, 1.02, z), V(x, 0.5, z + knee), V(x, 0.1, z)], [0.12, 0.065, 0.05], WHITE, 8),
    { geo: cyl(0.055, 0.075, 0.16, 8, x, 0.05, z + 0.015), color: BLACK },
  ];
}

function antlerParts(side: number): Part[] {
  const at = (x: number, y: number, z: number) => V(side * x, y, z);
  const tine = (from: THREE.Vector3, to: THREE.Vector3): Part => ({ geo: limb(from, to, 0.028, 0.012, 5), color: ANTLER });
  const low = at(0.2, 2.12, 0.74),
    bend = at(0.36, 2.4, 0.66),
    high = at(0.42, 2.64, 0.8);
  return [
    ...chain([at(0.06, 1.88, 0.92), low, bend, high], [0.042, 0.038, 0.034, 0.026], ANTLER, 6),
    tine(low, at(0.17, 2.24, 1.06)),
    tine(bend, at(0.44, 2.56, 0.46)),
    tine(high, at(0.38, 2.84, 0.94)),
    tine(high, at(0.52, 2.8, 0.7)),
  ];
}

function headParts(): Part[] {
  const brow = V(0, 1.8, 0.98),
    muzzle = V(0, 1.68, 1.32);
  const parts: Part[] = [
    ...chain([V(0, 1.22, 0.5), V(0, 1.52, 0.8), brow], [0.24, 0.17, 0.135], WHITE, 10),
    { geo: limb(brow, muzzle, 0.13, 0.085, 10), color: WHITE },
    { geo: ball(muzzle, 0.094), color: BLACK },
  ];
  for (const side of [-1, 1]) {
    parts.push({ geo: ball(V(side * 0.115, 1.83, 1.06), 0.026, 6), color: BLACK });
    parts.push({ geo: limb(V(side * 0.09, 1.86, 0.9), V(side * 0.3, 1.92, 0.84), 0.05, 0.012, 6), color: WHITE });
    parts.push(...antlerParts(side));
  }
  return parts;
}

/** The black-and-white reindeer in the planter on the square: feet at height 0, facing +z. */
export function deerStatueParts(): Part[] {
  return [
    { geo: bodyGeo(), color: WHITE },
    { geo: patchGeo(V(1, 0.35, 0.3), 0.55, 0.4), color: BLACK },
    { geo: patchGeo(V(0.9, -0.1, -0.75), 0.4, 2.1), color: BLACK },
    { geo: patchGeo(V(-1, 0.2, -0.3), 0.6, 3.3), color: BLACK },
    { geo: patchGeo(V(-0.9, 0.1, 0.8), 0.32, 1.2), color: BLACK },
    { geo: limb(V(0, 1.24, -0.72), V(0, 1.1, -0.9), 0.07, 0.03, 6), color: WHITE },
    ...[-1, 1].flatMap((side) => [...legParts(side, 0.46, 0.02), ...legParts(side, -0.5, -0.05)]),
    ...headParts(),
  ];
}

export const deerStatueProto = (): Proto => new Proto(deerStatueParts());
