export const ROOM_M = 0.45;
export const APART_M = 0.8;
const STEP_M = 0.5;
const WALK_ROOM_M = 0.35;
const WALK_STEP_M = 0.3;
const HEMMED_IN_MOVE_M = 4;
const WALK_IN_FROM = [
  0.3, 0.15, 0.45, 0, 0.6, -0.15, 0.75, -0.3, 0.9, -0.45, 1.05, -0.6, 1.2, -0.75, 1.35, -0.9, 1.5, -1.05, -1.2, -1.35, -1.5, 1.8, -1.8, 2.1, -2.1, 2.4, -2.4,
  2.7, -2.7, 3,
];

/** Whether somebody who needs `r` metres of room would touch something solid here. */
export type Solid = (x: number, z: number, r: number) => boolean;

export interface Stand {
  ang: number;
  r: number;
  x: number;
  z: number;
}

export interface WatcherPlace extends Stand {
  fromX: number;
  fromZ: number;
}

const isNear = (o: Stand, x: number, z: number): boolean => (o.x - x) ** 2 + (o.z - z) ** 2 < APART_M ** 2;

/** Moves `p` round the centre to the nearest spot that `fits`, at most `far` metres along the ring. */
function moveRound(p: Stand, cx: number, cz: number, far: number, fits: (x: number, z: number, ang: number) => boolean): void {
  const step = STEP_M / p.r;
  const most = Math.min(Math.PI, far / p.r);
  for (let n = 1; Math.ceil(n / 2) * step <= most; n++) {
    const ang = p.ang + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * step;
    const x = cx + Math.cos(ang) * p.r,
      z = cz + Math.sin(ang) * p.r;
    if (!fits(x, z, ang)) continue;
    p.ang = ang;
    p.x = x;
    p.z = z;
    return;
  }
}

export function standClear(places: readonly Stand[], cx: number, cz: number, solid: Solid, fixed: ReadonlySet<Stand> = new Set()): void {
  const inFixed = (p: Stand): boolean => places.some((o) => fixed.has(o) && isNear(o, p.x, p.z));
  const tooNear = (p: Stand, i: number): boolean => places.some((o, j) => j < i && isNear(o, p.x, p.z));
  const moving = new Set(places.filter((p, i) => !fixed.has(p) && (solid(p.x, p.z, ROOM_M) || inFixed(p) || tooNear(p, i))));
  for (const p of moving) {
    moveRound(p, cx, cz, Infinity, (x, z) => !solid(x, z, ROOM_M) && !places.some((o) => !moving.has(o) && isNear(o, x, z)));
    moving.delete(p);
  }
}

const LOOK_FAR_M = 4;

/** The nearest spot to `x`, `z` that `fits`, or `x`, `z` when none does within a few metres. */
export function nearestSpot(x: number, z: number, fits: (x: number, z: number) => boolean): [number, number] {
  if (fits(x, z)) return [x, z];
  for (let r = STEP_M; r <= LOOK_FAR_M; r += STEP_M) {
    const n = Math.ceil((2 * Math.PI * r) / STEP_M);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sx = x + Math.cos(a) * r,
        sz = z + Math.sin(a) * r;
      if (fits(sx, sz)) return [sx, sz];
    }
  }
  return [x, z];
}

function solidOnTheWay(x0: number, z0: number, x1: number, z1: number, most: number, solid: Solid): number {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / WALK_STEP_M);
  let hits = 0;
  for (let i = 0; i < n && hits < most; i++) if (solid(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, WALK_ROOM_M)) hits++;
  return hits;
}

interface Ring {
  cx: number;
  cz: number;
  rIn: number;
  rOut: number;
}

/** Chooses where `p` walks in from to stand at x, z, with fewer than `most` solid steps on the way. True when the way is clear. */
function walkIn(p: WatcherPlace, x: number, z: number, ang: number, ring: Ring, most: number, solid: Solid): boolean {
  let least = most;
  for (const off of WALK_IN_FROM) {
    const fromX = ring.cx + Math.cos(ang + off) * ring.rOut,
      fromZ = ring.cz + Math.sin(ang + off) * ring.rOut;
    const hits = solidOnTheWay(fromX, fromZ, x, z, least, solid);
    if (hits >= least) continue;
    least = hits;
    p.fromX = fromX;
    p.fromZ = fromZ;
    if (!hits) return true;
  }
  return false;
}

/** Where the watchers of a show stand on their ring, and where each walks in from. Those with a place in `kept` stay there. */
export function watcherPlaces(
  watchers: readonly { seed: number }[],
  n: number,
  ring: Ring,
  solid: Solid,
  kept: readonly (WatcherPlace | undefined)[] = [],
): WatcherPlace[] {
  const { cx, cz, rIn } = ring;
  const places = watchers.map(({ seed }, i): WatcherPlace => {
    const old = kept[i];
    if (old) return old;
    const ang = (i / n) * Math.PI * 2 + seed;
    const r = rIn + ((seed * 7.3) % 1) * (rIn * 0.5);
    return { ang, r, x: cx + Math.cos(ang) * r, z: cz + Math.sin(ang) * r, fromX: 0, fromZ: 0 };
  });
  standClear(places, cx, cz, solid, new Set(kept.filter((p) => p !== undefined)));
  places.forEach((p, i) => {
    if (kept[i] || walkIn(p, p.x, p.z, p.ang, ring, Infinity, solid)) return;
    moveRound(
      p,
      cx,
      cz,
      HEMMED_IN_MOVE_M,
      (x, z, ang) => !solid(x, z, ROOM_M) && !places.some((o) => o !== p && isNear(o, x, z)) && walkIn(p, x, z, ang, ring, 1, solid),
    );
  });
  return places;
}

export interface Watcher {
  seed: number;
  watching?: { place: WatcherPlace; market: readonly number[] | undefined };
}

const NOT_YET: readonly number[] = [];
const nothing: Solid = () => false;

/** Gives the first `k` watchers of a show for `n` their places, again when the `market` changes. A show's own props are solid only from the end of its first frame, so that frame does not count. */
export function settleWatchers(
  watchers: readonly Watcher[],
  k: number,
  n: number,
  cx: number,
  cz: number,
  rIn: number,
  rOut: number,
  market: readonly number[] | undefined,
  solid: Solid,
): void {
  let settled = true;
  for (let i = 0; i < k && settled; i++) settled = watchers[i].watching !== undefined && watchers[i].watching?.market === market;
  if (settled) return;
  const crowd = watchers.slice(0, k);
  const first = crowd.every((w) => !w.watching);
  const kept = crowd.map(({ watching }) => (watching?.market === market ? watching?.place : undefined));
  watcherPlaces(crowd, n, { cx, cz, rIn, rOut }, first ? nothing : solid, kept).forEach((place, i) => {
    crowd[i].watching = { place, market: first ? NOT_YET : market };
  });
}
