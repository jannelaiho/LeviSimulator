import { armsAt } from "../arms";
import type { HandPose, Pose, RestPose, SmokePose } from "../rig";
import { clamp } from "../../math.ts";
import { spring, type Spring } from "./spring";

interface Ride {
  on: boolean;
  lean: number;
  rate: number;
  slope: number;
  bump: Spring;
  side: number;
  plant: number;
  hand: number;
}

const rides = new WeakMap<object, Ride>();

export function offSnow(of: object): void {
  const r = rides.get(of);
  if (r) r.on = false;
}

const PLANT_S = 0.5;

/** Rising between turns, legs that give over bumps and the pole for the next turn, for the person whose motion `of` is. */
export function overSnow(of: object, p: Pose, dt: number): void {
  let r = rides.get(of);
  if (!r) rides.set(of, (r = { on: false, lean: 0, rate: 0, slope: 0, bump: { x: 0, v: 0 }, side: 0, plant: 1, hand: 0 }));
  const lean = p.edge;
  const slope = p.board ? -p.footRoll : p.footPitch;
  if (!r.on) {
    Object.assign(r, { on: true, lean, rate: 0, slope, side: 0, plant: 1 });
    r.bump.x = r.bump.v = 0;
  }
  if (dt > 0) {
    r.rate += (clamp((lean - r.lean) / dt, -6, 6) - r.rate) * Math.min(1, dt * 14);
    r.bump.v += clamp(slope - r.slope, -0.25, 0.25) * 3;
    if (r.plant < 1) r.plant = Math.min(1, r.plant + dt / PLANT_S);
  }
  r.lean = lean;
  r.slope = slope;
  spring(r.bump, 0, 9, 0.6, dt);
  const rising = clamp(Math.abs(r.rate) / 2.2, 0, 1) * (1 - clamp(Math.abs(lean) / 0.45, 0, 1));
  const give = clamp(r.bump.x, -0.06, 0.12);
  p.crouch = Math.max(0.015, p.crouch - rising * 0.07 + give);
  p.torsoPitch += give * 1.6;
  if (p.board) return;
  if (Math.abs(lean) > 0.16) r.side = Math.sign(lean);
  if (r.side !== 0 && lean * r.side < 0.07 && r.rate * r.side < -0.5) {
    r.hand = -r.side;
    r.side = 0;
    r.plant = 0;
  }
  if (r.plant < 1 && p.skiYawR < 0.12) plantPole(p, r.hand > 0, r.plant);
}

/** Something is held, or a gesture, a throw or a gun has moved the arms from where gliding left them. */
const handsBusy = (p: RestPose & HandPose & SmokePose): boolean =>
  p.cup || p.phone || p.flag || p.shovel || !!p.held || !!p.cig || Math.max(p.fistL, p.fistR) > 0.3 || Math.abs(armsAt(p) - (p.restArms ?? 0)) > 1e-2;

/** The hand on the inside of the coming turn swings its pole ahead, touches the snow and lets the pole fall behind again. */
function plantPole(p: Pose, left: boolean, u: number): void {
  const pole = left ? p.poleL : p.poleR;
  if (!p.poles || pole > -0.6 || handsBusy(p)) return;
  const out = Math.sin(Math.PI * Math.min(1, u * 1.15));
  const swing = Math.sin(Math.PI * clamp(u * 1.5, 0, 1));
  if (left) {
    p.shL += 0.34 * out;
    p.elbowL -= 0.2 * out;
    p.poleL += (-0.95 - pole) * swing;
  } else {
    p.shR += 0.34 * out;
    p.elbowR -= 0.2 * out;
    p.poleR += (-0.95 - pole) * swing;
  }
}
