/**
 * Reindeer crash physics: a ~120 kg rigid body (torso box + neck / head, legs as knee contacts) that
 * tumbles over the terrain and over the car that hit it. Used by src/npc/reindeer.ts.
 *
 *  - impulse(): the bumper strike. A proper rigid-body impulse at bumper height with both masses
 *    (car mass finite), so a low strike sweeps the legs and the body rotates back onto the bonnet.
 *  - step(): 240 Hz sub-steps; gravity, contact impulses (restitution + Coulomb friction) against the
 *    snow and against the moving car (a kinematic profile: bumper face, bonnet, windscreen, roof), a
 *    little air drag. Impulses the car takes from the deer are summed in carJx / carJz (the caller
 *    turns them into the car's velocity change).
 * The body owns its position (centre of mass) and orientation; the renderer poses the deer model on it.
 */
import * as THREE from "three";

/** A vehicle the deer can land on: a moving heightfield in its own frame. */
export interface CarProxy {
  x: number;
  /** ground height under the car */
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  len: number;
  wid: number;
  /** top profile: (a, h) pairs, a = metres forward of the centre (front first), h = height above the ground */
  prof: readonly number[];
}

export interface TumbleGround {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  collide(pos: THREE.Vector3, radius: number): boolean;
}

/** Car top profiles (front to rear). */
export function carProfile(kind: string, len: number): number[] {
  const f = len / 2,
    r = -len / 2;
  switch (kind) {
    case "snowmobile":
      // nose cone, hood, windshield, seat (the rider is gone by then or ducks)
      return [f, 0.45, f - 0.5, 0.7, f - 0.95, 1.05, f - 1.1, 0.85, r + 0.3, 0.85, r, 0.6];
    case "kicksled":
      return [f, 0.25, r, 0.25];
    case "van":
    case "police":
      return [f, 0.95, f - 0.45, 1.1, f - 1.1, 1.95, r + 0.2, 1.95, r, 1.6];
    case "pickup":
      return [f, 1.0, f - 1.2, 1.1, f - 1.9, 1.8, f - 3.0, 1.8, f - 3.1, 1.05, r, 1.05];
    default:
      // estate / saloon: bumper face to 0.8, bonnet, raked windscreen, roof, tailgate
      return [f, 0.8, f - 1.05, 0.95, f - 1.85, 1.45, r + 0.45, 1.45, r, 1.0];
  }
}

const G = 9.81;
const SUB = 1 / 240;
/** body-frame contact points (m, unscaled, origin = centre of mass, deer faces -z) */
const PTS: number[] = [
  // rounded torso: shoulders / haunches (narrow back ridge so it ends up on its side, not its back)
  -0.26, -0.18, -0.7, 0.26, -0.18, -0.7, -0.26, -0.18, 0.72, 0.26, -0.18, 0.72, -0.2, 0.24, -0.65, 0.2, 0.24, -0.65, -0.2, 0.24, 0.68, 0.2, 0.24, 0.68, -0.3,
  0.02, 0, 0.3, 0.02, 0, 0, 0.32, 0, 0, -0.3, 0,
  // neck and head, antler crown
  0, 0.35, -1.05, 0, 0.75, -0.9,
  // knees (lower legs fold when it lands on them)
  -0.17, -0.55, -0.45, 0.17, -0.55, -0.45, -0.17, -0.55, 0.5, 0.17, -0.55, 0.5,
];
const NP = PTS.length / 3;
export const COM_H = 1.0; // centre of mass above the hooves when standing (unscaled)

const _r = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _vp = new THREE.Vector3();
const _t = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _m3 = new THREE.Matrix3();
const _R = new THREE.Matrix3();
const _Rt = new THREE.Matrix3();
const _q = new THREE.Quaternion();
const _col = new THREE.Vector3();
const _M4 = new THREE.Matrix4();

export class DeerBody {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly q = new THREE.Quaternion();
  /** angular velocity, world frame (rad/s) */
  readonly w = new THREE.Vector3();
  readonly m: number;
  private iB: THREE.Vector3; // body-frame inverse inertia (diagonal)
  private iW = new THREE.Matrix3();
  /** impulse the car took from the deer since last read (N s, world) */
  carJx = 0;
  carJz = 0;
  /** hardest contact speeds this step (m/s): snow, car bonnet, car windscreen / roof */
  hitGround = 0;
  hitCar = 0;
  hitGlass = 0;
  /** touching something this step */
  grounded = false;
  onCar = false;
  /** seconds below the rest thresholds */
  restT = 0;
  car: CarProxy | null = null;

  constructor(readonly s: number) {
    this.m = 120 * s * s * s;
    // box 0.55 x 0.65 x 1.5 m plus neck / legs (x1.25), scales with s^5
    const k = (this.m / 12) * 1.25 * s * s;
    this.iB = new THREE.Vector3(1 / (k * (0.42 + 2.25)), 1 / (k * (0.3 + 2.25)), 1 / (k * (0.3 + 0.42)));
  }

