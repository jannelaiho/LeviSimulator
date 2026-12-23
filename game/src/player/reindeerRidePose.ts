import * as THREE from "three";
import { BeastBatch } from "../npc/beast/batch";
import { reindeerCoat } from "../npc/beast/coats";
import { antlersOf, deerPose, deerStunt, type DeerMood, type DeerStunt } from "../npc/beast/deer";
import { BONE } from "../npc/beast/data";
import { newBeastPose } from "../npc/beast/pose";
import { gaitW, strideHz } from "../npc/deerGait";
import { resetPose, HIP_H, type Pose } from "../npc/rig";
import { rideArmIK, rideLegIK } from "./ridePose";
import { clamp } from "../math.ts";

export const SADDLE = { y: 1.41, z: -0.3 };

const TAU = Math.PI * 2;

export interface DeerGait {
  phase: number;
  v: number;
  buck: number;
  bt: number;
  graze: number;
  turn: number;
  hop: number;
  hopH: number;
  land: number;
}
export const newGait = (): DeerGait => ({ phase: Math.random(), v: 0, buck: 0, bt: 0, graze: 0, turn: 0, hop: -1, hopH: 0.5, land: 0 });

export const jumpHeight = (v: number): number => Math.min(1.2, Math.max(0.25, 0.22 + Math.max(0, v) * 0.085));
export const jumpTime = (h: number): number => 2 * Math.sqrt((2 * h) / 12);

export function advanceGait(g: DeerGait, v: number, bucking: boolean, graze: boolean, turn: number, dt: number, size: number): void {
  g.v += (v - g.v) * (1 - Math.exp(-6 * dt));
  g.phase = (g.phase + strideHz(g.v / size) * Math.sign(g.v || 1) * dt) % 1;
  if (g.phase < 0) g.phase += 1;
  g.buck += ((bucking ? 1 : 0) - g.buck) * (1 - Math.exp(-(bucking ? 9 : 4) * dt));
  g.bt = g.buck > 0.01 ? g.bt + dt * TAU * 1.7 : 0;
  g.graze += ((graze ? 1 : 0) - g.graze) * (1 - Math.exp(-1.5 * dt));
  g.turn += (turn - g.turn) * (1 - Math.exp(-5 * dt));
}

const M = new THREE.Matrix4();
const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const POSE = newBeastPose();
const MOOD: DeerMood = { phase: 0, v: 0, time: 0, seed: 0, graze: 0, slope: 0 };
const STUNT: DeerStunt = { buck: 0, buckAt: 0, hop: -1, hopH: 0, land: 0, turn: 0 };

export class DeerFigure {
  readonly group: THREE.Group;
  private readonly batch = new BeastBatch("reindeer", 1, "ridden-reindeer");
  scale = 1;
  private tint = 0;
  readonly saddle = new THREE.Vector3();
  pitch = 0;
  buckP = 0;

  constructor(scale: number, tint: number) {
    this.group = this.batch.group;
    this.setLook(scale, tint);
  }

  setLook(scale: number, tint: number): void {
    this.scale = scale;
    this.tint = tint;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.batch.dispose();
  }

  place(x: number, y: number, z: number, yaw: number, slope: number, g: DeerGait, time: number, ridden: boolean, distance = 0): void {
    const s = this.scale;
    const lean = clamp(slope, -0.4, 0.4);
    P.set(x, y, z);
    E.set(lean, yaw, -g.turn * 0.08 * Math.min(1, Math.abs(g.v) / 6), "YXZ");
    M.compose(P, Q.setFromEuler(E), S.setScalar(s));
    MOOD.phase = g.phase;
    MOOD.v = g.v / s;
    MOOD.time = time;
    MOOD.seed = this.tint + s * 40;
    MOOD.graze = ridden ? 0 : g.graze;
    MOOD.slope = lean;
    deerPose(POSE, MOOD);
    if (ridden) {
      POSE.neckYaw *= 0.3;
      POSE.headYaw *= 0.3;
    }
    STUNT.buck = g.buck;
    STUNT.buckAt = g.bt;
    STUNT.hop = g.hop;
    STUNT.hopH = g.hopH;
    STUNT.land = g.land;
    STUNT.turn = g.turn;
    this.buckP = deerStunt(POSE, STUNT);
    this.pitch = lean + POSE.hips + POSE.chest;
    this.batch.begin();
    this.saddle.set(0, SADDLE.y, SADDLE.z);
    this.batch.add(M, POSE, reindeerCoat(this.tint), antlersOf(this.tint, s), BeastBatch.level(distance), BONE.chest, this.saddle);
    this.batch.end();
  }
}

export interface AstrideOpts {
  sc: number;
  bulk: number;
  ds: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  fig: DeerFigure;
  gait: DeerGait;
  time: number;
  seed: number;
}

export function astridePose(t: Pose, o: AstrideOpts): number {
  resetPose(t);
  const sc = o.sc > 0.2 ? o.sc : 1,
    ds = o.ds;
  const g = o.gait;
  const [, tw, gw] = gaitW(g.v);
  const b = g.buck,
    sb = Math.sin(g.bt);
  const bp = o.fig.buckP;
  const rp = (o.fig.pitch - bp) * 0.6 + bp * 0.3;
  t.rootPitch = rp;
  t.rootRoll = g.turn * 0.06 * Math.min(1, Math.abs(g.v) / 6);
  const H = HIP_H * sc;
  const wx = Math.sin(o.yaw) * H * Math.sin(rp),
    wz = Math.cos(o.yaw) * H * Math.sin(rp);
  t.rootX = o.fig.saddle.x - o.x - wx;
  t.rootZ = o.fig.saddle.z - o.z - wz;
  t.rootY = o.fig.saddle.y - o.y - H * Math.cos(rp);
  t.aloft = true;
  t.crouch = 0;
  t.torsoPitch =
    0.46 + 0.16 * gw + 0.04 * tw - (o.fig.pitch - bp) * 0.32 + bp * (bp > 0 ? 1.15 : 0.7) - b * 0.1 * sb + (g.hop >= 0 ? 0.25 * Math.sin(Math.PI * g.hop) : 0);
  t.torsoRoll = -g.turn * 0.12 * Math.min(1, Math.abs(g.v) / 4) + b * 0.15 * Math.sin(g.bt * 0.5 + 1);
  t.headPitch = -t.torsoPitch * 0.7;
  t.headYaw = g.turn * 0.3 + (g.v < 0.3 && !b ? Math.sin(o.time * 0.3 + o.seed * 3) * 0.4 : 0);
  const u = 1 / sc;
  for (const s of [-1, 1]) rideLegIK(t, s, s * 0.54 * ds * u, -0.6 * ds * u, (-0.08 + 0.06 * b * sb) * u);
  t.footPitch = -0.15;
  const hx = 0.13 * ds * u,
    hy = -0.07 * ds * u,
    hz = -0.42 * ds * u;
  rideArmIK(t, -1, -hx, hy, hz, o.bulk);
  rideArmIK(t, 1, hx, hy, hz, o.bulk);
  t.fistL = t.fistR = 0.9;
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

export const saddleH = (ds: number): number => SADDLE.y * ds;
