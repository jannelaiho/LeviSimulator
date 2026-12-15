/**
 * Procedural "ragdoll" for falls, shared by the player (src/player/avatar.ts), remote players
 * (src/net/remotes.ts) and NPCs (src/npc/fight.ts, src/npc/skiers.ts).
 *
 * Not a physics ragdoll: the caller owns the body's position and velocity (the sim for the player, the
 * brawl system for NPCs). This turns that motion into a body orientation and limb pose:
 *  - topple: the body tips over from standing like a falling rod (gravity-driven angular acceleration)
 *  - tumble: fast slides roll head-over-heels or sideways, at a rate set by the ground speed
 *  - slide: lying on the back / front, arms trailing, limbs jolted by bumps
 *  - rest: sprawled, breathing
 *  - get up: from the back (sit up, kneel, stand) or the front (hands and knees, kneel, stand)
 * Head and torso lag behind the body's rotation through a damped spring, and the body follows the
 * slope it lies on. The output is written into a Pose, including the ragdoll root fields
 * (rootYaw / rootX / rootZ / rootY / rootPitch / rootRoll) so it works with any CharacterBatch.add().
 */
import * as THREE from "three";
import { HIP_H, resetPose, type Pose } from "./rig";

const Y = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _n = new THREE.Vector3();
const _e = new THREE.Euler();
const RX = new THREE.Vector3(1, 0, 0);
const RZ = new THREE.Vector3(0, 0, 1);

const LIE_H = 0.14;
const ROLL_ON = 6.5;
const ROLL_OFF = 4.2;

export interface FallInput {
  vx: number;
  vz: number;
  air: number;
  lieYaw: number;
  back: boolean | null;
  /** get-up progress 0..1, or < 0 while still falling / lying */
  getUp: number;
  roll: boolean;
  hands?: boolean;
  /** True only when the fall began on downhill skis; remote clients infer this from existing gear flags. */
  skiFall?: boolean;
  nx?: number;
  ny?: number;
  nz?: number;
}

type Phase = "air" | "tumble" | "fall" | "rest" | "up";
type Num = Exclude<{ [K in keyof Pose]: number extends Pose[K] ? K : never }[keyof Pose], undefined>;
const KEYS: Num[] = [
  "crouch",
  "pelvisYaw",
  "torsoPitch",
  "torsoRoll",
  "torsoYaw",
  "headPitch",
  "headYaw",
  "hipL",
  "hipR",
  "legOutL",
  "legOutR",
  "kneeL",
  "kneeR",
  "footPitch",
  "shL",
  "shR",
  "armOutL",
  "armOutR",
  "elbowL",
  "elbowR",
  "twistL",
  "twistR",
];

interface Key {
  u: number;
  pitch: number;
  h: number;
  /** how much the body follows the slope 0..1 */
  align: number;
  pose: Partial<Record<Num, number>>;
}

