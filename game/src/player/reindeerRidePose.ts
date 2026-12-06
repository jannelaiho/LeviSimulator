/**
 * (ride) Riding a reindeer: the reindeer under the rider (its own small figure with a real gait: four-beat walk,
 * diagonal trot, rotary gallop, bucking) and the rider's astride pose on its back. Shared by the local player and
 * remote riders (src/player/reindeerRide.ts). The meshes are the herd's own (src/npc/reindeer.ts reindeerGeometries).
 *
 * Figure frame: like the herd's, origin on the ground below the body centre, faces -z. The rider's pelvis sits at
 * SADDLE (just behind the withers, where Sámi riders sit: a reindeer's back is weak further back).
 */
import * as THREE from "three";
import { reindeerGeometries } from "../npc/reindeer";
import { resetPose, HIP_H, type Pose } from "../npc/rig";
import { rideArmIK, rideLegIK } from "./ridePose";

/** rider's hip joint in the reindeer frame (scale 1) */
export const SADDLE = { y: 1.41, z: -0.3 };

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;

/** Gait state: advanced every frame from the speed (both locally and for remote riders). */
export interface DeerGait {
  /** stride cycles (fraction used) */
  phase: number;
  /** m/s, smoothed */
  v: number;
  /** 0..1 bucking intensity, buck clock (rad) */
  buck: number;
  bt: number;
  /** 0..1 head down grazing (standing still, unridden thoughts) */
  graze: number;
  /** -1..1 turning (+ = right) */
  turn: number;
  /** jumping a fence / snowbank: 0..1 through the jump, < 0 = not jumping (set by the ride, not advanceGait) */
  hop: number;
  /** (deerhit) the jump's top height (m, before the deer's scale); fence / bank hops 0.5 */
  hopH: number;
  /** (deerhit) 0..1 the landing's knees-bend (set by the ride after a jump) */
  land: number;
}
export const newGait = (): DeerGait => ({ phase: Math.random(), v: 0, buck: 0, bt: 0, graze: 0, turn: 0, hop: -1, hopH: 0.5, land: 0 });

/** (deerhit) a ridden jump: top height (m) at forward speed v (a hop at a walk ~0.35, trot ~0.6, gallop ~1.15) */
export const jumpHeight = (v: number): number => Math.min(1.2, Math.max(0.25, 0.22 + Math.max(0, v) * 0.085));
/** (deerhit) seconds in the air for a jump of height h (a reindeer's floaty g ~12) */
export const jumpTime = (h: number): number => 2 * Math.sqrt((2 * h) / 12);

/** stride frequency (Hz) at speed v: walk ~1.0 Hz, trot ~1.5, gallop ~1.9 */
export function strideHz(v: number): number {
  v = Math.abs(v);
  return v <= 2 ? 0.45 + 0.35 * v : v <= 7 ? 1.15 + 0.1 * (v - 2) : 1.65 + 0.06 * (v - 7);
}
/** gait weights (walk, trot, gallop) at speed v */
export function gaitW(v: number): [number, number, number] {
  v = Math.abs(v);
  const w = 1 - smooth(1.8, 2.8, v),
    g = smooth(6.5, 8.5, v);
  return [w, Math.max(0, 1 - w - g), g];
}

export function advanceGait(g: DeerGait, v: number, bucking: boolean, graze: boolean, turn: number, dt: number): void {
  g.v += (v - g.v) * (1 - Math.exp(-6 * dt));
  g.phase = (g.phase + strideHz(g.v) * Math.sign(g.v || 1) * dt) % 1;
  if (g.phase < 0) g.phase += 1;
  g.buck += ((bucking ? 1 : 0) - g.buck) * (1 - Math.exp(-(bucking ? 9 : 4) * dt));
  g.bt = g.buck > 0.01 ? g.bt + dt * TAU * 1.7 : 0;
  g.graze += ((graze ? 1 : 0) - g.graze) * (1 - Math.exp(-1.5 * dt));
  g.turn += (turn - g.turn) * (1 - Math.exp(-5 * dt));
}

