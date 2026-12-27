export const RINGS = [9, 8, 7, 6, 4, 1] as const;
export const BUILT = RINGS.length;
export const BALL_R = 0.066;
export const BASE_RING_R = 0.3;
const RING_R = [BASE_RING_R, 0.265, 0.225, 0.18, 0.115, 0] as const;
const RING_RISE = 0.125;
const FIRST_RING_Y = 0.055;
export const BALLS = RINGS.reduce((a, n) => a + n, 0);
export const HEIGHT = FIRST_RING_Y + (BUILT - 1) * RING_RISE + BALL_R;
export const SOLID_R = BASE_RING_R + BALL_R * 0.5;
export const CANDLE_Y = 0.14;

export const MAX_MINE = 3;
export const MAX_SHOWN = 24;
export const ROOM_M = 0.9;
export const REACH_M = 1.7;
export const AHEAD_M = 0.85;

export interface Lantern {
  /** 0 is the player's own */
  owner: number;
  sid: number;
  x: number;
  z: number;
  y: number;
  stage: number;
  lit: boolean;
  /** what the room last heard of an own one, as `stateOf` gives it; -1 for nothing */
  told: number;
  /** a friend who came later asked: say it again, when there is room for such words */
  retell: boolean;
  /** real seconds since its builder was last in the room */
  ownerAwayS: number;
  /** real seconds since the newest ring was laid */
  ringAgeS: number;
  /** real seconds left for its builder, who asked the room anew, to tell of it again; 0 while nobody asked */
  doubtS: number;
}

export const LIT_BIT = 8;

export const isBuilt = (l: Lantern): boolean => l.stage >= BUILT;
export const stateOf = (l: Lantern): number => l.stage + (l.lit ? LIT_BIT : 0);

export function ballsUpTo(stage: number): number {
  let n = 0;
  for (let k = 0; k < Math.min(stage, BUILT); k++) n += RINGS[k];
  return n;
}

/** Where ball `i` of ring `row` lies, from the middle of the lantern's foot. Rings are staggered like bricks. */
export function ballAt(row: number, i: number, out: { x: number; y: number; z: number }): void {
  const n = RINGS[row];
  const a = ((i + (row % 2) * 0.5) / n) * Math.PI * 2;
  out.x = Math.cos(a) * RING_R[row];
  out.y = FIRST_RING_Y + row * RING_RISE;
  out.z = Math.sin(a) * RING_R[row];
}

export function nearest(list: readonly Lantern[], x: number, z: number, within: number, fits: (l: Lantern) => boolean): Lantern | null {
  let best: Lantern | null = null;
  let bestD = within;
  for (const l of list) {
    if (!fits(l)) continue;
    const d = Math.hypot(l.x - x, l.z - z);
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  return best;
}

export const hasRoom = (list: readonly Lantern[], x: number, z: number): boolean => !nearest(list, x, z, ROOM_M, () => true);

/** The own lantern that goes when one more is begun, or null while there is room for it. */
export function oldestOwnOver(list: readonly Lantern[], max: number): Lantern | null {
  let n = 0;
  let first: Lantern | null = null;
  for (const l of list) {
    if (l.owner !== 0) continue;
    first ??= l;
    n++;
  }
  return n > max ? first : null;
}