const UP_BACK: Key[] = [
  {
    u: 0.3,
    pitch: 0.25,
    h: 0.13,
    align: 1,
    pose: {
      torsoPitch: 0.35,
      headPitch: 0.25,
      hipL: 1.35,
      hipR: 1.4,
      kneeL: 1.2,
      kneeR: 0.5,
      legOutL: 0.15,
      legOutR: 0.2,
      shL: -0.55,
      shR: -0.55,
      armOutL: 0.35,
      armOutR: 0.35,
      elbowL: 0.1,
      elbowR: 0.1,
    },
  },
  {
    u: 0.62,
    pitch: 0,
    h: 0.5,
    align: 0.3,
    pose: {
      crouch: HIP_H - 0.5,
      torsoPitch: 0.5,
      headPitch: 0.15,
      hipL: 1.5,
      kneeL: 1.6,
      hipR: -0.15,
      kneeR: 1.55,
      legOutL: 0.05,
      legOutR: 0.05,
      footPitch: 0,
      shL: 0.9,
      elbowL: 1.0,
      armOutL: 0.15,
      shR: 0.3,
      armOutR: 0.35,
      elbowR: 0.4,
    },
  },
  {
    u: 0.85,
    pitch: 0,
    h: 0.78,
    align: 0,
    pose: {
      crouch: HIP_H - 0.78,
      torsoPitch: 0.35,
      hipL: 0.8,
      kneeL: 1.0,
      hipR: 0.45,
      kneeR: 0.75,
      legOutL: 0.06,
      legOutR: 0.06,
      shL: 0.5,
      elbowL: 0.5,
      shR: 0.3,
      elbowR: 0.3,
      armOutL: 0.2,
      armOutR: 0.25,
    },
  },
  { u: 1, pitch: 0, h: HIP_H, align: 0, pose: {} },
];
const UP_FRONT: Key[] = [
  {
    u: 0.18,
    pitch: -Math.PI / 2 + 0.2,
    h: 0.2,
    align: 1,
    pose: { headPitch: -0.5, hipL: 0.5, hipR: 0.5, kneeL: 0.9, kneeR: 0.9, shL: 1.45, shR: 1.45, elbowL: 1.5, elbowR: 1.5, armOutL: 0.45, armOutR: 0.45 },
  },
  {
    u: 0.42,
    pitch: -Math.PI / 2 + 0.18,
    h: 0.48,
    align: 0.9,
    pose: {
      headPitch: -0.55,
      hipL: 1.5,
      hipR: 1.5,
      kneeL: 1.55,
      kneeR: 1.55,
      legOutL: 0.08,
      legOutR: 0.08,
      footPitch: 0.6,
      shL: 1.4,
      shR: 1.4,
      elbowL: 0.1,
      elbowR: 0.1,
      armOutL: 0.12,
      armOutR: 0.12,
    },
  },
  {
    u: 0.68,
    pitch: 0,
    h: 0.5,
    align: 0.3,
    pose: {
      crouch: HIP_H - 0.5,
      torsoPitch: 0.55,
      headPitch: 0.1,
      hipL: 1.5,
      kneeL: 1.6,
      hipR: -0.15,
      kneeR: 1.55,
      legOutL: 0.05,
      legOutR: 0.05,
      shL: 0.9,
      elbowL: 1.0,
      armOutL: 0.15,
      shR: 0.35,
      armOutR: 0.35,
      elbowR: 0.4,
    },
  },
  {
    u: 0.88,
    pitch: 0,
    h: 0.8,
    align: 0,
    pose: {
      crouch: HIP_H - 0.8,
      torsoPitch: 0.35,
      hipL: 0.75,
      kneeL: 0.95,
      hipR: 0.45,
      kneeR: 0.7,
      legOutL: 0.06,
      legOutR: 0.06,
      shL: 0.45,
      elbowL: 0.5,
      shR: 0.3,
      elbowR: 0.3,
      armOutL: 0.2,
      armOutR: 0.25,
    },
  },
  { u: 1, pitch: 0, h: HIP_H, align: 0, pose: {} },
];
const STAND = (() => {
  const p = resetPose({} as Pose);
  return p;
})();

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const angDiff = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const fin = (x: number, d = 0): number => (Number.isFinite(x) ? x : d);

export class FallAnim {
  readonly q = new THREE.Quaternion();
  phase: Phase = "fall";
  private w = 0;
  private roll = 0;
  private rollAxis = 0;
  private rollDir = 1;
  private heading = 0;
  private dist = 0;
  private ph = HIP_H;
  private align = 0;
  private backLock: boolean | null = null;
  private seed: number;
  private t = 0;
  private speed = 0;
  private airSpin = 0;
  private lastAir = 0;
  private lagP = 0;
  private lagR = 0;
  private lagVP = 0;
  private lagVR = 0;
  private prevQ = new THREE.Quaternion();
  private up: { q: THREE.Quaternion; h: number; align: number; pose: Record<string, number>; back: boolean } | null = null;
  private last: Record<string, number> = {};
  private lieYaw = 0;
  private hands = false;
  private skiFall = false;
  private slideForward = 0;
  private slideSide = 0;
  private impactPulse = 0;
  private phaseBlendT = 1;
  private ny = 1;
  private nVec = new THREE.Vector3(0, 1, 0);
  impact = 0;

  constructor(yaw: number, seed: number, from?: THREE.Quaternion | null) {
    this.seed = seed - Math.floor(seed);
    this.reset(yaw, from);
  }

