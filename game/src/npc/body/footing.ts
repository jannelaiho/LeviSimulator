import { clamp, clamp01, smooth } from "../../math.ts";
import { HIP_X, LEG, legIK, SHIN, THIGH } from "../legs";
import type { Pose } from "../rig";
import { AIMS_FROM, ankleOver, feelSteps, FOOT, newTreads, onStep, type FlightAt, type Treads } from "./steps";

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
  treads: Treads;
}
export const newFooting = (): Footing => ({ ahead: 0, right: 0, goalAhead: 0, goalRight: 0, x: Number.NaN, z: 0, yaw: 0, treads: newTreads() });

const SPAN = 0.32;
const STEEPEST = 0.75;
const LIFTED_M = 0.1;
const SUNK_M = 0.45;
/** Ground that bends more than this within a step is an edge or a wall, not a slope to stand on. */
const EDGE_M = 0.14;
const FOLLOW = 14;

export function feelGround(
  f: Footing,
  groundAt: GroundAt,
  x: number,
  y: number,
  z: number,
  yaw: number,
  dt: number,
  flightAt?: FlightAt | null,
  scale = 1,
): void {
  const first = Number.isNaN(f.x);
  const here = groundAt(x, z);
  if (first || Math.abs(x - f.x) + Math.abs(z - f.z) > 0.01 || Math.abs(yaw - f.yaw) > 0.02) {
    if (!first) turnFooting(f, yaw - f.yaw);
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
  feelSteps(f.treads, flightAt, x, y, z, yaw, scale, first ? 1 : dt);
}

/** The slope stays where it is when somebody turns on it. */
function turnFooting(f: Footing, turn: number): void {
  const { ahead, right } = f;
  f.ahead = ahead * Math.cos(turn) - right * Math.sin(turn);
  f.right = right * Math.cos(turn) + ahead * Math.sin(turn);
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

/** Up stairs the hips come down no further than this: the lower foot leaves its step instead. */
const DEEPEST_UP = 0.07;
/** Down stairs the lower foot is the one that lands, so the hips go with it. */
const DEEPEST_DOWN = 0.22;
/** Walking down stairs the knees never straighten, or the hips would fall at every step. */
const SOFT_KNEES = 0.1;
/** Going up, the body follows its feet by this much more. */
const LEADS = 0.17;

const NEW = { hip: 0, knee: 0 };
const OLD = { hip: 0, knee: 0 };
const REACH = LEG * 0.998;

function softMax(a: number, b: number, k: number): number {
  const d = a - b;
  return (a + b + Math.sqrt(d * d + k * k)) / 2;
}
const softMin = (a: number, b: number) => -softMax(-a, -b, 0.03);
const legAhead = (hip: number, knee: number) => THIGH * Math.sin(hip) + SHIN * Math.sin(hip - knee);
const legDown = (hip: number, knee: number) => THIGH * Math.cos(hip) + SHIN * Math.cos(hip - knee);
const tooShort = (ahead: number, down: number) => down - Math.sqrt(Math.max(0, REACH * REACH - ahead * ahead));

/** How much the hips mind where a foot is: a foot in the air lets go of them and calls them down again as it comes to land. */
const bearing = (swing: number) => (swing < AIMS_FROM ? 1 - smooth(swing / AIMS_FROM) : smooth((swing - AIMS_FROM) / (1 - AIMS_FROM)));

/** Puts both feet on the slope: the hips come down as far as the lower leg needs and the upper leg bends. `walking` is 0 to 1. */
export function standOnSlope(p: Pose, f: Footing, walking: number): void {
  const flight = f.treads.flight;
  if (!flight && Math.abs(f.ahead) + Math.abs(f.right) < 0.004) return;
  let xL = legAhead(p.hipL, p.kneeL);
  let xR = legAhead(p.hipR, p.kneeR);
  const yL = legDown(p.hipL, p.kneeL);
  const yR = legDown(p.hipR, p.kneeR);
  const shortL = tooShort(xL, yL);
  const shortR = tooShort(xR, yR);
  const flat = softMax(softMax(shortL, shortR, 0.03), 0, 0.03);
  const sideL = -(HIP_X + p.legOutL * LEG);
  const sideR = HIP_X + p.legOutR * LEG;
  const steps = flight ? f.treads.on : 0;
  const slope = 1 - steps;
  let riseL = (f.ahead * xL + f.right * sideL) * slope;
  let riseR = (f.ahead * xR + f.right * sideR) * slope;
  const climbs = flight ? (f.treads.ahead * flight.rise) / flight.run : 0;
  const steep = f.ahead * slope + climbs * steps;
  const skim = SKIM * clamp01(-steep / 0.3);
  const level = Math.max(yL, yR);
  let liftL = level - yL;
  let liftR = level - yR;
  if (flight) {
    const leading = LEADS * clamp01(climbs / 0.75) * steps;
    xL += leading;
    xR += leading;
    const soleL = yL + ankleOver(p.footL);
    const soleR = yR + ankleOver(p.footR);
    const low = Math.max(soleL, soleR);
    liftL += (low - soleL - liftL) * steps;
    liftR += (low - soleR - liftR) * steps;
    onStep(f.treads, flight, f.treads.leftFoot, xL, sideL, p.footL, p.swingL, p.plantL + leading);
    riseL += FOOT.rise;
    xL += FOOT.ahead;
    onStep(f.treads, flight, f.treads.rightFoot, xR, sideR, p.footR, p.swingR, p.plantR + leading);
    riseR += FOOT.rise;
    xR += FOOT.ahead;
  }
  let needsL = tooShort(xL, yL - riseL);
  let needsR = tooShort(xR, yR - riseR);
  if (flight) {
    const deepest = climbs > 0 ? DEEPEST_UP : DEEPEST_DOWN;
    needsL += (shortL + (softMin(needsL, deepest) - shortL) * bearing(p.swingL) - needsL) * steps;
    needsR += (shortR + (softMin(needsR, deepest) - shortR) * bearing(p.swingR) - needsR) * steps;
  }
  let drop = softMax(softMax(needsL, needsR, 0.03), 0, 0.03) - flat;
  if (flight) drop += (softMax(drop, SOFT_KNEES * clamp01(-climbs / 0.75) * walking, 0.03) - drop) * steps;
  p.crouch += drop;
  legIK(legAhead(p.hipL, p.kneeL), -yL, OLD);
  legIK(xL, riseL + drop - liftL * skim - yL, NEW);
  p.hipL += NEW.hip - OLD.hip;
  p.kneeL += NEW.knee - OLD.knee;
  legIK(legAhead(p.hipR, p.kneeR), -yR, OLD);
  legIK(xR, riseR + drop - liftR * skim - yR, NEW);
  p.hipR += NEW.hip - OLD.hip;
  p.kneeR += NEW.knee - OLD.knee;
  p.footPitch += Math.atan(f.ahead) * slope;
  const lean = steep * (steep > 0 ? 0.42 : 0.22) * (0.25 + 0.75 * walking);
  p.torsoPitch += lean;
  p.headPitch -= lean * 0.6;
}
