import type { LiftData, PisteData, Pt } from "../types";

export const PUPILS = 3;
export const GAP_M = 3.2;
export const STAND_M = 1.7;
export const CALM_MPS = 4.2;
export const PUPIL_MAX_MPS = 8;
/** a class full of pea soup */
export const FULL_MPS = 3.2;
/** how fast each pupil dares to go: the last in line is the first to lose it */
export const DARES_MPS: readonly number[] = [6.1, 5.7, 5.3];
export const DOWN_S = 14;
export const COPY_CRASH_M = 25;
export const FINISH_M = 12;
export const TOGETHER_M = 16;
export const LOSE_M = 130;
export const LOST_AFTER_S = 30;
export const WAIT_M = 40;
export const MOVING_MPS = 1;
export const MEET_LIMIT_S = 420;
export const GIVE_UP_S = 120;

export const LESSON_BASE_PAY = 18;
export const LESSON_PAY_PER_KM = 90;
export const LESSON_MAX_TIP = 0.5;
export const LESSON_LATE_PAY = 0.5;

export const OPENS_H = 9;
export const CLOSES_H = 21;
export const lessonsOpen = (gameMinutes: number): boolean => {
  const h = (((gameMinutes % 1440) + 1440) % 1440) / 60;
  return h >= OPENS_H && h < CLOSES_H;
};

export interface School {
  lift: string;
  base: Pt;
  liftDir: Pt;
  top: Pt;
  bottom: Pt;
  down: Pt;
  length: number;
}

const TOP_REACH_M = 40;
const BASE_REACH_M = 15;
const MIN_LESSON_M = 120;
const NEXT_SCHOOL_M = 200;
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (from: Pt, to: Pt): Pt => {
  const d = dist(from, to) || 1;
  return [(to[0] - from[0]) / d, (to[1] - from[1]) / d];
};
const lengthOf = (pts: readonly Pt[]): number => pts.reduce((sum, p, i) => (i ? sum + dist(pts[i - 1], p) : 0), 0);

export function findSchools(lifts: readonly LiftData[], pistes: readonly PisteData[]): School[] {
  const out: School[] = [];
  for (const l of lifts) {
    if ((l.type !== "platter" && l.type !== "magic_carpet") || l.points.length < 2) continue;
    const base = l.points[0];
    if (out.some((s) => dist(s.base, base) < NEXT_SCHOOL_M)) continue;
    const liftTop = l.points[l.points.length - 1];
    let best: PisteData | null = null;
    let length = MIN_LESSON_M;
    for (const p of pistes) {
      if (p.type !== "downhill" || p.area || p.difficulty !== "novice" || p.points.length < 2) continue;
      if (dist(p.points[0], liftTop) > TOP_REACH_M || dist(p.points[p.points.length - 1], base) > BASE_REACH_M) continue;
      const len = lengthOf(p.points);
      if (len <= length) continue;
      best = p;
      length = len;
    }
    if (!best) continue;
    const pts = best.points;
    out.push({
      lift: l.id,
      base,
      liftDir: unit(base, liftTop),
      top: pts[0],
      bottom: pts[pts.length - 1],
      down: unit(pts[0], pts[1]),
      length: Math.round(length),
    });
  }
  return out;
}

export const lessonPay = (length: number): number => Math.round(LESSON_BASE_PAY + (LESSON_PAY_PER_KM * length) / 1000);
export const lessonLimit = (length: number): number => Math.round(30 + length / 2);

export function settleLesson(length: number, secs: number, falls: number): { paid: number; tip: number; late: boolean } {
  const pay = lessonPay(length);
  if (secs > lessonLimit(length)) return { paid: Math.round(pay * LESSON_LATE_PAY), tip: 0, late: true };
  return { paid: pay, tip: Math.round(pay * LESSON_MAX_TIP * Math.max(0, 1 - falls / PUPILS)), late: false };
}

const TRAIL_POINTS = 2048;
const TRAIL_STEP_M = 0.6;