  reset(yaw: number, from?: THREE.Quaternion | null, pelvisH = HIP_H): void {
    if (from) this.q.copy(from);
    else this.q.setFromAxisAngle(Y, yaw);
    this.prevQ.copy(this.q);
    this.heading = yaw;
    this.phase = "fall";
    this.w = 0;
    this.roll = 0;
    this.t = 0;
    this.up = null;
    this.backLock = null;
    this.ph = pelvisH;
    this.impact = 0;
    this.rollAxis = this.seed > 0.55 ? 1 : 0;
    this.rollDir = this.seed * 7.3 - Math.floor(this.seed * 7.3) > 0.5 ? 1 : -1;
    this.airSpin = 0;
    this.lastAir = 0;
    this.skiFall = false;
    this.slideForward = this.slideSide = this.impactPulse = 0;
    this.phaseBlendT = 1;
    this.last = {};
  }

  kick(w: number): void {
    this.w = Math.max(this.w, w);
  }

  update(dt: number, inp: FallInput): void {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const previousPhase = this.phase;
    this.impact = 0;
    const vx = fin(inp.vx),
      vz = fin(inp.vz);
    const speed = Math.hypot(vx, vz);
    this.speed = speed;
    this.dist += speed * dt;
    this.lieYaw = fin(inp.lieYaw, this.lieYaw);
    this.hands = !!inp.hands;
    this.skiFall = !!inp.skiFall;
    if (speed > 1e-3) {
      const fx = -Math.sin(this.lieYaw),
        fz = -Math.cos(this.lieYaw),
        rx = Math.cos(this.lieYaw),
        rz = -Math.sin(this.lieYaw);
      this.slideForward = (vx * fx + vz * fz) / speed;
      this.slideSide = (vx * rx + vz * rz) / speed;
    } else this.slideForward = this.slideSide = 0;
    const nx = fin(inp.nx ?? 0),
      ny = fin(inp.ny ?? 1, 1),
      nz = fin(inp.nz ?? 0);
    this.nVec.set(nx, ny, nz);
    if (this.nVec.lengthSq() < 1e-6) this.nVec.set(0, 1, 0);
    this.nVec.normalize();
    this.ny = this.nVec.y;
    if (speed > 0.4) this.heading += angDiff(this.heading, Math.atan2(-vx, -vz)) * Math.min(1, dt * 6);
    this.prevQ.copy(this.q);
    const upY = _v.copy(Y).applyQuaternion(this.q).y;
    const landed = this.lastAir > 0.15 && inp.air <= 0.15;
    if (landed) {
      const impact = Math.min(9, 2 + this.lastAir * 1.1 + speed * 0.25);
      this.impact = impact;
      this.w = Math.max(this.w, 3.2 + Math.min(2.5, this.lastAir + speed * 0.15));
      this.lagVP += impact * (inp.back === false ? 0.35 : -0.35);
    }
    this.impactPulse = Math.max(this.impactPulse * Math.exp(-dt * 10), landed ? Math.min(1, this.impact / 8) : 0);
    this.lastAir = Math.max(0, inp.air);

    if (inp.getUp >= 0) this.getUp(Math.min(1, inp.getUp));
    else {
      this.up = null;
      const back = this.resolveBack(inp.back);
      if (inp.air > 0.15) {
        this.phase = "air";
        if (this.airSpin === 0) this.airSpin = Math.min(6, 1 + speed * 0.35) * this.rollDir;
        _q.setFromAxisAngle(RX, -this.airSpin * dt);
        this.q.multiply(_q);
        this.ph += (0.5 - this.ph) * Math.min(1, dt * 8);
      } else if (inp.roll && (speed > ROLL_ON || (this.phase === "tumble" && speed > ROLL_OFF))) {
        this.phase = "tumble";
        const r = this.rollAxis ? 0.34 : 0.6;
        this.roll += Math.min(11, speed / r) * dt;
        _q.setFromAxisAngle(Y, this.heading);
        _q2.setFromAxisAngle(RX, -this.roll);
        _q.multiply(_q2);
        if (this.rollAxis) _q.multiply(_q2.setFromAxisAngle(RZ, (Math.PI / 2) * this.rollDir));
        this.q.slerp(_q, 1 - Math.exp(-14 * dt));
        this.w = 4;
        this.ph += (LIE_H + 0.4 * Math.abs(upY) - this.ph) * Math.min(1, dt * 14);
      } else {
        const wasMoving = this.phase === "tumble" || this.phase === "air";
        this.lieTarget(back, _q);
        const ang = this.q.angleTo(_q);
        this.phase = speed < 0.3 && ang < 0.02 ? "rest" : "fall";
        if (ang > 1e-3) {
          const tilt = Math.acos(Math.max(-1, Math.min(1, upY)));
          if (wasMoving) this.w = Math.max(this.w, 4);
          this.w = Math.min(10, this.w + 8.4 * Math.max(Math.sin(tilt), 0.3) * dt);
          const step = this.w * dt;
          if (step >= ang) {
            this.q.copy(_q);
            if (this.w > 2) {
              this.impact = this.w;
              this.lagVP += this.w * (back ? -0.9 : 0.9);
            }
            this.w = 0;
          } else this.q.rotateTowards(_q, step);
        } else this.w = 0;
        const lieH = this.hands ? 0.46 : LIE_H;
        const y = _v.copy(Y).applyQuaternion(this.q).y;
        const target = Math.max(lieH, HIP_H * Math.max(0, y));
        this.ph += (target - this.ph) * Math.min(1, dt * 25);
      }
      const ly = _v.copy(Y).applyQuaternion(this.q).y;
      this.align += (1 - Math.max(0, ly) ** 2 - this.align) * Math.min(1, dt * 8);
    }

    if (this.skiFall && previousPhase === "air" && this.phase !== "air") this.phaseBlendT = 0;
    else this.phaseBlendT = Math.min(1, this.phaseBlendT + dt / 0.18);
    _q2.copy(this.q).multiply(_qa.copy(this.prevQ).invert());
    if (_q2.w < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w);
    const ang = 2 * Math.acos(Math.min(1, _q2.w));
    if (ang > 1e-5) {
      _w.set(_q2.x, _q2.y, _q2.z)
        .normalize()
        .multiplyScalar(ang / dt);
      _w.applyQuaternion(_qa.copy(this.q).invert());
    } else _w.set(0, 0, 0);
    const tp = Math.max(-1.2, Math.min(1.2, _w.x * 0.06));
    const tr = Math.max(-1, Math.min(1, -_w.z * 0.05));
    this.lagVP += (120 * (tp - this.lagP) - 13 * this.lagVP) * dt;
    this.lagVR += (120 * (tr - this.lagR) - 13 * this.lagVR) * dt;
    this.lagP = Math.max(-1, Math.min(1, this.lagP + this.lagVP * dt));
    this.lagR = Math.max(-1, Math.min(1, this.lagR + this.lagVR * dt));
    if (!Number.isFinite(this.lagP + this.lagR + this.lagVP + this.lagVR)) this.lagP = this.lagR = this.lagVP = this.lagVR = 0;
    if (!Number.isFinite(this.q.x + this.q.y + this.q.z + this.q.w)) this.q.setFromAxisAngle(Y, this.lieYaw);
  }

