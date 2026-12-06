// (flagfix) Flag cloth, near model: the few flags close to the camera are simulated as real cloth.
//
// - Position-based cloth (Verlet + distance constraints): structural, shear and bend springs, plus
//   long-range tethers to the hoist so a gale can't stretch it. Fixed 90 Hz substeps (frame-rate
//   independent; the frame time is clamped, a long stall such as a background tab just settles the cloth),
//   rendered interpolated between the last two substeps so 30 / 45 / 144 fps all look smooth.
// - Aerodynamics per triangle: pressure drag on the wind *relative to the cloth* (so a carried flag streams
//   behind its carrier and a still flag in still air hangs limp), a little skin friction, travelling
//   eddies whose phase is integrated in time (no frequency jumps), slow gusts (render/wind.ts).
// - Pinned along the hoist: pole flags hang from a free-turning halyard ring (the flag swings round the pole
//   to point downwind and never wraps through it), carried flags from the pole in the carrier's hand.
// - Collision with its own pole, the neighbouring poles of a flag row, the carrier's body (capsule) and the
//   ground.
// - LOD: everything else uses the vertex-shader model (render/flagCloth.ts). A flag switches to the
//   simulation when it comes close, starting from the shader's current pose, and its shader copy is hidden
//   through uFlagHide; it goes back only when it has left the view or is far away (no visible pop).
//
// Hooks: world/props.ts + world/yards.ts registerPoleFlag() / setFlagSimMaterial(), npc/rig.ts carriedFlag()
// for flags in someone's hand (tour guides; any future carried flag can use the same call), main.ts
// updateFlagSims() once a frame. Cost: ~0.1 ms per simulated flag per 60 Hz frame (measured in the browser),
// so at most 4 / 3 / 1 pole flags (high / medium / low tier) are simulated at once.
import * as THREE from "three";
import { quality } from "./quality";
import { flagClothCPU, flagOmega, flagPhase, flagUniforms, FLAG_HIDE_MAX, updateFlagUniforms, worldFlagPh, worldPhase } from "./flagCloth";
import { gustAt, noise1, sampleWind } from "./wind";

// ------------------------------------------------------------------ public registry
export type PoleFlagKind = "station" | "pennant";
export interface PoleFlagDef {
  kind: PoleFlagKind;
  /** pole axis x, z; y = hoist anchor (aExtra.y: middle of the hoist for both kinds) */
  x: number;
  y: number;
  z: number;
  /** prop yaw (rest pose only) */
  yaw: number;
  /** fly length, hoist height (m), hoist distance from the pole axis */
  L: number;
  H: number;
  u0: number;
  /** pole radius, pole top / base heights (world y) */
  poleR: number;
  top: number;
  base: number;
  /** atlas rect [u0, v0, u1, v1] for the texture (station flags) */
  rect?: number[];
}
const poleFlags: PoleFlagDef[] = [];
/** A flag on a pole (world props / yards). Same anchor as the shader copy's aExtra.xyz. */
export function registerPoleFlag(d: PoleFlagDef): void {
  poleFlags.push(d);
}
interface SimMat {
  mat: THREE.MeshLambertMaterial;
  src: THREE.MeshLambertMaterial | null;
}
const mats = new Map<PoleFlagKind, SimMat>();
/**
 * Material for the simulated flags of a kind (same look as the shader copy, unpatched, double sided).
 * `src`: the shader copy's material; its colour / emissive (night tweaks) are mirrored every frame.
 */
