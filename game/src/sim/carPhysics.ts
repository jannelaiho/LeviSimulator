/**
 * Rigid-body car collisions in the ground plane (plain TS, no three.js, deterministic):
 * oriented boxes (len x wid, yaw like the sim: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)),
 * SAT contact (normal, depth, contact point) and an impulse response with mass and moment of inertia,
 * restitution and Coulomb friction at the contact. Yaw rate w is d(yaw)/dt; a point at offset r from the
 * centre moves with v + w * (r.z, -r.x).
 *
 * Used by sim/vehicle.ts (player / parked / poliisi vehicles) and src/drive/crash.ts (NPC traffic, remote cars).
 */

export interface Body {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  /** yaw rate rad/s */
  w: number;
  /** kg; Infinity = immovable */
  m: number;
  len: number;
  wid: number;
}

export interface Contact {
  /** unit normal pointing from B towards A */
  nx: number;
  nz: number;
  depth: number;
  /** contact point (world) */
  cx: number;
  cz: number;
}

/** Vehicle masses (kg). */
export const MASS: Record<string, number> = { car: 1400, van: 2000, taxi: 1600, pickup: 1900, police: 2300, snowmobile: 320, kicksled: 90, snowcat: 8500 };
/** NPC traffic types (src/npc/vehicles.ts): car, taxi, bus, snowmobile, plough, groomer, police van. */
export const NPC_MASS = [1400, 1600, 12000, 320, 15000, 8500, 2300];
export const NPC_LEN = [4.4, 4.6, 12, 2.9, 8, 6.5, 5.2];
export const NPC_WID = [1.8, 1.85, 2.55, 1.1, 2.5, 4.2, 2.0];

export const inertia = (b: Body) => (b.m * (b.len * b.len + b.wid * b.wid)) / 12;

const VA: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
const VB: number[] = [0, 0, 0, 0, 0, 0, 0, 0];

function corners(b: Body, out: number[]): void {
  const fx = -Math.sin(b.yaw),
    fz = -Math.cos(b.yaw),
    rx = Math.cos(b.yaw),
    rz = -Math.sin(b.yaw);
  const hl = b.len / 2,
    hw = b.wid / 2;
  let i = 0;
  for (const sf of [1, -1])
    for (const sr of [1, -1]) {
      out[i++] = b.x + fx * hl * sf + rx * hw * sr;
      out[i++] = b.z + fz * hl * sf + rz * hw * sr;
    }
}

/** depth of point (px, pz) inside box b (>0 inside), as min distance to its faces */
function inside(b: Body, px: number, pz: number): number {
  const dx = px - b.x,
    dz = pz - b.z;
  const lf = dx * -Math.sin(b.yaw) + dz * -Math.cos(b.yaw);
  const lr = dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw);
  return Math.min(b.len / 2 - Math.abs(lf), b.wid / 2 - Math.abs(lr));
}