/** The instructor's ski track, as points with the distance along it. The oldest points are overwritten. */
export class Trail {
  private readonly xs = new Float32Array(TRAIL_POINTS);
  private readonly zs = new Float32Array(TRAIL_POINTS);
  private readonly at = new Float32Array(TRAIL_POINTS);
  private n = 0;
  length = 0;

  reset(): void {
    this.n = 0;
    this.length = 0;
  }

  add(x: number, z: number): void {
    if (this.n) {
      const j = (this.n - 1) % TRAIL_POINTS;
      const step = Math.hypot(x - this.xs[j], z - this.zs[j]);
      if (step < TRAIL_STEP_M) return;
      this.length += step;
    }
    const i = this.n % TRAIL_POINTS;
    this.xs[i] = x;
    this.zs[i] = z;
    this.at[i] = this.length;
    this.n++;
  }

  place(p: Pupil): void {
    if (this.n < 2) return;
    const oldest = Math.max(0, this.n - TRAIL_POINTS);
    let k = Math.max(p.cursor, oldest);
    while (k < this.n - 2 && this.at[(k + 1) % TRAIL_POINTS] < p.s) k++;
    p.cursor = k;
    const a = k % TRAIL_POINTS;
    const b = (k + 1) % TRAIL_POINTS;
    const span = this.at[b] - this.at[a] || 1;
    const u = Math.min(1, Math.max(0, (p.s - this.at[a]) / span));
    const dx = this.xs[b] - this.xs[a];
    const dz = this.zs[b] - this.zs[a];
    p.x = this.xs[a] + dx * u;
    p.z = this.zs[a] + dz * u;
    p.dirX = dx / span;
    p.dirZ = dz / span;
  }
}

export interface Pupil {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  s: number;
  cursor: number;
  v: number;
  fear: number;
  down: number;
}

const newPupil = (): Pupil => ({ x: 0, z: 0, dirX: 0, dirZ: -1, s: 0, cursor: 0, v: 0, fear: 0, down: 0 });

export class SkiClass {
  readonly pupils: readonly Pupil[] = Array.from({ length: PUPILS }, newPupil);
  readonly trail = new Trail();
  leading = false;
  full = false;
  secs = 0;
  falls = 0;
  private apart = 0;
  private leaderV = 0;
  private copied = false;

  constructor(readonly school: School) {
    this.gather();
  }

  gather(): void {
    const { top, down } = this.school;
    this.leading = false;
    this.secs = 0;
    this.falls = 0;
    this.leaderV = this.apart = 0;
    this.copied = false;
    for (let i = 0; i < PUPILS; i++) {
      const p = this.pupils[i];
      p.x = top[0] - down[1] * STAND_M * (i + 1);
      p.z = top[1] + down[0] * STAND_M * (i + 1);
      p.dirX = down[0];
      p.dirZ = down[1];
      p.s = p.v = p.fear = p.down = p.cursor = 0;
    }
  }

  start(x: number, z: number, full = false): void {
    this.full = full;
    this.trail.reset();
    for (let i = PUPILS - 1; i >= 0; i--) {
      const p = this.pupils[i];
      this.trail.add(p.x, p.z);
      p.s = this.trail.length;
    }
    this.trail.add(x, z);
    this.leading = true;
  }