  private resolveBack(back: boolean | null): boolean {
    if (back !== null) return back;
    if (this.backLock === null) {
      const f = _v.set(0, 0, -1).applyQuaternion(this.q);
      const fwd = _n.set(-Math.sin(this.lieYaw), 0, -Math.cos(this.lieYaw));
      this.backLock = f.y > 0.25 ? true : f.y < -0.25 ? false : f.dot(fwd) < 0.2;
    }
    return this.backLock;
  }

  private lieTarget(back: boolean, out: THREE.Quaternion): THREE.Quaternion {
    out.setFromAxisAngle(Y, this.lieYaw);
    const pitch = this.hands ? -Math.PI / 2 + 0.18 : back ? Math.PI / 2 : -Math.PI / 2;
    return out.multiply(_q2.setFromAxisAngle(RX, pitch));
  }

  private getUp(u: number): void {
    if (!this.up) {
      const back = this.hands ? false : this.resolveBack(this.backLock);
      this.up = { q: this.q.clone(), h: this.ph, align: this.align, pose: { ...this.last }, back };
      this.phase = "up";
    }
    const st = this.up;
    const u0 = this.hands ? 0.42 : 0;
    const keys = (st.back ? UP_BACK : UP_FRONT).filter((k) => k.u > u0 + 1e-3);
    const uu = u0 + (1 - u0) * u;
    let i = 0;
    while (i < keys.length - 1 && keys[i].u < uu) i++;
    const b = keys[i];
    const a = i > 0 ? keys[i - 1] : null;
    const ua = a ? a.u : u0;
    const f = smooth(b.u > ua ? (uu - ua) / (b.u - ua) : 1);
    const qa = a ? this.keyQ(a, _q) : st.q;
    const qb = this.keyQ(b, _qa);
    this.q.copy(qa).slerp(qb, f);
    const ha = a ? a.h : st.h;
    this.ph = ha + (b.h - ha) * f;
    const al = a ? a.align : st.align;
    this.align = al + (b.align - al) * f;
    this.upBlend = { a: a ? a.pose : null, b: b.pose, f };
  }

