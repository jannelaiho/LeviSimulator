import { clamp, clamp01, smooth } from "../../math.ts";
import { HIP_X, LEG, legIK, SHIN, THIGH } from "../legs";
import type { Pose } from "../rig";

export type GroundAt = (x: number, z: number) => number;

/** The ground under somebody as a tilted plane: metres it rises per metre ahead of them and to their right. */
export interface Footing {
  ahead: number;
  right: number;
  goalAhead: number;
  goalRight: number;
  x: number;
  z: number;
  yaw: number;
}
export const newFooting = (): Footing => ({ ahead: 0, right: 0, goalAhead: 0, goalRight: 0, x: Number.NaN, z: 0, yaw: 0 });

const SPAN = 0.32;
const STEEPEST = 0.75;
const LIFTED_M = 0.1;
const SUNK_M = 0.45;
/** Ground that bends more than this within a step is an edge or a wall, not a slope to stand on. */
const EDGE_M = 0.14;
const FOLLOW = 14;

export function feelGround(f: Footing, groundAt: GroundAt, x: number, y: number, z: number, yaw: number, dt: number): void {
  const first = Number.isNaN(f.x);
  const here = groundAt(x, z);
  if (first || Math.abs(x - f.x) + Math.abs(z - f.z) > 0.01 || Math.abs(yaw - f.yaw) > 0.02) {
    f.x = x;
    f.z = z;
    f.yaw = yaw;
    sample(f, groundAt, here, x, z, yaw);
  }
  const over = y - here;
  const on = over < LIFTED_M && over > -SUNK_M ? 1 : 0;
  const k = first ? 1 : 1 - Math.exp(-FOLLOW * dt);
  f.ahead += (f.goalAhead * on - f.ahead) * k;
  f.right += (f.goalRight * on - f.right) * k;
}

function sample(f: Footing, groundAt: GroundAt, here: number, x: number, z: number, yaw: number): void {
  const s = Math.sin(yaw) * SPAN;
  const c = Math.cos(yaw) * SPAN;
  f.goalAhead = slope(here, groundAt(x + s, z + c), groundAt(x - s, z - c));
  f.goalRight = slope(here, groundAt(x - c, z + s), groundAt(x + c, z - s));
}

function slope(here: number, from: number, to: number): number {
  const bend = Math.abs((from + to) / 2 - here);
  return clamp((to - from) / (2 * SPAN), -STEEPEST, STEEPEST) * (1 - smooth(clamp01(bend / EDGE_M)));
}

/** Going down, the ground behind is higher already: a foot swings this much closer over it. */
const SKIM = 0.6;

const NEW = { hip: 0, knee: 0 };
const OLD = { hip: 0, knee: 0 };
const REACH = LEG * 0.998;

function softMax(a: number, b: number, k: number): number {
  const d = a - b;
  return (a + b + Math.sqrt(d * d + k * k)) / 2;
}
const legAhead = (hip: number, knee: number) => THIGH * Math.sin(hip) + SHIN * Math.sin(hip - knee);
const legDown = (hip: number, knee: number) => THIGH * Math.cos(hip) + SHIN * Math.cos(hip - knee);
const tooShort = (ahead: number, down: number) => down - Math.sqrt(Math.max(0, REACH * REACH - ahead * ahead));

/** Puts both feet on the slope: the hips come down as far as the lower leg needs and the upper leg bends. `walking` is 0 to 1. */
export function standOnSlope(p: Pose, f: Footing, walking: number): void {
  if (Math.abs(f.ahead) + Math.abs(f.right) < 0.004) return;
  const xL = legAhead(p.hipL, p.kneeL);
  const xR = legAhead(p.hipR, p.kneeR);
  const yL = legDown(p.hipL, p.kneeL);
  const yR = legDown(p.hipR, p.kneeR);
  const riseL = f.ahead * xL - f.right * (HIP_X + p.legOutL * LEG);
  const riseR = f.ahead * xR + f.right * (HIP_X + p.legOutR * LEG);
  const flat = softMax(softMax(tooShort(xL, yL), tooShort(xR, yR), 0.03), 0, 0.03);
  const drop = softMax(softMax(tooShort(xL, yL - riseL), tooShort(xR, yR - riseR), 0.03), 0, 0.03) - flat;
  p.crouch += drop;
  const low = Math.max(yL, yR);
  const skim = SKIM * clamp01(-f.ahead / 0.3);
  bend(xL, yL, riseL + drop - (low - yL) * skim);
  p.hipL += NEW.hip - OLD.hip;
  p.kneeL += NEW.knee - OLD.knee;
  bend(xR, yR, riseR + drop - (low - yR) * skim);
  p.hipR += NEW.hip - OLD.hip;
  p.kneeR += NEW.knee - OLD.knee;
  p.footPitch += Math.atan(f.ahead);
  const lean = f.ahead * (f.ahead > 0 ? 0.42 : 0.22) * (0.25 + 0.75 * walking);
  p.torsoPitch += lean;
  p.headPitch -= lean * 0.6;
}

function bend(ahead: number, down: number, up: number): void {
  legIK(ahead, -down, OLD);
  legIK(ahead, up - down, NEW);
}