// leg order: front left, front right, hind left, hind right (as the herd's render)
const OFF = [
  [0.25, 0.75, 0, 0.5], // walk: lateral sequence LH LF RH RF
  [0, 0.5, 0.5, 0], // trot: diagonal pairs
  [0.57, 0.45, 0, 0.12], // gallop (rotary): LH RH, RF LF, suspension
];
const DUTY = [0.62, 0.45, 0.36];
const AMP = [0.28, 0.42, 0.6];
/** one leg's swing angle (+ = hoof forward) and lift (0..1) at its cycle position u */
function leg(u: number, d: number, a: number, out: { a: number; l: number }): void {
  if (u < d) {
    out.a = a * (1 - (2 * u) / d);
    out.l = 0;
  } else {
    const w = (u - d) / (1 - d);
    out.a = -a + 2 * a * (0.5 - 0.5 * Math.cos(Math.PI * w));
    out.l = Math.sin(Math.PI * w);
  }
}

let GEO: ReturnType<typeof reindeerGeometries> | null = null;
const M = new THREE.Matrix4();
const T = new THREE.Matrix4();
const R = new THREE.Matrix4();
const L = new THREE.Matrix4();
const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const LG = { a: 0, l: 0 };

/** One reindeer drawn under a rider (or running off riderless). */
export class DeerFigure {
  readonly group = new THREE.Group();
  private mat: THREE.MeshLambertMaterial;
  private body: THREE.Mesh;
  private head: THREE.Mesh;
  private legs: THREE.Mesh[] = [];
  scale = 1;
  /** after place(): where the rider's hip joint is (world) and the body pitch (rad, + = nose up) */
  readonly saddle = new THREE.Vector3();
  pitch = 0;
  /** the rear (+) / kick (-) part of pitch (rad) */
  buckP = 0;