  private upBlend: { a: Partial<Record<Num, number>> | null; b: Partial<Record<Num, number>>; f: number } | null = null;

  private keyQ(k: Key, out: THREE.Quaternion): THREE.Quaternion {
    out.setFromAxisAngle(Y, this.lieYaw);
    return out.multiply(_q2.setFromAxisAngle(RX, k.pitch));
  }

  apply(p: Pose, baseYaw: number, sc = 1, time = 0): void {
    resetPose(p);
    const s = this.seed;
    const back = this.backLock ?? true;
    const upY = _v.copy(Y).applyQuaternion(this.q).y;
    const lying = 1 - Math.max(0, upY);
    if (this.phase === "up" && this.up && this.upBlend) {
      const { a, b, f } = this.upBlend;
      for (const k of KEYS) {
        const va = a ? (a[k] ?? STAND[k]) : (this.up.pose[k] ?? STAND[k]);
        const vb = b[k] ?? STAND[k];
        p[k] = va + (vb - va) * f;
      }
      p.expr = 0;
    } else if (this.phase === "air") {
      const w = time * 5 + s * 6;
      p.shL = 1.7 + 1.1 * Math.sin(w);
      p.shR = 1.7 + 1.1 * Math.sin(w + 2.4);
      p.armOutL = 0.9 + 0.3 * Math.sin(w * 0.7);
      p.armOutR = 0.9 + 0.3 * Math.sin(w * 0.8 + 1);
      p.elbowL = p.elbowR = 0.5;
      p.hipL = 0.7 + 0.5 * Math.sin(w * 0.8);
      p.hipR = 0.7 - 0.5 * Math.sin(w * 0.8);
      p.kneeL = p.kneeR = 0.9;
      p.legOutL = p.legOutR = 0.2;
      p.headPitch = 0.3;
      p.expr = 1;
    } else if (this.phase === "tumble") {
      const r = this.roll;
      p.hipL = 1.1 + 0.45 * Math.sin(r * 0.9 + s * 5);
      p.hipR = 1.0 + 0.45 * Math.sin(r * 0.9 + s * 5 + 1.7);
      p.kneeL = 1.3 + 0.3 * Math.sin(r * 1.1);
      p.kneeR = 1.2 + 0.3 * Math.sin(r * 1.1 + 2);
      p.legOutL = 0.25 + 0.2 * Math.sin(r * 0.6 + 1);
      p.legOutR = 0.25 + 0.2 * Math.sin(r * 0.6 + 2.5);
      p.shL = 1.5 + 0.9 * Math.sin(r * 0.8 + s * 3);
      p.shR = 1.5 + 0.9 * Math.sin(r * 0.8 + s * 3 + 2.2);
      p.armOutL = 0.7 + 0.45 * Math.sin(r * 1.3);
      p.armOutR = 0.7 + 0.45 * Math.sin(r * 1.3 + 1.4);
      p.elbowL = p.elbowR = 1.0;
      p.torsoPitch = 0.45;
      p.headPitch = 0.55;
      p.expr = 1;
    } else {
      const sprawl = back ? sprawlBack : sprawlFront;
      sprawl(p, s);
      if (this.hands) handsKnees(p);
      const mv = Math.min(1, this.speed / 6);
      if (mv > 0) {
        p.shL += (0.45 - p.shL) * mv * 0.7;
        p.shR += (0.4 - p.shR) * mv * 0.7;
        p.armOutL += (1.35 - p.armOutL) * mv * 0.7;
        p.armOutR += (1.3 - p.armOutR) * mv * 0.7;
        p.elbowL += (0.3 - p.elbowL) * mv;
        p.elbowR += (0.25 - p.elbowR) * mv;
        p.legOutL += (0.15 - p.legOutL) * mv * 0.5;
        p.legOutR += (0.15 - p.legOutR) * mv * 0.5;
        p.headPitch += (back ? 0.5 : -0.4) * mv;
        const d = this.dist;
        const j = mv * 0.25;
        p.shL += Math.sin(d * 2.3 + s * 9) * j;
        p.shR += Math.sin(d * 2.9 + s * 4) * j;
        p.hipL += Math.abs(Math.sin(d * 1.7 + s)) * j;
        p.kneeR += Math.abs(Math.sin(d * 2.1 + s * 3)) * j;
      }
      const upr = 1 - lying;
      if (upr > 0) {
        const brace = {
          shL: back ? 1.2 : 1.5,
          shR: back ? 1.0 : 1.4,
          armOutL: 0.9,
          armOutR: 0.95,
          elbowL: 0.3,
          elbowR: 0.4,
          kneeL: 0.45,
          kneeR: 0.3,
          hipL: 0.35,
          hipR: 0.15,
          headPitch: back ? 0.45 : -0.3,
          legOutL: 0.1,
          legOutR: 0.12,
        };
        for (const k of Object.keys(brace) as (keyof typeof brace)[]) p[k] += (brace[k] - p[k]) * upr;
      }
      if (this.phase === "rest") {
        const br = Math.sin(time * 1.9 + s * 6);
        p.torsoPitch += br * 0.025;
        p.headPitch += br * 0.02;
      }
      p.expr = this.phase === "rest" ? 0 : 1;
    }
    if (this.skiFall && this.phase !== "up") {
      const brace = 1 - smooth((this.t - 0.04) / 0.3);
      const impact = this.impactPulse;
      const slide = Math.min(1, this.speed / 7) * lying;
      // Skis keep a skier's legs together; the hands reach forward before impact, then one arm trails as they slide.
      const braceWeight = brace * (this.phase === "air" ? 0.7 : 1);
      p.shL += (1.15 - p.shL) * braceWeight;
      p.shR += (1.22 - p.shR) * braceWeight;
      p.armOutL += (0.62 - p.armOutL) * braceWeight;
      p.armOutR += (0.68 - p.armOutR) * braceWeight;
      p.elbowL += (0.72 - p.elbowL) * braceWeight;
      p.elbowR += (0.78 - p.elbowR) * braceWeight;
      p.kneeL += (0.72 - p.kneeL) * braceWeight;
      p.kneeR += (0.82 - p.kneeR) * braceWeight;
      p.torsoPitch += 0.2 * braceWeight;
      p.headPitch += 0.12 * braceWeight;
      p.shL += (0.62 - p.shL) * impact * 0.42;
      p.shR += (0.7 - p.shR) * impact * 0.38;
      p.elbowL += (1.12 - p.elbowL) * impact * 0.36;
      p.elbowR += (1.05 - p.elbowR) * impact * 0.36;
      p.kneeL += 0.26 * impact;
      p.kneeR += 0.3 * impact;
      p.torsoPitch += 0.16 * impact;
      p.headPitch += 0.12 * impact;
      p.torsoRoll += this.slideSide * slide * 0.1;
      p.torsoYaw -= this.slideSide * slide * 0.16;
      p.shL += this.slideSide * slide * 0.16;
      p.shR -= this.slideSide * slide * 0.16;
      p.armOutL += (0.82 - this.slideSide * 0.12 - p.armOutL) * slide * 0.7;
      p.armOutR += (0.86 + this.slideSide * 0.12 - p.armOutR) * slide * 0.7;
      p.elbowL += (1.0 - p.elbowL) * slide * 0.75;
      p.elbowR += (1.08 - p.elbowR) * slide * 0.75;
      p.hipL += slide * (0.08 + Math.max(0, this.slideForward) * 0.08);
      p.hipR += slide * (0.1 + Math.max(0, -this.slideForward) * 0.08);
    }
    p.headPitch += this.lagP;
    p.torsoPitch += this.lagP * 0.35;
    p.torsoRoll += this.lagR * 0.5;
    p.headYaw += this.lagR * 0.4;
    if (this.skiFall && this.phaseBlendT < 1) {
      const blend = smooth(this.phaseBlendT);
      for (const k of KEYS) {
        const previous = this.last[k] ?? p[k];
        p[k] = previous + (p[k] - previous) * blend;
      }
    }
    for (const k of KEYS) this.last[k] = p[k];

    _qa.setFromUnitVectors(Y, this.nVec);
    _q.identity().slerp(_qa, Math.max(0, Math.min(1, this.align)));
    _q.multiply(this.q);
    _e.setFromQuaternion(_q, "YXZ");
    const pel = (HIP_H - p.crouch) * sc;
    _v.set(0, pel, 0).applyQuaternion(_q);
    const ph = this.ph * sc;
    p.rootYaw = fin(angDiff(baseYaw, _e.y));
    p.rootPitch = fin(_e.x);
    p.rootRoll = fin(_e.z);
    p.rootX = fin(-_v.x);
    p.rootY = fin(ph - _v.y);
    p.rootZ = fin(-_v.z);
  }
}

