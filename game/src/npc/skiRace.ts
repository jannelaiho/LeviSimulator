import type { Look } from "./rig";

const G = 9.81;
const POLE_MAX = 8.5;
const POLE_FADE = 4;
const AMP_IN_M = 40;
const LINE_IN_M = 150;
const LINE_KEEP = 0.3;

export interface RaceSkill {
  drag: number;
  push: number;
  top: number;
  amp: number;
  wave: number;
  react: number;
}

export type RacerPhase = "wait" | "come" | "ready" | "run" | "done";

export interface SkiRacer {
  readonly name: string;
  readonly look: Look;
  readonly kid: boolean;
  readonly board: boolean;
  readonly plough: boolean;
  readonly skill: RaceSkill;
  readonly falls: number[];
  phase: RacerPhase;
  lane: number;
  wait: number;
  s: number;
  line: string;
}

export function raceSpeed(v: number, sin: number, skill: RaceSkill, mu: number, dt: number): number {
  const push = skill.push * Math.min(1, Math.max(0, (POLE_MAX - v) / POLE_FADE));
  const a = G * sin + push - mu * G * Math.sqrt(1 - sin * sin) - skill.drag * v * v;
  return Math.min(skill.top, Math.max(0, v + a * dt));
}

export const raceAmp = (skill: RaceSkill, s: number): number => skill.amp * Math.min(1, s / AMP_IN_M);

/** the share of the speed that goes down the piste while the rest goes into the turns */
export function alongShare(amp: number, wave: number): number {
  const k = (amp * Math.PI * 2) / wave;
  return 1 / Math.sqrt(1 + (k * k) / 2);
}

export const laneAt = (lane: number, s: number): number => lane * Math.max(LINE_KEEP, 1 - s / LINE_IN_M);