  constructor(scale: number, tint: THREE.Color) {
    GEO ??= reindeerGeometries();
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.group.name = "ridden-reindeer";
    this.body = new THREE.Mesh(GEO.body, this.mat);
    this.head = new THREE.Mesh(GEO.head, this.mat);
    for (const m of [this.body, this.head]) this.group.add(m);
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(GEO.leg, this.mat);
      this.legs.push(m);
      this.group.add(m);
    }
    for (const m of this.group.children) {
      m.matrixAutoUpdate = false;
      m.castShadow = true;
    }
    this.setLook(scale, tint);
  }

  setLook(scale: number, tint: THREE.Color): void {
    this.scale = scale;
    this.mat.color.copy(tint);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mat.dispose();
  }

  /**
   * Pose it. (x, z) = the rider's position (the saddle), y = the ground there, slope = terrain pitch along yaw.
   * The body is offset so the saddle sits over (x, z) when level.
   */
  place(x: number, y: number, z: number, yaw: number, slope: number, g: DeerGait, time: number, ridden: boolean): void {
    const s = this.scale;
    const [ww, tw, gw] = gaitW(g.v);
    const mv = Math.min(1, Math.abs(g.v) / 1.2);
    const ph = g.phase * TAU;
    // body bob / rock (m, rad): walk a small double bob, trot a double bounce, gallop one big rock per stride
    let bob = (ww * 0.012 + tw * 0.035) * Math.cos(2 * ph) * mv + gw * 0.07 * Math.sin(ph);
    let rock = gw * 0.085 * Math.sin(ph + 1.2) + tw * 0.012 * Math.sin(2 * ph);
    // bucking: rears (nose up about the hind hooves), then kicks (rump up about the front hooves), hopping
    const b = g.buck,
      sb = Math.sin(g.bt);
    let buckP = 0;
    if (b > 0.01) {
      buckP = b * (sb > 0 ? 0.42 * sb : 0.33 * sb);
      bob += b * 0.22 * Math.abs(Math.sin(g.bt));
      rock *= 1 - b;
    }
    // jumping: up and over, nose up on take-off, down for the landing, legs folded
    const hp = g.hop >= 0 && g.hop <= 1 ? g.hop : -1,
      hh = hp >= 0 ? Math.sin(Math.PI * hp) : 0;
    if (hp >= 0) {
      bob += (g.hopH ?? 0.5) * hh; // (deerhit) the jump's own height
      rock = rock * (1 - hh) + 0.32 * Math.cos(Math.PI * hp) * hh;
    } else if (g.land > 0) bob -= 0.1 * Math.sin(Math.PI * g.land); // (deerhit) knees bend on landing
    const pitch = clamp(slope, -0.4, 0.4) + rock;
    this.pitch = pitch + buckP;
    this.buckP = buckP;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    // origin behind the saddle
    P.set(x + fx * SADDLE.z * s, y + bob * s, z + fz * SADDLE.z * s);
    E.set(pitch, yaw, -g.turn * 0.08 * Math.min(1, Math.abs(g.v) / 6), "YXZ");
    Q.setFromEuler(E);
    S.setScalar(s);
    M.compose(P, Q, S);
    if (buckP !== 0) {
      // pivot on the planted hooves: hind (rearing) or front (kicking)
      const pz = buckP > 0 ? 0.5 : -0.45;
      T.makeTranslation(0, 0, pz);
      R.makeRotationX(buckP);
      L.makeTranslation(0, 0, -pz);
      M.multiply(T).multiply(R).multiply(L);
    }
    this.body.matrix.copy(M);
    // head: up and looking where it goes while ridden; nods with the walk, pumps with the gallop
    const nod = ww * 0.05 * Math.sin(2 * ph) * mv + gw * 0.1 * Math.sin(ph + 2.2) + tw * 0.03 * Math.sin(2 * ph + 0.5);
    const headP = ridden ? -0.12 + nod - b * 0.3 * sb : -1.15 * g.graze + nod;
    E.set(headP, g.turn * -0.35 + (ridden ? 0 : Math.sin(time * 0.4) * 0.3 * (1 - g.graze)), 0, "YXZ");
    T.makeRotationFromEuler(E).setPosition(0, 1.12, -0.55);
    this.head.matrix.multiplyMatrices(M, T);
    // legs
    for (let k = 0; k < 4; k++) {
      const front = k < 2,
        side = k % 2 ? 1 : -1;
      let a = 0,
        l = 0;
      const ws = [ww, tw, gw];
      for (let i = 0; i < 3; i++) {
        if (ws[i] < 1e-3) continue;
        leg((g.phase + OFF[i][k]) % 1, DUTY[i], AMP[i] * (front ? 1 : 0.92), LG);
        a += ws[i] * LG.a;
        l += ws[i] * LG.l;
      }
      a *= mv;
      l *= mv;
      if (b > 0.01) {
        // rearing: front legs tucked up, hind legs braced; kicking: hind legs fire back
        if (front) a = a * (1 - b) + b * (sb > 0 ? -1.1 * sb : 0.25);
        else a = a * (1 - b) + b * (sb > 0 ? 0.35 * sb : -0.9 * -sb);
        l = l * (1 - b) + b * (front && sb > 0 ? 0.6 * sb : 0);
      }
      if (hh > 0) {
        // over the fence: front legs folded under, hind legs trailing
        a = a * (1 - hh) + hh * (front ? -1.2 : 0.8);
        l = l * (1 - hh) + hh * (front ? 0.7 : 0.2);
      }
      T.makeRotationX(a).setPosition(side * 0.17, 0.82, front ? -0.45 : 0.5);
      if (l > 0) T.multiply(L.makeScale(1, 1 - 0.2 * l, 1));
      this.legs[k].matrix.multiplyMatrices(M, T);
    }
    this.saddle.set(0, SADDLE.y, SADDLE.z).applyMatrix4(M);
  }
}