export function setFlagSimMaterial(kind: PoleFlagKind, mat: THREE.MeshLambertMaterial, src: THREE.MeshLambertMaterial | null = null): void {
  mat.side = THREE.DoubleSide;
  mats.set(kind, { mat, src });
}
/** Pennant texture: white with the blue middle stripe of the yard pennant (v across the hoist). */
export function pennantTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f6f6f6";
  g.fillRect(0, 0, 4, 64);
  g.fillStyle = "#1f4fa8";
  g.fillRect(0, 17, 4, 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Wave phase for carried flags (shader model in npc/rig.ts): the carrier walks, so never quite still. */
export const CARRIED_PHASE = flagPhase("carried", (S) => flagOmega(0.49, Math.max(S, 1.3)));

// carried flags reported this frame by the crowd renderer
interface Carried {
  key: number;
  m: THREE.Matrix4;
  cx: number;
  cy: number;
  cz: number;
  color: THREE.Color;
  seen: number;
}
const carried = new Map<number, Carried>();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
let frameNo = 0;
const lastHand = new Map<number, { x: number; z: number; t: number; vx: number; vz: number }>();
/**
 * A flag carried in someone's hand (npc/rig.ts, PART.Flag). `hand` = the hand frame (pole along -y, cloth
 * along +z) in `group`'s space, (cx, cy, cz) = the carrier's feet, `key` = a stable id per carrier.
 * Returns the value for the flag part's iParams.z: the wind the carrier feels (heading in whole degrees +
 * speed / 16), or -1 when the cloth is drawn simulated here instead.
 */
export function carriedFlag(group: THREE.Object3D, hand: THREE.Matrix4, cx: number, cy: number, cz: number, key: number, color: THREE.Color): number {
  _m.multiplyMatrices(group.matrixWorld, hand);
  let c = carried.get(key);
  if (!c) carried.set(key, (c = { key, m: new THREE.Matrix4(), cx, cy, cz, color: new THREE.Color(), seen: 0 }));
  c.m.copy(_m);
  _v.set(cx, cy, cz).applyMatrix4(group.matrixWorld);
  c.cx = _v.x;
  c.cy = _v.y;
  c.cz = _v.z;
  c.color.copy(color);
  c.seen = frameNo;
  // carrier velocity from its feet (smoothed): the flag streams behind a walking guide
  const now = performance.now() / 1000;
  let h = lastHand.get(key);
  if (!h) lastHand.set(key, (h = { x: c.cx, z: c.cz, t: now, vx: 0, vz: 0 }));
  const dt = now - h.t;
  if (dt > 0.2) {
    h.vx = h.vz = 0;
    h.x = c.cx;
    h.z = c.cz;
    h.t = now;
  } else if (dt > 1e-3) {
    const k = Math.min(1, dt / 0.25);
    h.vx += ((c.cx - h.x) / dt - h.vx) * k;
    h.vz += ((c.cz - h.z) / dt - h.vz) * k;
    h.x = c.cx;
    h.z = c.cz;
    h.t = now;
  }
  if (slotOf.has(key)) return -1;
  const w = sampleWind();
  const rx = w.dx * w.speed - h.vx,
    rz = w.dz * w.speed - h.vz;
  const s = Math.min(Math.hypot(rx, rz), 15);
  let deg = Math.round((Math.atan2(rz, rx) * 180) / Math.PI);
  if (deg < 0) deg += 360;
  return (deg % 360) + s / 16;
}

// ------------------------------------------------------------------ the cloth
export const H = 1 / 90; // fixed substep
/** constraint stiffness per iteration (tuned in the node test, scratch flags/node/clothtest.ts) */
export const CLOTH_TUNE = { shear: 0.3, bend: 0.15, iters: 4, aero: 1, tether: 1, omega: 1.5, damp: 0, budget: -1 };
const MAX_SUB = 7; // real time down to ~13 fps; below that the cloth runs slow rather than unstable
const RHO = 1.25; // air kg/m^3
const CD = 1.25; // pressure drag of a flat plate
const CT = 0.06; // skin friction
const G = 9.81;

interface Body {
  kind: "pole" | "carried";
  def?: PoleFlagDef;
  key?: number;
}

export class Cloth {
  // exported for tests
  readonly n: number;
  readonly p: Float32Array;
  readonly q: Float32Array;
  readonly f: Float32Array; // accumulated acceleration
  readonly inv: Float32Array; // 1 / mass (0 pinned)
  readonly cA: Uint16Array;
  readonly cB: Uint16Array;
  readonly cL: Float32Array;
  readonly cK: Float32Array;
  readonly cT: Uint8Array;
  readonly dp: Float32Array;
  readonly cnt: Uint8Array;
  readonly teth: Float32Array; // max distance to each hoist point
  /** hoist points every particle is tethered to: bottom, middle, top + its own row */
  readonly tj = new Int32Array(4);
  readonly tL: Float32Array; // tether rest length to the hoist point of the row
  readonly u: Float32Array;
  readonly v: Float32Array; // rest coordinates
  readonly mesh: THREE.Mesh;
  readonly geo: THREE.BufferGeometry;
  readonly pos: THREE.BufferAttribute;
  readonly nor: THREE.BufferAttribute;
  /** pins now / at the start of this frame (column 0, world) */
  readonly pin0: Float32Array;
  readonly pin1: Float32Array;
  /** halyard ring heading round the pole (pole flags) */
  theta = 0;
  acc = 0;
  t = 0;
  ph: number;
  /** extra poles to keep clear of (x, z, r, top) */
  poles: number[] = [];
  halyard: THREE.Mesh | null = null;

  constructor(
    readonly nu: number,
    readonly nv: number,
    L: number,
    Hh: number,
    u0: number,
    taper: number,
    areal: number,
    rect: number[] | null,
    mat: THREE.Material,
    readonly body: Body,
  ) {
    const n = (this.n = nu * nv);
    this.p = new Float32Array(n * 3);
    this.q = new Float32Array(n * 3);
    this.f = new Float32Array(n * 3);
    this.inv = new Float32Array(n);
    this.u = new Float32Array(n);
    this.v = new Float32Array(n);
    this.tL = new Float32Array(n);
    this.pin0 = new Float32Array(nv * 3);
    this.pin1 = new Float32Array(nv * 3);
    this.ph = Math.random();
    const mass = new Float32Array(n);
    const uv = new Float32Array(n * 2);
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = j * nu + i;
        const u = u0 + (i / (nu - 1)) * L;
        const hh = Hh * (1 - (taper * (u - u0)) / L);
        this.u[k] = u;
        this.v[k] = (j / (nv - 1) - 0.5) * hh;
        this.tL[k] = u - u0;
        const a = i / (nu - 1),
          b = j / (nv - 1);
        uv[k * 2] = rect ? rect[0] + a * (rect[2] - rect[0]) : a;
        uv[k * 2 + 1] = rect ? rect[1] + b * (rect[3] - rect[1]) : b;
      }
    // triangles (front = cross(du, dv)), per-vertex mass from area shares
    const idx: number[] = [];
    const area = (a: number, b: number, c: number) =>
      Math.abs((this.u[b] - this.u[a]) * (this.v[c] - this.v[a]) - (this.u[c] - this.u[a]) * (this.v[b] - this.v[a])) / 2;
    for (let j = 0; j < nv - 1; j++)
      for (let i = 0; i < nu - 1; i++) {
        const a = j * nu + i,
          b = a + 1,
          c = a + nu,
          d = c + 1;
        idx.push(a, b, d, a, d, c);
        for (const [x, y, z] of [
          [a, b, d],
          [a, d, c],
        ]) {
          const ar = (area(x, y, z) * areal) / 3;
          mass[x] += ar;
          mass[y] += ar;
          mass[z] += ar;
        }
      }
    for (let k = 0; k < n; k++) this.inv[k] = k % nu === 0 ? 0 : 1 / Math.max(mass[k], 1e-5);
    // constraints: structural, shear (woven cloth shears easily: that is how a flag droops), bend (skip one)
    const A: number[] = [],
      B: number[] = [],
      K: number[] = [],
      T: number[] = [];
    const add = (a: number, b: number, k: number, t: number) => {
      if (this.inv[a] + this.inv[b] > 0) {
        A.push(a);
        B.push(b);
        K.push(k);
        T.push(t);
      }
    };
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = j * nu + i;
        if (i + 1 < nu) add(k, k + 1, 1, 0);
        if (j + 1 < nv) add(k, k + nu, 1, 0);
        if (i + 1 < nu && j + 1 < nv) {
          add(k, k + nu + 1, CLOTH_TUNE.shear, 1);
          add(k + 1, k + nu, CLOTH_TUNE.shear, 1);
        }
        if (i + 2 < nu) add(k, k + 2, CLOTH_TUNE.bend, 2);
        if (j + 2 < nv) add(k, k + 2 * nu, CLOTH_TUNE.bend, 2);
      }
    this.cA = Uint16Array.from(A);
    this.cB = Uint16Array.from(B);
    this.cK = Float32Array.from(K);
    this.cT = Uint8Array.from(T);
    this.cL = new Float32Array(A.length);
    this.dp = new Float32Array(n * 3);
    this.cnt = new Uint8Array(n);
    this.tj[0] = 0;
    this.tj[1] = nv >> 1;
    this.tj[2] = nv - 1;
    this.teth = new Float32Array(n * nv);
    for (let k = 0; k < n; k++)
      for (let j = 0; j < nv; j++) {
        const r = j * nu;
        this.teth[k * nv + j] = 1.02 * Math.hypot(this.u[k] - this.u[r], this.v[k] - this.v[r]);
      }
    for (let c = 0; c < A.length; c++) this.cL[c] = Math.hypot(this.u[A[c]] - this.u[B[c]], this.v[A[c]] - this.v[B[c]]);

    const geo = (this.geo = new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.nor = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.nor.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", this.pos);
    geo.setAttribute("normal", this.nor);
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = "flag-sim";
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  /** Place every particle at the given world position function (no velocity). */
  reset(at: (k: number, out: THREE.Vector3) => void): void {
    for (let k = 0; k < this.n; k++) {
      at(k, _v);
      this.p[k * 3] = this.q[k * 3] = _v.x;
      this.p[k * 3 + 1] = this.q[k * 3 + 1] = _v.y;
      this.p[k * 3 + 2] = this.q[k * 3 + 2] = _v.z;
    }
    this.acc = 0;
  }
  /** Kill velocities (after a stall). */
  settle(): void {
    this.q.set(this.p);
  }

  /**
   * One fixed substep. pins: lerp(pin0, pin1, a). wind = mean wind vector, gust factor, eddy phase psi.
   */
  step(a: number, wx: number, wz: number, gust: number, psi: number, ground: number, cap: number[] | null, pole: number[] | null): void {
    const { p, q, f, inv, nu, nv, n } = this;
    // pins
    for (let j = 0; j < nv; j++) {
      const k = j * nu;
      for (let c = 0; c < 3; c++) p[k * 3 + c] = q[k * 3 + c] = this.pin0[j * 3 + c] + (this.pin1[j * 3 + c] - this.pin0[j * 3 + c]) * a;
    }
    f.fill(0);
    // aerodynamics, per triangle: pressure drag on the relative wind + a little skin friction
    const S = Math.hypot(wx, wz);
    const dx = S > 1e-4 ? wx / S : 1,
      dz = S > 1e-4 ? wz / S : 0;
    const Sg = S * gust;
    const ih = 1 / H;
    for (let j = 0; j < nv - 1; j++)
      for (let i = 0; i < nu - 1; i++) {
        const v0 = j * nu + i;
        for (let tri = 0; tri < 2; tri++) {
          const ia = v0,
            ib = tri ? v0 + nu + 1 : v0 + 1,
            ic = tri ? v0 + nu : v0 + nu + 1;
          const ax = p[ia * 3],
            ay = p[ia * 3 + 1],
            az = p[ia * 3 + 2];
          const e1x = p[ib * 3] - ax,
            e1y = p[ib * 3 + 1] - ay,
            e1z = p[ib * 3 + 2] - az;
          const e2x = p[ic * 3] - ax,
            e2y = p[ic * 3 + 1] - ay,
            e2z = p[ic * 3 + 2] - az;
          let nx = e1y * e2z - e1z * e2y,
            ny = e1z * e2x - e1x * e2z,
            nz = e1x * e2y - e1y * e2x;
          const n2 = Math.hypot(nx, ny, nz);
          if (n2 < 1e-9) continue;
          const A = n2 / 2;
          nx /= n2;
          ny /= n2;
          nz /= n2;
          // centre + its velocity
          const cx = ax + (e1x + e2x) / 3,
            cy = ay + (e1y + e2y) / 3,
            cz = az + (e1z + e2z) / 3;
          const a3 = ia * 3,
            b3 = ib * 3,
            c3 = ic * 3,
            k3 = ih / 3;
          const vx = (p[a3] - q[a3] + p[b3] - q[b3] + p[c3] - q[c3]) * k3;
          const vy = (p[a3 + 1] - q[a3 + 1] + p[b3 + 1] - q[b3 + 1] + p[c3 + 1] - q[c3 + 1]) * k3;
          const vz = (p[a3 + 2] - q[a3 + 2] + p[b3 + 2] - q[b3 + 2] + p[c3 + 2] - q[c3 + 2]) * k3;
          // eddies travelling downwind across the cloth (phase psi integrated by the caller)
          const xi = cx * dx + cz * dz,
            eta = cz * dx - cx * dz;
          const e = Sg * (0.16 * Math.sin(1.9 * xi - psi + this.ph * 6.28) + 0.08 * Math.sin(3.7 * xi + 1.3 * eta - 1.8 * psi));
          const eu = Sg * 0.06 * Math.sin(2.6 * xi - 1.2 * psi + this.ph * 3.1);
          const rx = Sg * dx - e * dz - vx,
            ry = eu - vy,
            rz = Sg * dz + e * dx - vz;
          const vn = rx * nx + ry * ny + rz * nz;
          // implicit-safe: a vertex gets F / 3; never change its relative velocity by more than 90% a substep
          const lim = 3 / (Math.max(inv[ia], inv[ib], inv[ic], 1e-6) * H);
          const kd = Math.min(0.5 * RHO * CD * CLOTH_TUNE.aero * A * Math.abs(vn), 0.9 * lim);
          const fn = kd * vn;
          const tx = rx - vn * nx,
            ty = ry - vn * ny,
            tz = rz - vn * nz;
          const kt = Math.min(0.5 * RHO * CT * A * Math.hypot(tx, ty, tz), 0.5 * lim);
          const Fx = (fn * nx + kt * tx) / 3,
            Fy = (fn * ny + kt * ty) / 3,
            Fz = (fn * nz + kt * tz) / 3;
          f[a3] += Fx;
          f[a3 + 1] += Fy;
          f[a3 + 2] += Fz;
          f[b3] += Fx;
          f[b3 + 1] += Fy;
          f[b3 + 2] += Fz;
          f[c3] += Fx;
          f[c3 + 1] += Fy;
          f[c3 + 2] += Fz;
        }
      }
    // Verlet (light damping)
    // light damping (internal friction); a little more in still air so a limp flag comes to rest
    const damp = CLOTH_TUNE.damp || 0.99 + 0.006 * Math.min(1, (S * S) / 4),
      h2 = H * H;
    for (let k = 0; k < n; k++) {
      const w = inv[k];
      if (w === 0) continue;
      const i3 = k * 3;
      for (let c = 0; c < 3; c++) {
        const x = p[i3 + c];
        const acc = f[i3 + c] * w - (c === 1 ? G : 0);
        p[i3 + c] = x + (x - q[i3 + c]) * damp + acc * h2;
        q[i3 + c] = x;
      }
    }
    // constraints (Jacobi: every spring sees the same positions, corrections averaged per particle. Order
    // independent and momentum conserving; a Gauss-Seidel sweep left a bias that made a limp flag creep round
    // its pole for ever). Cloth resists stretching hard and buckles under compression: shear springs only pull.
    const { cA, cB, cL, cK, cT, dp, cnt } = this;
    for (let it = 0; it < CLOTH_TUNE.iters; it++) {
      dp.fill(0);
      cnt.fill(0);
      for (let c = 0; c < cA.length; c++) {
        const a = cA[c],
          b = cB[c],
          ia = a * 3,
          ib = b * 3;
        const wa = inv[a],
          wb = inv[b];
        const ex = p[ib] - p[ia],
          ey = p[ib + 1] - p[ia + 1],
          ez = p[ib + 2] - p[ia + 2];
        const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (d < 1e-7) continue;
        const dl = d - cL[c];
        if (dl < 0 && cT[c] === 1) continue;
        const s = (cK[c] * dl) / (d * (wa + wb));
        dp[ia] += ex * s * wa;
        dp[ia + 1] += ey * s * wa;
        dp[ia + 2] += ez * s * wa;
        dp[ib] -= ex * s * wb;
        dp[ib + 1] -= ey * s * wb;
        dp[ib + 2] -= ez * s * wb;
        cnt[a]++;
        cnt[b]++;
      }
      const om = CLOTH_TUNE.omega;
      for (let k = 0; k < n; k++) {
        if (!cnt[k] || inv[k] === 0) continue;
        const sc = om / cnt[k],
          i3 = k * 3;
        p[i3] += dp[i3] * sc;
        p[i3 + 1] += dp[i3 + 1] * sc;
        p[i3 + 2] += dp[i3 + 2] * sc;
      }
    }
    // tethers (no stretch past 2% of the rest distance from the hoist) + collisions
    for (let k = 0; k < n; k++) {
      if (inv[k] === 0) continue;
      const i3 = k * 3;
      let ex = 0,
        ey = 0,
        ez = 0;
      // long-range tethers to every hoist point (rest distance in the cloth + 2%): a gale can't stretch it
      const own = (k - (k % nu)) / nu,
        tj = this.tj;
      tj[3] = own;
      if (CLOTH_TUNE.tether)
        for (let t = 0; t < 4; t++) {
          const j = tj[t],
            r = j * nu * 3;
          ex = p[i3] - p[r];
          ey = p[i3 + 1] - p[r + 1];
          ez = p[i3 + 2] - p[r + 2];
          const d = Math.sqrt(ex * ex + ey * ey + ez * ez),
            mx = this.teth[k * nv + j];
          if (d > mx) {
            const s = mx / d;
            p[i3] = p[r] + ex * s;
            p[i3 + 1] = p[r + 1] + ey * s;
            p[i3 + 2] = p[r + 2] + ez * s;
          }
        }
      if (p[i3 + 1] < ground) p[i3 + 1] = ground;
      if (pole)
        for (let o = 0; o < pole.length; o += 4) {
          if (p[i3 + 1] > pole[o + 3]) continue;
          ex = p[i3] - pole[o];
          ez = p[i3 + 2] - pole[o + 1];
          const dd = Math.hypot(ex, ez),
            rr = pole[o + 2];
          if (dd < rr) {
            const s = dd > 1e-5 ? rr / dd : 0;
            p[i3] = pole[o] + (s ? ex * s : rr);
            p[i3 + 2] = pole[o + 1] + (s ? ez * s : 0);
          }
        }
      if (cap) {
        // carrier: vertical capsule (x, z, y0, y1, r)
        const y = Math.min(Math.max(p[i3 + 1], cap[2]), cap[3]);
        ex = p[i3] - cap[0];
        ey = p[i3 + 1] - y;
        ez = p[i3 + 2] - cap[1];
        const dd = Math.hypot(ex, ey, ez);
        if (dd < cap[4] && dd > 1e-5) {
          const s = cap[4] / dd;
          p[i3] = cap[0] + ex * s;
          p[i3 + 1] = y + ey * s;
          p[i3 + 2] = cap[1] + ez * s;
        }
      }
    }
  }

  /** Write interpolated positions (a = remainder / H) and grid normals into the mesh. */
  draw(a: number): void {
    const { p, q, nu, nv } = this;
    const P = this.pos.array as Float32Array,
      N = this.nor.array as Float32Array;
    // q is the previous substep, p the current: show between them
    for (let i = 0; i < P.length; i++) P[i] = q[i] + (p[i] - q[i]) * a;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = j * nu + i;
        const r = j * nu + Math.min(i + 1, nu - 1),
          l = j * nu + Math.max(i - 1, 0);
        const t = Math.min(j + 1, nv - 1) * nu + i,
          b = Math.max(j - 1, 0) * nu + i;
        const ux = P[r * 3] - P[l * 3],
          uy = P[r * 3 + 1] - P[l * 3 + 1],
          uz = P[r * 3 + 2] - P[l * 3 + 2];
        const vx = P[t * 3] - P[b * 3],
          vy = P[t * 3 + 1] - P[b * 3 + 1],
          vz = P[t * 3 + 2] - P[b * 3 + 2];
        let nx = uy * vz - uz * vy,
          ny = uz * vx - ux * vz,
          nz = ux * vy - uy * vx;
        const l2 = Math.hypot(nx, ny, nz) || 1;
        nx /= l2;
        ny /= l2;
        nz /= l2;
        N[k * 3] = nx;
        N[k * 3 + 1] = ny;
        N[k * 3 + 2] = nz;
      }
    this.pos.needsUpdate = true;
    this.nor.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ manager
export const flagSimGroup = new THREE.Group();
flagSimGroup.name = "flag-sims";

interface Slot {
  cloth: Cloth;
  key: number;
  hide: number;
  lastSeen: number;
}
const slots: Slot[] = [];
/** key -> slot (pole flags: index in poleFlags; carried: 1e6 + carrier key) */
const slotOf = new Map<number, Slot>();
const CARRIED_KEY = 1e6;
let psi = 0;
let lastReal = -1;
let rankT = 0;
const _cam = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _neighbours = new Map<PoleFlagDef, number[]>();
const _halyardGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 4, 1, true);
const _halyardMat = new THREE.MeshLambertMaterial({ color: 0x9aa0a6 });

/** Budget per graphics tier: [pole flags, carried flags, enter distance (m)] */
function budget(): [number, number, number] {
  if (CLOTH_TUNE.budget >= 0) return [CLOTH_TUNE.budget, Math.min(2, CLOTH_TUNE.budget), 60]; // debug / perf tests
  const t = quality.tier;
  return t === "high" ? [4, 2, 40] : t === "medium" ? [3, 1, 30] : [1, 1, 20];
}

function newPoleCloth(d: PoleFlagDef): Cloth | null {
  const sm = mats.get(d.kind);
  if (!sm) return null;
  const c =
    d.kind === "station"
      ? new Cloth(12, 8, d.L, d.H, d.u0, 0, 0.17, d.rect ?? null, sm.mat, { kind: "pole", def: d })
      : new Cloth(17, 4, d.L, d.H, d.u0, 0.9, 0.12, null, sm.mat, { kind: "pole", def: d });
  // ring heading: from the shader pose (downwind)
  const W = flagUniforms.uFlagWind.value;
  c.theta = Math.atan2(W.y, W.x);
  c.ph = worldFlagPh(d.x, d.z);
  // keep clear of the other poles of the row
  let nb = _neighbours.get(d);
  if (!nb) {
    nb = [d.x, d.z, d.poleR + 0.01, d.top];
    for (const o of poleFlags) if (o !== d && Math.hypot(o.x - d.x, o.z - d.z) < d.L + 0.5) nb.push(o.x, o.z, o.poleR + 0.02, o.top);
    _neighbours.set(d, nb);
  }
  c.poles = nb;
  // halyard: a thin line from the pole top past the hoist down to a cleat at chest height
  c.halyard = new THREE.Mesh(_halyardGeo, _halyardMat);
  c.halyard.name = "flag-halyard";
  c.halyard.matrixAutoUpdate = false;
  return c;
}
function polePins(c: Cloth, d: PoleFlagDef, out: Float32Array): void {
  const r = d.poleR + 0.015; // the halyard runs just outside the pole
  const ox = Math.cos(c.theta) * r,
    oz = Math.sin(c.theta) * r;
  for (let j = 0; j < c.nv; j++) {
    out[j * 3] = d.x + ox;
    out[j * 3 + 1] = d.y + c.v[j * c.nu];
    out[j * 3 + 2] = d.z + oz;
  }
}
const CARRIED_V0 = -0.96,
  CARRIED_V1 = -1.28; // hoist span on the guide's pole (hand frame y; npc/rig.ts flagGeo)
function carriedPins(c: Cloth, m: THREE.Matrix4, out: Float32Array): void {
  for (let j = 0; j < c.nv; j++) {
    _v.set(0, CARRIED_V0 + (CARRIED_V1 - CARRIED_V0) * (j / (c.nv - 1)), 0.01).applyMatrix4(m);
    out[j * 3] = _v.x;
    out[j * 3 + 1] = _v.y;
    out[j * 3 + 2] = _v.z;
  }
}

function release(s: Slot): void {
  flagSimGroup.remove(s.cloth.mesh);
  if (s.cloth.halyard) flagSimGroup.remove(s.cloth.halyard);
  s.cloth.geo.dispose();
  if (s.cloth.body.kind === "carried") (s.cloth.mesh.material as THREE.Material).dispose();
  slots.splice(slots.indexOf(s), 1);
  slotOf.delete(s.key);
}

function inView(x: number, y: number, z: number, cam: THREE.Camera): boolean {
  _v.set(x - _cam.x, y - _cam.y, z - _cam.z);
  const d = _v.length();
  if (d < 6) return true;
  return _v.dot(_fwd) / d > Math.cos(((cam as THREE.PerspectiveCamera).fov ?? 70) * 0.0175 * 0.9);
}

/**
 * Once a frame (main.ts). `outdoors` false (inside a venue): no simulation, every flag back to the shader.
 */
export function updateFlagSims(dt: number, cam: THREE.Camera, outdoors: boolean): void {
  const t0 = performance.now();
  updateFlagSimsInner(dt, cam, outdoors);
  simMs += (performance.now() - t0 - simMs) * 0.05;
}
let simMs = 0;
function updateFlagSimsInner(dt: number, cam: THREE.Camera, outdoors: boolean): void {
  frameNo++;
  updateFlagUniforms();
  const now = performance.now() / 1000;
  const real = lastReal < 0 ? 0 : now - lastReal;
  lastReal = now;
  const stalled = real > 0.25; // background tab, hitch: settle instead of integrating a huge step
  dt = Math.min(Math.max(dt, 0), 0.1);
  cam.getWorldPosition(_cam);
  cam.getWorldDirection(_fwd);
  const [maxPole, maxCarried, enter] = budget();
  // mirror the night look of the shader copies
  for (const sm of mats.values())
    if (sm.src) {
      sm.mat.color.copy(sm.src.color);
      sm.mat.emissiveIntensity = sm.src.emissiveIntensity;
    }

  // ---- choose (a few times a second): nearest in view, keep what is already running (hysteresis)
  rankT -= dt;
  if (rankT <= 0 || !outdoors) {
    rankT = 0.25;
    const want: [number, number][] = [];
    if (outdoors)
      for (let i = 0; i < poleFlags.length; i++) {
        const d = poleFlags[i];
        const dist = Math.hypot(d.x - _cam.x, d.y - _cam.y, d.z - _cam.z);
        const held = slotOf.has(i);
        const vis = inView(d.x, d.y, d.z, cam);
        if (dist > (held ? enter * 1.4 : enter)) continue;
        if (!vis && !held) continue;
        want.push([i, dist * (vis ? 1 : 3)]);
      }
    want.sort((a, b) => a[1] - b[1]);
    const keep = new Set(want.slice(0, maxPole).map((w) => w[0]));
    for (const s of [...slots]) if (s.key < CARRIED_KEY && !keep.has(s.key)) release(s);
    for (const i of keep) {
      if (slotOf.has(i)) continue;
      const d = poleFlags[i];
      const c = newPoleCloth(d);
      if (!c) continue;
      // start from the shader's pose: no pop
      const Ph = worldPhase(d.L).value;
      const ph = worldFlagPh(d.x, d.z);
      c.reset((k, out) => {
        flagClothCPU(c.u[k], c.v[k], d.L, ph, Ph, out);
        out.x += d.x;
        out.y += d.y;
        out.z += d.z;
      });
      polePins(c, d, c.pin1);
      const s: Slot = { cloth: c, key: i, hide: -1, lastSeen: frameNo };
      slots.push(s);
      slotOf.set(i, s);
      flagSimGroup.add(c.mesh);
      if (c.halyard) flagSimGroup.add(c.halyard);
    }
    // carried flags (forget carriers not drawn for a while)
    for (const [k, c] of carried)
      if (c.seen < frameNo - 600) {
        carried.delete(k);
        lastHand.delete(k);
      }
    const cw: [number, number][] = [];
    if (outdoors)
      for (const c of carried.values()) {
        if (c.seen < frameNo - 2) continue;
        const dist = Math.hypot(c.cx - _cam.x, c.cz - _cam.z);
        if (dist < enter * 0.6 && (slotOf.has(CARRIED_KEY + c.key) || inView(c.cx, c.cy + 2, c.cz, cam))) cw.push([c.key, dist]);
      }
    cw.sort((a, b) => a[1] - b[1]);
    const keepC = new Set(cw.slice(0, maxCarried).map((w) => CARRIED_KEY + w[0]));
    for (const s of [...slots]) if (s.key >= CARRIED_KEY && !keepC.has(s.key)) release(s);
    for (const key of keepC) {
      if (slotOf.has(key)) continue;
      const cr = carried.get(key - CARRIED_KEY)!;
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
      // same dyed-fabric grade as the crowd shader (npc/rig.ts)
      const l = cr.color.r * 0.299 + cr.color.g * 0.587 + cr.color.b * 0.114;
      mat.color.setRGB((l + (cr.color.r - l) * 0.9) * 0.96, (l + (cr.color.g - l) * 0.9) * 0.96, (l + (cr.color.b - l) * 0.9) * 0.96);
      const c = new Cloth(8, 5, 0.48, 0.32, 0.01, 0, 0.15, null, mat as unknown as THREE.MeshLambertMaterial, { kind: "carried", key: cr.key });
      c.ph = (cr.key * 7.31) % 1;
      carriedPins(c, cr.m, c.pin1);
      // start hanging down from the hoist (it settles within a few frames, flags this small barely show it)
      const fly = new THREE.Vector3(0, 0, 1).transformDirection(cr.m);
      c.reset((k, out) => {
        const j = Math.floor(k / c.nu),
          r = c.tL[k] * 0.7;
        out.set(c.pin1[j * 3] + fly.x * r, c.pin1[j * 3 + 1] - r, c.pin1[j * 3 + 2] + fly.z * r);
      });
      const s: Slot = { cloth: c, key, hide: -1, lastSeen: frameNo };
      slots.push(s);
      slotOf.set(key, s);
      flagSimGroup.add(c.mesh);
    }
    // hide the shader copies of the simulated pole flags
    const hide = flagUniforms.uFlagHide.value;
    let h = 0;
    for (const s of slots)
      if (s.key < CARRIED_KEY && h < FLAG_HIDE_MAX) {
        const d = poleFlags[s.key];
        hide[h++].set(d.x, d.y, d.z, 1);
      }
    for (; h < FLAG_HIDE_MAX; h++) hide[h].w = 0;
  }
  if (!slots.length) return;

  // ---- simulate
  const w = sampleWind();
  // eddy phase: integrated (speeds up and slows down smoothly with the wind)
  const steps0 = dt;
  psi = (psi + steps0 * (0.6 + 1.6 * w.speed)) % (Math.PI * 2000);
  for (const s of [...slots]) {
    const c = s.cloth;
    let ground = -1e9,
      cap: number[] | null = null,
      pole: number[] | null = null;
    // pins for the end of this frame
    c.pin0.set(c.pin1);
    if (c.body.kind === "pole") {
      const d = c.body.def!;
      pole = c.poles;
      ground = d.base + 0.05;
      // free-turning halyard ring: follows the cloth's own heading, a little bearing friction
      const k1 = 1 + 3 * c.nu; // second column, middle-ish row
      const want = Math.atan2(c.p[k1 * 3 + 2] - d.z, c.p[k1 * 3] - d.x);
      let da = want - c.theta;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      // the ring only turns when the cloth pulls on it (wind): a limp flag must not drag it round and round
      const pull = Math.min(1, (w.speed * w.speed) / 4);
      c.theta += Math.max(-4 * dt, Math.min(4 * dt, da * Math.min(1, dt * 6) * pull));
      polePins(c, d, c.pin1);
    } else {
      const cr = carried.get(s.key - CARRIED_KEY);
      if (!cr || cr.seen < frameNo - 2) {
        release(s);
        continue;
      }
      carriedPins(c, cr.m, c.pin1);
      // pole in the hand: points (0, 0.1..-1.3, 0) of the hand frame; keep the cloth on its side of it
      _v.set(0, -0.6, 0).applyMatrix4(cr.m);
      pole = [_v.x, _v.z, 0.02, _v.y + 0.75];
      cap = [cr.cx, cr.cz, cr.cy + 0.3, cr.cy + 1.55, 0.3];
      ground = cr.cy + 0.03;
      // a fast teleport / respawn: start over at the new place
      const jump = Math.hypot(c.pin1[0] - c.pin0[0], c.pin1[2] - c.pin0[2]);
      if (jump > 3) {
        for (let k = 0; k < c.n; k++) {
          const j = Math.floor(k / c.nu);
          for (let a = 0; a < 3; a++) c.p[k * 3 + a] += c.pin1[j * 3 + a] - c.pin0[j * 3 + a];
        }
        c.settle();
        c.pin0.set(c.pin1);
      }
    }
    if (stalled) {
      c.settle();
      c.pin0.set(c.pin1);
      c.acc = 0;
    }
    c.acc += dt;
    let nsub = Math.floor(c.acc / H);
    if (nsub > MAX_SUB) {
      nsub = MAX_SUB;
      c.acc = H * 0.999;
    } else c.acc -= nsub * H;
    for (let i = 0; i < nsub; i++) {
      c.t += H;
      const gust = gustAt(now - (nsub - 1 - i) * H, c.ph, w.gusty);
      // a breath of air even when "still" (slow, mostly under 0.3 m/s): limp flags sway a little, never vibrate
      const b = 0.35 * noise1(now * 0.05 + c.ph * 31) ** 2;
      const ba = noise1(now * 0.03 + c.ph * 11) * 6.28;
      c.step(nsub > 0 ? (i + 1) / nsub : 1, w.dx * w.speed + Math.cos(ba) * b, w.dz * w.speed + Math.sin(ba) * b, gust, psi, ground, cap, pole);
    }
    c.draw(Math.min(1, c.acc / H));
    if (c.halyard && c.body.kind === "pole") {
      const d = c.body.def!;
      const hx = d.x + Math.cos(c.theta) * (d.poleR + 0.01),
        hz = d.z + Math.sin(c.theta) * (d.poleR + 0.01);
      const y0 = d.base + 1.3,
        y1 = d.top - 0.05;
      c.halyard.matrix.makeScale(1, y1 - y0, 1).setPosition(hx, (y0 + y1) / 2, hz);
      c.halyard.matrixWorldNeedsUpdate = true;
    }
  }
}

/** Debug / tests: what is simulated right now. */
export function flagSimStats(): { pole: number; carried: number; registered: number; carriers: number; ms: number } {
  let pole = 0;
  for (const s of slots) if (s.key < CARRIED_KEY) pole++;
  return { pole, carried: slots.length - pole, registered: poleFlags.length, carriers: carried.size, ms: +simMs.toFixed(3) };
}
if (typeof window !== "undefined" && (import.meta.env?.DEV || location.search.includes("debug"))) {
  (window as unknown as Record<string, unknown>).__leviFlags = { stats: flagSimStats, group: flagSimGroup, tune: CLOTH_TUNE };
}