/** SAT test of two oriented boxes. Null when apart. */
export function obbContact(a: Body, b: Body): Contact | null {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const reach = (a.len + a.wid + b.len + b.wid) / 2;
  if (dx * dx + dz * dz > reach * reach) return null;
  const ax = [-Math.sin(a.yaw), -Math.cos(a.yaw), Math.cos(a.yaw), -Math.sin(a.yaw)];
  const bx = [-Math.sin(b.yaw), -Math.cos(b.yaw), Math.cos(b.yaw), -Math.sin(b.yaw)];
  const axes = [ax[0], ax[1], ax[2], ax[3], bx[0], bx[1], bx[2], bx[3]];
  let best = Infinity,
    nx = 0,
    nz = 0;
  for (let i = 0; i < 8; i += 2) {
    const ux = axes[i],
      uz = axes[i + 1];
    const ra = (a.len / 2) * Math.abs(ax[0] * ux + ax[1] * uz) + (a.wid / 2) * Math.abs(ax[2] * ux + ax[3] * uz);
    const rb = (b.len / 2) * Math.abs(bx[0] * ux + bx[1] * uz) + (b.wid / 2) * Math.abs(bx[2] * ux + bx[3] * uz);
    const d = dx * ux + dz * uz;
    const o = ra + rb - Math.abs(d);
    if (o <= 0) return null;
    if (o < best) {
      best = o;
      const sg = d > 0 ? -1 : 1; // from B towards A
      nx = ux * sg;
      nz = uz * sg;
    }
  }
  // contact point: corners of one box inside the other (averaged), else the midpoint
  corners(a, VA);
  corners(b, VB);
  let cx = 0,
    cz = 0,
    n = 0;
  const tol = -0.03;
  for (let i = 0; i < 8; i += 2) {
    if (inside(b, VA[i], VA[i + 1]) > tol) {
      cx += VA[i];
      cz += VA[i + 1];
      n++;
    }
    if (inside(a, VB[i], VB[i + 1]) > tol) {
      cx += VB[i];
      cz += VB[i + 1];
      n++;
    }
  }
  if (n) {
    cx /= n;
    cz /= n;
  } else {
    // edge on edge: the deepest point of B along the normal, pulled half the depth back
    let bestD = -Infinity;
    for (let i = 0; i < 8; i += 2) {
      const dd = (VB[i] - b.x) * nx + (VB[i + 1] - b.z) * nz;
      if (dd > bestD) {
        bestD = dd;
        cx = VB[i];
        cz = VB[i + 1];
      }
    }
  }
  return { nx, nz, depth: best, cx, cz };
}

/**
 * Separate and exchange impulses at the contact. Returns the closing speed along the normal (m/s, 0 if they
 * were already separating) — use it for damage / sound.
 */
export function resolve(a: Body, b: Body, c: Contact, e = 0.2, mu = 0.35): number {
  const ia = a.m === Infinity ? 0 : 1 / a.m,
    ib = b.m === Infinity ? 0 : 1 / b.m;
  if (ia + ib === 0) return 0;
  // positional correction by inverse mass
  const k = (c.depth * 0.9) / (ia + ib);
  a.x += c.nx * k * ia;
  a.z += c.nz * k * ia;
  b.x -= c.nx * k * ib;
  b.z -= c.nz * k * ib;
  const Ia = ia ? 1 / inertia(a) : 0,
    Ib = ib ? 1 / inertia(b) : 0;
  const rax = c.cx - a.x,
    raz = c.cz - a.z,
    rbx = c.cx - b.x,
    rbz = c.cz - b.z;
  const pvx = a.vx + a.w * raz - (b.vx + b.w * rbz);
  const pvz = a.vz - a.w * rax - (b.vz - b.w * rbx);
  const vn = pvx * c.nx + pvz * c.nz;
  if (vn >= 0) return 0;
  const ran = raz * c.nx - rax * c.nz,
    rbn = rbz * c.nx - rbx * c.nz;
  const j = (-(1 + e) * vn) / (ia + ib + ran * ran * Ia + rbn * rbn * Ib);
  // friction along the contact tangent
  const tx = -c.nz,
    tz = c.nx;
  const vt = pvx * tx + pvz * tz;
  const rat = raz * tx - rax * tz,
    rbt = rbz * tx - rbx * tz;
  let jt = -vt / (ia + ib + rat * rat * Ia + rbt * rbt * Ib);
  jt = Math.max(-mu * j, Math.min(mu * j, jt));
  const Jx = c.nx * j + tx * jt,
    Jz = c.nz * j + tz * jt;
  a.vx += Jx * ia;
  a.vz += Jz * ia;
  a.w += (raz * Jx - rax * Jz) * Ia;
  b.vx -= Jx * ib;
  b.vz -= Jz * ib;
  b.w -= (rbz * Jx - rbx * Jz) * Ib;
  a.w = Math.max(-4, Math.min(4, a.w));
  b.w = Math.max(-4, Math.min(4, b.w));
  return -vn;
}
