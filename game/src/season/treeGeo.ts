import * as THREE from "three";
import { hash01 } from "../npc/rng";

export const TREE_LIGHTS = 46;
export const TREE_STAR_Y = 4.62;

const TIERS = [
  { y: 0.55, h: 1.55, r: 1.5, n: 15 },
  { y: 1.45, h: 1.35, r: 1.15, n: 12 },
  { y: 2.35, h: 1.2, r: 0.85, n: 10 },
  { y: 3.15, h: 1.15, r: 0.55, n: 8 },
];
const SEGS = 16;
const SHORT = 0.8;
const DROOP = 0.14;

const GREEN_RIM = new THREE.Color("#173d26");
const GREEN_MID = new THREE.Color("#2b6a3d");
const SNOW = new THREE.Color("#eef3fa");
const BARK = new THREE.Color("#4a2f1c");
const STAR = new THREE.Color("#ffe9a0");

function rimPoint(i: number, tierIdx: number, out: THREE.Vector3): THREE.Vector3 {
  const a = (i / SEGS) * Math.PI * 2;
  const T = TIERS[tierIdx];
  const long = i % 2 === 0;
  const jitter = 0.94 + hash01(tierIdx, i, 11) * 0.12;
  const rr = T.r * (long ? 1 : SHORT) * jitter;
  return out.set(Math.cos(a) * rr, T.y - (long ? DROOP : 0), Math.sin(a) * rr);
}

export function treeSurfacePoint(tierIdx: number, angle: number, f: number, out: THREE.Vector3): THREE.Vector3 {
  const T = TIERS[tierIdx];
  const u = (((angle / (Math.PI * 2)) % 1) + 1) % 1;
  const seg = Math.floor(u * SEGS) % SEGS;
  const w = u * SEGS - Math.floor(u * SEGS);
  const p0 = rimPoint(seg, tierIdx, new THREE.Vector3());
  const p1 = rimPoint((seg + 1) % SEGS, tierIdx, new THREE.Vector3());
  p0.lerp(p1, w);
  const apexY = T.y + T.h;
  out.set(p0.x * (1 - f), p0.y + (apexY - p0.y) * f, p0.z * (1 - f));
  const len = Math.hypot(out.x, out.z) || 1;
  out.x += (out.x / len) * 0.06;
  out.z += (out.z / len) * 0.06;
  out.y += 0.03;
  return out;
}

export function treeLightLocal(k: number, out: THREE.Vector3): THREE.Vector3 {
  if (k >= TREE_LIGHTS - 1) return out.set(0, TREE_STAR_Y, 0);
  let tier = 0,
    left = k;
  while (tier < TIERS.length - 1 && left >= TIERS[tier].n) {
    left -= TIERS[tier].n;
    tier++;
  }
  const n = TIERS[tier].n;
  const angle = ((left + 0.5 * (tier % 2)) / n) * Math.PI * 2 + hash01(k, 5, 17) * 0.2;
  return treeSurfacePoint(tier, angle, 0.1 + hash01(k, 7, 19) * 0.22, out);
}

export function buildTreeGeometry(): THREE.BufferGeometry {
  const pos: number[] = [],
    col: number[] = [];
  const tri = (a: THREE.Vector3, ca: THREE.Color, b: THREE.Vector3, cb: THREE.Color, c: THREE.Vector3, cc: THREE.Color): void => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  };
  const p0 = new THREE.Vector3(),
    p1 = new THREE.Vector3(),
    m0 = new THREE.Vector3(),
    m1 = new THREE.Vector3(),
    apex = new THREE.Vector3(),
    under = new THREE.Vector3();
  const cUnder = new THREE.Color("#0f2a1a");
  const cRim = new THREE.Color(),
    cMid = new THREE.Color();
  TIERS.forEach((T, ti) => {
    apex.set(0, T.y + T.h, 0);
    for (let i = 0; i < SEGS; i++) {
      rimPoint(i, ti, p0);
      rimPoint((i + 1) % SEGS, ti, p1);
      const snowAt = 0.42 + hash01(ti, i, 23) * 0.2;
      m0.copy(p0).lerp(apex, snowAt);
      m1.copy(p1).lerp(apex, snowAt);
      const shade = 0.85 + hash01(ti, i, 29) * 0.3;
      cRim.copy(GREEN_RIM).multiplyScalar(shade);
      cMid.copy(GREEN_MID).multiplyScalar(shade);
      tri(p0, cRim, m1, cMid, p1, cRim);
      tri(p0, cRim, m0, cMid, m1, cMid);
      tri(m0, SNOW, apex, SNOW, m1, SNOW);
      under.set(0, T.y + 0.05, 0);
      tri(p1, cUnder, p0, cUnder, under, cUnder);
    }
  });
  const trunk = new THREE.CylinderGeometry(0.2, 0.28, 0.9, 7, 1, true).translate(0, 0.45, 0).toNonIndexed();
  const tp = trunk.getAttribute("position");
  for (let i = 0; i < tp.count; i++) {
    pos.push(tp.getX(i), tp.getY(i), tp.getZ(i));
    col.push(BARK.r, BARK.g, BARK.b);
  }
  const star = new THREE.OctahedronGeometry(0.17, 0).scale(1, 1.3, 1).translate(0, TREE_STAR_Y, 0);
  const sp = star.getAttribute("position");
  for (let i = 0; i < sp.count; i++) {
    pos.push(sp.getX(i), sp.getY(i), sp.getZ(i));
    col.push(STAR.r, STAR.g, STAR.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
