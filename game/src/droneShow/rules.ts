import { smooth } from "../math.ts";

export const DRONES = 40;
export const SHOW_ALT = 38;
export const SHOW_OFF = 110;
export const SPAN = 22;
/** radians: how far to the side the show stands while the New Year fireworks need the sky over the slope */
export const ASIDE = 0.6;
const ASIDE_FROM_MIN = 9;
const ASIDE_TO_MIN = -19;

/** `realMin` is the time to the real New Year in minutes, null when it is not near. */
export function asideAt(realMin: number | null): number {
  if (realMin === null) return 0;
  return ASIDE * smooth(Math.max(0, Math.min(1, ASIDE_FROM_MIN + 1 - realMin, realMin - ASIDE_TO_MIN + 1)));
}
export const SHAPE_S = 12;
export const MORPH_S = 3;
export const TRIGGER_R = 70;
export const LAND_MIN = 85;
export const LAND_MAX = 125;
export const GLITCH_S = 3;
export const FALL_S = 30;
export const LIMP_S = 15;
export const CATCH_R = 3;
export const LIMP_Y = 1.2;
/** seconds after the glitch began for which the landing place is marked */
export const MARK_S = 150;

export const PAY = { return: 80, sell: 100, wreckReturn: 35, wreckSell: 50 } as const;

export type Phase = "formation" | "fall" | "limp" | "wreck";
export type Take = "return" | "sell";

export const SHAPES = 3;

const STAR: [number, number][] = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 0.45 : 1;
  const a = (i / 10) * Math.PI * 2;
  return [Math.sin(a) * r, Math.cos(a) * r];
});

export function shapePoint(shape: number, k: number, n: number, out: [number, number]): void {
  const f = k / n;
  const a = f * Math.PI * 2;
  if (shape % SHAPES === 0) {
    out[0] = Math.cos(a);
    out[1] = Math.sin(a);
  } else if (shape % SHAPES === 1) {
    out[0] = (16 * Math.sin(a) ** 3) / 17;
    out[1] = (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17;
  } else {
    const p = f * 10;
    const i = Math.floor(p) % 10;
    const u = p - Math.floor(p);
    const A = STAR[i];
    const B = STAR[(i + 1) % 10];
    out[0] = A[0] + (B[0] - A[0]) * u;
    out[1] = A[1] + (B[1] - A[1]) * u;
  }
}

const P0: [number, number] = [0, 0];
const P1: [number, number] = [0, 0];

export function formation(t: number, k: number, n: number, out: [number, number]): number {
  const cycle = Math.floor(t / SHAPE_S);
  const into = t - cycle * SHAPE_S;
  shapePoint(cycle, k, n, P0);
  const morph = into > SHAPE_S - MORPH_S ? smooth((into - (SHAPE_S - MORPH_S)) / MORPH_S) : 0;
  shapePoint(cycle + 1, k, n, P1);
  out[0] = P0[0] + (P1[0] - P0[0]) * morph;
  out[1] = P0[1] + (P1[1] - P0[1]) * morph;
  return (cycle + (morph > 0.5 ? 1 : 0)) % SHAPES;
}

export function phaseAt(t: number): Phase {
  if (t < GLITCH_S) return "formation";
  const u = t - GLITCH_S;
  if (u < FALL_S) return "fall";
  if (u < FALL_S + LIMP_S) return "limp";
  return "wreck";
}

export const glitching = (t: number) => t >= GLITCH_S - 1.5;

export const markLost = (t: number): boolean => t >= GLITCH_S && t < MARK_S;

export interface Drop {
  sx: number;
  sy: number;
  sz: number;
  lx: number;
  lz: number;
  ground: number;
}

export function rogueAt(t: number, d: Drop, out: [number, number, number]): Phase {
  const ph = phaseAt(t);
  const u = Math.min(1, Math.max(0, (t - GLITCH_S) / FALL_S));
  if (t < GLITCH_S) {
    out[0] = d.sx;
    out[1] = d.sy;
    out[2] = d.sz;
    return ph;
  }
  const dx = d.lx - d.sx;
  const dz = d.lz - d.sz;
  const len = Math.hypot(dx, dz) || 1;
  const wob = Math.sin(u * 18) * (1 - u) * 3;
  out[0] = d.sx + dx * u + (-dz / len) * wob;
  out[2] = d.sz + dz * u + (dx / len) * wob;
  const floor = d.ground + LIMP_Y;
  out[1] = floor + (d.sy - floor) * (1 - u) ** 1.4;
  if (ph === "limp") out[1] = floor + Math.sin((t - GLITCH_S - FALL_S) * 4) * 0.3;
  if (ph === "wreck") out[1] = d.ground + 0.15;
  return ph;
}

export const payout = (take: Take, wreck: boolean): number => (wreck ? (take === "sell" ? PAY.wreckSell : PAY.wreckReturn) : PAY[take]);

export const LINES = {
  glitch: "Drone 0 lost signal over the square and is coming down!",
  caught: "The crew chief wants it back, but a collector on the square is waving more cash.",
  wreck: "It is in pieces. Maybe somebody still wants the parts.",
  pickWreck: "You gather the pieces into your hat.",
  returned: (eur: number) => `The crew chief clips drone 0 back into the formation. €${eur}.`,
  returnedWreck: (eur: number) => `The crew chief sighs at the pile of parts. €${eur}.`,
  sold: (eur: number) => `The collector counts out €${eur} and vanishes.`,
  soldWreck: (eur: number) => `The collector pays €${eur} for a bag of plastic and a feeling of mystery.`,
  crew: ['"Our drone has lost its mind, if drones had minds."', '"Show must go on."'],
  collector: ['"Psst. Found anything that flies?"', '"Cash. Quick. No questions."'],
} as const;
