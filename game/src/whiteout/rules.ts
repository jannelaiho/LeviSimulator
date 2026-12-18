import type { Pt } from "../types";

export type Stage = "search" | "walk";

export const REACH = 3.5;
export const DOOR_REACH = 9;
export const FOLLOW_M = 2.2;
export const FOLLOW_MPS = 4.5;
export const LOSE_M = 30;
export const WARM_S = 60;
export const FOUND_M = 18;
export const BASE_PAY = 30;
export const WARM_BONUS = 20;
export const RAMP_S = 18;

export interface Shelters {
  near: Pt;
  far: Pt | null;
  warm: number;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export const warmFor = (nearM: number): number => Math.round(WARM_S + nearM / 2.4);

export function pickShelters(doors: readonly Pt[], from: Pt): Shelters | null {
  const sorted = [...doors].sort((a, b) => dist(a, from) - dist(b, from));
  if (!sorted.length) return null;
  const near = sorted[0];
  const dn = dist(near, from);
  const warm = warmFor(dn);
  const far = [...sorted].reverse().find((d) => dist(d, from) >= dn + 100 && dist(d, from) <= warm * 3) ?? null;
  return { near, far, warm };
}

export const NEAR_MIN = 90;
export const NEAR_MAX = 260;

export function pickSpot(spots: readonly Pt[], doors: readonly Pt[], r: number): Pt {
  const ok = spots.filter((p) => {
    const d = Math.min(...doors.map((q) => dist(p, q)));
    return d >= NEAR_MIN && d <= NEAR_MAX;
  });
  const gap = (p: Pt) => Math.min(...doors.map((q) => dist(p, q)));
  const list = ok.length ? ok : [...spots].sort((a, b) => gap(a) - gap(b)).slice(0, 6);
  return list[Math.min(list.length - 1, Math.floor(r * list.length))];
}

export function estimate(truth: Pt, player: Pt, roll: number): Pt {
  const d = dist(truth, player);
  if (d <= FOUND_M) return truth;
  const err = Math.min(d * 0.4, 70) * Math.min(1, (d - FOUND_M) / 40);
  const a = roll * Math.PI * 2;
  return [truth[0] + Math.cos(a) * err, truth[1] + Math.sin(a) * err];
}

export function follow(px: number, pz: number, at: { x: number; z: number }, dt: number): void {
  const d = Math.hypot(px - at.x, pz - at.z) || 1;
  const step = Math.min(Math.max(0, d - FOLLOW_M), FOLLOW_MPS * dt);
  at.x += ((px - at.x) / d) * step;
  at.z += ((pz - at.z) / d) * step;
}

export const lostThem = (px: number, pz: number, tx: number, tz: number): boolean => Math.hypot(px - tx, pz - tz) > LOSE_M;

export const arrived = (px: number, pz: number, tx: number, tz: number, door: Pt): boolean =>
  Math.hypot(tx - door[0], tz - door[1]) <= DOOR_REACH && Math.hypot(px - door[0], pz - door[1]) <= DOOR_REACH + 4;

export const pay = (metres: number, warmLeft: number, warm: number): number =>
  BASE_PAY + Math.round(metres / 8) + Math.round((Math.max(0, Math.min(1, warmLeft / warm)) * WARM_BONUS) / 5) * 5;

export const ramp = (cur: number, on: boolean, dt: number): number => Math.max(0, Math.min(1, cur + (on ? dt : -dt) / RAMP_S));

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const compass = (from: Pt, to: Pt): string => {
  const a = Math.atan2(to[0] - from[0], -(to[1] - from[1]));
  return COMPASS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
};

export const LINES = {
  alert: "A whiteout has swallowed the fell. Somebody is out there off-piste. Follow the shouts.",
  found: (near: number, far: number | null, dir: string) =>
    far === null
      ? `"Thank God! We cannot feel our feet!" Shelter ${near} m away (marked). Get them there before they freeze.`
      : `"Thank God! We cannot feel our feet!" Shelter ${near} m away (marked). A big hotel is ${far} m to the ${dir}: better thanks, but they are freezing.`,
  cold: ['"My toes are gone."', '"Faster, please! Please!"', '"I cannot feel my face. Is it still there?"'],
  slow: ['"Wait for us!"', '"We cannot see you!"'],
  shout: ['"Hello?! Over here!"', '"Help! We are on the slope!"', '"Anyone? We are lost!"'],
  win: (eur: number) => `The family tumbles inside, steaming. The staff press €${eur} into your glove and put the kettle on.`,
  lost: "You look back. Nobody is behind you. The whiteout has swallowed the family again.",
  froze: "The family can go no further and huddles down. Ski patrol finds them on a sled a while later, safe but furious.",
  clear: "The squall passes as fast as it came.",
} as const;