  /** Inverse world inertia for the current orientation. */
  private inertia(): void {
    _R.setFromMatrix4(_M4.makeRotationFromQuaternion(this.q));
    _Rt.copy(_R).transpose();
    _m3.set(this.iB.x, 0, 0, 0, this.iB.y, 0, 0, 0, this.iB.z);
    this.iW.multiplyMatrices(_R, _m3).multiply(_Rt);
  }

  /** world-space lever arm of contact point i into out */
  private arm(i: number, out: THREE.Vector3): THREE.Vector3 {
    return out
      .set(PTS[i * 3], PTS[i * 3 + 1], PTS[i * 3 + 2])
      .multiplyScalar(this.s)
      .applyQuaternion(this.q);
  }

  /** Effective inverse mass along n at lever r. */
  private kOf(r: THREE.Vector3, n: THREE.Vector3): number {
    _a.crossVectors(r, n).applyMatrix3(this.iW);
    _b.crossVectors(_a, r);
    return 1 / this.m + n.dot(_b);
  }

  /** Apply impulse j (world) at lever r. */
  applyImpulse(j: THREE.Vector3, r: THREE.Vector3): void {
    this.vel.addScaledVector(j, 1 / this.m);
    _a.crossVectors(r, j).applyMatrix3(this.iW);
    this.w.add(_a);
  }

  /**
   * The bumper strike: closing along unit (ux, uz) at `rel` m/s (car minus deer at the contact), contact
   * at height `hb` above the ground on the side facing the car. carMass finite: returns the impulse (N s)
   * so the caller can slow the car by J / carMass.
   */
  impulse(ux: number, uz: number, rel: number, hb: number, carMass: number, ground: number, e = 0.15): number {
    this.inertia();
    _n.set(ux, 0, uz);
    // contact point: the near surface of the torso / legs at bumper height
    _r.set(-ux * 0.3 * this.s, ground + hb - this.pos.y, -uz * 0.3 * this.s);
    const k = this.kOf(_r, _n) + 1 / carMass;
    const J = ((1 + e) * Math.max(0, rel)) / k;
    _p.copy(_n).multiplyScalar(J);
    this.applyImpulse(_p, _r);
    return J;
  }