export interface AstrideOpts {
  /** rider look.scale / look.bulk */
  sc: number;
  bulk: number;
  /** reindeer scale */
  ds: number;
  /** the rider's root position (where the character is drawn) and yaw */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** the figure (after place()) */
  fig: DeerFigure;
  gait: DeerGait;
  time: number;
  seed: number;
}

/** Sitting astride on the reindeer, hands in the mane at the base of the neck. Overwrites the pose; returns the smoothing rate. */
export function astridePose(t: Pose, o: AstrideOpts): number {
  resetPose(t);
  const sc = o.sc > 0.2 ? o.sc : 1,
    ds = o.ds;
  const g = o.gait;
  const [, tw, gw] = gaitW(g.v);
  const b = g.buck,
    sb = Math.sin(g.bt);
  // the rider follows the back's pitch partly (the spine soaks up the rest); much less of a rear / kick, which the
  // rider counters by leaning into it (forward over the neck when it rears, back when the rump goes up)
  const bp = o.fig.buckP;
  const rp = (o.fig.pitch - bp) * 0.6 + bp * 0.3;
  t.rootPitch = rp;
  t.rootRoll = g.turn * 0.06 * Math.min(1, Math.abs(g.v) / 6);
  // pelvis onto the saddle: root = saddle - R(yaw, rp) (0, HIP_H, 0)
  const H = HIP_H * sc;
  const wx = Math.sin(o.yaw) * H * Math.sin(rp),
    wz = Math.cos(o.yaw) * H * Math.sin(rp);
  t.rootX = o.fig.saddle.x - o.x - wx;
  t.rootZ = o.fig.saddle.z - o.z - wz;
  t.rootY = o.fig.saddle.y - o.y - H * Math.cos(rp);
  t.crouch = 0;
  // torso: forward over the withers, jockey-low at the gallop; whipped about while it bucks
  t.torsoPitch =
    0.46 + 0.16 * gw + 0.04 * tw - (o.fig.pitch - bp) * 0.32 + bp * (bp > 0 ? 1.15 : 0.7) - b * 0.1 * sb + (g.hop >= 0 ? 0.25 * Math.sin(Math.PI * g.hop) : 0);
  t.torsoRoll = -g.turn * 0.12 * Math.min(1, Math.abs(g.v) / 4) + b * 0.15 * Math.sin(g.bt * 0.5 + 1);
  t.headPitch = -t.torsoPitch * 0.7;
  t.headYaw = g.turn * 0.3 + (g.v < 0.3 && !b ? Math.sin(o.time * 0.3 + o.seed * 3) * 0.4 : 0);
  // legs round the barrel, heels a little forward
  const u = 1 / sc;
  // (wide enough that the thighs clear the barrel: its half width is ~0.3 m at the saddle on a scale-1 reindeer)
  for (const s of [-1, 1]) rideLegIK(t, s, s * 0.54 * ds * u, -0.6 * ds * u, (-0.08 + 0.06 * b * sb) * u);
  t.footPitch = -0.15;
  // hands in the mane (left always; right flies up like a rodeo rider while it bucks)
  const hx = 0.13 * ds * u,
    hy = -0.07 * ds * u,
    hz = -0.42 * ds * u;
  rideArmIK(t, -1, -hx, hy, hz, o.bulk);
  rideArmIK(t, 1, hx, hy, hz, o.bulk);
  if (b > 0.3) {
    t.shR = 2.7 + Math.sin(o.time * 9) * 0.25;
    t.armOutR = 0.45;
    t.elbowR = 0.35 + Math.sin(o.time * 9 + 1) * 0.2;
    t.twistR = 0;
    t.expr = 1;
  }
  t.skis = 0;
  t.poles = false;
  return 30;
}

/** saddle height above the ground (m) for a reindeer of scale ds, standing level (the camera, nametags) */
export const saddleH = (ds: number): number => SADDLE.y * ds;