  /** Moves the class on by `dt` real seconds. Returns the bits of the pupils who fell in this step. */
  step(dt: number, x: number, z: number, speed: number, skiing: boolean, crashed: boolean): number {
    if (!this.leading) return 0;
    this.secs += dt;
    if (skiing) this.trail.add(x, z);
    this.leaderV += ((skiing ? speed : 0) - this.leaderV) * Math.min(1, dt * 3);
    if (!this.alone(x, z)) this.apart = 0;
    else if (this.leaderV > MOVING_MPS) this.apart += dt;
    const copy = crashed && !this.copied;
    this.copied = crashed;
    let fell = 0;
    for (let i = 0; i < PUPILS; i++) {
      const p = this.pupils[i];
      if (p.down > 0) {
        p.down = Math.max(0, p.down - dt);
        continue;
      }
      const behind = this.trail.length - GAP_M * (i + 1) - p.s;
      const keenest = this.full ? FULL_MPS : Math.min(PUPIL_MAX_MPS, Math.max(CALM_MPS, this.leaderV + 0.3));
      const want = Math.min(keenest, Math.max(0, behind * 0.9));
      p.v += Math.min(2.5 * dt, Math.max(-5 * dt, want - p.v));
      p.s += Math.min(p.v * dt, Math.max(0, behind));
      this.trail.place(p);
      const over = p.v / DARES_MPS[i] - 1;
      p.fear = Math.max(0, p.fear + (over > 0 ? 0.35 + over * 2.5 : -0.5) * dt);
      if (p.fear < 1 && !(copy && Math.hypot(p.x - x, p.z - z) < COPY_CRASH_M)) continue;
      p.down = DOWN_S;
      p.v = p.fear = 0;
      this.falls++;
      fell |= 1 << i;
    }
    return fell;
  }

  fallenNear(x: number, z: number, r: number): number {
    let best = -1;
    let bestD = r;
    for (let i = 0; i < PUPILS; i++) {
      const p = this.pupils[i];
      const d = Math.hypot(p.x - x, p.z - z);
      if (p.down <= 0 || d >= bestD) continue;
      best = i;
      bestD = d;
    }
    return best;
  }

  pullUp(i: number): void {
    this.pupils[i].down = 0;
  }

  arrived(x: number, z: number): boolean {
    const [bx, bz] = this.school.bottom;
    if (!this.leading || Math.hypot(x - bx, z - bz) > FINISH_M) return false;
    for (const p of this.pupils) if (p.down > 0 || Math.hypot(p.x - x, p.z - z) > TOGETHER_M) return false;
    return true;
  }

  private alone(x: number, z: number): boolean {
    const [bx, bz] = this.school.bottom;
    if (Math.hypot(x - bx, z - bz) < WAIT_M) return false;
    for (const p of this.pupils) if (Math.hypot(p.x - x, p.z - z) < LOSE_M) return false;
    return true;
  }

  get abandoned(): boolean {
    return this.apart > LOST_AFTER_S || this.secs > lessonLimit(this.school.length) + GIVE_UP_S;
  }
}

export const CLASS_NAMES: readonly (readonly string[])[] = [
  ["Aino", "Eetu", "Kerttu"],
  ["Väinö", "Helmi", "Onni"],
  ["Lumi", "Toivo", "Saimi"],
];

export const LINES = {
  take: (pay: number) => `Three beginners wait at the top of the slope. Lead them down slowly, they ski in your tracks. €${pay}, and a tip if nobody falls.`,
  noSkis: "A ski instructor without skis. Rent a pair first.",
  start: '"Pizza, not french fries!" Keep it under 18 km/h and look behind you.',
  startFull: '"Pizza, not french fries!" They have just had pea soup, so they ski slowly. Do not lose them.',
  full: [
    (other: string) => `"${other}, was that you?"`,
    (other: string) => `"It was ${other}!"`,
    () => '"I had two pancakes."',
    () => '"My tummy is skiing slower than me."',
  ],
  scared: ['"Too fast!"', '"Wait for me!"', '"I can\'t find the brake!"'],
  fell: ['"I made a snow angel. With my face."', '"My ski went home without me."', '"I am a pizza now."'],
  copied: "The class does exactly what you do. All of it.",
  up: ['"Again!"', '"Did you see that?"', '"Don\'t tell my mum."'],
  cold: "The class got cold and went in for juice. No lesson, no pay.",
  lost: "You lost the class. Another instructor collects them and says nothing, which is worse.",
  paid: (paid: number, tip: number, falls: number) =>
    falls === 0
      ? `Nobody fell. The parents cannot believe it. €${paid} and a €${tip} tip.`
      : `All three down, ${falls === 1 ? "one fall" : `${falls} falls`}. €${paid}${tip ? ` and a €${tip} tip` : ", and one parent wants a word"}.`,
  late: (paid: number) => `The parents have been waiting at the bottom for a while. €${paid} and no tip.`,
} as const;