function sprawlBack(p: Pose, s: number): void {
  const a = s > 0.5 ? 1 : -1;
  p.shL = 0.08 + 0.12 * s;
  p.shR = 0.12;
  p.armOutL = 1.05 + 0.3 * s;
  p.armOutR = 0.85 + 0.25 * (1 - s);
  p.elbowL = 0.15;
  p.elbowR = 0.1;
  p.hipL = 0.12 + (a > 0 ? 0.45 : 0);
  p.hipR = 0.12 + (a < 0 ? 0.45 : 0);
  p.kneeL = 0.2 + (a > 0 ? 0.75 : 0);
  p.kneeR = 0.2 + (a < 0 ? 0.75 : 0);
  p.legOutL = 0.28;
  p.legOutR = 0.22;
  p.headYaw = (s - 0.5) * 1.0;
  p.headPitch = -0.15;
}

function sprawlFront(p: Pose, s: number): void {
  const a = s > 0.5;
  p.shL = a ? 2.9 : 0.05;
  p.armOutL = a ? 0.45 : 0.25;
  p.elbowL = a ? 0.9 : 0.1;
  p.shR = a ? 0.05 : 2.9;
  p.armOutR = a ? 0.25 : 0.45;
  p.elbowR = a ? 0.1 : 0.9;
  p.hipL = a ? 0.6 : 0.05;
  p.kneeL = a ? 1.1 : 0.15;
  p.legOutL = a ? 0.45 : 0.12;
  p.hipR = a ? 0.05 : 0.6;
  p.kneeR = a ? 0.15 : 1.1;
  p.legOutR = a ? 0.12 : 0.45;
  p.headYaw = a ? 1.15 : -1.15;
  p.headPitch = -0.35;
}

function handsKnees(p: Pose): void {
  p.headPitch = -0.55;
  p.hipL = p.hipR = 1.5;
  p.kneeL = p.kneeR = 1.55;
  p.legOutL = p.legOutR = 0.08;
  p.footPitch = 0.6;
  p.shL = p.shR = 1.4;
  p.elbowL = p.elbowR = 0.15;
  p.armOutL = p.armOutR = 0.12;
  p.headYaw = 0;
}

export function groundNormal(heightAt: (x: number, z: number) => number, x: number, z: number, out: { nx: number; ny: number; nz: number }): void {
  const d = 0.6;
  const hx = heightAt(x + d, z) - heightAt(x - d, z);
  const hz = heightAt(x, z + d) - heightAt(x, z - d);
  const l = Math.hypot(hx, 2 * d, hz) || 1;
  out.nx = fin(-hx / l);
  out.ny = fin((2 * d) / l, 1);
  out.nz = fin(-hz / l);
}