  /** Advance by dt (sub-stepped). */
  step(dt: number, gnd: TumbleGround): void {
    this.hitGround = this.hitCar = this.hitGlass = 0;
    this.grounded = this.onCar = false;
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) {
      const h = Math.min(SUB, left);
      left -= h;
      this.sub(h, gnd);
    }
    // settle detection
    const slow = this.vel.length() < 0.3 && this.w.length() < 0.5 && this.grounded;
    this.restT = slow ? this.restT + dt : 0;
  }

  private sub(h: number, gnd: TumbleGround): void {
    this.vel.y -= G * h;
    // air drag on a ~0.9 m^2 animal (small), plus a little angular damping (limbs flailing)
    const v = this.vel.length();
    if (v > 0.1) this.vel.multiplyScalar(Math.max(0, 1 - ((0.5 * 1.2 * 0.9 * 1.0 * v) / this.m) * h));
    this.w.multiplyScalar(Math.exp(-0.25 * h));
    this.inertia();
    let push = 0,
      pnx = 0,
      pny = 0,
      pnz = 0;
    const car = this.car;
    const cfx = car ? -Math.sin(car.yaw) : 0,
      cfz = car ? -Math.cos(car.yaw) : 0;
    for (let it = 0; it < 2; it++) {
      for (let i = 0; i < NP; i++) {
        this.arm(i, _r);
        _p.copy(this.pos).add(_r);
        // ---- snow
        const gy = gnd.heightAt(_p.x, _p.z);
        const depth = gy - _p.y;
        if (depth > 0) {
          gnd.normalAt(_p.x, _p.z, _n);
          if (!(_n.y > 0.2)) _n.set(0, 1, 0);
          this.contact(_r, _n, 0, 0, 0, 0.08, 0.55, 0);
          if (it === 0 && depth > push) {
            push = depth;
            pnx = _n.x;
            pny = _n.y;
            pnz = _n.z;
          }
          this.grounded = true;
        }
        // ---- the car (kinematic)
        if (car) {
          const dx = _p.x - car.x,
            dz = _p.z - car.z;
          const a = dx * cfx + dz * cfz;
          const sd = dx * -cfz + dz * cfx;
          const y = _p.y - car.y;
          const hw = car.wid / 2;
          if (Math.abs(sd) < hw && a < car.len / 2 && a > -car.len / 2 && y > 0.12) {
            const [top, slope, glass] = profileAt(car.prof, a);
            if (y < top) {
              const dUp = top - y,
                dF = car.len / 2 - a,
                dS = hw - Math.abs(sd);
              let kind = 0;
              if (dF < dUp && dF < dS) {
                _n.set(cfx, 0, cfz);
              } else if (dS * 1.6 < dUp) {
                const sg = Math.sign(sd) || 1;
                _n.set(-cfz * sg, 0, cfx * sg);
              } else {
                // surface normal of the profile: up, tilted forward on a rising (windscreen) slope
                _n.set(cfx * slope, 1, cfz * slope).normalize();
                kind = glass ? 2 : 1;
              }
              // soft body on crumpling sheet metal / breaking laminated glass: no bounce, lots of grab
              const vn = this.contact(_r, _n, car.vx, 0, car.vz, 0, kind === 2 ? 0.8 : 0.45, 1);
              if (kind === 2) this.hitGlass = Math.max(this.hitGlass, vn);
              else this.hitCar = Math.max(this.hitCar, vn);
              this.onCar = true;
              if (it === 0) {
                const d = Math.min(dUp, dF, dS);
                if (d > 0.002) this.pos.addScaledVector(_n, Math.min(d, 0.05) * 0.5);
              }
            }
          }
        }
      }
    }
    // a soft body wrapping over a crumpling bonnet / sagging screen doesn't get ramped skywards like a rigid box
    if (car && this.onCar && this.vel.y > 4) this.vel.y = 4;
    if (push > 0) {
      // positional correction out of the snow (Baumgarte-style, no energy added)
      this.pos.x += pnx * push * 0.6;
      this.pos.y += pny * push * 0.6;
      this.pos.z += pnz * push * 0.6;
    }
    this.pos.addScaledVector(this.vel, h);
    // buildings: slide along the wall, lose the normal part
    _col.set(this.pos.x, 0, this.pos.z);
    if (gnd.collide(_col, 0.5 * this.s)) {
      const nx = _col.x - this.pos.x,
        nz = _col.z - this.pos.z;
      const nl = Math.hypot(nx, nz);
      if (nl > 1e-5 && Number.isFinite(nl)) {
        const vn = (this.vel.x * nx + this.vel.z * nz) / nl;
        if (vn < 0) {
          this.vel.x -= (1.2 * vn * nx) / nl;
          this.vel.z -= (1.2 * vn * nz) / nl;
          this.hitGround = Math.max(this.hitGround, -vn);
        }
        this.pos.x = _col.x;
        this.pos.z = _col.z;
      }
    }
    // orientation
    _q.set(this.w.x * h * 0.5, this.w.y * h * 0.5, this.w.z * h * 0.5, 0).multiply(this.q);
    this.q.set(this.q.x + _q.x, this.q.y + _q.y, this.q.z + _q.z, this.q.w + _q.w).normalize();
    if (!Number.isFinite(this.pos.x + this.pos.y + this.pos.z + this.q.w)) {
      this.pos.set(0, 0, 0);
      this.vel.set(0, 0, 0);
      this.w.set(0, 0, 0);
      this.q.identity();
    }
  }

  /**
   * One contact impulse at lever r with normal n against a surface moving at (sx, sy, sz).
   * Returns the closing speed (m/s) it removed (0 when separating).
   */
  private contact(r: THREE.Vector3, n: THREE.Vector3, sx: number, sy: number, sz: number, e: number, mu: number, car: number): number {
    _vp.crossVectors(this.w, r).add(this.vel);
    _vp.x -= sx;
    _vp.y -= sy;
    _vp.z -= sz;
    const vn = _vp.dot(n);
    if (vn >= 0) return 0;
    const jn = (-(1 + (vn < -1.5 ? e : 0)) * vn) / this.kOf(r, n);
    _t.copy(n).multiplyScalar(jn);
    // friction (Coulomb, capped at what stops the sliding)
    _vp.addScaledVector(n, -vn);
    const vt = _vp.length();
    if (vt > 1e-4) {
      _vp.multiplyScalar(1 / vt);
      const kt = this.kOf(r, _vp);
      const jt = Math.min(vt / kt, mu * jn);
      _t.addScaledVector(_vp, -jt);
    }
    this.applyImpulse(_t, r);
    if (car) {
      this.carJx -= _t.x;
      this.carJz -= _t.z;
    }
    return -vn;
  }

  /** Body up vector y (1 upright, 0 on its side, -1 on its back). */
  upY(): number {
    return _a.set(0, 1, 0).applyQuaternion(this.q).y;
  }
}

/** Profile height, slope (dh/da, + = rising towards the rear) and whether it's glass at a. */
function profileAt(p: readonly number[], a: number): [number, number, boolean] {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const a0 = p[i],
      h0 = p[i + 1],
      a1 = p[i + 2],
      h1 = p[i + 3];
    if (a <= a0 && a >= a1) {
      const t = (a0 - a) / Math.max(1e-3, a0 - a1);
      const slope = (h1 - h0) / Math.max(1e-3, a0 - a1);
      return [h0 + (h1 - h0) * t, slope, slope > 0.45];
    }
  }
  return [p[p.length - 1], 0, false];
}
